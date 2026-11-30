import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";

const Claim = require("../Claim");
const Notification = require("../Notification");
const { runWithOrganization } = require("../../utils/tenantContext");
const { scopePipeline } = require("./tenantScope");

// No MongoDB here: the driver collection methods are replaced so we can see
// exactly which filter / document reaches the database.
const ORG_A = "64b000000000000000000001";
const ORG_B = "64b000000000000000000002";
const calls = [];
const cursor = { toArray: async () => [], next: async () => null, close: async () => {} };
const saved = {};

function stub(model) {
  const c = model.collection;
  saved[model.modelName] = { ...Object.fromEntries(["find", "findOne", "countDocuments", "aggregate", "insertOne", "insertMany", "updateMany", "deleteMany", "findOneAndUpdate"].map((k) => [k, c[k]])) };
  c.find = async (f) => { calls.push(["find", f]); return cursor; };
  c.findOne = async (f) => { calls.push(["findOne", f]); return null; };
  c.countDocuments = async (f) => { calls.push(["count", f]); return 0; };
  c.aggregate = (p) => { calls.push(["aggregate", p]); return cursor; };
  c.insertOne = async (d) => { calls.push(["insert", d]); return { acknowledged: true, insertedId: d._id }; };
  c.insertMany = async (docs) => { calls.push(["insertMany", docs]); return { acknowledged: true, insertedCount: docs.length, insertedIds: {} }; };
  c.updateMany = async (f) => { calls.push(["updateMany", f]); return { modifiedCount: 0 }; };
  c.deleteMany = async (f) => { calls.push(["deleteMany", f]); return { deletedCount: 0 }; };
  c.findOneAndUpdate = async (f) => { calls.push(["findOneAndUpdate", f]); return null; };
}

describe("tenantScope plugin", () => {
  beforeAll(() => { stub(Claim); stub(Notification); });
  afterAll(() => {
    for (const model of [Claim, Notification]) Object.assign(model.collection, saved[model.modelName]);
  });
  beforeEach(() => { calls.length = 0; });

  it("filters every kind of query to the current hospital", async () => {
    await runWithOrganization(ORG_A, async () => {
      await Claim.find({ status: "UPLOADED" });
      await Claim.findOne({ claimId: "C1" });
      await Claim.countDocuments({});
      await Claim.updateMany({ status: "UPLOADED" }, { status: "PARSING" });
      await Claim.deleteMany({ claimId: "C1" });
      await Claim.findOneAndUpdate({ claimId: "C2" }, { $set: { amount: 1 } }, { upsert: true });
    });
    expect(calls).toHaveLength(6);
    for (const [, filter] of calls) expect(String(filter.organization)).toBe(ORG_A);
  });

  it("starts every aggregation with a match on the current hospital", async () => {
    await runWithOrganization(ORG_B, () => Claim.aggregate([{ $group: { _id: "$status" } }]));
    const [[, pipeline]] = calls;
    expect(String(pipeline[0].$match.organization)).toBe(ORG_B);
    expect(pipeline[1]).toEqual({ $group: { _id: "$status" } });
  });

  it("stamps new documents with the current hospital", async () => {
    await runWithOrganization(ORG_A, async () => {
      await Claim.create({ claimId: "C3", payer: "P", procedure: "Q" });
      await Notification.insertMany([{ userId: ORG_B, message: "hi" }]);
    });
    expect(String(calls[0][1].organization)).toBe(ORG_A);
    expect(String(calls[1][1][0].organization)).toBe(ORG_A);
  });

  it("leaves queries alone outside a request and respects an explicit organization", async () => {
    await Claim.find({ status: "UPLOADED" });
    await runWithOrganization(ORG_A, () => Claim.find({ organization: ORG_B }));
    expect(calls[0][1]).toEqual({ status: "UPLOADED" });
    expect(String(calls[1][1].organization)).toBe(ORG_B);
  });

  it("keeps a document's own organization instead of overwriting it", async () => {
    await runWithOrganization(ORG_A, () => Notification.insertMany([{ userId: ORG_B, message: "x", organization: ORG_B }]));
    expect(String(calls[0][1][0].organization)).toBe(ORG_B);
  });

  it("puts the tenant match after stages that must come first", () => {
    const p = scopePipeline([{ $geoNear: { near: [0, 0] } }, { $limit: 1 }], ORG_A);
    expect(Object.keys(p[0])).toEqual(["$geoNear"]);
    expect(String(p[1].$match.organization)).toBe(ORG_A);
  });
});
