const path = require("path");
const fs = require("fs");
const Claim = require("../models/Claim");
const Analysis = require("../models/Analysis");
const Evidence = require("../models/Evidence");
const Policy = require("../models/Policy");
const ClinicalDocument = require("../models/ClinicalDocument");
const ai = require("./aiServiceClient");
const { getDenialInfo, isKnownDenial, evaluatePolicy } = require("./claimPipeline");
const { UPLOAD_DIR } = require("../middleware/upload");

// The "Analyze Claim" pipeline, shared by the HTTP endpoint (one claim, the
// user waits) and the background job queue (many claims, the user watches
// progress). Expected failures throw AnalysisError with an HTTP status.
class AnalysisError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AnalysisError";
    this.status = status;
    this.statusCode = status;
  }
}

const DEMO_CLINICAL_DIR = path.join(
  process.env.DEMO_DATA_DIR || path.join(__dirname, "..", "..", "..", "data", "demo"),
  "clinical"
);

// The claim's own clinical documents; if none are linked to the claim, the
// patient's documents that are not linked to any other claim. (A missing
// patientId must not turn into an empty filter that matches everything.)
async function findClinicalDocuments(claim) {
  const own = await ClinicalDocument.find({ claimId: claim.claimId }).sort({ createdAt: 1 });
  if (own.length || !claim.patientId) return own;
  return ClinicalDocument.find({
    patientId: claim.patientId,
    $or: [{ claimId: null }, { claimId: "" }, { claimId: { $exists: false } }],
  }).sort({ createdAt: 1 });
}

// Uploaded notes live in UPLOAD_DIR; the demo case's notes ship in the demo bundle.
function resolveClinicalFile(sourceFile) {
  const uploaded = path.join(UPLOAD_DIR, sourceFile);
  if (fs.existsSync(uploaded)) return uploaded;
  const demo = path.join(DEMO_CLINICAL_DIR, sourceFile);
  return fs.existsSync(demo) ? demo : uploaded;
}

// Orchestrates the full pipeline (spec sections 8-14):
// denial analysis -> RAG policy retrieval -> requirement extraction ->
// clinical evidence extraction -> requirement matching -> appealability score.
// This is the single most important endpoint in the app - it's what
// "Analyze Claim" calls.
async function runAnalysis(claimId, options = {}) {
  const claim = await Claim.findOne({ claimId, deletedAt: null });
  if (!claim) throw new AnalysisError(404, "Claim not found.");

  // Callers may pass a policy and/or pasted note text. File paths are never
  // taken from the caller: notes are always resolved from this claim's own
  // uploaded clinical documents.
  let policyId = typeof options.policyId === "string" ? options.policyId : null;
  const clinicalRawText = typeof options.clinicalRawText === "string" ? options.clinicalRawText : null;
  let clinicalFilePath = null;
  if (policyId && !(await Policy.exists({ policyId, indexed: true }))) {
    throw new AnalysisError(422, `Policy ${policyId} was not found or is not indexed yet.`);
  }

  // #10 — Server-side fallback: look up the policy by payer if not specified
  if (!policyId) {
    const policy = await findIndexedPolicyForPayer(claim.payer);
    if (policy) {
      policyId = policy.policyId;
    } else {
      throw new AnalysisError(422, `No indexed policy found for insurer "${claim.payer}".`);
    }
  }

  // #10 — Server-side fallback: look up clinical documents for this claim/patient if not provided
  let clinicalFilePaths = null;
  if (!clinicalRawText) {
    const docs = await findClinicalDocuments(claim);
    if (!docs.length) {
      throw new AnalysisError(
        422,
        `No clinical notes found for claim ${claim.claimId}. Upload them on the Clinical Documents page with Related Claim ID "${claim.claimId}".`
      );
    }
    // Every document is read, oldest first, so a report uploaded later to
    // fix a gap is included when the claim is analysed again.
    if (docs.length === 1) clinicalFilePath = resolveClinicalFile(docs[0].sourceFile);
    else clinicalFilePaths = docs.map((d) => resolveClinicalFile(d.sourceFile));
  }

  const previousStatus = claim.status;
  claim.status = "PARSING";
  await claim.save();

  let denialInfo, clinicalEvidence, result;
  try {
    denialInfo = await getDenialInfo(claim);
    clinicalEvidence = await ai.extractClinicalEvidence(
      clinicalRawText ? { rawText: clinicalRawText }
        : clinicalFilePaths ? { filePaths: clinicalFilePaths } : { filePath: clinicalFilePath }
    );
    result = await evaluatePolicy({ claim, policyId, denialInfo, clinicalEvidence });
  } catch (err) {
    // Don't leave the claim stuck in PARSING if the AI service fails midway.
    claim.status = previousStatus;
    await claim.save();
    throw err;
  }
  const { policySections, requirements, matchedRequirements, appealability } = result;
  const gapAdvice = await buildGapAdvice({ matchedRequirements, clinicalEvidence, denialInfo });

  const analysis = await Analysis.findOneAndUpdate(
    { claimId: claim.claimId },
    {
      claimId: claim.claimId, policyId, denialInfo, clinicalEvidence, policySections,
      requirements, matchedRequirements, appealability, gapAdvice,
    },
    { upsert: true, new: true }
  );

  await Evidence.deleteMany({ claimId: claim.claimId });
  await Evidence.insertMany(
    matchedRequirements.map((m) => ({
      claimId: claim.claimId,
      requirementId: m.requirementId,
      requirementText: m.requirement,
      patientEvidence: m.patientEvidence,
      status: m.status,
      confidence: m.confidence,
      sourcePage: m.source,
    }))
  );

  const hasGaps = matchedRequirements.some((m) => m.status === "NOT_FOUND");
  claim.status = hasGaps ? "NEEDS_EVIDENCE" : "READY_FOR_APPEAL";
  claim.appealabilityScore = appealability.score;
  claim.appealabilityClassification = appealability.classification;
  if (denialInfo.appealPrior != null) claim.denialAppealPrior = denialInfo.appealPrior;
  await claim.save();

  return { claim, analysis };
}

// Gap advice is supplementary: if the AI service can't produce it, the
// analysis itself is still valid, so failures are logged, not thrown.
async function buildGapAdvice({ matchedRequirements, clinicalEvidence, denialInfo }) {
  try {
    return await ai.gapAdvice({
      matchedRequirements,
      clinicalEvidence,
      denialCodeKnown: isKnownDenial(denialInfo),
      denialInfo,
    });
  } catch (err) {
    console.error("[analysis] gap advice failed:", err.message);
    return null;
  }
}

// "Kaveri Health Insurance Co. Ltd." and "kaveri health insurance co ltd"
// name the same insurer; compare on letters and digits only.
function normalizePayer(payer) {
  return String(payer || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Newest indexed policy whose insurer name matches the claim's, ignoring
// case, punctuation and spacing (the insurer is typed by hand on upload).
async function findIndexedPolicyForPayer(payer) {
  const target = normalizePayer(payer);
  if (!target) return null;
  const policies = await Policy.find({ indexed: true }).sort({ createdAt: -1 });
  return policies.find((p) => normalizePayer(p.payer) === target) || null;
}

module.exports = {
  findClinicalDocuments,
  runAnalysis, AnalysisError, buildGapAdvice, findIndexedPolicyForPayer, normalizePayer,
};
