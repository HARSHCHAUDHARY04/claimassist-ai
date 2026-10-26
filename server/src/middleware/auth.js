const jwt = require("jsonwebtoken");
const User = require("../models/User");

// Verifies the JWT, then loads the user from the database so that a role
// change or account deletion takes effect on the next request instead of
// waiting for the 12-hour token to expire.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ success: false, error: "Authentication required." });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ success: false, error: "Invalid or expired token." });
  }

  try {
    const user = await User.findById(payload.id).select("name email role").lean();
    if (!user) {
      return res.status(401).json({ success: false, error: "This account no longer exists." });
    }
    req.user = { id: String(user._id), name: user.name, email: user.email, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

// Simple, non-enterprise RBAC per spec section 4: only two roles.
// req.user.role comes from the database (see requireAuth), not the token.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: "You do not have permission to perform this action." });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
