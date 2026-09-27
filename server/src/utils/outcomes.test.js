import { describe, it, expect } from "vitest";
const { summarizeOutcomes } = require("./outcomes");

describe("summarizeOutcomes", () => {
  const rows = [
    { outcome: "WON", recoveredAmount: 2400, amount: 2400, denialCode: "CO-50", payer: "ABC", classification: "Strong" },
    { outcome: "PARTIAL", recoveredAmount: 500, amount: 1000, denialCode: "CO-50", payer: "ABC", classification: "Moderate" },
    { outcome: "LOST", recoveredAmount: 0, amount: 600, denialCode: "CO-197", payer: "XYZ", classification: "Weak" },
    { outcome: "PENDING", recoveredAmount: null, amount: 900, denialCode: "CO-16", payer: "XYZ", classification: "Strong" },
  ];

  it("computes totals, win rate, and recovery rate over decided appeals only", () => {
    const s = summarizeOutcomes(rows);
    expect(s).toMatchObject({ pending: 1, decided: 3, won: 1, partial: 1, lost: 1, winRate: 66.7, totalRecovered: 2900 });
    expect(s.recoveryRate).toBe(72.5);
  });

  it("groups win rates by denial code and orders classifications strongest first", () => {
    const s = summarizeOutcomes(rows);
    expect(s.byDenialCode[0]).toMatchObject({ key: "CO-50", decided: 2, wins: 2, winRate: 100 });
    expect(s.byDenialCode.find((g) => g.key === "CO-197").winRate).toBe(0);
    expect(s.byClassification.map((g) => g.key)).toEqual(["Strong", "Moderate", "Weak"]);
  });

  it("handles no data", () => {
    expect(summarizeOutcomes([])).toMatchObject({ decided: 0, winRate: null, recoveryRate: null, totalRecovered: 0 });
  });
});
