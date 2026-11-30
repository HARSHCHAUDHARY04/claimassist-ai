const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");

// Stores the full result of running "Analyze Claim": denial info, retrieved
// policy sections, extracted requirements, matched evidence, and the
// explainable appealability score - everything the Claim Detail page's
// "AI Analysis" tab and the appeal generator need.
const AnalysisSchema = new mongoose.Schema(
  {
    claimId: { type: String, required: true, index: true },
    denialInfo: { type: mongoose.Schema.Types.Mixed },
    clinicalEvidence: { type: mongoose.Schema.Types.Mixed },
    policySections: { type: [mongoose.Schema.Types.Mixed], default: [] },
    requirements: { type: [mongoose.Schema.Types.Mixed], default: [] },
    matchedRequirements: { type: [mongoose.Schema.Types.Mixed], default: [] },
    appealability: { type: mongoose.Schema.Types.Mixed },
    policyId: { type: String, default: null },
    // "What to collect next" checklist with projected score gains (AI service /gap-advice).
    gapAdvice: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

AnalysisSchema.plugin(tenantScope);
AnalysisSchema.index({ organization: 1, claimId: 1 }, { unique: true });

module.exports = mongoose.model("Analysis", AnalysisSchema);
