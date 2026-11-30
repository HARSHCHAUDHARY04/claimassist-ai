const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");

// One unit of background work (see services/jobQueue.js). MongoDB is the
// queue: a worker takes the oldest queued job with an atomic
// findOneAndUpdate, so several server instances can share the same queue
// without taking the same job twice.
const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"];

const JobSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["analyze"], default: "analyze" },
    claimId: { type: String, required: true },
    batchId: { type: String, required: true, index: true },
    options: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: JOB_STATUSES, default: "queued" },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    runAfter: { type: Date, default: () => new Date() },
    lockedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    error: { type: String, default: null },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

JobSchema.index({ status: 1, runAfter: 1, createdAt: 1 });
JobSchema.statics.STATUSES = JOB_STATUSES;
JobSchema.plugin(tenantScope);

module.exports = mongoose.model("Job", JobSchema);
