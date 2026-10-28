// Indian locale formatting: rupees with lakh/crore digit grouping and
// day-first dates.

const LOCALE = "en-IN";

export function formatINR(amount) {
  return `₹${Math.round(Number(amount) || 0).toLocaleString(LOCALE)}`;
}

// Short form for chart axes: ₹950, ₹45K, ₹2.5L, ₹1.2Cr.
export function formatINRCompact(amount) {
  const n = Number(amount) || 0;
  const abs = Math.abs(n);
  if (abs >= 1e7) return `₹${+(n / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `₹${+(n / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `₹${Math.round(n / 1e3)}K`;
  return formatINR(n);
}

export function formatNumber(value) {
  return Math.round(Number(value) || 0).toLocaleString(LOCALE);
}

// "08 Aug 2026". Stored claim dates are UTC midnight, so pass { timeZone: "UTC" } for those.
export function formatDate(value, options = {}) {
  if (!value) return "—";
  const date = new Date(value);
  if (isNaN(date)) return "—";
  return date.toLocaleDateString(LOCALE, { day: "2-digit", month: "short", year: "numeric", ...options });
}

export function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (isNaN(date)) return "—";
  return date.toLocaleString(LOCALE, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
