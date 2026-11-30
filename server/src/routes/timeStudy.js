const express = require("express");
const { listTimeStudy, createTimeStudy, deleteTimeStudy } = require("../controllers/timeStudyController");
const { requireAuth, requireRole } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);
router.get("/", listTimeStudy);
router.post("/", createTimeStudy);
router.delete("/:id", requireRole("admin"), deleteTimeStudy);

module.exports = router;
