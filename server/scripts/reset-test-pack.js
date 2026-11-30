// Removes everything created by Demo_Test_Pack (cases A-E: claims
// CLM-2026-301..303 and CLM-2026-311..315, the Hridaya / Sthira / Matrika
// policies, their clinical notes, analyses, appeals, background jobs,
// notifications and audit entries) in every hospital, so the pack can be run
// again from the start. Other demo data is left untouched. Accounts and
// hospitals created during case E are kept; delete them from Users if needed.
require("dotenv").config();
const connectDB = require("../src/config/db");
const Claim = require("../src/models/Claim");
const Analysis = require("../src/models/Analysis");
const Evidence = require("../src/models/Evidence");
const Appeal = require("../src/models/Appeal");
const Policy = require("../src/models/Policy");
const ClinicalDocument = require("../src/models/ClinicalDocument");
const Patient = require("../src/models/Patient");
const Notification = require("../src/models/Notification");
const AuditLog = require("../src/models/AuditLog");
const Job = require("../src/models/Job");

const CLAIM_IDS = [
  "CLM-2026-301", "CLM-2026-302", "CLM-2026-303",
  "CLM-2026-311", "CLM-2026-312", "CLM-2026-313", "CLM-2026-314", "CLM-2026-315",
];
const PAYERS = /hridaya|sthira|matrika/i;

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
    jobs: await Job.deleteMany({ claimId: { $in: CLAIM_IDS } }),
    clinicalDocuments: await ClinicalDocument.deleteMany({ claimId: { $in: CLAIM_IDS } }),
    patients: await Patient.deleteMany({ patientId: /^PT-3(0[123]0[123]|110[1-6])$/ }),
    policies: await Policy.deleteMany({ payer: PAYERS }),
    notifications: await Notification.deleteMany({ $or: [{ link: claimLink }, { message: claimLink }] }),
    auditLogs: await AuditLog.deleteMany({
      $or: [{ resourceId: { $in: [...CLAIM_IDS, ...appealIds] } }, { "details.claimId": { $in: CLAIM_IDS } }],
    }),
  };
  for (const [name, r] of Object.entries(results)) console.log(`[reset] ${name}: ${r.deletedCount} removed`);
  console.log("[reset] Done. Demo_Test_Pack can be run again.");
  process.exit(0);
}

reset().catch((err) => {
  console.error("[reset] Failed:", err);
  process.exit(1);
});
