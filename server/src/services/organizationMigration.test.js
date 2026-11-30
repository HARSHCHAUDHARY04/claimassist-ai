import { describe, it, expect, vi, beforeEach } from "vitest";

const mongoose = require("mongoose");
const Organization = require("../models/Organization");
const { migrateOrganizations, TENANT_MODELS } = require("./organizationMigration");

describe("organization migration", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("assigns orphan records to the default hospital and swaps the old unique indexes", async () => {
    vi.spyOn(Organization, "getDefault").mockResolvedValue({ _id: "org-default", name: "Default Hospital" });
    const dropped = [];
    for (const name of TENANT_MODELS) {
      const model = mongoose.models[name] || require(`../models/${name}`);
      vi.spyOn(model, "updateMany").mockResolvedValue({ modifiedCount: name === "Claim" ? 3 : 0 });
      vi.spyOn(model, "createIndexes").mockResolvedValue();
      vi.spyOn(model.collection, "indexes").mockResolvedValue([
        { name: "_id_", key: { _id: 1 } },
        { name: "claimId_1", key: { claimId: 1 }, unique: true },
        { name: "patientId_1", key: { patientId: 1 }, unique: true },
        { name: "organization_1_claimId_1", key: { organization: 1, claimId: 1 }, unique: true },
      ]);
      vi.spyOn(model.collection, "dropIndex").mockImplementation(async (n) => { dropped.push(`${name}.${n}`); });
    }

    const summary = await migrateOrganizations({ log: () => {} });
    expect(summary.assigned).toEqual({ Claim: 3 });
    expect(dropped.sort()).toEqual(["Analysis.claimId_1", "Claim.claimId_1", "Patient.patientId_1"]);
    const [filter, update] = mongoose.models.Claim.updateMany.mock.calls[0];
    expect(filter.$or).toHaveLength(2);
    expect(update).toEqual({ $set: { organization: "org-default" } });
  });
});
