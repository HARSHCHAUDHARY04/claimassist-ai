import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import DashboardLayout from "../layouts/DashboardLayout";
import StatCard from "../components/StatCard";
import TimeStudyPanel from "../components/TimeStudyPanel";
import { SkeletonStatCard, SkeletonCard } from "../components/Skeletons";
import { ChartCard, DenialCodeDistributionChart, RecoveryByMonthChart, AppealsOverTimeChart, ClaimsByStatusChart, WinRateChart, ScoreOutcomeChart } from "../components/charts/ChartComponents";
import api, { errorMessage } from "../services/api";
import { useToast } from "../context/ToastContext";
import { IndianRupee, TrendingUp, FileCheck2, CheckCircle2, Download, Loader2, Trophy, BadgeIndianRupee, Hourglass, Target } from "lucide-react";

export default function Analytics() {
  const [stats, setStats] = useState(null);
  const [exporting, setExporting] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/dashboard/stats").then((res) => setStats(res.data.data)).catch((err) => toast.error(errorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleExportCSV() {
    setExporting(true);
    try {
      const res = await api.get("/dashboard/export/csv", { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "analytics-summary.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success("Analytics summary exported to CSV.");
    } catch (err) {
      toast.error("Export failed: " + errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  if (!stats) {
    return (
      <DashboardLayout title="Analytics">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {Array.from({ length: 4 }).map((_, i) => <SkeletonStatCard key={i} />)}
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} lines={4} />)}
        </div>
      </DashboardLayout>
    );
  }

  const totalDenied = stats.claimsByStatus.reduce((sum, s) => sum + s.count, 0);

  return (
    <DashboardLayout title="Analytics">
      <div className="flex items-center justify-between gap-4 mb-5">
        <p className="text-sm text-ink-500 dark:text-slate-400">
          Executive recovery metrics, denial distributions, and workflow throughput.
        </p>
        <button
          onClick={handleExportCSV}
          disabled={exporting}
          className="btn-secondary text-xs flex items-center gap-1.5"
          title="Export analytics summary to CSV"
        >
          {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          {exporting ? "Exporting…" : "Export Summary (CSV)"}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Denied Amount Tracked" value={stats.totalDeniedAmount} prefix="₹" icon={IndianRupee} accent="red" onClick={() => navigate("/claims")} />
        <StatCard label="Potentially Recoverable" value={stats.potentialRecovery} prefix="₹" icon={TrendingUp} accent="green" onClick={() => navigate("/claims?appealability=Strong")} />
        <StatCard label="Appeals Generated" value={stats.appealsGenerated} icon={FileCheck2} accent="violet" onClick={() => navigate("/appeals")} />
        <StatCard label="Appeals Approved" value={stats.appealsApproved} icon={CheckCircle2} accent="green" onClick={() => navigate("/appeals?status=APPROVED")} />
      </div>

      <OutcomeSection outcomes={stats.outcomes} onViewAppeals={() => navigate("/appeals")} />
      <TimeStudyPanel />

      <div className="grid lg:grid-cols-2 gap-5">
        {[
          {
            title: "Rejections by Code",
            sub: `${totalDenied} total claims tracked — click a slice to view`,
            node: stats.denialCodeDistribution.length ? (
              <DenialCodeDistributionChart data={stats.denialCodeDistribution} onSliceClick={(code) => navigate(`/claims?q=${encodeURIComponent(code)}`)} />
            ) : <Empty />,
          },
          {
            title: "Claims by Status",
            sub: "Click a bar to view those claims",
            node: <ClaimsByStatusChart data={stats.claimsByStatus} onBarClick={(status) => navigate(`/claims?status=${encodeURIComponent(status)}`)} />,
          },
          { title: "Recovery by Month", node: stats.recoveryByMonth.length ? <RecoveryByMonthChart data={stats.recoveryByMonth} /> : <Empty /> },
          { title: "Appeal Volume Over Time", node: stats.appealsOverTime.length ? <AppealsOverTimeChart data={stats.appealsOverTime} /> : <Empty /> },
        ].map((c, i) => (
          <motion.div key={c.title} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06, duration: 0.3 }}>
            <ChartCard title={c.title} sub={c.sub}>{c.node}</ChartCard>
          </motion.div>
        ))}
      </div>
    </DashboardLayout>
  );
}

function OutcomeSection({ outcomes, onViewAppeals }) {
  if (!outcomes) return null;
  const hasDecided = outcomes.decided > 0;
  return (
    <section className="mb-6" aria-labelledby="outcomes-heading">
      <div className="flex items-baseline justify-between mb-3">
        <h2 id="outcomes-heading" className="text-sm font-semibold text-ink-900 dark:text-white">Appeal Outcomes</h2>
        <p className="text-xs text-ink-400 dark:text-slate-400">Recorded from insurer decisions on submitted grievances</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <StatCard
          label="Win Rate"
          value={hasDecided ? `${outcomes.winRate}%` : "—"}
          sub={hasDecided ? `${outcomes.won + outcomes.partial} of ${outcomes.decided} decided` : "No decisions yet"}
          icon={Trophy}
          accent="green"
          animateValue={false}
        />
        <StatCard label="Recovered" value={outcomes.totalRecovered} prefix="₹" icon={BadgeIndianRupee} accent="green" />
        <StatCard
          label="Recovery Rate"
          value={outcomes.recoveryRate != null ? `${outcomes.recoveryRate}%` : "—"}
          sub="Recovered ÷ billed, decided appeals"
          icon={Target}
          accent="brand"
          animateValue={false}
        />
        <StatCard label="Awaiting Insurer" value={outcomes.pending} icon={Hourglass} accent="amber" onClick={onViewAppeals} />
      </div>
      {hasDecided ? (
        <div className="grid lg:grid-cols-2 gap-5">
          <ChartCard title="Win Rate by Rejection Code" sub="Hover a bar for sample size">
            <WinRateChart data={outcomes.byDenialCode} />
          </ChartCard>
          <ChartCard title="Win Rate by Appealability" sub="Does the pre-submission score predict outcomes?">
            <WinRateChart data={outcomes.byClassification} />
          </ChartCard>
          <div className="lg:col-span-2">
            <ChartCard title="Score vs. Amount Recovered" sub={scoreSubtitle(outcomes.scoreVsOutcome)}>
              <ScoreOutcomeChart points={outcomes.scoreVsOutcome?.points} />
            </ChartCard>
          </div>
        </div>
      ) : (
        <div className="card p-6 text-center text-sm text-ink-400 dark:text-slate-400">
          No payer decisions recorded yet. On an approved appeal's review screen, mark it submitted and then record the outcome.
        </div>
      )}
    </section>
  );
}

function scoreSubtitle(s) {
  if (!s || !s.n) return "One dot per decided appeal";
  const r = s.recoveryCorrelation;
  if (r == null) return `${s.n} decided appeal${s.n === 1 ? "" : "s"} — correlation needs at least 3 with varied results`;
  const strength = Math.abs(r) >= 0.7 ? "strong" : Math.abs(r) >= 0.4 ? "moderate" : "weak";
  return `${s.n} decided appeals · Pearson r = ${r} (${strength} ${r >= 0 ? "positive" : "negative"}) between score and % recovered. A higher score is not a promise of approval.`;
}

function Empty() {
  return <div className="h-full flex items-center justify-center text-sm text-ink-400">No data yet.</div>;
}

