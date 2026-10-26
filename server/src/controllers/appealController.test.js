import { describe, it, expect, vi, beforeEach } from "vitest";

const Appeal = require("../models/Appeal");
const AuditLog = require("../models/AuditLog");
const { approveAppeal } = require("./appealController");

describe("appealController - approveAppeal separation of duties", () => {
  const generatorId = "507f1f77bcf86cd799439011";

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(AuditLog, "create").mockResolvedValue({});
  });

  it("blocks the user who generated the draft from approving it", async () => {
    vi.spyOn(Appeal, "findById").mockResolvedValue({ _id: "a1", outcome: null, generatedBy: generatorId });
    const update = vi.spyOn(Appeal, "findByIdAndUpdate");
    const req = { params: { id: "a1" }, body: { action: "approve" }, user: { id: generatorId, name: "Alex" }, headers: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await approveAppeal(req, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("lets a different user approve it", async () => {
    vi.spyOn(Appeal, "findById").mockResolvedValue({ _id: "a1", outcome: null, generatedBy: generatorId });
    vi.spyOn(Appeal, "findByIdAndUpdate").mockResolvedValue({ _id: "a1", claimId: "CLM-1", status: "APPROVED" });
    const Claim = require("../models/Claim");
    vi.spyOn(Claim, "findOneAndUpdate").mockResolvedValue(null);
    const req = { params: { id: "a1" }, body: { action: "approve" }, user: { id: "507f1f77bcf86cd799439099", name: "Jordan" }, headers: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

    await approveAppeal(req, res, vi.fn());
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});
