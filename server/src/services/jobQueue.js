const crypto = require("crypto");
const Job = require("../models/Job");
const Notification = require("../models/Notification");
const { runWithOrganization } = require("../utils/tenantContext");
const runner = require("./analysisRunner");

// Background analysis queue. Analysing a claim calls the AI service several
// times and can take 10-60 s, so batches are queued in MongoDB and worked
// through a few at a time by startJobWorker(). Each job runs inside its own
// hospital (organization), exactly as if that hospital's user had clicked
// "Analyze Claim".

const MAX_BATCH = 200;
const ACTIVE = ["queued", "running"];

function settings() {
  return {
    concurrency: Math.max(1, Number(process.env.JOB_CONCURRENCY || 2)),
    pollMs: Math.max(200, Number(process.env.JOB_POLL_MS || 2000)),
    staleMs: Math.max(60_000, Number(process.env.JOB_STALE_MS || 10 * 60 * 1000)),
    enabled: process.env.JOB_WORKER !== "false",
  };
}

// Queues one analysis per claim. A claim that already has a queued or
// running job is skipped rather than analysed twice.
async function enqueueAnalyses({ claimIds, createdBy, options = {} }) {
  const unique = [...new Set((claimIds || []).map(String))].slice(0, MAX_BATCH);
  const batchId = `B-${crypto.randomUUID().slice(0, 8)}`;
  const busy = new Set(
    (await Job.find({ claimId: { $in: unique }, status: { $in: ACTIVE } }).select("claimId")).map((j) => j.claimId)
  );
  const toQueue = unique.filter((id) => !busy.has(id));
  const jobs = toQueue.length
    ? await Job.insertMany(toQueue.map((claimId) => ({ type: "analyze", claimId, batchId, options, createdBy })))
    : [];
  return { batchId, queued: jobs.length, skipped: [...busy] };
}

function summarize(jobs) {
  const counts = Object.fromEntries(Job.STATUSES.map((s) => [s, 0]));
  jobs.forEach((j) => { counts[j.status] = (counts[j.status] || 0) + 1; });
  const total = jobs.length;
  const done = counts.succeeded + counts.failed + counts.cancelled;
  return { total, done, counts, finished: total > 0 && done === total };
}

async function claimNextJob(now = new Date()) {
  return Job.findOneAndUpdate(
    { status: "queued", runAfter: { $lte: now } },
    { $set: { status: "running", lockedAt: now, startedAt: now, error: null }, $inc: { attempts: 1 } },
    { sort: { createdAt: 1 }, new: true }
  );
}

// A worker that died mid-job leaves it "running" forever; give it back.
async function recoverStaleJobs(now = new Date()) {
  const { staleMs } = settings();
  const res = await Job.updateMany(
    { status: "running", lockedAt: { $lt: new Date(now.getTime() - staleMs) } },
    { $set: { status: "queued", lockedAt: null, runAfter: now } }
  );
  return res.modifiedCount || 0;
}

function isRetryable(err) {
  if (err instanceof runner.AnalysisError) return false; // bad input: retrying won't help
  const status = err.response?.status ?? err.statusCode ?? err.status;
  return !(status >= 400 && status < 500 && status !== 408 && status !== 429);
}

async function notifyIfBatchFinished(job) {
  if (!job.createdBy) return;
  const jobs = await Job.find({ batchId: job.batchId }).select("status");
  const summary = summarize(jobs);
  if (!summary.finished) return;
  const { succeeded, failed } = summary.counts;
  const link = `/claims?batch=${job.batchId}`;
  // Upsert keyed on the batch link so two workers finishing the last two
  // jobs at the same moment still produce one notification.
  await Notification.findOneAndUpdate(
    { userId: job.createdBy, link },
    {
      $setOnInsert: {
        userId: job.createdBy,
        link,
        type: failed ? "warning" : "success",
        message: `Batch analysis finished: ${succeeded} claim(s) analysed${failed ? `, ${failed} failed` : ""}.`,
      },
    },
    { upsert: true }
  );
}

async function processJob(job) {
  const finish = (fields) => Job.updateOne({ _id: job._id, status: "running" }, { $set: { ...fields, lockedAt: null } });
  try {
    const { claim } = await runWithOrganization(job.organization, () => runner.runAnalysis(job.claimId, job.options || {}));
    await finish({
      status: "succeeded",
      finishedAt: new Date(),
      result: { score: claim.appealabilityScore, classification: claim.appealabilityClassification, claimStatus: claim.status },
    });
  } catch (err) {
    const message = err.response?.data?.detail || err.message || "Analysis failed.";
    if (isRetryable(err) && job.attempts < job.maxAttempts) {
      const backoffMs = 5000 * 2 ** Math.max(0, job.attempts - 1);
      await finish({ status: "queued", error: String(message), runAfter: new Date(Date.now() + backoffMs) });
      return "retry";
    }
    await finish({ status: "failed", error: String(message), finishedAt: new Date() });
  }
  try {
    await runWithOrganization(job.organization, () => notifyIfBatchFinished(job));
  } catch (err) {
    console.error("[jobs] batch notification failed:", err.message);
  }
  return "done";
}

let timer = null;
let recoveryTimer = null;
let active = 0;
let ticking = false;

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const { concurrency } = settings();
    while (active < concurrency) {
      const job = await claimNextJob();
      if (!job) break;
      active += 1;
      processJob(job)
        .catch((err) => console.error(`[jobs] job ${job._id} crashed:`, err.message))
        .finally(() => { active -= 1; });
    }
  } catch (err) {
    console.error("[jobs] poll failed:", err.message);
  } finally {
    ticking = false;
  }
}

function startJobWorker() {
  const { enabled, pollMs, staleMs } = settings();
  if (!enabled || timer) return null;
  recoverStaleJobs().catch((err) => console.error("[jobs] stale recovery failed:", err.message));
  timer = setInterval(tick, pollMs);
  timer.unref();
  recoveryTimer = setInterval(() => recoverStaleJobs().catch(() => {}), staleMs);
  recoveryTimer.unref();
  return timer;
}

function stopJobWorker() {
  if (recoveryTimer) clearInterval(recoveryTimer);
  if (timer) clearInterval(timer);
  timer = null;
  recoveryTimer = null;
}

module.exports = {
  enqueueAnalyses, summarize, claimNextJob, recoverStaleJobs, processJob, isRetryable, tick,
  startJobWorker, stopJobWorker, MAX_BATCH,
};
