const fs = require("fs");
const path = require("path");
const Claim = require("../models/Claim");
const Patient = require("../models/Patient");
const Policy = require("../models/Policy");
const ClinicalDocument = require("../models/ClinicalDocument");
const asyncHandler = require("../utils/asyncHandler");
const { demoPolicyId } = require("../utils/policyOwnership");
const ai = require("../services/aiServiceClient");
const { logAudit } = require("../middleware/auditLogger");
const { deadlineStatus } = require("../utils/deadline");

const DEMO_DIR = process.env.DEMO_DATA_DIR || path.join(__dirname, "..", "..", "..", "data", "demo");

function extFileType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (ext === ".csv") return "csv";
  if (ext === ".json") return "json";
  return "txt";
}

const CLAIM_CREATE_FIELDS = [
  "claimId", "patientId", "patientName", "payer", "procedure", "procedureCode",
  "diagnosisCode", "denialCode", "denialReason", "eobExplanation", "amount",
  "dateOfService", "denialDate", "appealWindowDays", "provider", "sourceFile",
];
const CLAIM_UPDATE_FIELDS = [
  "patientId", "patientName", "payer", "procedure", "procedureCode", "diagnosisCode",
  "denialCode", "denialReason", "eobExplanation", "amount", "dateOfService", "denialDate",
  "appealWindowDays", "provider", "status", "appealabilityScore", "appealabilityClassification",
];

// Adds the computed deadline status ({ level, daysLeft }) to API responses.
function withDeadline(claim) {
  const obj = typeof claim.toObject === "function" ? claim.toObject() : claim;
  return { ...obj, deadline: deadlineStatus(obj) };
}

// Denial-code prior for triage. Non-fatal: the claim is still usable without it.
async function lookupAppealPrior(denialCode) {
  if (!denialCode) return null;
  try {
    const info = await ai.getDenialCode(denialCode);
    return info?.appealPrior ?? null;
  } catch {
    return null;
  }
}

function pick(source, fields) {
  const out = {};
  for (const f of fields) {
    if (source[f] !== undefined) out[f] = source[f];
  }
  return out;
}

const createClaim = asyncHandler(async (req, res) => {
  const payload = pick(req.body, CLAIM_CREATE_FIELDS);
  // sourceFile names an upload in UPLOAD_DIR; only a bare file name is accepted.
  if (payload.sourceFile !== undefined
      && (typeof payload.sourceFile !== "string" || payload.sourceFile !== path.basename(payload.sourceFile))) {
    delete payload.sourceFile;
  }
  if (payload.amount !== undefined && payload.amount !== "") {
    const amount = Number(String(payload.amount).replace(/[₹,\s]/g, ""));
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(422).json({ success: false, error: "Amount must be a number in rupees." });
    }
    payload.amount = amount;
  }
  if (!payload.claimId || !payload.payer || !payload.procedure) {
    return res.status(422).json({ success: false, error: "claimId, insurer (payer), and procedure are required." });
  }
  const existing = await Claim.findOne({ claimId: payload.claimId });
  if (existing) {
    return res.status(409).json({ success: false, error: `Claim ${payload.claimId} already exists.` });
  }
  const denialAppealPrior = await lookupAppealPrior(payload.denialCode);
  const claim = await Claim.create({ ...payload, denialAppealPrior, uploadedBy: req.user?.id, status: "UPLOADED" });
  await logAudit({ req, action: "CLAIM_CREATED", resource: "Claim", resourceId: claim.claimId });
  res.status(201).json({ success: true, data: withDeadline(claim) });
});

const uploadClaim = asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(422).json({ success: false, error: "No file uploaded." });
  }
  const fileType = extFileType(req.file.originalname);
  const parsed = await ai.parseClaim({ filePath: req.file.path, fileType });

  // Nothing is saved until a person has checked the fields when the claim ID
  // is missing or OCR read something it commonly gets wrong (e.g. the ₹ sign).
  // The Claims page then shows a review form and creates the claim via POST /claims.
  if (!parsed.claimId || parsed.needsReview) {
    return res.status(200).json({
      success: true,
      data: { parsed, warnings: parsed.warnings || [], requiresManualCorrection: true, sourceFile: req.file.filename },
    });
  }

  const existing = await Claim.findOne({ claimId: parsed.claimId });
  if (existing) {
    return res.status(409).json({ success: false, error: `Claim ${parsed.claimId} already exists.` });
  }

  const claim = await Claim.create({
    claimId: parsed.claimId,
    patientId: parsed.patientId,
    patientName: parsed.patientName,
    payer: parsed.payer,
    procedure: parsed.procedure,
    procedureCode: parsed.procedureCode,
    diagnosisCode: parsed.diagnosisCode,
    denialCode: parsed.denialCode,
    denialReason: parsed.denialReason,
    eobExplanation: parsed.eobExplanation,
    amount: parsed.amount || 0,
    dateOfService: parsed.dateOfService,
    denialDate: parsed.denialDate,
    provider: parsed.provider,
    denialAppealPrior: parsed.denialInfo?.appealPrior ?? null,
    sourceFile: req.file.filename,
    status: "UPLOADED",
    uploadedBy: req.user?.id,
  });

  await logAudit({
    req, action: "CLAIM_UPLOADED", resource: "Claim", resourceId: claim.claimId,
    details: { fileName: req.file.filename, fieldSources: parsed.fieldSources, rejectedLLMFields: parsed.rejectedLLMFields },
  });
  res.status(201).json({ success: true, data: { claim: withDeadline(claim), extraction: parsed } });
});

const SORTS = {
  recent: { createdAt: -1 },
  priority: { priorityScore: -1, createdAt: -1 },
  amount: { amount: -1, createdAt: -1 },
};

const BATCH_EXTENSIONS = new Set([".csv", ".json"]);
const REQUIRED_BATCH_FIELDS = ["claimId", "payer", "procedure"];

// Creates one claim per CSV row / JSON object, then returns the created
// claims ranked by priority (expected recoverable rupees) so the team knows
// where to start. Rows that can't be created are reported, not fatal.
const batchUploadClaims = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(422).json({ success: false, error: "No file uploaded." });
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!BATCH_EXTENSIONS.has(ext)) {
    return res.status(422).json({ success: false, error: "Batch upload accepts CSV or JSON files." });
  }

  const rows = await ai.parseClaimsBatch({ filePath: req.file.path, fileType: ext.slice(1) });

  const ids = rows.map((r) => r.claimId).filter(Boolean).map(String);
  const existing = new Set((await Claim.find({ claimId: { $in: ids } }, { claimId: 1 })).map((c) => c.claimId));
  const seenInFile = new Set();
  const created = [];
  const skipped = [];

  for (const row of rows) {
    const missing = REQUIRED_BATCH_FIELDS.filter((f) => row[f] === null || row[f] === undefined || row[f] === "");
    const claimId = row.claimId != null ? String(row.claimId) : null;
    if (missing.length) {
      skipped.push({ row: row.row, claimId, reason: `Missing ${missing.join(", ")}` });
      continue;
    }
    if (existing.has(claimId)) {
      skipped.push({ row: row.row, claimId, reason: "Claim already exists" });
      continue;
    }
    if (seenInFile.has(claimId)) {
      skipped.push({ row: row.row, claimId, reason: "Duplicate claim ID in file" });
      continue;
    }
    seenInFile.add(claimId);

    try {
      const claim = await Claim.create({
        ...pick(row, CLAIM_CREATE_FIELDS),
        claimId,
        amount: row.amount || 0,
        denialAppealPrior: row.denialInfo?.appealPrior ?? null,
        sourceFile: req.file.filename,
        status: "UPLOADED",
        uploadedBy: req.user?.id,
      });
      created.push({
        ...withDeadline(claim),
        denialCategory: row.denialInfo?.category || null,
        resolution: row.denialInfo?.resolution || null,
      });
    } catch (err) {
      skipped.push({ row: row.row, claimId, reason: err.message });
    }
  }

  created.sort((a, b) => b.priorityScore - a.priorityScore);
  await logAudit({
    req, action: "CLAIMS_BATCH_UPLOADED", resource: "Claim",
    details: { fileName: req.file.filename, created: created.length, skipped: skipped.length },
  });
  res.status(created.length ? 201 : 200).json({
    success: true,
    data: { created, skipped, totalRows: rows.length },
  });
});

const listClaims = asyncHandler(async (req, res) => {
  const { status, appealability, q, startDate, endDate, sort = "recent", page = 1, limit = 20 } = req.query;
  const filter = { deletedAt: null };

  if (status) filter.status = status;
  if (appealability) filter.appealabilityClassification = appealability;

  if (q) {
    const searchRegex = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { claimId: searchRegex },
      { patientName: searchRegex },
      { payer: searchRegex },
      { procedure: searchRegex },
      { denialCode: searchRegex },
    ];
  }

  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) filter.createdAt.$gte = new Date(startDate);
    if (endDate) filter.createdAt.$lte = new Date(endDate);
  }

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const [claims, total] = await Promise.all([
    Claim.find(filter).sort(SORTS[sort] || SORTS.recent).skip(skip).limit(limitNum),
    Claim.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: claims.map(withDeadline),
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum),
    },
  });
});

const getClaim = asyncHandler(async (req, res) => {
  const claim = await Claim.findOne({ claimId: req.params.id, deletedAt: null });
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });
  res.json({ success: true, data: withDeadline(claim) });
});

const updateClaim = asyncHandler(async (req, res) => {
  const payload = pick(req.body, CLAIM_UPDATE_FIELDS);
  const claim = await Claim.findOne({ claimId: req.params.id, deletedAt: null });
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });

  const denialCodeChanged = payload.denialCode !== undefined && payload.denialCode !== claim.denialCode;
  claim.set(payload);
  if (denialCodeChanged) claim.denialAppealPrior = await lookupAppealPrior(claim.denialCode);
  await claim.save(); // pre-save hook re-derives deadline and priority

  await logAudit({ req, action: "CLAIM_UPDATED", resource: "Claim", resourceId: claim.claimId, details: payload });
  res.json({ success: true, data: withDeadline(claim) });
});

// Soft delete
const deleteClaim = asyncHandler(async (req, res) => {
  const claim = await Claim.findOneAndUpdate(
    { claimId: req.params.id, deletedAt: null },
    { deletedAt: new Date() },
    { new: true }
  );
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });
  await logAudit({ req, action: "CLAIM_SOFT_DELETED", resource: "Claim", resourceId: claim.claimId });
  res.json({ success: true, data: { deleted: true } });
});

// Demo bundles are data/demo/demo_case*.json. demo_case.json (the strong
// MED-NEC lumbar surgery case) sorts first and is the one the UI opens.
function listDemoBundles() {
  if (!fs.existsSync(DEMO_DIR)) return [];
  return fs.readdirSync(DEMO_DIR)
    .filter((f) => /^demo_case.*\.json$/.test(f))
    .sort()
    .map((f) => path.join(DEMO_DIR, f));
}

async function loadDemoBundle(bundlePath, req) {
  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf-8"));

  await Patient.findOneAndUpdate(
    { patientId: bundle.patient.patientId },
    bundle.patient,
    { upsert: true, new: true }
  );

  const policyId = await demoPolicyId(bundle.claim.claimId, req.user?.organization);
  const policyText = fs.readFileSync(path.join(DEMO_DIR, "policies", bundle.policy.sourceFile), "utf-8");
  const indexResult = await ai.indexPolicy({
    policyId,
    payer: bundle.policy.payer,
    policyName: bundle.policy.policyName,
    rawText: policyText,
  });

  await Policy.findOneAndUpdate(
    { policyId },
    {
      policyId,
      payer: bundle.policy.payer,
      policyName: bundle.policy.policyName,
      policyType: bundle.policy.policyType,
      version: bundle.policy.version,
      sourceFile: bundle.policy.sourceFile,
      indexed: true,
      chunkCount: indexResult.chunkCount,
    },
    { upsert: true }
  );

  await ClinicalDocument.findOneAndUpdate(
    { claimId: bundle.claim.claimId },
    {
      claimId: bundle.claim.claimId,
      patientId: bundle.patient.patientId,
      title: bundle.clinicalDocument.title,
      sourceFile: bundle.clinicalDocument.sourceFile,
      isSynthetic: true,
    },
    { upsert: true }
  );

  let claim = await Claim.findOne({ claimId: bundle.claim.claimId });
  if (!claim) {
    const denialAppealPrior = await lookupAppealPrior(bundle.claim.denialCode);
    claim = await Claim.create({ ...bundle.claim, denialAppealPrior, uploadedBy: req.user?.id });
  } else {
    // Refresh the bundled fields so edits to the demo fixtures reach claims
    // loaded earlier; status is kept so in-progress work isn't reset.
    // eslint-disable-next-line no-unused-vars
    const { status, ...bundleFields } = bundle.claim;
    claim.set({ ...bundleFields, deletedAt: null });
    await claim.save();
  }

  await logAudit({ req, action: "DEMO_CASE_LOADED", resource: "Claim", resourceId: claim.claimId });
  return { claim, policyId };
}

const loadDemoCase = asyncHandler(async (req, res) => {
  const bundles = listDemoBundles();
  if (bundles.length === 0) {
    return res.status(500).json({ success: false, error: "Demo data bundle not found on server." });
  }

  const loaded = [];
  for (const bundlePath of bundles) {
    loaded.push(await loadDemoBundle(bundlePath, req));
  }

  res.json({
    success: true,
    data: {
      claim: loaded[0].claim,
      policyId: loaded[0].policyId,
      claims: loaded.map((l) => l.claim.claimId),
    },
  });
});

const exportClaimsCSV = asyncHandler(async (req, res) => {
  const { status, payer, search } = req.query;
  const filter = { deletedAt: null };
  if (status) filter.status = status;
  if (payer) filter.payer = new RegExp(payer, "i");
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { claimId: new RegExp(escaped, "i") },
      { patientName: new RegExp(escaped, "i") },
      { procedure: new RegExp(escaped, "i") },
      { denialCode: new RegExp(escaped, "i") },
    ];
  }

  const claims = await Claim.find(filter).sort({ createdAt: -1 });

  const escapeCSV = (val) => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const headers = ["Claim ID", "Patient ID", "Patient Name", "Payer", "Procedure", "Denial Code", "Amount", "Status", "Appeal Score", "Priority (INR)", "Date of Service", "Denial Date", "Appeal Deadline", "Created At"];
  const rows = claims.map((c) => [
    escapeCSV(c.claimId),
    escapeCSV(c.patientId || ""),
    escapeCSV(c.patientName || ""),
    escapeCSV(c.payer || ""),
    escapeCSV(c.procedure || ""),
    escapeCSV(c.denialCode || ""),
    escapeCSV(c.amount || 0),
    escapeCSV(c.status || ""),
    escapeCSV(c.appealabilityScore !== null ? c.appealabilityScore : ""),
    escapeCSV(c.priorityScore ?? ""),
    escapeCSV(c.dateOfService || ""),
    escapeCSV(c.denialDate || ""),
    escapeCSV(c.appealDeadline ? new Date(c.appealDeadline).toISOString().slice(0, 10) : ""),
    escapeCSV(c.createdAt ? new Date(c.createdAt).toISOString() : ""),
  ]);

  const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

  await logAudit({ req, action: "CLAIMS_EXPORTED_CSV", resource: "Claim", details: { count: claims.length } });

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="claims-export.csv"');
  res.status(200).send(csvContent);
});

module.exports = {
  createClaim,
  uploadClaim,
  listClaims,
  getClaim,
  updateClaim,
  deleteClaim,
  loadDemoCase,
  exportClaimsCSV,
  batchUploadClaims,
};
