const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");

const ClinicalDocumentSchema = new mongoose.Schema(
  {
    claimId: { type: String, index: true },
    patientId: { type: String },
    title: { type: String, required: true },
    sourceFile: { type: String },
    isSynthetic: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ClinicalDocumentSchema.plugin(tenantScope);

module.exports = mongoose.model("ClinicalDocument", ClinicalDocumentSchema);
