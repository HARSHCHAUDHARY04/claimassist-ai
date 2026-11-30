const express = require("express");
const { getCurrentOrganization, updateCurrentOrganization, rotateInviteCode } = require("../controllers/organizationController");
const { requireAuth, requireRole } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

router.get("/", getCurrentOrganization);
router.put("/", requireRole("admin"), updateCurrentOrganization);
router.post("/invite-code", requireRole("admin"), rotateInviteCode);

module.exports = router;
