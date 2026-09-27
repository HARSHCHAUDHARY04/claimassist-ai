// Periodically notifies users about appeal deadlines that are close or past.
//
// Each claim is notified once per escalation level ("urgent" at <= 14 days,
// then "overdue"), tracked in claim.deadlineAlertLevel so restarts and repeat
// runs don't spam anyone. Also backfills deadlines for claims created before
// deadline tracking existed.

const Claim = require("../models/Claim");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { deadlineStatus, DEADLINE_CLOSED_STATUSES, URGENT_DAYS } = require("../utils/deadline");

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const LEVEL_RANK = { null: 0, urgent: 1, overdue: 2 };

async function backfillDeadlines() {
  const claims = await Claim.find({ appealDeadline: null, deletedAt: null });
  for (const claim of claims) {
    await claim.save(); // pre-save hook derives appealDeadline and priority
  }
  return claims.length;
}

function messageFor(claim, { level, daysLeft }) {
  if (level === "overdue") {
    return `Appeal deadline for claim ${claim.claimId} passed ${Math.abs(daysLeft)} day(s) ago.`;
  }
  return daysLeft === 0
    ? `Appeal for claim ${claim.claimId} is due today.`
    : `Appeal for claim ${claim.claimId} is due in ${daysLeft} day(s).`;
}

async function checkDeadlines(now = new Date()) {
  const horizon = new Date(now.getTime() + URGENT_DAYS * 24 * 60 * 60 * 1000);
  const claims = await Claim.find({
    deletedAt: null,
    status: { $nin: [...DEADLINE_CLOSED_STATUSES] },
    appealDeadline: { $ne: null, $lte: horizon },
    deadlineAlertLevel: { $ne: "overdue" },
  });
  if (!claims.length) return 0;

  const admins = await User.find({ role: "admin" }).select("_id");
  let sent = 0;
  for (const claim of claims) {
    const status = deadlineStatus(claim, now);
    if (!["urgent", "overdue"].includes(status.level)) continue;
    if (LEVEL_RANK[status.level] <= LEVEL_RANK[claim.deadlineAlertLevel ?? null]) continue;

    const recipients = new Set(admins.map((a) => a._id.toString()));
    if (claim.uploadedBy) recipients.add(claim.uploadedBy.toString());
    await Notification.insertMany(
      [...recipients].map((userId) => ({
        userId,
        message: messageFor(claim, status),
        type: "warning",
        link: `/claims/${claim.claimId}`,
      }))
    );
    await Claim.updateOne({ _id: claim._id }, { deadlineAlertLevel: status.level });
    sent += 1;
  }
  return sent;
}

async function runOnce() {
  try {
    const backfilled = await backfillDeadlines();
    const notified = await checkDeadlines();
    if (backfilled || notified) {
      console.log(`[deadlines] backfilled ${backfilled} claim(s), sent alerts for ${notified} claim(s)`);
    }
  } catch (err) {
    console.error("[deadlines] check failed:", err.message);
  }
}

function startDeadlineMonitor() {
  runOnce();
  const timer = setInterval(runOnce, CHECK_INTERVAL_MS);
  timer.unref();
  return timer;
}

module.exports = { startDeadlineMonitor, checkDeadlines, backfillDeadlines };
