const Claim = require("../models/Claim");
const Appeal = require("../models/Appeal");
const asyncHandler = require("../utils/asyncHandler");
const { deadlineStatus, DEADLINE_CLOSED_STATUSES } = require("../utils/deadline");
const { summarizeOutcomes } = require("../utils/outcomes");

const DEADLINE_LOOKAHEAD_DAYS = 30;

// Open claims whose appeal deadline is past or within the lookahead window, soonest first.
async function getUpcomingDeadlines(now = new Date()) {
  const horizon = new Date(now.getTime() + DEADLINE_LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);
  const claims = await Claim.find({
    deletedAt: null,
    status: { $nin: [...DEADLINE_CLOSED_STATUSES] },
    appealDeadline: { $ne: null, $lte: horizon },
  })
    .sort({ appealDeadline: 1 })
    .limit(8)
    .select("claimId patientName payer amount status appealDeadline");
  return claims.map((c) => ({ ...c.toObject(), deadline: deadlineStatus(c, now) }));
}

async function getOutcomeSummary() {
  const rows = await Appeal.aggregate([
    { $match: { outcome: { $in: ["PENDING", "WON", "PARTIAL", "LOST"] } } },
    // Join on claim ID *and* hospital: two hospitals may use the same claim ID.
    {
      $lookup: {
        from: "claims",
        let: { cid: "$claimId", org: "$organization" },
        pipeline: [{ $match: { $expr: { $and: [{ $eq: ["$claimId", "$$cid"] }, { $eq: ["$organization", "$$org"] }] } } }],
        as: "claim",
      },
    },
    { $unwind: { path: "$claim", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        outcome: 1,
        recoveredAmount: 1,
        amount: "$claim.amount",
        denialCode: "$claim.denialCode",
        payer: "$claim.payer",
        classification: "$claim.appealabilityClassification",
        score: "$claim.appealabilityScore",
        claimId: 1,
      },
    },
  ]);
  return summarizeOutcomes(rows);
}

const getStats = asyncHandler(async (req, res) => {
  // All independent, so run them concurrently: on a remote database each
  // round trip can take hundreds of ms, and sequential awaits add up.
  const [
    totalClaims,
    deniedClaims,
    appealableClaims,
    appealsGenerated,
    appealsApproved,
    appealsPending,
    potentialRecoveryAgg,
    totalDeniedAmountAgg,
    claimsByStatus,
    denialCodeDistribution,
    recoveryByMonth,
    appealsOverTime,
    upcomingDeadlines,
    outcomes,
  ] = await Promise.all([
    Claim.countDocuments({}),
    Claim.countDocuments({ denialCode: { $exists: true, $ne: null } }),
    Claim.countDocuments({ appealabilityClassification: { $in: ["Strong", "Moderate"] } }),
    Appeal.countDocuments({}),
    Appeal.countDocuments({ status: "APPROVED" }),
    Appeal.countDocuments({ status: { $in: ["DRAFT", "UNDER_REVIEW"] } }),
    Claim.aggregate([
      { $match: { appealabilityClassification: { $in: ["Strong", "Moderate"] } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Claim.aggregate([
      { $match: { denialCode: { $ne: null } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Claim.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $project: { status: "$_id", count: 1, _id: 0 } },
    ]),
    Claim.aggregate([
      { $match: { denialCode: { $ne: null } } },
      { $group: { _id: "$denialCode", count: { $sum: 1 } } },
      { $project: { denialCode: "$_id", count: 1, _id: 0 } },
    ]),
    Claim.aggregate([
      { $match: { appealabilityClassification: { $in: ["Strong", "Moderate"] } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          total: { $sum: "$amount" },
        },
      },
      { $project: { month: "$_id", total: 1, _id: 0 } },
      { $sort: { month: 1 } },
    ]),
    Appeal.aggregate([
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          count: { $sum: 1 },
        },
      },
      { $project: { month: "$_id", count: 1, _id: 0 } },
      { $sort: { month: 1 } },
    ]),
    getUpcomingDeadlines(),
    getOutcomeSummary(),
  ]);
  const potentialRecovery = potentialRecoveryAgg[0]?.total || 0;
  const totalDeniedAmount = totalDeniedAmountAgg[0]?.total || 0;

  res.json({
    success: true,
    data: {
      upcomingDeadlines,
      outcomes,
      totalClaims,
      deniedClaims,
      appealableClaims,
      appealsGenerated,
      appealsApproved,
      appealsPending,
      potentialRecovery,
      totalDeniedAmount,
      claimsByStatus,
      denialCodeDistribution,
      recoveryByMonth,
      appealsOverTime,
    },
  });
});

const exportStatsCSV = asyncHandler(async (req, res) => {
  const [totalClaims, deniedClaims, appealableClaims, appealsGenerated, appealsApproved, appealsPending] =
    await Promise.all([
      Claim.countDocuments({}),
      Claim.countDocuments({ denialCode: { $exists: true, $ne: null } }),
      Claim.countDocuments({ appealabilityClassification: { $in: ["Strong", "Moderate"] } }),
      Appeal.countDocuments({}),
      Appeal.countDocuments({ status: "APPROVED" }),
      Appeal.countDocuments({ status: { $in: ["DRAFT", "UNDER_REVIEW"] } }),
    ]);

  const potentialRecoveryAgg = await Claim.aggregate([
    { $match: { appealabilityClassification: { $in: ["Strong", "Moderate"] } } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  const potentialRecovery = potentialRecoveryAgg[0]?.total || 0;

  const denialCodeDistribution = await Claim.aggregate([
    { $match: { denialCode: { $ne: null } } },
    { $group: { _id: "$denialCode", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  const outcomes = await getOutcomeSummary();

  const lines = [
    "Metric,Value",
    `Total Claims,${totalClaims}`,
    `Denied Claims,${deniedClaims}`,
    `Appealable Claims,${appealableClaims}`,
    `Appeals Generated,${appealsGenerated}`,
    `Appeals Approved,${appealsApproved}`,
    `Appeals Pending Review,${appealsPending}`,
    `Potential Recovery (INR),${potentialRecovery.toFixed(2)}`,
    "",
    "Denial Code,Occurrences",
    ...denialCodeDistribution.map((d) => `"${d._id}",${d.count}`),
    "",
    "Appeal Outcomes,Value",
    `Decided,${outcomes.decided}`,
    `Won,${outcomes.won}`,
    `Partially Won,${outcomes.partial}`,
    `Lost,${outcomes.lost}`,
    `Awaiting Payer,${outcomes.pending}`,
    `Win Rate (%),${outcomes.winRate ?? ""}`,
    `Total Recovered (INR),${outcomes.totalRecovered.toFixed(2)}`,
    `Score vs win correlation (r),${outcomes.scoreVsOutcome.winCorrelation ?? ""}`,
    "",
    "Denial Code,Decided,Wins,Win Rate (%)",
    ...outcomes.byDenialCode.map((g) => `"${g.key}",${g.decided},${g.wins},${g.winRate ?? ""}`),
  ];

  const csvContent = lines.join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="analytics-summary.csv"');
  res.status(200).send(csvContent);
});

module.exports = { getStats, exportStatsCSV };
