import { describe, it, expect } from "vitest";
const { computePriority } = require("./priority");

describe("computePriority", () => {
  it("uses the denial-code prior before analysis", () => {
    expect(computePriority({ amount: 2400, denialAppealPrior: 0.7 })).toEqual({ priorityScore: 1680, priorityBasis: "denial_code" });
  });

  it("switches to the appealability score once analyzed", () => {
    expect(computePriority({ amount: 2400, denialAppealPrior: 0.7, appealabilityScore: 50 }))
      .toEqual({ priorityScore: 1200, priorityBasis: "appealability" });
  });

  it("uses a neutral prior for unknown codes and handles bad amounts", () => {
    expect(computePriority({ amount: 1000 }).priorityScore).toBe(400);
    expect(computePriority({ amount: "abc", denialAppealPrior: 0.9 }).priorityScore).toBe(0);
  });

  it("ranks a small likely win below a large likely win", () => {
    const small = computePriority({ amount: 300, denialAppealPrior: 0.8 }).priorityScore;
    const large = computePriority({ amount: 5000, denialAppealPrior: 0.5 }).priorityScore;
    expect(large).toBeGreaterThan(small);
  });
});
