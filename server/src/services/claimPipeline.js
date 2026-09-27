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

// Runs one policy through retrieval -> requirement extraction -> matching ->
// scoring for a claim whose clinical evidence has already been extracted.
// Shared by "Analyze Claim" and the multi-policy comparison.
async function evaluatePolicy({ claim, policyId, denialInfo, clinicalEvidence }) {
  const query = `What medical necessity requirements apply to ${claim.procedure}${
    denialInfo?.category ? ` given a denial for ${denialInfo.category}` : ""
  }?`;
  const policySections = await ai.retrievePolicy({ policyId, query, topK: 6 });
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
