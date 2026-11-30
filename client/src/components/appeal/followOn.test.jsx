import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("../../services/api", () => ({
  default: { post: vi.fn(), get: vi.fn(), delete: vi.fn() },
  errorMessage: (e) => e?.message || "error",
}));
vi.mock("../../context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { role: "admin" } }) }));

import api from "../../services/api";
import FollowOnDocuments from "./FollowOnDocuments";
import TimeStudyPanel from "../TimeStudyPanel";

describe("FollowOnDocuments", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the Ombudsman complaint locked until the grievance is submitted", () => {
    render(<FollowOnDocuments appeal={{ _id: "a1", status: "UNDER_REVIEW" }} claimId="CLM-1" />);
    expect(screen.getByRole("button", { name: /Ombudsman complaint/ }).disabled).toBe(true);
    expect(screen.getByRole("button", { name: /Hindi copy/ }).disabled).toBe(false);
  });

  it("generates and shows the Hindi copy", async () => {
    api.post.mockResolvedValue({ data: { data: { content: "दावा संख्या: CLM-1", generatedAt: "2026-11-23" } } });
    const onUpdated = vi.fn();
    render(<FollowOnDocuments appeal={{ _id: "a1", status: "UNDER_REVIEW" }} claimId="CLM-1" onUpdated={onUpdated} />);
    fireEvent.click(screen.getByRole("button", { name: /Hindi copy/ }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ hindiContent: "दावा संख्या: CLM-1" })));
    expect(api.post).toHaveBeenCalledWith("/appeals/a1/translate", { language: "hi" });
  });

  it("shows Ombudsman eligibility with the filing deadline", () => {
    render(<FollowOnDocuments claimId="CLM-1" appeal={{
      _id: "a1", status: "APPROVED", submittedAt: "2026-09-01", ombudsmanContent: "To, The Insurance Ombudsman",
      ombudsmanEligibility: { eligible: true, trigger: "rejected", filingDeadline: "2027-10-01", reasons: [] },
    }} />);
    expect(screen.getByText(/Eligible to file \(rejected\)/)).toBeDefined();
    expect(screen.getByText("To, The Insurance Ombudsman")).toBeDefined();
  });
});

describe("TimeStudyPanel", () => {
  it("shows the manual vs assisted comparison", async () => {
    api.get.mockResolvedValue({ data: { data: {
      entries: [],
      summary: {
        manual: { n: 3, participants: 3, medianMinutes: 46, meanMinutes: 45.3, citationsCheckedPct: 33 },
        assisted: { n: 3, participants: 3, medianMinutes: 5, meanMinutes: 5, citationsCheckedPct: 100 },
        minutesSaved: 41, percentSaved: 89, speedup: 9.2,
      },
    } } });
    render(<TimeStudyPanel />);
    expect(await screen.findByText("46 → 5 min")).toBeDefined();
    expect(screen.getByText(/89% less time/)).toBeDefined();
  });
});
