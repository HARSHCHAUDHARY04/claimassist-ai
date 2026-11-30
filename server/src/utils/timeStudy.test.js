import { describe, it, expect } from "vitest";
const { summarizeTimeStudy, median } = require("./timeStudy");

describe("time study summary", () => {
  it("compares median manual and assisted times", () => {
    const rows = [
      { participant: "P1", mode: "manual", minutes: 40, citationsChecked: false },
      { participant: "P2", mode: "manual", minutes: 50, citationsChecked: true },
      { participant: "P3", mode: "manual", minutes: 46, citationsChecked: false },
      { participant: "P1", mode: "assisted", minutes: 6, citationsChecked: true },
      { participant: "P2", mode: "assisted", minutes: 4, citationsChecked: true },
    ];
    const s = summarizeTimeStudy(rows);
    expect(s.manual).toMatchObject({ n: 3, participants: 3, medianMinutes: 46, citationsCheckedPct: 33 });
    expect(s.assisted).toMatchObject({ n: 2, medianMinutes: 5, citationsCheckedPct: 100 });
    expect(s).toMatchObject({ minutesSaved: 41, percentSaved: 89, speedup: 9.2 });
  });

  it("reports nothing to compare until both modes have data", () => {
    const s = summarizeTimeStudy([{ participant: "P1", mode: "manual", minutes: 30 }]);
    expect(s.minutesSaved).toBeNull();
    expect(s.assisted.n).toBe(0);
    expect(median([])).toBeNull();
  });
});
