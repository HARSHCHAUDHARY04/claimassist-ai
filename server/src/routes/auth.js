const express = require("express");
const rateLimit = require("express-rate-limit");
const { register, login, me, updateProfile, googleStart, googleCallback, changePassword, forgotPassword, resetPassword } = require("../controllers/authController");
const { requireAuth } = require("../middleware/auth");
const { validateBody } = require("../middleware/validate");

const router = express.Router();

// Credential endpoints get a much tighter budget than the global /api limiter
// to slow down password spraying and reset-email abuse. Per-account lockout
// (authController) still applies on top of this per-IP limit.
const credentialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { success: false, error: "Too many attempts. Please wait a few minutes and try again." },
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const email = { field: "email", required: true, type: "string", maxLength: 254, pattern: EMAIL_RE, message: "A valid email address is required." };
const password = (field) => ({ field, required: true, type: "string", maxLength: 128 });

router.post(
  "/register",
  credentialLimiter,
  validateBody([{ field: "name", required: true, type: "string", maxLength: 100 }, email, password("password")]),
  register
);
router.post("/login", credentialLimiter, validateBody([email, password("password")]), login);
router.post("/forgot-password", credentialLimiter, validateBody([email]), forgotPassword);
router.post(
  "/reset-password",
  credentialLimiter,
  validateBody([{ field: "token", required: true, type: "string", maxLength: 256 }, password("newPassword")]),
  resetPassword
);
router.get("/me", requireAuth, me);
router.put(
  "/profile",
  requireAuth,
  validateBody([{ field: "name", type: "string", maxLength: 100 }]),
  updateProfile
);
router.put(
  "/password",
  requireAuth,
  credentialLimiter,
  validateBody([password("currentPassword"), password("newPassword")]),
  changePassword
);
router.get("/google", googleStart);
router.get("/google/callback", googleCallback);

module.exports = router;
