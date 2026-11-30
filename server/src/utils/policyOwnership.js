const mongoose = require("mongoose");
const Policy = require("../models/Policy");
const Organization = require("../models/Organization");

// Policy IDs are global (they key the AI service's vector index), so before
// (re)indexing a policy ID we make sure no other hospital already owns it.
async function policyOwnedElsewhere(policyId, organization) {
  if (!organization) return false;
  const org = new mongoose.Types.ObjectId(String(organization));
  return Boolean(await Policy.exists({ policyId: String(policyId), organization: { $ne: org } }));
}

// Demo policies are keyed by claim ID; outside the default hospital the
// hospital's ID is appended so every hospital gets its own copy.
async function demoPolicyId(claimId, organization) {
  const base = `POL-${claimId}`;
  if (!organization) return base;
  const def = await Organization.findOne({ slug: Organization.DEFAULT_SLUG }).select("_id").lean();
  return def && String(def._id) === String(organization) ? base : `${base}-${String(organization).slice(-6)}`;
}

module.exports = { policyOwnedElsewhere, demoPolicyId };
