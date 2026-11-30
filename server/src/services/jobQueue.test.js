import { describe, it, expect, vi, beforeEach } from "vitest";

const Job = require("../models/Job");
const Notification = require("../models/Notification");
const runner = require("./analysisRunner");
const { currentOrganization } = require("../utils/tenantContext");
const queue = require("./jobQueue");

function job(overrides = {}) {
  return {
    _id: "j1", claimId: "CLM-1", batchId: "B-1", attempts: 1, maxAttempts: 3,
    organization: "64b000000000000000000001", createdBy: "u1", options: {}, ...overrides,
  };
}

describe("background analysis queue", () => {
  let updateOne;
  beforeEach(() => {
    vi.restoreAllMocks();
    updateOne = vi.spyOn(Job, "updateOne").mockResolvedValue({});
    vi.spyOn(Job, "find").mockReturnValue({ select: () => Promise.resolve([{ status: "succeeded" }]) });
    vi.spyOn(Notification, "findOneAndUpdate").mockResolvedValue({});
  });

  it("runs the analysis inside the job's hospital and records the score", async () => {
    let seenOrg = null;
    vi.spyOn(runner, "runAnalysis").mockImplementation(async () => {
      seenOrg = currentOrganization();
      return { claim: { appealabilityScore: 81, appealabilityClassification: "Strong", status: "READY_FOR_APPEAL" } };
    });
    await expect(queue.processJob(job())).resolves.toBe("done");
    expect(seenOrg).toBe("64b000000000000000000001");
    const [, update] = updateOne.mock.calls[0];
    expect(update.$set).toMatchObject({ status: "succeeded", result: { score: 81, classification: "Strong" } });
    expect(Notification.findOneAndUpdate).toHaveBeenCalledOnce();
  });

  it("retries a temporary AI-service failure later instead of failing", async () => {
    vi.spyOn(runner, "runAnalysis").mockRejectedValue(Object.assign(new Error("AI service unavailable"), { response: { status: 503 } }));
    await expect(queue.processJob(job({ attempts: 1 }))).resolves.toBe("retry");
    const [, update] = updateOne.mock.calls[0];
    expect(update.$set.status).toBe("queued");
    expect(update.$set.runAfter.getTime()).toBeGreaterThan(Date.now());
    expect(Notification.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("fails at once when the claim itself is the problem, and after the last attempt", async () => {
    vi.spyOn(runner, "runAnalysis").mockRejectedValueOnce(new runner.AnalysisError(422, "No clinical notes found."));
    await queue.processJob(job());
    expect(updateOne.mock.calls[0][1].$set).toMatchObject({ status: "failed", error: "No clinical notes found." });

    vi.spyOn(runner, "runAnalysis").mockRejectedValueOnce(new Error("timeout"));
    await queue.processJob(job({ attempts: 3 }));
    expect(updateOne.mock.calls[1][1].$set.status).toBe("failed");
  });

  it("only treats server-side and network errors as retryable", () => {
    expect(queue.isRetryable(new Error("ECONNREFUSED"))).toBe(true);
    expect(queue.isRetryable({ response: { status: 500 } })).toBe(true);
    expect(queue.isRetryable({ response: { status: 429 } })).toBe(true);
    expect(queue.isRetryable({ response: { status: 404 } })).toBe(false);
    expect(queue.isRetryable(new runner.AnalysisError(404, "Claim not found."))).toBe(false);
  });

  it("skips claims that are already queued or running", async () => {
    Job.find.mockReturnValue({ select: () => Promise.resolve([{ claimId: "CLM-2" }]) });
    const insert = vi.spyOn(Job, "insertMany").mockImplementation(async (docs) => docs);
    const r = await queue.enqueueAnalyses({ claimIds: ["CLM-1", "CLM-2", "CLM-1"], createdBy: "u1" });
    expect(r.queued).toBe(1);
    expect(r.skipped).toEqual(["CLM-2"]);
    expect(insert.mock.calls[0][0].map((d) => d.claimId)).toEqual(["CLM-1"]);
    expect(r.batchId).toMatch(/^B-/);
  });

  it("summarises a batch", () => {
    const s = queue.summarize([{ status: "succeeded" }, { status: "failed" }, { status: "running" }]);
    expect(s).toMatchObject({ total: 3, done: 2, finished: false });
    expect(queue.summarize([{ status: "succeeded" }]).finished).toBe(true);
  });
});
