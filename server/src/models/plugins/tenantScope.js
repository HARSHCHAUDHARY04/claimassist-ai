const mongoose = require("mongoose");
const { currentOrganization } = require("../../utils/tenantContext");

// Multi-hospital isolation. Adds an `organization` field to the schema and,
// whenever a request is running for a hospital (see utils/tenantContext.js):
//   - every read, update and delete is filtered to that hospital;
//   - every new document is stamped with that hospital;
//   - every aggregation starts with a $match on that hospital.
// A query that already names an organization is left alone, so admin
// tooling can still be explicit.

const QUERY_OPS = [
  "countDocuments", "deleteMany", "deleteOne", "distinct", "estimatedDocumentCount",
  "find", "findOne", "findOneAndDelete", "findOneAndReplace", "findOneAndUpdate",
  "replaceOne", "updateMany", "updateOne",
];

function toObjectId(id) {
  return mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : id;
}

function scopeFilter(filter, organization) {
  if (!organization || !filter || Object.prototype.hasOwnProperty.call(filter, "organization")) return filter;
  return { ...filter, organization: toObjectId(organization) };
}

function scopePipeline(pipeline, organization) {
  if (!organization) return pipeline;
  const first = pipeline[0];
  if (first && first.$match && Object.prototype.hasOwnProperty.call(first.$match, "organization")) return pipeline;
  // $geoNear / $search must stay first; put the tenant match right after them.
  const pinned = first && (first.$geoNear || first.$search || first.$vectorSearch) ? 1 : 0;
  pipeline.splice(pinned, 0, { $match: { organization: toObjectId(organization) } });
  return pipeline;
}

function stampDoc(doc, organization) {
  if (organization && doc && !doc.organization) doc.organization = toObjectId(organization);
  return doc;
}

function tenantScope(schema) {
  if (!schema.path("organization")) {
    schema.add({ organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", index: true, default: null } });
  }

  schema.pre(QUERY_OPS, function scopeQuery() {
    const organization = currentOrganization();
    if (!organization) return;
    const filter = this.getFilter();
    if (!Object.prototype.hasOwnProperty.call(filter, "organization")) this.where({ organization: toObjectId(organization) });
  });

  schema.pre("aggregate", function scopeAggregate() {
    scopePipeline(this.pipeline(), currentOrganization());
  });

  schema.pre("validate", function stampOrganization() {
    stampDoc(this, currentOrganization());
  });

  schema.pre("insertMany", function stampMany(next, docs) {
    const organization = currentOrganization();
    if (Array.isArray(docs)) docs.forEach((d) => stampDoc(d, organization));
    next();
  });
}

module.exports = { tenantScope, scopeFilter, scopePipeline, stampDoc };
