// Removes everything created by the live-upload demo pack
// (ClaimAssist_Demo_Upload_Pack: case CLM-2026-004, the Kaveri policy and the
// batch-import claims CLM-2026-101..108) so the demo can be run again.
// Deleting a claim in the UI is a soft delete, which still blocks re-upload.
// The built-in demo cases CLM-2026-001..003 are left untouched.
require("dotenv").config();
const connectDB = require("../src/config/db");
const Claim = require("../src/models/Claim");
const Analysis = require("../src/models/Analysis");
const Evidence = require("../src/models/Evidence");
const Appeal = require("../src/models/Appeal");
const Policy = require("../src/models/Policy");
const ClinicalDocument = require("../src/models/ClinicalDocument");
const Notification = require("../src/models/Notification");
const AuditLog = require("../src/models/AuditLog");

const CLAIM_IDS = ["CLM-2026-004", ...Array.from({ length: 8 }, (_, i) => `CLM-2026-10${i + 1}`)];

async function reset() {
  await connectDB();

  const appeals = await Appeal.find({ claimId: { $in: CLAIM_IDS } }).select("_id");
  const appealIds = appeals.map((a) => String(a._id));
  const claimLink = new RegExp(CLAIM_IDS.join("|"));

  const results = {
    claims: await Claim.deleteMany({ claimId: { $in: CLAIM_IDS } }),
    analyses: await Analysis.deleteMany({ claimId: { $in: CLAIM_IDS } }),
    evidence: await Evidence.deleteMany({ claimId: { $in: CLAIM_IDS } }),
    appeals: await Appeal.deleteMany({ claimId: { $in: CLAIM_IDS } }),
    clinicalDocuments: await ClinicalDocument.deleteMany({ claimId: "CLM-2026-004" }),
    policies: await Policy.deleteMany({ payer: /kaveri/i }),
    notifications: await Notification.deleteMany({ $or: [{ link: claimLink }, { message: claimLink }] }),
    auditLogs: await AuditLog.deleteMany({
      $or: [
        { resourceId: { $in: [...CLAIM_IDS, ...appealIds] } },
        { "details.claimId": { $in: CLAIM_IDS } },
      ],
    }),
  };

  for (const [name, r] of Object.entries(results)) console.log(`[reset] ${name}: ${r.deletedCount} removed`);
  console.log("[reset] Done. The upload demo can be run again.");
  process.exit(0);
}

reset().catch((err) => {
  console.error("[reset] Failed:", err);
  process.exit(1);
});
