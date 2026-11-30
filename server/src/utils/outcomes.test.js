import { describe, it, expect } from "vitest";
const { summarizeOutcomes, pearson } = require("./outcomes");

describe("summarizeOutcomes", () => {
  const rows = [
    { outcome: "WON", recoveredAmount: 2400, amount: 2400, denialCode: "MED-NEC", payer: "Bharat Suraksha", classification: "Strong" },
    { outcome: "PARTIAL", recoveredAmount: 500, amount: 1000, denialCode: "MED-NEC", payer: "Bharat Suraksha", classification: "Moderate" },
    { outcome: "LOST", recoveredAmount: 0, amount: 600, denialCode: "CASHLESS-DENIED", payer: "Sahyog General", classification: "Weak" },
    { outcome: "PENDING", recoveredAmount: null, amount: 900, denialCode: "DOCS-INCOMPLETE", payer: "Sahyog General", classification: "Strong" },
  ];

  it("computes totals, win rate, and recovery rate over decided appeals only", () => {
    const s = summarizeOutcomes(rows);
    expect(s).toMatchObject({ pending: 1, decided: 3, won: 1, partial: 1, lost: 1, winRate: 66.7, totalRecovered: 2900 });
    expect(s.recoveryRate).toBe(72.5);
  });

  it("groups win rates by denial code and orders classifications strongest first", () => {
    const s = summarizeOutcomes(rows);
    expect(s.byDenialCode[0]).toMatchObject({ key: "MED-NEC", decided: 2, wins: 2, winRate: 100 });
    expect(s.byDenialCode.find((g) => g.key === "CASHLESS-DENIED").winRate).toBe(0);
    expect(s.byClassification.map((g) => g.key)).toEqual(["Strong", "Moderate", "Weak"]);
  });

  it("handles no data", () => {
    expect(summarizeOutcomes([])).toMatchObject({ decided: 0, winRate: null, recoveryRate: null, totalRecovered: 0 });
  });

  it("relates the appealability score to what was actually recovered", () => {
    const scored = [
      { claimId: "A", outcome: "WON", recoveredAmount: 1000, amount: 1000, score: 92 },
      { claimId: "B", outcome: "PARTIAL", recoveredAmount: 500, amount: 1000, score: 70 },
      { claimId: "C", outcome: "LOST", recoveredAmount: 0, amount: 1000, score: 41 },
      { claimId: "D", outcome: "PENDING", recoveredAmount: null, amount: 1000, score: 88 },
      { claimId: "E", outcome: "LOST", recoveredAmount: 0, amount: 1000 }, // never scored
    ];
    const s = summarizeOutcomes(scored).scoreVsOutcome;
    expect(s.n).toBe(3);
    expect(s.points.map((p) => [p.claimId, p.recoveredPct])).toEqual([["A", 100], ["B", 50], ["C", 0]]);
    expect(s.recoveryCorrelation).toBeGreaterThan(0.9);
    expect(s.winCorrelation).toBeGreaterThan(0.5);
  });

  it("returns no correlation below three points or without variance", () => {
    expect(pearson([1, 2], [1, 2])).toBeNull();
    expect(pearson([1, 2, 3], [5, 5, 5])).toBeNull();
    expect(pearson([1, 2, 3], [2, 4, 6])).toBe(1);
  });
});
