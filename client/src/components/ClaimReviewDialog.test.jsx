import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ClaimReviewDialog from "./ClaimReviewDialog";
import api from "../services/api";

vi.mock("../services/api", () => ({ default: { post: vi.fn() }, errorMessage: (e) => e?.message || "error" }));

const review = {
  sourceFile: "1700000000-letter.png",
  parsed: { claimId: "CLM-2026-303", payer: "Matrika Health Insurance Ltd.", procedure: "LSCS", amount: 2120000, diagnosisCode: "032.1" },
  warnings: [
    { field: "amount", message: "The amount was read from a scanned image without a ₹ sign." },
    { field: "diagnosisCode", message: "ICD-10 codes start with a letter." },
  ],
};

describe("ClaimReviewDialog", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows OCR warnings, lets the user correct the amount, and creates the claim", async () => {
    api.post.mockResolvedValue({ data: { data: { claimId: "CLM-2026-303" } } });
    const onCreated = vi.fn();
    render(<ClaimReviewDialog review={review} onCancel={() => {}} onCreated={onCreated} />);
    expect(screen.getByTestId("review-warnings").textContent).toContain("without a ₹ sign");
    const amount = screen.getByLabelText(/Claimed amount/);
    expect(amount.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(amount, { target: { value: "120000" } });
    fireEvent.change(screen.getByLabelText(/ICD-10 code/), { target: { value: "O32.1" } });
    fireEvent.click(screen.getByRole("button", { name: /Create claim/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe("/claims");
    expect(body).toMatchObject({ claimId: "CLM-2026-303", amount: "120000", diagnosisCode: "O32.1", sourceFile: "1700000000-letter.png" });
  });

  it("does not submit without the required fields", () => {
    render(<ClaimReviewDialog review={{ ...review, parsed: { payer: "X" } }} onCancel={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Create claim/ }));
    expect(screen.getByText(/Fill in: Claim ID, Procedure/)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });
});
