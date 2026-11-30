const Claim = require("../models/Claim");
const Analysis = require("../models/Analysis");
const Policy = require("../models/Policy");
const asyncHandler = require("../utils/asyncHandler");
const ai = require("../services/aiServiceClient");
const { evaluatePolicy } = require("../services/claimPipeline");
const { runAnalysis, AnalysisError, buildGapAdvice, findIndexedPolicyForPayer } = require("../services/analysisRunner");

// Orchestrates the full pipeline (spec sections 8-14) for one claim while the
// user waits: denial analysis -> RAG policy retrieval -> requirement
// extraction -> clinical evidence extraction -> requirement matching ->
// appealability score. Many claims at once go through POST
// /claims/analyze-batch and the background job queue instead.
const analyzeClaim = asyncHandler(async (req, res) => {
  try {
    const data = await runAnalysis(req.params.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    if (err instanceof AnalysisError) return res.status(err.status).json({ success: false, error: err.message });
    throw err;
  }
});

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
