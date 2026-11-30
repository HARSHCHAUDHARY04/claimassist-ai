const mongoose = require("mongoose");
const Claim = require("../models/Claim");
const Job = require("../models/Job");
const asyncHandler = require("../utils/asyncHandler");
const { logAudit } = require("../middleware/auditLogger");
const { enqueueAnalyses, summarize, MAX_BATCH } = require("../services/jobQueue");

// POST /claims/analyze-batch
// { claimIds: [...] }            -> analyse these claims
// { scope: "unanalyzed" }        -> every claim that has no score yet
const analyzeBatch = asyncHandler(async (req, res) => {
  let claimIds = Array.isArray(req.body.claimIds) ? req.body.claimIds.filter((id) => typeof id === "string") : [];
  claimIds = [...new Set(claimIds)];
  if (!claimIds.length && req.body.scope === "unanalyzed") {
    const claims = await Claim.find({ deletedAt: null, appealabilityScore: null, status: { $in: ["UPLOADED", "NEEDS_EVIDENCE"] } })
      .sort({ priorityScore: -1 })
      .limit(MAX_BATCH)
      .select("claimId");
    claimIds = claims.map((c) => c.claimId);
  }
  if (!claimIds.length) {
    return res.status(422).json({ success: false, error: "No claims to analyse. Select claims first, or every claim already has a score." });
  }
  if (claimIds.length > MAX_BATCH) {
    return res.status(422).json({ success: false, error: `A batch can hold at most ${MAX_BATCH} claims.` });
  }
  const found = new Set((await Claim.find({ claimId: { $in: claimIds }, deletedAt: null }).select("claimId")).map((c) => c.claimId));
  const missing = claimIds.filter((id) => !found.has(id));
  if (missing.length) {
    return res.status(404).json({ success: false, error: `Claim(s) not found: ${missing.slice(0, 10).join(", ")}` });
  }

  const result = await enqueueAnalyses({ claimIds, createdBy: req.user.id });
  await logAudit({ req, action: "BATCH_ANALYSIS_QUEUED", resource: "Job", resourceId: result.batchId, details: { claims: result.queued } });
  res.status(202).json({ success: true, data: result });
});

const getBatch = asyncHandler(async (req, res) => {
  const jobs = await Job.find({ batchId: String(req.params.batchId) })
    .sort({ createdAt: 1 })
    .select("claimId status attempts error result startedAt finishedAt createdAt");
  if (!jobs.length) return res.status(404).json({ success: false, error: "Batch not found." });
  res.json({ success: true, data: { batchId: req.params.batchId, ...summarize(jobs), jobs } });
});

const listJobs = asyncHandler(async (req, res) => {
  const filter = {};
  if (Job.STATUSES.includes(req.query.status)) filter.status = req.query.status;
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const jobs = await Job.find(filter).sort({ createdAt: -1 }).limit(limit)
    .select("claimId batchId status attempts error result createdAt finishedAt");
  res.json({ success: true, data: jobs });
});

const retryJob = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ success: false, error: "No failed job with that ID." });
  }
  const job = await Job.findOneAndUpdate(
    { _id: req.params.id, status: { $in: ["failed", "cancelled"] } },
    { $set: { status: "queued", attempts: 0, error: null, runAfter: new Date(), finishedAt: null } },
    { new: true }
  );
  if (!job) return res.status(404).json({ success: false, error: "No failed job with that ID." });
  res.json({ success: true, data: job });
});

const cancelBatch = asyncHandler(async (req, res) => {
  const r = await Job.updateMany(
    { batchId: String(req.params.batchId), status: "queued" },
    { $set: { status: "cancelled", finishedAt: new Date() } }
  );
  res.json({ success: true, data: { cancelled: r.modifiedCount || 0 } });
});

module.exports = { analyzeBatch, getBatch, listJobs, retryJob, cancelBatch };
