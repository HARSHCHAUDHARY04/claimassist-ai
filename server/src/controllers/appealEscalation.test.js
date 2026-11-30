import { describe, it, expect, vi, beforeEach } from "vitest";

const Appeal = require("../models/Appeal");
const Claim = require("../models/Claim");
const Analysis = require("../models/Analysis");
const AuditLog = require("../models/AuditLog");
const ai = require("../services/aiServiceClient");
const { translateAppeal, ombudsmanComplaint } = require("./appealController");

const analysis = { denialInfo: { code: "MED-NEC" }, policySections: [], matchedRequirements: [], appealability: { score: 90 } };
const res = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });
const req = (body = {}) => ({ params: { id: "a1" }, body, user: { id: "u1", name: "Jordan" }, headers: {} });

function appealDoc(extra = {}) {
  return { _id: "a1", claimId: "CLM-1", status: "APPROVED", submittedAt: new Date("2026-09-01"), outcome: "LOST", save: vi.fn().mockResolvedValue(true), ...extra };
}

describe("appeal escalation documents", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuditLog, "create").mockResolvedValue({});
    vi.spyOn(Claim, "findOne").mockResolvedValue({ toObject: () => ({ claimId: "CLM-1", amount: 100000 }) });
    vi.spyOn(Analysis, "findOne").mockResolvedValue(analysis);
  });

  it("stores and returns the Hindi copy", async () => {
    const doc = appealDoc();
    vi.spyOn(Appeal, "findById").mockResolvedValue(doc);
    const call = vi.spyOn(ai, "translateAppeal").mockResolvedValue({ content: "दावा संख्या: CLM-1", label: "x" });
    const r = res();
    await translateAppeal(req({ language: "hi" }), r, vi.fn());
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ language: "hi", denialInfo: analysis.denialInfo }));
    expect(doc.hindiContent).toBe("दावा संख्या: CLM-1");
    expect(doc.save).toHaveBeenCalled();
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it("rejects unsupported languages", async () => {
    const r = res();
    await translateAppeal(req({ language: "fr" }), r, vi.fn());
    expect(r.status).toHaveBeenCalledWith(422);
  });

  it("requires a submitted, approved grievance before the Ombudsman complaint", async () => {
    vi.spyOn(Appeal, "findById").mockResolvedValue(appealDoc({ submittedAt: null }));
    const call = vi.spyOn(ai, "ombudsmanComplaint");
    const r = res();
    await ombudsmanComplaint(req(), r, vi.fn());
    expect(r.status).toHaveBeenCalledWith(422);
    expect(call).not.toHaveBeenCalled();
  });

  it("builds the Ombudsman complaint from the grievance history", async () => {
    const doc = appealDoc({ recoveredAmount: 0, outcomeRecordedAt: new Date("2026-10-01") });
    vi.spyOn(Appeal, "findById").mockResolvedValue(doc);
    const call = vi.spyOn(ai, "ombudsmanComplaint").mockResolvedValue({ content: "To, The Insurance Ombudsman", eligibility: { eligible: true } });
    const r = res();
    await ombudsmanComplaint(req(), r, vi.fn());
    expect(call.mock.calls[0][0].grievance).toEqual(expect.objectContaining({ outcome: "LOST", recoveredAmount: 0 }));
    expect(doc.ombudsmanContent).toContain("Insurance Ombudsman");
    expect(doc.ombudsmanEligibility).toEqual({ eligible: true });
  });
});
