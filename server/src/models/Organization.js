const crypto = require("crypto");
const mongoose = require("mongoose");

// A hospital (or billing office) using this install. Every claim, policy,
// appeal, analysis, notification and audit entry belongs to exactly one.
const OrganizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Staff join an existing hospital with this code; admins can rotate it.
    inviteCode: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

OrganizationSchema.statics.newInviteCode = function newInviteCode() {
  return crypto.randomBytes(5).toString("hex").toUpperCase();
};

OrganizationSchema.statics.slugify = function slugify(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "hospital";
};

const DEFAULT_SLUG = "default";

// The hospital that pre-existing data and plain sign-ups belong to.
OrganizationSchema.statics.getDefault = async function getDefault() {
  const name = process.env.DEFAULT_ORGANIZATION_NAME || "Default Hospital";
  return this.findOneAndUpdate(
    { slug: DEFAULT_SLUG },
    { $setOnInsert: { name, slug: DEFAULT_SLUG, inviteCode: this.newInviteCode() } },
    { upsert: true, new: true }
  );
};

OrganizationSchema.statics.DEFAULT_SLUG = DEFAULT_SLUG;

module.exports = mongoose.model("Organization", OrganizationSchema);
