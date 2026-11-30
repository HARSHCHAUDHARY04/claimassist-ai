const ai = require("./aiServiceClient");

const UNKNOWN_DENIAL = "Unknown / Unmapped Denial Code";

async function getDenialInfo(claim) {
  return claim.denialCode
    ? ai.getDenialCode(claim.denialCode)
    : { code: null, known: false, category: UNKNOWN_DENIAL, explanation: "No denial code on this claim." };
}

function isKnownDenial(denialInfo) {
  return denialInfo?.known ?? denialInfo?.category !== UNKNOWN_DENIAL;
}

// One focused query per evidence dimension the matcher checks. A single broad
// query can rank purpose/scope chunks above the actual criteria sections in a
// longer policy, so these make sure each criterion's chunk is retrieved.
const CRITERIA_QUERIES = [
  "How long must symptoms have persisted before surgery or admission?",
  "What conservative treatment such as physiotherapy or medication must be tried first?",
  "Must the records show conservative treatment failed or did not improve symptoms?",
  "What must the treating physician document as the clinical rationale?",
  // Non-spine conditions (cardiac, orthopaedic, maternity policies):
  "Which investigation or diagnostic reports such as ECG, X-ray, ultrasound or angiography must be on file?",
  "Is pre-authorisation required, and within how many hours must an emergency admission be intimated?",
  "What is the room rent limit per day and which room category is eligible?",
  "Are pre-existing diseases covered only if disclosed in the proposal form?",
];

// Merges several retrievals, keeping each chunk once at its best relevance.
async function retrieveCriteriaSections(policyId, query) {
  const batches = await Promise.all([
    ai.retrievePolicy({ policyId, query, topK: 6 }),
    ...CRITERIA_QUERIES.map((q) => ai.retrievePolicy({ policyId, query: q, topK: 2 })),
  ]);
  const byChunk = new Map();
  for (const chunk of batches.flat()) {
    const key = `${chunk.page}|${chunk.section}|${chunk.text}`;
    const existing = byChunk.get(key);
    if (!existing || chunk.relevance > existing.relevance) byChunk.set(key, chunk);
  }
  return [...byChunk.values()].sort((a, b) => b.relevance - a.relevance);
}

// Runs one policy through retrieval -> requirement extraction -> matching ->
// scoring for a claim whose clinical evidence has already been extracted.
// Shared by "Analyze Claim" and the multi-policy comparison.
async function evaluatePolicy({ claim, policyId, denialInfo, clinicalEvidence }) {
  const query = `What medical necessity requirements apply to ${claim.procedure}${
    denialInfo?.category ? ` given a denial for ${denialInfo.category}` : ""
  }?`;
  const policySections = await retrieveCriteriaSections(policyId, query);
  const requirements = await ai.extractRequirements({ policyChunks: policySections });
  const matchedRequirements = await ai.matchEvidence({ requirements, evidence: clinicalEvidence });
  const appealability = await ai.scoreAppealability({
    matchedRequirements,
    evidenceCompleteness: clinicalEvidence?.extractionCompleteness || 0,
    denialCodeKnown: isKnownDenial(denialInfo),
  });
  return { policySections, requirements, matchedRequirements, appealability };
}

module.exports = { getDenialInfo, isKnownDenial, evaluatePolicy };
