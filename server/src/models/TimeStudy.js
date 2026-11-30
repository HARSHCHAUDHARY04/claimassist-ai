const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");

// One timed attempt at preparing an appeal, for the "time saved" study:
// a participant prepares an appeal either by hand ("manual") or with
// ClaimAssist ("assisted") and the minutes taken are recorded.
const TimeStudySchema = new mongoose.Schema(
  {
    participant: { type: String, required: true, trim: true, maxlength: 80 },
    mode: { type: String, enum: ["manual", "assisted"], required: true },
    claimId: { type: String, trim: true, maxlength: 40, default: "" },
    minutes: { type: Number, required: true, min: 0.5, max: 600 },
    citationsChecked: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

TimeStudySchema.plugin(tenantScope);

module.exports = mongoose.model("TimeStudy", TimeStudySchema);
