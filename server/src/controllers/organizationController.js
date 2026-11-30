const Organization = require("../models/Organization");
const User = require("../models/User");
const asyncHandler = require("../utils/asyncHandler");
const { logAudit } = require("../middleware/auditLogger");

function present(org, { includeInvite, memberCount }) {
  return {
    id: org._id,
    name: org.name,
    slug: org.slug,
    memberCount,
    // Only admins see the code that lets someone join this hospital.
    inviteCode: includeInvite ? org.inviteCode : undefined,
  };
}

const getCurrentOrganization = asyncHandler(async (req, res) => {
  const org = await Organization.findById(req.user.organization);
  if (!org) return res.status(404).json({ success: false, error: "Hospital not found." });
  const memberCount = await User.countDocuments({});
  res.json({ success: true, data: present(org, { includeInvite: req.user.role === "admin", memberCount }) });
});

const updateCurrentOrganization = asyncHandler(async (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 120) {
    return res.status(422).json({ success: false, error: "Hospital name must be 1-120 characters." });
  }
  const org = await Organization.findByIdAndUpdate(req.user.organization, { name }, { new: true });
  if (!org) return res.status(404).json({ success: false, error: "Hospital not found." });
  await logAudit({ req, action: "ORGANIZATION_RENAMED", resource: "Organization", resourceId: org._id.toString(), details: { name } });
  const memberCount = await User.countDocuments({});
  res.json({ success: true, data: present(org, { includeInvite: true, memberCount }) });
});

const rotateInviteCode = asyncHandler(async (req, res) => {
  const org = await Organization.findByIdAndUpdate(
    req.user.organization, { inviteCode: Organization.newInviteCode() }, { new: true }
  );
  if (!org) return res.status(404).json({ success: false, error: "Hospital not found." });
  await logAudit({ req, action: "INVITE_CODE_ROTATED", resource: "Organization", resourceId: org._id.toString() });
  const memberCount = await User.countDocuments({});
  res.json({ success: true, data: present(org, { includeInvite: true, memberCount }) });
});

module.exports = { getCurrentOrganization, updateCurrentOrganization, rotateInviteCode };
