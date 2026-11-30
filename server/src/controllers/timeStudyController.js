const TimeStudy = require("../models/TimeStudy");
const asyncHandler = require("../utils/asyncHandler");
const { summarizeTimeStudy } = require("../utils/timeStudy");
const { logAudit } = require("../middleware/auditLogger");

const listTimeStudy = asyncHandler(async (req, res) => {
  const rows = await TimeStudy.find({}).sort({ createdAt: -1 }).limit(500).lean();
  res.json({ success: true, data: { entries: rows, summary: summarizeTimeStudy(rows) } });
});

const createTimeStudy = asyncHandler(async (req, res) => {
  const { participant, mode, claimId, minutes, citationsChecked, notes } = req.body || {};
  const mins = Number(minutes);
  if (typeof participant !== "string" || !participant.trim()) {
    return res.status(422).json({ success: false, error: "Participant name or code is required." });
  }
  if (!["manual", "assisted"].includes(mode)) {
    return res.status(422).json({ success: false, error: "mode must be manual or assisted." });
  }
  if (!Number.isFinite(mins) || mins < 0.5 || mins > 600) {
    return res.status(422).json({ success: false, error: "Minutes must be between 0.5 and 600." });
  }
  const entry = await TimeStudy.create({
    participant: participant.trim().slice(0, 80),
    mode,
    claimId: typeof claimId === "string" ? claimId.trim().slice(0, 40) : "",
    minutes: mins,
    citationsChecked: Boolean(citationsChecked),
    notes: typeof notes === "string" ? notes.trim().slice(0, 500) : "",
    recordedBy: req.user?.id || null,
  });
  await logAudit({ req, action: "TIME_STUDY_RECORDED", resource: "TimeStudy", resourceId: entry._id.toString(), details: { mode, minutes: mins } });
  res.status(201).json({ success: true, data: entry });
});

const deleteTimeStudy = asyncHandler(async (req, res) => {
  const entry = await TimeStudy.findByIdAndDelete(req.params.id);
  if (!entry) return res.status(404).json({ success: false, error: "Entry not found." });
  await logAudit({ req, action: "TIME_STUDY_DELETED", resource: "TimeStudy", resourceId: req.params.id });
  res.json({ success: true, data: { id: req.params.id } });
});

module.exports = { listTimeStudy, createTimeStudy, deleteTimeStudy };
