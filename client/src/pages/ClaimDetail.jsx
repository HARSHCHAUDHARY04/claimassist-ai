import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Sparkles, FileSearch, ArrowLeft, AlertCircle, Building2, IndianRupee } from "lucide-react";
import DashboardLayout from "../layouts/DashboardLayout";
import StatusBadge from "../components/StatusBadge";
import ScoreGauge from "../components/ScoreGauge";
import WorkflowTracker from "../components/WorkflowTracker";
import { formatINR } from "../utils/format";
import DeadlineBadge from "../components/DeadlineBadge";
import AnalysisProgress from "../components/AnalysisProgress";
import { SkeletonCard } from "../components/Skeletons";
import api, { errorMessage } from "../services/api";
import { useToast } from "../context/ToastContext";

import OverviewTab from "../components/claim-tabs/OverviewTab";
import DenialAnalysisTab from "../components/claim-tabs/DenialAnalysisTab";
import PolicyEvidenceTab from "../components/claim-tabs/PolicyEvidenceTab";
import ClinicalEvidenceTab from "../components/claim-tabs/ClinicalEvidenceTab";
import AIAnalysisTab from "../components/claim-tabs/AIAnalysisTab";
import AppealTab from "../components/claim-tabs/AppealTab";
import DocumentsTab from "../components/claim-tabs/DocumentsTab";
import HistoryTab from "../components/claim-tabs/HistoryTab";
import ChatTab from "../components/claim-tabs/ChatTab";
import ComparePoliciesTab from "../components/claim-tabs/ComparePoliciesTab";

const TABS = [
  "Overview", "Rejection Analysis", "Policy Evidence", "Clinical Evidence",
  "AI Analysis", "Ask AI", "Compare Policies", "Appeal", "Documents", "History",
];

export default function ClaimDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [claim, setClaim] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [appeal, setAppeal] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [clinicalDoc, setClinicalDoc] = useState(null);
  const [tab, setTab] = useState(mapTab(searchParams.get("tab")));
  const [error, setError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);

  function mapTab(param) {
    if (param === "ai-analysis") return "AI Analysis";
    if (param === "appeal") return "Appeal";
    if (param === "ask") return "Ask AI";
    if (param === "compare") return "Compare Policies";
    return "Overview";
  }

  async function load() {
    try {
      const c = await api.get(`/claims/${id}`);
      const claimData = c.data.data;
      setClaim(claimData);
      // Independent lookups: fetch together so a slow database doesn't make
      // the page wait for each one in turn. A missing piece is just null.
      const [a, appeals, docRes, polRes] = await Promise.allSettled([
        api.get(`/claims/${id}/analysis`),
        api.get(`/appeals?claimId=${id}`),
        api.get(`/clinical-documents?claimId=${id}`),
        api.get(`/policies`),
      ]);
      setAnalysis(a.status === "fulfilled" ? a.value.data.data : null);
      setAppeal(appeals.status === "fulfilled" ? appeals.value.data.data[0] || null : null);
      setClinicalDoc(docRes.status === "fulfilled" ? docRes.value.data.data[0] || null : null);
      // Same insurer-name comparison as the server: ignore case and punctuation.
      const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      setPolicy(
        polRes.status === "fulfilled"
          ? polRes.value.data.data.find((p) => norm(p.payer) === norm(claimData.payer)) || null
          : null
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleAnalyze() {
    setAnalyzing(true);
    setError("");
    try {
      await api.post(`/claims/${id}/analyze`, {});
      await load();
      toast.success("Claim analyzed — appealability score is ready.");
      setTab("AI Analysis");
    } catch (err) {
      toast.error(errorMessage(err));
      setError(errorMessage(err));
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleGenerateAppeal() {
    setGenerating(true);
    setError("");
    try {
      await api.post(`/claims/${id}/generate-appeal`);
      await load();
      toast.success("Appeal draft generated.");
      navigate(`/appeals/${id}/review`);
    } catch (err) {
      toast.error(errorMessage(err));
      setError(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  }

  if (!claim) {
    return (
      <DashboardLayout title="Claim Detail">
        {error ? <p className="text-red-600 dark:text-red-400 text-sm">{error}</p> : <div className="grid sm:grid-cols-2 gap-4"><SkeletonCard lines={4} /><SkeletonCard lines={4} /></div>}
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title={`Claim ${claim.claimId}`}>
      <button onClick={() => navigate("/claims")} className="flex items-center gap-1.5 text-sm text-ink-500 dark:text-slate-400 hover:text-ink-900 dark:hover:text-white mb-4 transition-colors">
        <ArrowLeft size={15} /> Back to Claims
      </button>

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="relative overflow-hidden rounded-2xl mb-5 p-5 sm:p-6 bg-gradient-to-br from-brand-600 via-brand-700 to-violet-700 text-white shadow-lg shadow-brand-900/10"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
        <div className="pointer-events-none absolute right-40 -bottom-24 h-48 w-48 rounded-full bg-violet-400/20 blur-2xl" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-brand-100/80">{claim.claimId}</p>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">{claim.patientName || "Unnamed patient"}</h2>
            <p className="mt-1 text-sm text-brand-100 max-w-xl">{claim.procedure}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <span className="inline-flex items-center gap-1.5 text-brand-50"><Building2 size={15} className="opacity-80" /> {claim.payer}</span>
              {claim.amount != null && (
                <span className="inline-flex items-center gap-1.5 font-semibold"><IndianRupee size={15} className="opacity-80" /> {formatINR(claim.amount).replace("₹", "")}</span>
              )}
              {claim.denialCode && (
                <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold tracking-wide ring-1 ring-white/25">{claim.denialCode}</span>
              )}
            </div>
          </div>
          {analysis?.appealability?.score != null && (
            <div className="flex items-center gap-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 px-4 py-3 text-ink-900 shadow-sm">
              <ScoreGauge score={analysis.appealability.score} classification={analysis.appealability.classification} size={76} label={false} />
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500 dark:text-slate-400">Appealability</p>
                <div className="mt-1"><StatusBadge status={analysis.appealability.classification} /></div>
              </div>
            </div>
          )}
        </div>
      </motion.div>

      <WorkflowTracker
        steps={[
          { label: "Claim uploaded", done: true, hint: "Rejection letter parsed" },
          { label: "Policy indexed", done: Boolean(policy?.indexed), hint: policy?.indexed ? "Ready for search" : "Upload insurer policy", onClick: () => navigate("/policies") },
          { label: "Clinical notes", done: Boolean(clinicalDoc), hint: clinicalDoc ? "Linked to claim" : "Upload doctor’s notes", onClick: () => navigate("/clinical-documents") },
          { label: "Analyzed", done: Boolean(analysis), hint: analysis ? "Requirements matched" : "Run Analyze Claim" },
          { label: "Appeal drafted", done: Boolean(appeal), hint: appeal ? "Draft ready" : "Generate Appeal" },
          { label: "Approved", done: appeal?.status === "APPROVED", hint: appeal?.status === "APPROVED" ? "Second reviewer signed off" : "Needs a reviewer" },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <StatusBadge status={claim.status} />
          <DeadlineBadge deadline={claim.deadline} date={claim.appealDeadline} />
        </div>
        <div className="flex gap-2">
          <motion.button whileTap={{ scale: 0.97 }} onClick={handleAnalyze} disabled={analyzing} className="btn-secondary">
            <FileSearch size={15} className={analyzing ? "animate-pulse" : ""} />
            {analyzing ? "Analyzing…" : "Analyze Claim"}
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={handleGenerateAppeal}
            disabled={generating || !analysis}
            className="btn-primary"
            title={!analysis ? "Run Analyze Claim first" : ""}
          >
            <Sparkles size={15} className={generating ? "animate-pulse" : ""} />
            {generating ? "Generating…" : "Generate Appeal"}
          </motion.button>
        </div>
      </div>

      {error && (
        <div className="mb-5 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertCircle size={15} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      <AnalysisProgress active={analyzing} />

      <div className="flex gap-1 border-b border-surface-border dark:border-slate-800 mb-6 overflow-x-auto" role="tablist" aria-label="Claim Details Tabs">
        {TABS.map((t) => (
          <button
            key={t}
            id={`tab-${t.toLowerCase().replace(/\s+/g, "-")}`}
            role="tab"
            aria-selected={tab === t}
            aria-controls={`panel-${t.toLowerCase().replace(/\s+/g, "-")}`}
            onClick={() => setTab(t)}
            className={`relative px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
              tab === t ? "text-brand-700 dark:text-brand-400" : "text-ink-500 dark:text-slate-400 hover:text-ink-900 dark:hover:text-white"
            }`}
          >
            {t}
            {tab === t && (
              <motion.div layoutId="claim-tab-underline" className="absolute left-0 right-0 -bottom-px h-0.5 bg-brand-600 dark:bg-brand-400" transition={{ type: "spring", stiffness: 500, damping: 35 }} />
            )}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="tabpanel"
          id={`panel-${tab.toLowerCase().replace(/\s+/g, "-")}`}
          aria-labelledby={`tab-${tab.toLowerCase().replace(/\s+/g, "-")}`}
        >
          {tab === "Overview" && <OverviewTab claim={claim} onClaimUpdated={setClaim} />}
          {tab === "Rejection Analysis" && <DenialAnalysisTab analysis={analysis} />}
          {tab === "Policy Evidence" && <PolicyEvidenceTab analysis={analysis} />}
          {tab === "Clinical Evidence" && <ClinicalEvidenceTab analysis={analysis} />}
          {tab === "AI Analysis" && <AIAnalysisTab analysis={analysis} />}
          {tab === "Ask AI" && <ChatTab claimId={id} />}
          {tab === "Compare Policies" && <ComparePoliciesTab claimId={id} analysis={analysis} />}
          {tab === "Appeal" && <AppealTab appeal={appeal} navigate={navigate} claimId={id} />}
          {tab === "Documents" && <DocumentsTab claim={claim} policy={policy} clinicalDoc={clinicalDoc} />}
          {tab === "History" && <HistoryTab claim={claim} appeal={appeal} />}
        </motion.div>
      </AnimatePresence>
    </DashboardLayout>
  );
}
