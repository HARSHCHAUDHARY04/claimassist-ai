// Grievance / escalation deadlines for Indian health insurance claims.
//
// After a rejection, the insured first files a grievance with the insurer's
// Grievance Redressal Officer. If it isn't resolved, a complaint to the
// Insurance Ombudsman must be filed within one year of the insurer's reply
// (Insurance Ombudsman Rules, 2017). We treat the rejection letter as that
// reply and count one year from the rejection date. Without a rejection date
// we fall back to the date of admission, which is always earlier, so the
// deadline we show errs on the side of being too early rather than too late.

const DEFAULT_APPEAL_WINDOW_DAYS = 365;
const URGENT_DAYS = 14;
const SOON_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// Once the appeal has been submitted or decided, the filing deadline no longer applies.
const DEADLINE_CLOSED_STATUSES = new Set(["APPEAL_SUBMITTED", "RECOVERED", "DENIAL_UPHELD"]);

// Accepts "YYYY-MM-DD", day-first "DD/MM/YYYY", "DD-MM-YY" etc., or a Date. Returns a UTC-midnight Date or null.
function parseLooseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value) ? null : value;
  const str = String(value).trim();

  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return utcDate(+m[1], +m[2], +m[3]);

  m = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return utcDate(year, +m[2], +m[1]);
  }
  return null;
}

function utcDate(y, mo, d) {
  const date = new Date(Date.UTC(y, mo - 1, d));
  // Reject rollovers like 2026-02-31 -> March 3.
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : null;
}

function computeAppealDeadline({ denialDate, dateOfService, appealWindowDays } = {}) {
  const base = parseLooseDate(denialDate) || parseLooseDate(dateOfService);
  if (!base) return null;
  const days = Number.isFinite(+appealWindowDays) && +appealWindowDays > 0
    ? +appealWindowDays
    : DEFAULT_APPEAL_WINDOW_DAYS;
  return new Date(base.getTime() + days * DAY_MS);
}

// { level, daysLeft } where level is one of:
// "closed" | "overdue" | "urgent" (<= 14 days) | "soon" (<= 30 days) | "ok" | "unknown"
function deadlineStatus(claim, now = new Date()) {
  if (!claim) return { level: "unknown", daysLeft: null };
  if (DEADLINE_CLOSED_STATUSES.has(claim.status)) return { level: "closed", daysLeft: null };
  const deadline = claim.appealDeadline ? new Date(claim.appealDeadline) : null;
  if (!deadline || isNaN(deadline)) return { level: "unknown", daysLeft: null };

  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysLeft = Math.round((deadline.getTime() - today) / DAY_MS);
  let level = "ok";
  if (daysLeft < 0) level = "overdue";
  else if (daysLeft <= URGENT_DAYS) level = "urgent";
  else if (daysLeft <= SOON_DAYS) level = "soon";
  return { level, daysLeft };
}

module.exports = {
  DEFAULT_APPEAL_WINDOW_DAYS,
  URGENT_DAYS,
  DEADLINE_CLOSED_STATUSES,
  parseLooseDate,
  computeAppealDeadline,
  deadlineStatus,
};
