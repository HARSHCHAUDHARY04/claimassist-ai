// Periodically notifies users about appeal deadlines that are close or past.
//
// Each claim is notified once per escalation level ("urgent" at <= 14 days,
// then "overdue"), tracked in claim.deadlineAlertLevel so restarts and repeat
// runs don't spam anyone. Also backfills deadlines for claims created before
// deadline tracking existed.

const Claim = require("../models/Claim");
const User = require("../models/User");
const Notification = require("../models/Notification");
const mailer = require("./mailer");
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

function emailFor(claim, status) {
  const appUrl = (process.env.CLIENT_ORIGIN || "").replace(/\/$/, "");
  const when = status.level === "overdue" ? "is overdue" : status.daysLeft === 0 ? "is due today" : `is due in ${status.daysLeft} day(s)`;
  const deadline = claim.appealDeadline ? new Date(claim.appealDeadline).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "unknown";
  return {
    subject: `[ClaimAssist] Appeal for claim ${claim.claimId} ${when}`,
    text: [
      `${messageFor(claim, status)}`,
      "",
      `Claim: ${claim.claimId}${claim.patientName ? ` — ${claim.patientName}` : ""}`,
      `Insurer: ${claim.payer || "—"}`,
      `Amount: ₹${Number(claim.amount || 0).toLocaleString("en-IN")}`,
      `Escalation deadline: ${deadline}`,
      appUrl ? `Open the claim: ${appUrl}/claims/${claim.claimId}` : "",
      "",
      "You are receiving this because you are an administrator or uploaded this claim in ClaimAssist AI.",
    ].filter((l) => l !== null).join("\n"),
  };
}

// E-mails go out alongside in-app notifications when Resend is configured
// (RESEND_API_KEY + MAIL_FROM). Set DEADLINE_EMAILS=false to keep them in-app only.
async function emailRecipients(users, claim, status) {
  if (String(process.env.DEADLINE_EMAILS || "true").toLowerCase() === "false") return 0;
  const { subject, text } = emailFor(claim, status);
  let sent = 0;
  for (const u of users) {
    if (!u.email) continue;
    try {
      if (await mailer.sendMail({ to: u.email, subject, text })) sent += 1;
    } catch (err) {
      console.error(`[deadlines] e-mail to ${u.email} failed:`, err.message);
    }
  }
  return sent;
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

  const allAdmins = await User.find({ role: "admin" }).select("_id email organization");
  let sent = 0;
  for (const claim of claims) {
    const status = deadlineStatus(claim, now);
    if (!["urgent", "overdue"].includes(status.level)) continue;
    if (LEVEL_RANK[status.level] <= LEVEL_RANK[claim.deadlineAlertLevel ?? null]) continue;

    // Only the claim's own hospital hears about it.
    const sameOrg = String(claim.organization ?? "");
    const admins = allAdmins.filter((a) => String(a.organization ?? "") === sameOrg);

    const recipients = new Set(admins.map((a) => a._id.toString()));
    if (claim.uploadedBy) recipients.add(claim.uploadedBy.toString());
    const users = [...admins];
    if (claim.uploadedBy && !admins.some((a) => a._id.toString() === claim.uploadedBy.toString())) {
      const uploader = await User.findById(claim.uploadedBy).select("_id email");
      if (uploader) users.push(uploader);
    }
    await Notification.insertMany(
      [...recipients].map((userId) => ({
        userId,
        message: messageFor(claim, status),
        type: "warning",
        link: `/claims/${claim.claimId}`,
        organization: claim.organization ?? null,
      }))
    );
    await Claim.updateOne({ _id: claim._id }, { deadlineAlertLevel: status.level });
    await emailRecipients(users, claim, status);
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

module.exports = { startDeadlineMonitor, checkDeadlines, emailFor };
