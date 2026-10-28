import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("../../services/api", () => ({
  default: { post: vi.fn(), get: vi.fn() },
  errorMessage: (e) => e?.message || "error",
}));
vi.mock("../../context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import api from "../../services/api";
import DiffView from "./DiffView";
import OutcomeCard from "./OutcomeCard";
import GapChecklist from "../claim-tabs/GapChecklist";

describe("DiffView", () => {
  it("summarizes and highlights changes, collapsing long unchanged runs", () => {
    const before = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "We request review.", "End"].join("\n");
    const after = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "We formally request review.", "End", "P.S."].join("\n");
    render(<DiffView before={before} after={after} beforeLabel="Version 1" afterLabel="Current" />);
    expect(screen.getByText("+1 added")).toBeDefined();
    expect(screen.getByText("~1 changed")).toBeDefined();
    expect(screen.getByText("formally")).toBeDefined();
    expect(screen.getByText(/unchanged lines/)).toBeDefined();
  });

  it("says when versions are identical", () => {
    render(<DiffView before="same" after="same" beforeLabel="A" afterLabel="B" />);
    expect(screen.getByText("No differences.")).toBeDefined();
  });
});

describe("GapChecklist", () => {
  it("lists gaps with documents and projected scores", () => {
    const advice = {
      baselineScore: 72, baselineClassification: "Moderate",
      scoreIfAllResolved: 96.9, classificationIfAllResolved: "Strong",
      denialDocuments: ["Physician letter of medical necessity"],
      note: "Projected scores assume…",
      gaps: [{
        requirementId: "REQ-2", requirement: "Conservative treatment must have failed.", label: "treatment_failure",
        status: "NOT_FOUND", section: "Section 3", page: 2, recommendedDocuments: ["PT discharge summary"],
        scoreIfResolved: 85, scoreDelta: 13,
      }],
    };
    render(<GapChecklist advice={advice} />);
    expect(screen.getByText("Fix the Gaps")).toBeDefined();
    expect(screen.getByText("PT discharge summary")).toBeDefined();
    expect(screen.getByText("+13 pts")).toBeDefined();
    expect(screen.getByText("(+24.9)")).toBeDefined();
  });

  it("shows an all-clear state with no gaps", () => {
    render(<GapChecklist advice={{ gaps: [], baselineScore: 90, scoreIfAllResolved: 90 }} />);
    expect(screen.getByText(/No evidence gaps/)).toBeDefined();
  });
});

describe("OutcomeCard", () => {
  const claim = { claimId: "C1", payer: "ABC", amount: 2400 };
  beforeEach(() => api.post.mockReset());

  it("asks for approval before submission", () => {
    render(<OutcomeCard appeal={{ _id: "a1", status: "DRAFT" }} claim={claim} onUpdated={() => {}} />);
    expect(screen.getByText(/Approve the appeal first/)).toBeDefined();
  });

  it("records a partial recovery with the entered amount", async () => {
    const onUpdated = vi.fn();
    api.post.mockResolvedValue({ data: { data: { _id: "a1", status: "APPROVED", outcome: "PARTIAL", recoveredAmount: 1800 } } });
    render(<OutcomeCard appeal={{ _id: "a1", status: "APPROVED", outcome: "PENDING", submittedAt: "2026-09-01" }} claim={claim} onUpdated={onUpdated} />);

    fireEvent.click(screen.getByText("Partially won"));
    fireEvent.change(screen.getByLabelText(/Amount recovered/), { target: { value: "1800" } });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("/appeals/a1/outcome", { outcome: "PARTIAL", recoveredAmount: 1800, notes: "" });
  });

  it("lets a decided outcome be changed, including to a partial amount", () => {
    render(<OutcomeCard appeal={{ _id: "a1", status: "APPROVED", outcome: "WON", recoveredAmount: 2400 }} claim={claim} onUpdated={() => {}} />);
    expect(screen.getByText("₹2,400 recovered")).toBeDefined();
    fireEvent.click(screen.getByText("Change outcome"));
    fireEvent.click(screen.getByText("Partially won"));
    expect(screen.getByLabelText(/Amount recovered/)).toBeDefined();
  });
});
