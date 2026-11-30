import { describe, it, expect, vi, beforeEach } from "vitest";

const ClinicalDocument = require("../models/ClinicalDocument");
const { findClinicalDocuments } = require("./analysisRunner");

function mockFind(byCall) {
  const calls = [];
  vi.spyOn(ClinicalDocument, "find").mockImplementation((filter) => {
    calls.push(filter);
    return { sort: () => Promise.resolve(byCall[calls.length - 1] || []) };
  });
  return calls;
}

describe("findClinicalDocuments", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("returns every document linked to the claim, oldest first", async () => {
    const calls = mockFind([[{ sourceFile: "notes.pdf" }, { sourceFile: "later-report.pdf" }]]);
    const docs = await findClinicalDocuments({ claimId: "CLM-1", patientId: "PT-1" });
    expect(docs.map((d) => d.sourceFile)).toEqual(["notes.pdf", "later-report.pdf"]);
    expect(calls).toEqual([{ claimId: "CLM-1" }]);
  });

  it("falls back to the patient's unlinked documents only", async () => {
    const calls = mockFind([[], [{ sourceFile: "patient.pdf" }]]);
    const docs = await findClinicalDocuments({ claimId: "CLM-1", patientId: "PT-1" });
    expect(docs).toHaveLength(1);
    expect(calls[1].patientId).toBe("PT-1");
    expect(calls[1].$or).toBeDefined();
  });

  it("never matches other patients' notes when the claim has no patient ID", async () => {
    const calls = mockFind([[]]);
    const docs = await findClinicalDocuments({ claimId: "CLM-1" });
    expect(docs).toEqual([]);
    expect(calls).toHaveLength(1); // no patient-level query with an empty filter
  });
});
