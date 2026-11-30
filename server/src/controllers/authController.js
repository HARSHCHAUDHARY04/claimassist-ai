const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/User");
const Organization = require("../models/Organization");
const asyncHandler = require("../utils/asyncHandler");
const { logAudit } = require("../middleware/auditLogger");
const { sendMail } = require("../services/mailer");
const { runWithOrganization } = require("../utils/tenantContext");

const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_CALLBACK_URL
);

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_TIME_MS = 15 * 60 * 1000; // 15 minutes

function signToken(user) {
  return jwt.sign(
    { id: user._id, name: user.name, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "12h" }
  );
}

// Which hospital a new account joins:
//   - inviteCode: join that hospital as a reviewer (an admin there promotes);
//   - organizationName: create a new hospital and become its first admin
//     (only when ALLOW_ORGANIZATION_SIGNUP is not "false");
//   - neither: join the default hospital as a reviewer (single-hospital installs).
async function resolveSignupOrganization({ inviteCode, organizationName }) {
  if (inviteCode) {
    const org = await Organization.findOne({ inviteCode: String(inviteCode).trim().toUpperCase() });
    if (!org) return { error: [422, "That invite code is not valid. Ask your hospital's admin for a new one."] };
    return { org, role: "reviewer" };
  }
  const wanted = typeof organizationName === "string" ? organizationName.trim() : "";
  if (wanted) {
    if (process.env.ALLOW_ORGANIZATION_SIGNUP === "false") {
      return { error: [403, "New hospitals cannot be created on this install. Ask for an invite code."] };
    }
    if (wanted.length > 120) return { error: [422, "Hospital name must be at most 120 characters."] };
    const base = Organization.slugify(wanted);
    let slug = base;
    for (let i = 2; await Organization.exists({ slug }); i += 1) slug = `${base}-${i}`;
    const org = await Organization.create({ name: wanted, slug, inviteCode: Organization.newInviteCode() });
    return { org, role: "admin", created: true };
  }
  return { org: await Organization.getDefault(), role: "reviewer" };
}

function publicUser(user, org) {
  return {
    id: user._id, name: user.name, email: user.email, role: user.role, avatar: user.avatar,
    organization: org ? { id: org._id, name: org.name } : undefined,
  };
}

const register = asyncHandler(async (req, res) => {
  const { name, email, password, inviteCode, organizationName } = req.body;
  if (!name || !email || !password) {
    return res.status(422).json({ success: false, error: "Name, email, and password are required." });
  }
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    return res.status(409).json({ success: false, error: "An account with this email already exists." });
  }
  if (password.length < 8) {
    return res.status(422).json({ success: false, error: "Password must be at least 8 characters long." });
  }
  const placement = await resolveSignupOrganization({ inviteCode, organizationName });
  if (placement.error) {
    return res.status(placement.error[0]).json({ success: false, error: placement.error[1] });
  }
  const { org, role } = placement;
  const passwordHash = await bcrypt.hash(password, 10);
  // Joining an existing hospital never grants admin: new accounts start as
  // reviewers and an admin there promotes them from User Management. Only the
  // person who creates a new hospital becomes its admin.
  const user = await User.create({
    name,
    email: email.toLowerCase(),
    passwordHash,
    role,
    organization: org._id,
  });
  const token = signToken(user);
  const auditReq = { ...req, user: { id: user._id, name: user.name } };
  await runWithOrganization(org._id, async () => {
    if (placement.created) {
      await logAudit({ req: auditReq, action: "ORGANIZATION_CREATED", resource: "Organization", resourceId: org._id.toString(), details: { name: org.name } });
    }
    await logAudit({ req: auditReq, action: "USER_REGISTER", resource: "User", resourceId: user._id.toString() });
  });
  res.status(201).json({ success: true, data: { token, user: publicUser(user, org) } });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(422).json({ success: false, error: "Email and password are required." });
  }
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return res.status(401).json({ success: false, error: "Invalid email or password." });
  }

  // Account lockout check
  if (user.isLocked()) {
    const minutesLeft = Math.ceil((user.lockUntil - Date.now()) / (60 * 1000));
    await logAudit({ req, action: "LOGIN_BLOCKED_LOCKED", resource: "User", resourceId: user._id.toString(), organization: user.organization });
    return res.status(423).json({
      success: false,
      error: `Account is temporarily locked due to multiple failed login attempts. Try again in ${minutesLeft} minute(s).`,
    });
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    user.loginAttempts = (user.loginAttempts || 0) + 1;
    if (user.loginAttempts >= MAX_LOGIN_ATTEMPTS) {
      user.lockUntil = new Date(Date.now() + LOCK_TIME_MS);
      await user.save();
      await logAudit({ req, action: "ACCOUNT_LOCKED", resource: "User", resourceId: user._id.toString(), organization: user.organization });
      return res.status(423).json({
        success: false,
        error: "Account locked due to 5 consecutive failed login attempts. Please wait 15 minutes.",
      });
    }
    await user.save();
    await logAudit({ req, action: "LOGIN_FAILED", resource: "User", resourceId: user._id.toString(), organization: user.organization });
    return res.status(401).json({ success: false, error: "Invalid email or password." });
  }

  // Reset login attempts on success
  user.loginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  const token = signToken(user);
  await logAudit({ req: { ...req, user: { id: user._id, name: user.name } }, action: "USER_LOGIN", resource: "User", resourceId: user._id.toString(), organization: user.organization });

  const org = user.organization ? await Organization.findById(user.organization).select("name") : null;
  res.json({ success: true, data: { token, user: publicUser(user, org) } });
});

const me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select("-passwordHash").lean();
  if (!user) {
    return res.status(404).json({ success: false, error: "User not found." });
  }
  const org = user.organization ? await Organization.findById(user.organization).select("name").lean() : null;
  res.json({ success: true, data: { ...user, organization: org ? { id: org._id, name: org.name } : null } });
});

const updateProfile = asyncHandler(async (req, res) => {
  const { name, avatar } = req.body;
  const user = await User.findById(req.user.id);
  if (!user) {
    return res.status(404).json({ success: false, error: "User not found." });
  }
  if (name) user.name = name;
  if (avatar !== undefined) user.avatar = avatar;
  await user.save();

  await logAudit({ req, action: "PROFILE_UPDATED", resource: "User", resourceId: user._id.toString() });
  res.json({
    success: true,
    data: { id: user._id, name: user.name, email: user.email, role: user.role, avatar: user.avatar },
  });
});

const googleStart = (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(503).json({ success: false, error: "Google OAuth is not configured." });
  }
  const url = googleClient.generateAuthUrl({
    access_type: "offline",
    scope: ["openid", "email", "profile"],
    prompt: "select_account",
  });
  return res.redirect(url);
};

const googleCallback = asyncHandler(async (req, res) => {
  const { code } = req.query;
  const frontendUrl = process.env.CLIENT_ORIGIN || "http://127.0.0.1:5173";
  if (!code) return res.redirect(`${frontendUrl}/login?oauth_error=missing_code`);

  const { tokens } = await googleClient.getToken(code);
  const ticket = await googleClient.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();
  if (!payload?.email || !payload.email_verified) {
    return res.redirect(`${frontendUrl}/login?oauth_error=unverified_email`);
  }

  const email = payload.email.toLowerCase();
  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({
      name: payload.name || email.split("@")[0],
      email,
      googleId: payload.sub,
      passwordHash: crypto.randomBytes(32).toString("hex"),
      role: "reviewer",
      organization: (await Organization.getDefault())._id,
    });
  } else if (!user.googleId) {
    user.googleId = payload.sub;
    await user.save();
  }

  const token = signToken(user);
  return res.redirect(`${frontendUrl}/login#oauth_token=${encodeURIComponent(token)}`);
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(422).json({ success: false, error: "Current password and new password are required." });
  }
  if (newPassword.length < 8) {
    return res.status(422).json({ success: false, error: "New password must be at least 8 characters long." });
  }

  const user = await User.findById(req.user.id);
  if (!user) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ success: false, error: "Invalid current password." });
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();

  await logAudit({ req, action: "PASSWORD_CHANGED", resource: "User", resourceId: user._id.toString() });

  res.json({ success: true, message: "Password updated successfully." });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(422).json({ success: false, error: "Email is required." });
  }
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    // Don't reveal whether the email exists
    return res.json({ success: true, message: "If that email is registered, a password reset link has been sent to it." });
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  user.resetPasswordToken = crypto.createHash("sha256").update(resetToken).digest("hex");
  user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
  await user.save();

  const frontendUrl = process.env.CLIENT_ORIGIN || "http://127.0.0.1:5173";
  const resetLink = `${frontendUrl}/login?reset_token=${resetToken}`;
  let emailed = false;
  try {
    emailed = await sendMail({
      to: user.email,
      subject: "Reset your ClaimAssist AI password",
      text:
        `Hi ${user.name},\n\nUse this link to reset your password (valid for 1 hour):\n${resetLink}\n\n` +
        `Or paste this code on the reset screen: ${resetToken}\n\nIf you didn't ask for this, ignore this email.`,
    });
  } catch (err) {
    console.error("[auth] Password reset email failed:", err.message);
  }

  // No mail provider configured (local development): print the link instead.
  if (!emailed) {
    console.log(`\n==== PASSWORD RESET LINK ====`);
    console.log(`Email: ${user.email}`);
    console.log(`Link: ${resetLink}`);
    console.log(`Expires: ${user.resetPasswordExpires.toISOString()}`);
    console.log(`=============================\n`);
  }

  await logAudit({ req: { ...req, user: { id: user._id, name: user.name } }, action: "PASSWORD_RESET_REQUESTED", resource: "User", resourceId: user._id.toString() });
  res.json({ success: true, message: "If that email is registered, a password reset link has been sent to it." });
});

const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  if (!token || !newPassword) {
    return res.status(422).json({ success: false, error: "Token and new password are required." });
  }
  if (newPassword.length < 8) {
    return res.status(422).json({ success: false, error: "New password must be at least 8 characters long." });
  }

  const hashedToken = crypto.createHash("sha256").update(token).digest("hex");
  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: Date.now() },
  });

  if (!user) {
    return res.status(400).json({ success: false, error: "Invalid or expired reset token." });
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.resetPasswordToken = null;
  user.resetPasswordExpires = null;
  user.loginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  await logAudit({ req: { ...req, user: { id: user._id, name: user.name } }, action: "PASSWORD_RESET_COMPLETED", resource: "User", resourceId: user._id.toString() });
  res.json({ success: true, message: "Password has been reset successfully. You can now log in." });
});

module.exports = { register, login, me, updateProfile, googleStart, googleCallback, changePassword, forgotPassword, resetPassword };
