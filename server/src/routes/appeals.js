const express = require("express");
const {
  listAppeals, getAppeal, updateAppeal, approveAppeal, downloadPacket, restoreVersion, recordOutcome,
  translateAppeal, ombudsmanComplaint,
} = require("../controllers/appealController");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

router.get("/", listAppeals);
router.get("/:id", getAppeal);
router.put("/:id", updateAppeal);
router.post("/:id/approve", approveAppeal);
router.get("/:id/pdf", downloadPacket);
router.post("/:id/versions/:versionIndex/restore", restoreVersion);
router.post("/:id/outcome", recordOutcome);
router.post("/:id/translate", translateAppeal);
router.post("/:id/ombudsman", ombudsmanComplaint);

module.exports = router;
