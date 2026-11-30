const express = require("express");
const { getBatch, listJobs, retryJob, cancelBatch } = require("../controllers/jobController");
const { requireAuth, requireRole } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

router.get("/", listJobs);
router.get("/batches/:batchId", getBatch);
router.delete("/batches/:batchId", requireRole("admin"), cancelBatch);
router.post("/:id/retry", requireRole("admin"), retryJob);

module.exports = router;
