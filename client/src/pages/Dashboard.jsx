import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { FileText, AlertTriangle, TrendingUp, FileCheck2, IndianRupee, CheckCircle2, Clock, Sparkles, BadgeIndianRupee, Upload, BookOpen, Stethoscope } from "lucide-react";
import DashboardLayout from "../layouts/DashboardLayout";
import StatCard from "../components/StatCard";
import UpcomingDeadlines from "../components/UpcomingDeadlines";
import { SkeletonStatCard, SkeletonCard } from "../components/Skeletons";
import { ChartCard, ClaimsByStatusChart, DenialCodeDistributionChart, RecoveryByMonthChart, AppealsOverTimeChart } from "../components/charts/ChartComponents";
import api, { errorMessage } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";

const WORKFLOW_STEPS = [
  { title: "Upload claim", desc: "Rejection letter or batch CSV", icon: Upload, to: "/claims" },
  { title: "Add policy", desc: "Insurer guideline PDF", icon: BookOpen, to: "/policies" },
  { title: "Add clinical notes", desc: "PDF or scanned image", icon: Stethoscope, to: "/clinical-documents" },
  { title: "Analyze & appeal", desc: "Score, review, approve", icon: FileCheck2, to: "/appeals" },
];

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [loadingDemo, setLoadingDemo] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();

  async function loadStats() {
    try {
      const res = await api.get("/dashboard/stats");
      setStats(res.data.data);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  useEffect(() => {
    loadStats();
  }, []);

  async function handleLoadDemoCase() {
    setLoadingDemo(true);
    try {
      const res = await api.post("/claims/demo");
      const { claim, claims = [] } = res.data.data;
      toast.success(
        claims.length > 1
          ? `${claims.length} demo cases loaded (${claims.join(", ")}). Opening ${claim.claimId}.`
          : `Demo case ${claim.claimId} loaded.`
      );
      navigate(`/claims/${claim.claimId}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingDemo(false);
    }
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = user?.name ? user.name.split(" ")[0] : "";

  return (
    <DashboardLayout title="Dashboard">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative overflow-hidden rounded-2xl mb-6 p-6 sm:p-7 bg-gradient-to-br from-brand-600 via-brand-700 to-violet-700 text-white shadow-lg shadow-brand-900/10"
      >
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
        <div className="pointer-events-none absolute left-1/3 -bottom-28 h-56 w-56 rounded-full bg-violet-400/25 blur-2xl" aria-hidden="true" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-brand-100">
              {greeting}{firstName ? `, ${firstName}` : ""} 👋
            </p>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              Turn rejected claims into evidence-backed appeals
            </h2>
            <p className="mt-2 text-sm text-brand-100 max-w-xl">
              Upload the rejection letter, the insurer’s policy and the doctor’s notes. ClaimAssist checks every requirement and drafts a cited appeal.
            </p>
          </div>
          {user?.role === "admin" && (
            <button
              onClick={handleLoadDemoCase}
              disabled={loadingDemo}
              className="btn bg-white text-brand-700 shadow-md hover:bg-brand-50 hover:shadow-lg"
            >
              <Sparkles size={15} className={loadingDemo ? "animate-spin" : ""} />
              {loadingDemo ? "Loading demo case…" : "Load Demo Case"}
            </button>
          )}
        </div>
        <div className="relative mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {WORKFLOW_STEPS.map((s, i) => (
            <motion.button
              key={s.title}
              type="button"
              onClick={() => navigate(s.to)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.07 }}
              whileHover={{ y: -2 }}
              className="group text-left rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/20 backdrop-blur-sm px-4 py-3 transition-colors"
            >
              <div className="flex items-center gap-2">
                <span className="h-7 w-7 rounded-lg bg-white/20 flex items-center justify-center">
                  <s.icon size={15} />
                </span>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-100">Step {i + 1}</span>
              </div>
              <p className="mt-2 text-sm font-semibold">{s.title}</p>
              <p className="text-xs text-brand-100/90">
                {s.desc} <span className="inline-block transition-transform group-hover:translate-x-0.5">→</span>
              </p>
            </motion.button>
          ))}
        </div>
      </motion.div>

      {error && (
        <div className="mb-5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>
      )}

      {!stats ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {Array.from({ length: 8 }).map((_, i) => <SkeletonStatCard key={i} />)}
          </div>
          <div className="grid lg:grid-cols-2 gap-5">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} lines={4} />)}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard label="Total Claims" value={stats.totalClaims} icon={FileText} accent="brand" onClick={() => navigate("/claims")} />
            <StatCard label="Claims Denied" value={stats.deniedClaims} icon={AlertTriangle} accent="red" onClick={() => navigate("/claims")} />
            <StatCard label="Potentially Appealable" value={stats.appealableClaims} icon={TrendingUp} accent="green" onClick={() => navigate("/claims?appealability=Strong")} />
            <StatCard label="Appeals Generated" value={stats.appealsGenerated} icon={FileCheck2} accent="violet" onClick={() => navigate("/appeals")} />
            <StatCard
              label="Potential Recovery"
              value={stats.potentialRecovery}
              prefix="₹"
              icon={IndianRupee}
              accent="green"
              onClick={() => navigate("/analytics")}
            />
            <StatCard label="Appeals Approved" value={stats.appealsApproved} icon={CheckCircle2} accent="green" onClick={() => navigate("/appeals?status=APPROVED")} />
            <StatCard label="Appeals Pending Review" value={stats.appealsPending} icon={Clock} accent="amber" onClick={() => navigate("/appeals?status=UNDER_REVIEW")} />
            <StatCard
              label="Recovered to Date"
              value={stats.outcomes?.totalRecovered || 0}
              prefix="₹"
              icon={BadgeIndianRupee}
              accent="green"
              onClick={() => navigate("/analytics")}
            />
          </div>

          {stats.upcomingDeadlines && (
            <div className="mb-6">
              <UpcomingDeadlines items={stats.upcomingDeadlines} onOpenClaim={(id) => navigate(`/claims/${id}`)} />
            </div>
          )}

          <div className="grid lg:grid-cols-2 gap-5">
            {[
              {
                title: "Claims by Status",
                sub: "Click a bar to view those claims",
                node: <ClaimsByStatusChart data={stats.claimsByStatus} onBarClick={(status) => navigate(`/claims?status=${encodeURIComponent(status)}`)} />,
              },
              {
                title: "Rejection Codes Distribution",
                sub: stats.denialCodeDistribution.length ? "Click a slice to view matching claims" : undefined,
                node: stats.denialCodeDistribution.length ? (
                  <DenialCodeDistributionChart data={stats.denialCodeDistribution} onSliceClick={(code) => navigate(`/claims?q=${encodeURIComponent(code)}`)} />
                ) : (
                  <EmptyState />
                ),
              },
              {
                title: "Potential Recovery by Month",
                node: stats.recoveryByMonth.length ? <RecoveryByMonthChart data={stats.recoveryByMonth} /> : <EmptyState />,
              },
              {
                title: "Appeals Generated Over Time",
                node: stats.appealsOverTime.length ? <AppealsOverTimeChart data={stats.appealsOverTime} /> : <EmptyState />,
              },
            ].map((c, i) => (
              <motion.div
                key={c.title}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06, duration: 0.3 }}
              >
                <ChartCard title={c.title}>{c.node}</ChartCard>
              </motion.div>
            ))}
          </div>
        </>
      )}
    </DashboardLayout>
  );
}

function EmptyState() {
  return (
    <div className="h-full flex items-center justify-center text-sm text-ink-400">
      No data yet — try "Load Demo Case" to get started.
    </div>
  );
}
