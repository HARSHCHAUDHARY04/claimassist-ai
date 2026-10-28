// Work-queue priority: expected recoverable rupees = likelihood x amount.
//
// Before a claim is analyzed, likelihood comes from the rejection reason's prior
// (how often that kind of rejection is typically overturned; see the AI
// service's denial_codes.py). Once the claim has an appealability score, that
// score replaces the prior.

const UNKNOWN_CODE_PRIOR = 0.4;

function computePriority({ amount, appealabilityScore, denialAppealPrior } = {}) {
  const rupees = Math.max(0, Number(amount) || 0);

  if (appealabilityScore !== null && appealabilityScore !== undefined && Number.isFinite(+appealabilityScore)) {
    const likelihood = Math.min(1, Math.max(0, +appealabilityScore / 100));
    return { priorityScore: Math.round(likelihood * rupees), priorityBasis: "appealability" };
  }

  const prior = Number.isFinite(+denialAppealPrior) && denialAppealPrior !== null
    ? Math.min(1, Math.max(0, +denialAppealPrior))
    : UNKNOWN_CODE_PRIOR;
  return { priorityScore: Math.round(prior * rupees), priorityBasis: "denial_code" };
}

module.exports = { computePriority };
