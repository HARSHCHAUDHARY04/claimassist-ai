const path = require("path");
const fs = require("fs");
const Claim = require("../models/Claim");
const Analysis = require("../models/Analysis");
const Evidence = require("../models/Evidence");
const Policy = require("../models/Policy");
const ClinicalDocument = require("../models/ClinicalDocument");
const asyncHandler = require("../utils/asyncHandler");
const ai = require("../services/aiServiceClient");
const { getDenialInfo, isKnownDenial, evaluatePolicy } = require("../services/claimPipeline");
const { UPLOAD_DIR } = require("../middleware/upload");
const DEMO_CLINICAL_DIR = path.join(
  process.env.DEMO_DATA_DIR || path.join(__dirname, "..", "..", "..", "data", "demo"),
  "clinical"
);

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
const analyzeClaim = asyncHandler(async (req, res) => {
  const claim = await Claim.findOne({ claimId: req.params.id });
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });

  let { policyId, clinicalRawText, clinicalFilePath } = req.body;

  // #10 — Server-side fallback: look up the policy by payer if not specified
  if (!policyId) {
    const policy = await findIndexedPolicyForPayer(claim.payer);
    if (policy) {
      policyId = policy.policyId;
    } else {
      return res.status(422).json({ success: false, error: `No indexed policy found for insurer "${claim.payer}".` });
    }
  }

  // #10 — Server-side fallback: look up clinical documents for this claim/patient if not provided
  if (!clinicalRawText && !clinicalFilePath) {
    const clinicalDoc = await ClinicalDocument.findOne({
      $or: [{ claimId: claim.claimId }, { patientId: claim.patientId }]
    });
    if (clinicalDoc) {
      clinicalFilePath = resolveClinicalFile(clinicalDoc.sourceFile);
    } else {
      return res.status(422).json({
        success: false,
        error: `No clinical notes found for claim ${claim.claimId}. Upload them on the Clinical Documents page with Related Claim ID "${claim.claimId}".`,
      });
    }
  }

  const previousStatus = claim.status;
  claim.status = "PARSING";
  await claim.save();

  let denialInfo, clinicalEvidence, result;
  try {
    denialInfo = await getDenialInfo(claim);
    clinicalEvidence = await ai.extractClinicalEvidence(
      clinicalRawText ? { rawText: clinicalRawText } : { filePath: clinicalFilePath }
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

  res.json({ success: true, data: { claim, analysis } });
});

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

const getAnalysis = asyncHandler(async (req, res) => {
  const analysis = await Analysis.findOne({ claimId: req.params.id });
  if (!analysis) return res.status(404).json({ success: false, error: "No analysis found for this claim yet." });

  // Backfill gap advice for analyses created before it existed.
  if (!analysis.gapAdvice && analysis.matchedRequirements?.length) {
    analysis.gapAdvice = await buildGapAdvice(analysis);
    if (analysis.gapAdvice) await analysis.save();
  }
  res.json({ success: true, data: analysis });
});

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

async function resolvePolicyId(claim, analysis) {
  if (analysis?.policyId) return analysis.policyId;
  const policy = await findIndexedPolicyForPayer(claim.payer);
  return policy?.policyId || null;
}

const MAX_COMPARE_POLICIES = 4;

// Runs the claim's already-extracted clinical evidence against several
// policies side by side. Nothing is persisted.
const comparePolicies = asyncHandler(async (req, res) => {
  const claim = await Claim.findOne({ claimId: req.params.id, deletedAt: null });
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });
  const analysis = await Analysis.findOne({ claimId: claim.claimId });
  if (!analysis) {
    return res.status(422).json({ success: false, error: "Run Analyze Claim first so clinical evidence is available." });
  }

  const policyIds = [...new Set((req.body.policyIds || []).filter((id) => typeof id === "string"))];
  if (policyIds.length < 1 || policyIds.length > MAX_COMPARE_POLICIES) {
    return res.status(422).json({ success: false, error: `Select between 1 and ${MAX_COMPARE_POLICIES} policies.` });
  }
  const policies = await Policy.find({ policyId: { $in: policyIds }, indexed: true });
  const notReady = policyIds.filter((id) => !policies.some((p) => p.policyId === id));
  if (notReady.length) {
    return res.status(422).json({ success: false, error: `Policy not found or not indexed: ${notReady.join(", ")}` });
  }

  const results = await Promise.all(
    policies.map(async (policy) => {
      try {
        const r = await evaluatePolicy({
          claim, policyId: policy.policyId, denialInfo: analysis.denialInfo, clinicalEvidence: analysis.clinicalEvidence,
        });
        const counts = { MATCH: 0, PARTIAL: 0, NOT_FOUND: 0, CONFLICT: 0 };
        r.matchedRequirements.forEach((m) => { counts[m.status] = (counts[m.status] || 0) + 1; });
        return {
          policyId: policy.policyId,
          policyName: policy.policyName,
          payer: policy.payer,
          appealability: r.appealability,
          matchedRequirements: r.matchedRequirements,
          counts,
          topSection: r.policySections[0] ? { section: r.policySections[0].section, page: r.policySections[0].page } : null,
        };
      } catch (err) {
        return { policyId: policy.policyId, policyName: policy.policyName, payer: policy.payer, error: err.message };
      }
    })
  );

  results.sort((a, b) => (b.appealability?.score ?? -1) - (a.appealability?.score ?? -1));
  res.json({ success: true, data: { claimId: claim.claimId, currentPolicyId: analysis.policyId, results } });
});

const MAX_QUESTION_LENGTH = 1000;

const chatWithClaim = asyncHandler(async (req, res) => {
  const question = typeof req.body.question === "string" ? req.body.question.trim() : "";
  if (!question || question.length > MAX_QUESTION_LENGTH) {
    return res.status(422).json({ success: false, error: `Ask a question of 1-${MAX_QUESTION_LENGTH} characters.` });
  }
  const claim = await Claim.findOne({ claimId: req.params.id, deletedAt: null });
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });

  const analysis = await Analysis.findOne({ claimId: claim.claimId });
  const policyId = await resolvePolicyId(claim, analysis);
  if (!policyId) {
    return res.status(422).json({ success: false, error: `No indexed policy found for insurer "${claim.payer}".` });
  }

  const history = (Array.isArray(req.body.history) ? req.body.history : [])
    .filter((t) => t && ["user", "assistant"].includes(t.role) && typeof t.content === "string")
    .slice(-6)
    .map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));

  const answer = await ai.claimChat({
    policyId,
    question,
    claim: claim.toObject(),
    matchedRequirements: analysis?.matchedRequirements || [],
    history,
  });
  res.json({ success: true, data: answer });
});

module.exports = { analyzeClaim, getAnalysis, comparePolicies, chatWithClaim };
