const axios = require("axios");
const Claim = require("../models/Claim");
const Analysis = require("../models/Analysis");
const Appeal = require("../models/Appeal");
const asyncHandler = require("../utils/asyncHandler");
const ai = require("../services/aiServiceClient");
const { logAudit } = require("../middleware/auditLogger");

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";

const generateAppeal = asyncHandler(async (req, res) => {
  const claim = await Claim.findOne({ claimId: req.params.id, deletedAt: null });
  if (!claim) return res.status(404).json({ success: false, error: "Claim not found." });

  const analysis = await Analysis.findOne({ claimId: claim.claimId });
  if (!analysis) {
    return res.status(422).json({ success: false, error: "Run Analyze Claim before generating an appeal." });
  }

  const draft = await ai.generateAppeal({
    claim: claim.toObject(),
    denialInfo: analysis.denialInfo,
    policySections: analysis.policySections,
    matchedRequirements: analysis.matchedRequirements,
    appealability: analysis.appealability,
  });

  let appeal = await Appeal.findOne({ claimId: claim.claimId });
  if (appeal) {
    appeal.replaceContent(draft.content, "generated", req.user?.id);
  } else {
    appeal = new Appeal({
      claimId: claim.claimId,
      content: draft.content,
      contentSource: "generated",
      contentUpdatedBy: req.user?.id || null,
    });
  }
  appeal.set({
    label: draft.label,
    citations: draft.citations,
    missingEvidence: draft.missingEvidence,
    complianceScore: analysis.appealability.score,
    status: "DRAFT",
    generatedAt: new Date(),
    generatedBy: req.user?.id || null,
    // A regenerated draft starts a fresh review/submission cycle.
    submittedAt: null,
    outcome: null,
    recoveredAmount: null,
    outcomeNotes: "",
    outcomeRecordedAt: null,
  });
  await appeal.save();

  claim.status = "APPEAL_GENERATED";
  await claim.save();

  await logAudit({ req, action: "APPEAL_GENERATED", resource: "Appeal", resourceId: appeal._id.toString(), details: { claimId: claim.claimId } });
  res.status(201).json({ success: true, data: appeal });
});

const listAppeals = asyncHandler(async (req, res) => {
  const { status, claimId, page = 1, limit = 20 } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (claimId) filter.claimId = claimId;

  const pageNum = Math.max(1, parseInt(page, 10));
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10)));
  const skip = (pageNum - 1) * limitNum;

  const [appeals, total] = await Promise.all([
    Appeal.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    Appeal.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: appeals,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum),
    },
  });
});

const getAppeal = asyncHandler(async (req, res) => {
  const appeal = await Appeal.findById(req.params.id)
    .populate("versions.editedBy", "name")
    .populate("contentUpdatedBy", "name");
  if (!appeal) return res.status(404).json({ success: false, error: "Appeal not found." });
  res.json({ success: true, data: appeal });
});

const updateAppeal = asyncHandler(async (req, res) => {
  const { content } = req.body;
  if (content && content.length > 50000) {
    return res.status(422).json({ success: false, error: "Appeal content exceeds maximum limit of 50,000 characters." });
  }

  const appeal = await Appeal.findById(req.params.id);
  if (!appeal) return res.status(404).json({ success: false, error: "Appeal not found." });

  if (content && content !== appeal.content) {
    appeal.replaceContent(content, "edited", req.user?.id);
    await appeal.save();
  }

  await logAudit({ req, action: "APPEAL_UPDATED", resource: "Appeal", resourceId: appeal._id.toString() });
  res.json({ success: true, data: appeal });
});

const Notification = require("../models/Notification");

// Makes an earlier version the current letter. The current letter is kept in
// history, so a restore can itself be undone.
const restoreVersion = asyncHandler(async (req, res) => {
  const appeal = await Appeal.findById(req.params.id);
  if (!appeal) return res.status(404).json({ success: false, error: "Appeal not found." });

  const index = Number(req.params.versionIndex);
  const version = Number.isInteger(index) ? appeal.versions[index] : null;
  if (!version) return res.status(404).json({ success: false, error: "Version not found." });
  if (version.content === appeal.content) {
    return res.status(422).json({ success: false, error: "That version is identical to the current letter." });
  }

  appeal.replaceContent(version.content, "restored", req.user?.id);
  await appeal.save();
  await logAudit({
    req, action: "APPEAL_VERSION_RESTORED", resource: "Appeal", resourceId: appeal._id.toString(),
    details: { versionIndex: index },
  });
  res.json({ success: true, data: appeal });
});

const OUTCOME_CLAIM_STATUS = {
  PENDING: "APPEAL_SUBMITTED",
  WON: "RECOVERED",
  PARTIAL: "RECOVERED",
  LOST: "DENIAL_UPHELD",
};

// Records what happened after the approved appeal went to the insurer:
// PENDING (submitted, awaiting decision), WON, PARTIAL, or LOST.
const recordOutcome = asyncHandler(async (req, res) => {
  const { outcome, notes } = req.body;
  if (!OUTCOME_CLAIM_STATUS[outcome]) {
    return res.status(422).json({ success: false, error: "outcome must be PENDING, WON, PARTIAL, or LOST." });
  }

  const appeal = await Appeal.findById(req.params.id);
  if (!appeal) return res.status(404).json({ success: false, error: "Appeal not found." });
  if (appeal.status !== "APPROVED") {
    return res.status(422).json({ success: false, error: "Only an approved appeal can be submitted to the insurer." });
  }
  const claim = await Claim.findOne({ claimId: appeal.claimId });
  if (!claim) return res.status(422).json({ success: false, error: "Claim for this appeal no longer exists." });

  const billed = claim.amount || 0;
  let recoveredAmount = null;
  if (outcome === "WON") {
    recoveredAmount = req.body.recoveredAmount != null ? Number(req.body.recoveredAmount) : billed;
  } else if (outcome === "PARTIAL") {
    recoveredAmount = Number(req.body.recoveredAmount);
  } else if (outcome === "LOST") {
    recoveredAmount = 0;
  }
  if (recoveredAmount !== null && (!Number.isFinite(recoveredAmount) || recoveredAmount < 0 || recoveredAmount > billed)) {
    return res.status(422).json({ success: false, error: `Recovered amount must be between ₹0 and the billed ₹${billed.toLocaleString("en-IN")}.` });
  }
  if (outcome === "PARTIAL" && (recoveredAmount === 0 || recoveredAmount === billed)) {
    return res.status(422).json({ success: false, error: "A partial recovery must be more than ₹0 and less than the billed amount." });
  }

  appeal.outcome = outcome;
  appeal.recoveredAmount = recoveredAmount;
  appeal.outcomeNotes = typeof notes === "string" ? notes.slice(0, 2000) : appeal.outcomeNotes;
  appeal.submittedAt = appeal.submittedAt || new Date();
  appeal.outcomeRecordedAt = outcome === "PENDING" ? null : new Date();
  await appeal.save();

  claim.status = OUTCOME_CLAIM_STATUS[outcome];
  await claim.save();

  if (claim.uploadedBy && outcome !== "PENDING") {
    const message = outcome === "LOST"
      ? `Insurer upheld the rejection of claim ${claim.claimId}.`
      : `Claim ${claim.claimId}: insurer ${outcome === "WON" ? "settled" : "partially settled"} the claim — ₹${recoveredAmount.toLocaleString("en-IN")} recovered.`;
    await Notification.create({
      userId: claim.uploadedBy,
      message,
      type: outcome === "LOST" ? "warning" : "success",
      link: `/claims/${claim.claimId}`,
    }).catch((e) => console.error("Failed to create notification:", e.message));
  }

  await logAudit({
    req, action: `APPEAL_OUTCOME_${outcome}`, resource: "Appeal", resourceId: appeal._id.toString(),
    details: { claimId: claim.claimId, recoveredAmount },
  });
  res.json({ success: true, data: appeal });
});

const approveAppeal = asyncHandler(async (req, res) => {
  const { action } = req.body; // "approve" | "reject"
  const status = action === "reject" ? "REJECTED" : "APPROVED";

  const existing = await Appeal.findById(req.params.id);
  if (!existing) return res.status(404).json({ success: false, error: "Appeal not found." });
  if (existing.outcome) {
    return res.status(422).json({ success: false, error: "This appeal was already submitted to the insurer. Regenerate it to start a new review." });
  }
  // Separation of duties: whoever generated the draft can't sign it off.
  if (status === "APPROVED" && existing.generatedBy && String(existing.generatedBy) === String(req.user?.id)) {
    await logAudit({ req, action: "APPEAL_SELF_APPROVAL_BLOCKED", resource: "Appeal", resourceId: existing._id.toString() });
    return res.status(403).json({
      success: false,
      error: "You generated this appeal, so another user must approve it (separation of duties).",
    });
  }

  const appeal = await Appeal.findByIdAndUpdate(
    req.params.id,
    { status, reviewedAt: new Date(), reviewerId: req.user?.id },
    { new: true }
  );

  const claim = await Claim.findOneAndUpdate({ claimId: appeal.claimId }, { status });
  if (claim && claim.uploadedBy) {
    try {
      await Notification.create({
        userId: claim.uploadedBy,
        message: `Appeal for claim ${claim.claimId} was ${status.toLowerCase()} by reviewer.`,
        type: status === "APPROVED" ? "success" : "warning",
        link: `/claims/${claim.claimId}`,
      });
    } catch (e) {
      console.error("Failed to create notification:", e.message);
    }
  }

  await logAudit({ req, action: `APPEAL_${status}`, resource: "Appeal", resourceId: appeal._id.toString() });
  res.json({ success: true, data: appeal });
});

const downloadPacket = asyncHandler(async (req, res) => {
  const appeal = await Appeal.findById(req.params.id);
  if (!appeal) return res.status(404).json({ success: false, error: "Appeal not found." });

  const claim = await Claim.findOne({ claimId: appeal.claimId });
  const analysis = await Analysis.findOne({ claimId: appeal.claimId });
  if (!claim || !analysis) {
    return res.status(422).json({ success: false, error: "Missing claim or analysis data for this appeal." });
  }

  const packet = await ai.generatePacket({
    claim: claim.toObject(),
    denialInfo: analysis.denialInfo,
    matchedRequirements: analysis.matchedRequirements,
    evidence: analysis.clinicalEvidence,
    appeal: { content: appeal.content, label: appeal.label, citations: appeal.citations },
    appealability: analysis.appealability,
    reviewerStatus: appeal.status === "DRAFT" ? "Pending Review" : appeal.status,
    outputFileName: `${claim.claimId}-appeal-packet.pdf`,
  });

  appeal.pdfFileName = packet.fileName;
  await appeal.save();

  await logAudit({ req, action: "APPEAL_PACKET_DOWNLOADED", resource: "Appeal", resourceId: appeal._id.toString() });

  const fileResponse = await axios.get(`${AI_SERVICE_URL}/ai/packet/${packet.fileName}`, {
    responseType: "stream",
    headers: ai.internalHeaders(),
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${packet.fileName}"`);
  fileResponse.data.pipe(res);
});

// Loads the appeal with the claim and analysis its follow-on documents are built from.
async function loadAppealContext(appealId) {
  const appeal = await Appeal.findById(appealId);
  if (!appeal) return { error: [404, "Appeal not found."] };
  const [claim, analysis] = await Promise.all([
    Claim.findOne({ claimId: appeal.claimId }),
    Analysis.findOne({ claimId: appeal.claimId }),
  ]);
  if (!claim || !analysis) return { error: [422, "Missing claim or analysis data for this appeal."] };
  const grounded = {
    claim: claim.toObject(),
    denialInfo: analysis.denialInfo,
    policySections: analysis.policySections,
    matchedRequirements: analysis.matchedRequirements,
    appealability: analysis.appealability,
  };
  return { appeal, claim, grounded };
}

// Hindi copy of the grievance letter, built from the same verified evidence.
const translateAppeal = asyncHandler(async (req, res) => {
  const language = req.body?.language || "hi";
  if (language !== "hi") return res.status(422).json({ success: false, error: "Only Hindi is supported at present." });
  const ctx = await loadAppealContext(req.params.id);
  if (ctx.error) return res.status(ctx.error[0]).json({ success: false, error: ctx.error[1] });

  const result = await ai.translateAppeal({ ...ctx.grounded, language });
  ctx.appeal.hindiContent = result.content;
  ctx.appeal.hindiGeneratedAt = new Date();
  await ctx.appeal.save();
  await logAudit({ req, action: "APPEAL_TRANSLATED", resource: "Appeal", resourceId: ctx.appeal._id.toString(), details: { language } });
  res.json({ success: true, data: { content: result.content, label: result.label, generatedAt: ctx.appeal.hindiGeneratedAt } });
});

// Complaint to the Insurance Ombudsman once the grievance has been submitted and
// the insurer rejected it, paid only part, or did not reply within a month.
const ombudsmanComplaint = asyncHandler(async (req, res) => {
  const ctx = await loadAppealContext(req.params.id);
  if (ctx.error) return res.status(ctx.error[0]).json({ success: false, error: ctx.error[1] });
  const { appeal } = ctx;
  if (appeal.status !== "APPROVED" || !appeal.submittedAt) {
    return res.status(422).json({ success: false, error: "Submit the approved grievance to the insurer first; the Ombudsman is the next step." });
  }

  const result = await ai.ombudsmanComplaint({
    ...ctx.grounded,
    grievance: {
      submittedAt: appeal.submittedAt,
      outcome: appeal.outcome,
      recoveredAmount: appeal.recoveredAmount,
      outcomeRecordedAt: appeal.outcomeRecordedAt,
      outcomeNotes: appeal.outcomeNotes,
    },
  });
  appeal.ombudsmanContent = result.content;
  appeal.ombudsmanEligibility = result.eligibility;
  appeal.ombudsmanGeneratedAt = new Date();
  await appeal.save();
  await logAudit({ req, action: "OMBUDSMAN_COMPLAINT_GENERATED", resource: "Appeal", resourceId: appeal._id.toString(), details: { eligible: result.eligibility?.eligible } });
  res.json({ success: true, data: { content: result.content, eligibility: result.eligibility, generatedAt: appeal.ombudsmanGeneratedAt } });
});

module.exports = {
  translateAppeal, ombudsmanComplaint,
  generateAppeal, listAppeals, getAppeal, updateAppeal, approveAppeal, downloadPacket, restoreVersion, recordOutcome,
};
