const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");

const CONTENT_SOURCES = ["generated", "edited", "restored"];

// A previous letter. `source`/`editedAt`/`editedBy` describe how and when
// that content was produced (not when it was replaced).
const AppealVersionSchema = new mongoose.Schema(
  {
    content: { type: String, required: true },
    source: { type: String, enum: CONTENT_SOURCES, default: "edited" },
    editedAt: { type: Date, default: Date.now },
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { _id: false }
);

const AppealSchema = new mongoose.Schema(
  {
    claimId: { type: String, required: true, index: true },
    content: { type: String, required: true, maxlength: 50000 },
    label: { type: String, default: "AI-GENERATED DRAFT — REQUIRES HUMAN REVIEW" },
    citations: { type: mongoose.Schema.Types.Mixed },
    missingEvidence: { type: [String], default: [] },
    complianceScore: { type: Number, default: null },
    status: {
      type: String,
      enum: ["DRAFT", "UNDER_REVIEW", "APPROVED", "REJECTED"],
      default: "DRAFT",
    },
    versions: [AppealVersionSchema],
    // Provenance of the current `content`, copied into `versions` when it's replaced.
    contentSource: { type: String, enum: CONTENT_SOURCES, default: "generated" },
    contentUpdatedAt: { type: Date, default: Date.now },
    contentUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    // Payer outcome, recorded after the approved appeal is sent.
    // PENDING = submitted, awaiting the insurer's decision.
    submittedAt: { type: Date, default: null },
    outcome: { type: String, enum: [null, "PENDING", "WON", "PARTIAL", "LOST"], default: null },
    recoveredAmount: { type: Number, default: null, min: 0 },
    outcomeNotes: { type: String, default: "", maxlength: 2000 },
    outcomeRecordedAt: { type: Date, default: null },
    generatedAt: { type: Date, default: Date.now },
    // Who generated the current draft. They may not approve it themselves.
    generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    pdfFileName: { type: String, default: null },
    // Hindi copy of the current letter (regenerated on request).
    hindiContent: { type: String, default: null, maxlength: 60000 },
    hindiGeneratedAt: { type: Date, default: null },
    // Insurance Ombudsman complaint, for when the insurer rejects the grievance
    // or does not reply within one month (Insurance Ombudsman Rules, 2017).
    ombudsmanContent: { type: String, default: null, maxlength: 60000 },
    ombudsmanEligibility: { type: mongoose.Schema.Types.Mixed, default: null },
    ombudsmanGeneratedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Snapshot the current letter into history before replacing it.
AppealSchema.methods.replaceContent = function replaceContent(content, source, userId) {
  if (this.content) {
    this.versions.push({
      content: this.content,
      source: this.contentSource || "generated",
      editedAt: this.contentUpdatedAt || this.generatedAt || this.updatedAt,
      editedBy: this.contentUpdatedBy || null,
    });
  }
  this.content = content;
  this.contentSource = source;
  this.contentUpdatedAt = new Date();
  this.contentUpdatedBy = userId || null;
};

AppealSchema.plugin(tenantScope);

module.exports = mongoose.model("Appeal", AppealSchema);
