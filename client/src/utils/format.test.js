import { describe, it, expect } from "vitest";
import { formatINR, formatINRCompact, formatDate } from "./format";

describe("formatINR", () => {
  it("uses lakh/crore grouping", () => {
    expect(formatINR(245000)).toBe("₹2,45,000");
    expect(formatINR(12345678)).toBe("₹1,23,45,678");
    expect(formatINR(null)).toBe("₹0");
  });

  it("abbreviates for chart axes", () => {
    expect(formatINRCompact(950)).toBe("₹950");
    expect(formatINRCompact(45000)).toBe("₹45K");
    expect(formatINRCompact(250000)).toBe("₹2.5L");
    expect(formatINRCompact(12000000)).toBe("₹1.2Cr");
  });
});

describe("formatDate", () => {
  it("formats day-first and handles missing values", () => {
    expect(formatDate("2026-08-08T00:00:00Z", { timeZone: "UTC" })).toBe("08 Aug 2026");
    expect(formatDate(null)).toBe("—");
  });
});
