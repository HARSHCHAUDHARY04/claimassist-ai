// Aggregates recorded insurer outcomes into win-rate stats for the Analytics page.
// A "win" is a full (WON) or partial (PARTIAL) recovery.

const DECIDED = new Set(["WON", "PARTIAL", "LOST"]);
const WINS = new Set(["WON", "PARTIAL"]);
const CLASSIFICATION_ORDER = ["Strong", "Moderate", "Weak", "Insufficient Evidence", "Not scored"];

function rate(wins, decided) {
  return decided ? Math.round((wins / decided) * 1000) / 10 : null;
}

function groupBy(rows, keyFn) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    const g = groups.get(key) || { key, decided: 0, wins: 0, recovered: 0 };
    g.decided += 1;
    if (WINS.has(row.outcome)) g.wins += 1;
    g.recovered += Number(row.recoveredAmount) || 0;
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, winRate: rate(g.wins, g.decided) }));
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (!sxx || !syy) return null;
  return Math.round((sxy / Math.sqrt(sxx * syy)) * 100) / 100;
}

// Does the pre-submission appealability score track what insurers actually paid?
// One point per decided, scored appeal: x = score, y = % of the claimed amount recovered.
function scoreVsOutcome(decided) {
  const points = decided
    .filter((r) => Number.isFinite(Number(r.score)) && Number(r.amount) > 0)
    .map((r) => ({
      claimId: r.claimId,
      score: Number(r.score),
      recoveredPct: Math.round(((Number(r.recoveredAmount) || 0) / Number(r.amount)) * 1000) / 10,
      outcome: r.outcome,
      win: WINS.has(r.outcome) ? 1 : 0,
    }));
  return {
    points,
    n: points.length,
    // Pearson r of score with win/loss (point-biserial) and with % recovered; null below 3 points.
    winCorrelation: pearson(points.map((p) => p.score), points.map((p) => p.win)),
    recoveryCorrelation: pearson(points.map((p) => p.score), points.map((p) => p.recoveredPct)),
  };
}

// rows: [{ outcome, recoveredAmount, amount, denialCode, payer, classification, score, claimId }]
function summarizeOutcomes(rows = []) {
  const pending = rows.filter((r) => r.outcome === "PENDING").length;
  const decided = rows.filter((r) => DECIDED.has(r.outcome));
  const count = (o) => decided.filter((r) => r.outcome === o).length;
  const won = count("WON");
  const partial = count("PARTIAL");
  const lost = count("LOST");
  const totalRecovered = decided.reduce((sum, r) => sum + (Number(r.recoveredAmount) || 0), 0);
  const totalAppealed = decided.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const byDenialCode = groupBy(decided, (r) => r.denialCode || "Unknown")
    .sort((a, b) => b.decided - a.decided);
  const byPayer = groupBy(decided, (r) => r.payer || "Unknown")
    .sort((a, b) => b.decided - a.decided);
  const byClassification = groupBy(decided, (r) => r.classification || "Not scored")
    .sort((a, b) => CLASSIFICATION_ORDER.indexOf(a.key) - CLASSIFICATION_ORDER.indexOf(b.key));

  return {
    pending,
    decided: decided.length,
    won,
    partial,
    lost,
    winRate: rate(won + partial, decided.length),
    totalRecovered,
    recoveryRate: totalAppealed ? Math.round((totalRecovered / totalAppealed) * 1000) / 10 : null,
    byDenialCode,
    byPayer,
    byClassification,
    scoreVsOutcome: scoreVsOutcome(decided),
  };
}

module.exports = { summarizeOutcomes, pearson };
