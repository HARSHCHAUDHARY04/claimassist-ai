const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");
const { computeAppealDeadline, DEFAULT_APPEAL_WINDOW_DAYS } = require("../utils/deadline");
const { computePriority } = require("../utils/priority");

const STATUSES = [
  "UPLOADED",
  "PARSING",
  "ANALYZED",
  "NEEDS_EVIDENCE",
  "READY_FOR_APPEAL",
  "APPEAL_GENERATED",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "APPEAL_SUBMITTED",
  "RECOVERED",
  "DENIAL_UPHELD",
];

const ClaimSchema = new mongoose.Schema(
  {
    claimId: { type: String, required: true },
    patientId: { type: String },
    patientName: { type: String },
    payer: { type: String, required: true },
    procedure: { type: String, required: true },
    procedureCode: { type: String },
    diagnosisCode: { type: String },
    denialCode: { type: String },
    denialReason: { type: String },
    eobExplanation: { type: String },
    amount: { type: Number, default: 0 },
    dateOfService: { type: String },
    denialDate: { type: String },
    provider: { type: String },
    status: { type: String, enum: STATUSES, default: "UPLOADED" },
    appealabilityScore: { type: Number, default: null },
    appealabilityClassification: { type: String, default: null },
    // Appeal filing deadline (see utils/deadline.js). Derived on save.
    appealWindowDays: { type: Number, default: DEFAULT_APPEAL_WINDOW_DAYS, min: 1, max: 730 },
    appealDeadline: { type: Date, default: null, index: true },
    deadlineAlertLevel: { type: String, enum: [null, "urgent", "overdue"], default: null },
    // Work-queue triage (see utils/priority.js). Derived on save.
    denialAppealPrior: { type: Number, default: null },
    priorityScore: { type: Number, default: 0, index: true },
    priorityBasis: { type: String, enum: ["denial_code", "appealability"], default: "denial_code" },
    sourceFile: { type: String },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

ClaimSchema.pre("save", function deriveDeadlineAndPriority() {
  if (this.isNew || !this.appealDeadline || this.isModified("denialDate")
      || this.isModified("dateOfService") || this.isModified("appealWindowDays")) {
    const next = computeAppealDeadline(this);
    if (String(next) !== String(this.appealDeadline)) this.deadlineAlertLevel = null;
    this.appealDeadline = next;
  }
  Object.assign(this, computePriority(this));
});

ClaimSchema.statics.STATUSES = STATUSES;

ClaimSchema.plugin(tenantScope);
// Claim IDs come from each hospital's own billing system, so they are unique per hospital.
ClaimSchema.index({ organization: 1, claimId: 1 }, { unique: true });

module.exports = mongoose.model("Claim", ClaimSchema);
