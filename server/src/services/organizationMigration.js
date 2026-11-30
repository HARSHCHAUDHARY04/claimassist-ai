const Organization = require("../models/Organization");

// Brings a database from before multi-hospital support up to date. Safe to
// run on every start: once nothing is missing a hospital it does no writes.
//   1. Every record without a hospital is given the default hospital.
//   2. The old one-per-install unique indexes (claimId, patientId) are
//      replaced by one-per-hospital ones, so two hospitals can reuse an ID.
const TENANT_MODELS = [
  "Analysis", "Appeal", "AuditLog", "Claim", "ClinicalDocument", "Evidence",
  "Job", "Notification", "Patient", "Policy", "TimeStudy", "User",
];

const LEGACY_UNIQUE_INDEXES = {
  Claim: { claimId: 1 },
  Analysis: { claimId: 1 },
  Patient: { patientId: 1 },
};

function sameKey(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function dropLegacyIndexes(model, key, log) {
  let indexes;
  try {
    indexes = await model.collection.indexes();
  } catch (err) {
    if (err.codeName === "NamespaceNotFound" || err.code === 26) return 0; // collection not created yet
    throw err;
  }
  let dropped = 0;
  for (const idx of indexes) {
    if (idx.unique && sameKey(idx.key, key)) {
      await model.collection.dropIndex(idx.name);
      log(`[migrate] dropped legacy unique index ${model.collection.collectionName}.${idx.name}`);
      dropped += 1;
    }
  }
  return dropped;
}

async function migrateOrganizations({ mongoose = require("mongoose"), log = console.log } = {}) {
  const org = await Organization.getDefault();
  const summary = { organization: String(org._id), assigned: {}, droppedIndexes: 0 };

  for (const name of TENANT_MODELS) {
    const model = mongoose.models[name] || require(`../models/${name}`);
    const res = await model.updateMany(
      { $or: [{ organization: null }, { organization: { $exists: false } }] },
      { $set: { organization: org._id } }
    );
    const n = res.modifiedCount || 0;
    if (n) {
      summary.assigned[name] = n;
      log(`[migrate] ${name}: ${n} record(s) moved into "${org.name}"`);
    }
  }

  for (const [name, key] of Object.entries(LEGACY_UNIQUE_INDEXES)) {
    const model = mongoose.models[name] || require(`../models/${name}`);
    summary.droppedIndexes += await dropLegacyIndexes(model, key, log);
    await model.createIndexes();
  }
  return summary;
}

module.exports = { migrateOrganizations, TENANT_MODELS, LEGACY_UNIQUE_INDEXES };
