import { describe, it, expect } from "vitest";
import { diffLines, diffWords, diffStats } from "./diff";

describe("diffLines", () => {
  it("returns only 'same' entries for identical text", () => {
    const d = diffLines("a\nb", "a\nb");
    expect(d.every((e) => e.type === "same")).toBe(true);
  });

  it("detects pure additions and removals", () => {
    expect(diffStats(diffLines("a\nb", "a\nb\nc"))).toEqual({ added: 1, removed: 0, changed: 0 });
    expect(diffStats(diffLines("a\nb\nc", "a\nc"))).toEqual({ added: 0, removed: 1, changed: 0 });
  });

  it("pairs a one-for-one line replacement into a word-level change", () => {
    const d = diffLines("Dear team,\nWe request review.\nThanks", "Dear team,\nWe formally request review.\nThanks");
    const change = d.find((e) => e.type === "change");
    expect(change).toBeDefined();
    expect(change.segments.filter((s) => s.type === "add").map((s) => s.text).join("")).toContain("formally");
    expect(diffStats(d)).toEqual({ added: 0, removed: 0, changed: 1 });
  });

  it("does not pair uneven replacements", () => {
    const d = diffLines("x", "y\nz");
    expect(diffStats(d)).toEqual({ added: 2, removed: 1, changed: 0 });
  });
});

describe("diffWords", () => {
  it("rebuilds both sides exactly from segments", () => {
    const before = "The claim was  denied.";
    const after = "The claim was wrongly denied.";
    const segs = diffWords(before, after);
    expect(segs.filter((s) => s.type !== "add").map((s) => s.text).join("")).toBe(before);
    expect(segs.filter((s) => s.type !== "del").map((s) => s.text).join("")).toBe(after);
  });
});
