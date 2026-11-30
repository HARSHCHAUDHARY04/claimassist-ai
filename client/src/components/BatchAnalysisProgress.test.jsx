import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import BatchAnalysisProgress from "./BatchAnalysisProgress";
import api from "../services/api";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), delete: vi.fn() },
  errorMessage: (e) => e?.message || "error",
}));

describe("BatchAnalysisProgress", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows progress, results and failures, and reports when the batch finishes", async () => {
    api.get.mockResolvedValue({
      data: {
        data: {
          batchId: "B-1", total: 3, done: 3, finished: true,
          counts: { queued: 0, running: 0, succeeded: 2, failed: 1, cancelled: 0 },
          jobs: [
            { _id: "1", claimId: "CLM-1", status: "succeeded", result: { score: 81.2, classification: "Strong" } },
            { _id: "2", claimId: "CLM-2", status: "succeeded", result: { score: 40, classification: "Weak" } },
            { _id: "3", claimId: "CLM-3", status: "failed", error: "No clinical notes found." },
          ],
        },
      },
    });
    const onFinished = vi.fn();
    render(<BatchAnalysisProgress batchId="B-1" onClose={() => {}} onFinished={onFinished} />);

    await waitFor(() => expect(onFinished).toHaveBeenCalledOnce());
    expect(screen.getByText(/3 of 3 claims done/)).toBeTruthy();
    expect(screen.getByText(/1 failed/)).toBeTruthy();
    expect(screen.getByText("81.2 · Strong")).toBeTruthy();
    expect(screen.getByText("No clinical notes found.")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
    expect(api.get).toHaveBeenCalledWith("/jobs/batches/B-1");
  });

  it("keeps polling while jobs are still running", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const running = { batchId: "B-2", total: 2, done: 1, finished: false, counts: { queued: 0, running: 1, succeeded: 1, failed: 0, cancelled: 0 }, jobs: [] };
      const done = { ...running, done: 2, finished: true, counts: { ...running.counts, running: 0, succeeded: 2 } };
      api.get.mockResolvedValueOnce({ data: { data: running } }).mockResolvedValue({ data: { data: done } });
      const onFinished = vi.fn();
      render(<BatchAnalysisProgress batchId="B-2" onClose={() => {}} onFinished={onFinished} />);
      await waitFor(() => expect(screen.getByText(/1 of 2 claims done/)).toBeTruthy());
      expect(onFinished).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2100);
      await waitFor(() => expect(onFinished).toHaveBeenCalledOnce());
    } finally {
      vi.useRealTimers();
    }
  });
});
