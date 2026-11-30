const mongoose = require("mongoose");
const { tenantScope } = require("./plugins/tenantScope");

// Synthetic/demo patient identifiers only. Do not store real PHI.
const PatientSchema = new mongoose.Schema(
  {
    patientId: { type: String, required: true },
    name: { type: String, required: true },
    isSynthetic: { type: Boolean, default: true },
  },
  { timestamps: true }
);

PatientSchema.plugin(tenantScope);
PatientSchema.index({ organization: 1, patientId: 1 }, { unique: true });

module.exports = mongoose.model("Patient", PatientSchema);
