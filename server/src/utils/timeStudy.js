// Summarises timed manual vs. assisted appeal preparation.

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

function summarizeMode(rows) {
  const mins = rows.map((r) => Number(r.minutes)).filter(Number.isFinite);
  return {
    n: mins.length,
    participants: new Set(rows.map((r) => r.participant)).size,
    medianMinutes: round1(median(mins)),
    meanMinutes: round1(mins.length ? mins.reduce((a, b) => a + b, 0) / mins.length : null),
    citationsCheckedPct: rows.length ? Math.round((rows.filter((r) => r.citationsChecked).length / rows.length) * 100) : null,
  };
}

function summarizeTimeStudy(rows = []) {
  const manual = summarizeMode(rows.filter((r) => r.mode === "manual"));
  const assisted = summarizeMode(rows.filter((r) => r.mode === "assisted"));
  const both = manual.n && assisted.n;
  return {
    manual,
    assisted,
    minutesSaved: both ? round1(manual.medianMinutes - assisted.medianMinutes) : null,
    percentSaved: both && manual.medianMinutes ? Math.round((1 - assisted.medianMinutes / manual.medianMinutes) * 100) : null,
    speedup: both && assisted.medianMinutes ? round1(manual.medianMinutes / assisted.medianMinutes) : null,
  };
}

module.exports = { summarizeTimeStudy, median };
