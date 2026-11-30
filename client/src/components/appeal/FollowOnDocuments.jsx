import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Languages, Scale, Copy, Download, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react";
import api, { errorMessage } from "../../services/api";
import { useToast } from "../../context/ToastContext";

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Documents built from the same verified analysis as the appeal:
 * a Hindi copy of the letter, and — once the grievance has gone to the insurer —
 * a complaint to the Insurance Ombudsman.
 */
export default function FollowOnDocuments({ appeal, claimId, onUpdated }) {
  const toast = useToast();
  const [tab, setTab] = useState(appeal.ombudsmanContent ? "ombudsman" : "hindi");
  const [busy, setBusy] = useState(null);
  const [eligibility, setEligibility] = useState(appeal.ombudsmanEligibility || null);
  const canEscalate = appeal.status === "APPROVED" && Boolean(appeal.submittedAt);

  async function generate(kind) {
    setBusy(kind);
    try {
      const res = kind === "hindi"
        ? await api.post(`/appeals/${appeal._id}/translate`, { language: "hi" })
        : await api.post(`/appeals/${appeal._id}/ombudsman`);
      const data = res.data.data;
      if (kind === "ombudsman") setEligibility(data.eligibility);
      onUpdated?.({
        ...appeal,
        ...(kind === "hindi"
          ? { hindiContent: data.content, hindiGeneratedAt: data.generatedAt }
          : { ombudsmanContent: data.content, ombudsmanEligibility: data.eligibility, ombudsmanGeneratedAt: data.generatedAt }),
      });
      setTab(kind);
      toast.success(kind === "hindi" ? "Hindi copy ready." : "Ombudsman complaint drafted.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const content = tab === "hindi" ? appeal.hindiContent : appeal.ombudsmanContent;
  const filename = tab === "hindi" ? `${claimId}-appeal-hindi.txt` : `${claimId}-ombudsman-complaint.txt`;

  return (
    <div className="card p-5 mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-ink-900 dark:text-slate-100">Follow-on documents</h3>
          <p className="text-xs text-ink-400 dark:text-slate-400">Built from the same verified evidence — quotes and citations are kept word for word.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => generate("hindi")} disabled={Boolean(busy)} className="btn-secondary">
            {busy === "hindi" ? <Loader2 size={15} className="animate-spin" /> : <Languages size={15} />}
            {appeal.hindiContent ? "Regenerate Hindi copy" : "Hindi copy"}
          </button>
          <button
            onClick={() => generate("ombudsman")}
            disabled={Boolean(busy) || !canEscalate}
            title={canEscalate ? undefined : "Available after the approved grievance is marked as submitted to the insurer."}
            className="btn-secondary"
          >
            {busy === "ombudsman" ? <Loader2 size={15} className="animate-spin" /> : <Scale size={15} />}
            Ombudsman complaint
          </button>
        </div>
      </div>

      {!canEscalate && (
        <p className="text-xs text-ink-500 dark:text-slate-400 mb-3">
          The Insurance Ombudsman can be approached once the insurer rejects the grievance, pays only part of it, or does not
          reply within one month — so mark the approved appeal as submitted first.
        </p>
      )}

      {(appeal.hindiContent || appeal.ombudsmanContent) && (
        <>
          <div className="flex gap-1 border-b border-surface-border dark:border-slate-800 mb-3" role="tablist">
            {[["hindi", "Hindi copy", appeal.hindiContent], ["ombudsman", "Ombudsman complaint", appeal.ombudsmanContent]]
              .filter(([, , c]) => c)
              .map(([key, label]) => (
                <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                  className={`px-3 py-2 text-sm -mb-px border-b-2 ${tab === key ? "border-brand-600 text-brand-700 dark:text-brand-300" : "border-transparent text-ink-500 dark:text-slate-400"}`}>
                  {label}
                </button>
              ))}
          </div>

          {tab === "ombudsman" && eligibility && (
            <div className={`mb-3 rounded-lg border px-3 py-2 text-xs ${eligibility.eligible
              ? "border-green-200 bg-green-50 text-green-800 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-300"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"}`}>
              <p className="flex items-center gap-1.5 font-medium">
                {eligibility.eligible ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                {eligibility.eligible
                  ? `Eligible to file (${eligibility.trigger}). File by ${eligibility.filingDeadline ? new Date(eligibility.filingDeadline).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "—"}.`
                  : "Not yet eligible to file with the Ombudsman."}
              </p>
              {eligibility.reasons?.map((r) => <p key={r} className="mt-1">{r}</p>)}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.pre key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="whitespace-pre-wrap text-sm text-ink-700 dark:text-slate-300 font-sans leading-relaxed max-h-[26rem] overflow-y-auto rounded-lg bg-surface-muted dark:bg-slate-900 p-4">
              {content}
            </motion.pre>
          </AnimatePresence>
          <div className="flex gap-2 mt-3">
            <button className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(content); toast.success("Copied."); }}>
              <Copy size={15} /> Copy
            </button>
            <button className="btn-secondary" onClick={() => downloadText(filename, content)}>
              <Download size={15} /> Download .txt
            </button>
          </div>
        </>
      )}
    </div>
  );
}
