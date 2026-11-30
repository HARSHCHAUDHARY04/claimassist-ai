import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Cpu, X, CheckCircle2, AlertCircle, Loader2, Clock } from "lucide-react";
import api, { errorMessage } from "../services/api";

const POLL_MS = 2000;

const STATUS_ICON = {
  queued: <Clock size={13} className="text-ink-400" />,
  running: <Loader2 size={13} className="animate-spin text-brand-600" />,
  succeeded: <CheckCircle2 size={13} className="text-emerald-600" />,
  failed: <AlertCircle size={13} className="text-red-600" />,
  cancelled: <X size={13} className="text-ink-400" />,
};

// Live progress for a background batch analysis (POST /claims/analyze-batch).
// Polls the batch until every job has finished; the analysis keeps running on
// the server if this panel is closed or the page is left.
export default function BatchAnalysisProgress({ batchId, onClose, onFinished, onOpenClaim, canCancel }) {
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState("");
  const finishedRef = useRef(false);
  // Kept in a ref so a new callback from the parent doesn't restart polling.
  const onFinishedRef = useRef(onFinished);
  useEffect(() => { onFinishedRef.current = onFinished; }, [onFinished]);

  useEffect(() => {
    let alive = true;
    let timer = null;
    finishedRef.current = false;
    async function poll() {
      try {
        const res = await api.get(`/jobs/batches/${encodeURIComponent(batchId)}`);
        if (!alive) return;
        setBatch(res.data.data);
        setError("");
        if (res.data.data.finished) {
          if (!finishedRef.current) {
            finishedRef.current = true;
            onFinishedRef.current?.(res.data.data);
          }
          return;
        }
      } catch (err) {
        if (!alive) return;
        setError(errorMessage(err));
        if (err.response?.status === 404) return;
      }
      timer = setTimeout(poll, POLL_MS);
    }
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [batchId]);

  async function cancel() {
    try {
      await api.delete(`/jobs/batches/${encodeURIComponent(batchId)}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const pct = batch && batch.total ? Math.round((batch.done / batch.total) * 100) : 0;
  const c = batch?.counts || {};

  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="card mb-6 overflow-hidden" data-testid="batch-analysis">
      <div className="px-5 py-3 border-b border-surface-border dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
            <Cpu size={16} /> Batch analysis {batch?.finished ? "finished" : "in progress"}
          </h3>
          <p className="text-xs text-ink-500 dark:text-slate-400 mt-0.5">
            {batch
              ? `${batch.done} of ${batch.total} claims done · ${c.succeeded || 0} analysed${c.failed ? ` · ${c.failed} failed` : ""}${c.cancelled ? ` · ${c.cancelled} cancelled` : ""}`
              : "Starting…"}
            {batch && !batch.finished && " · keeps running if you leave this page"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {canCancel && batch && !batch.finished && (c.queued || 0) > 0 && (
            <button onClick={cancel} className="btn-secondary text-xs h-8 px-2">Cancel queued</button>
          )}
          <button onClick={onClose} className="p-1.5 rounded-md text-ink-500 dark:text-slate-400 hover:bg-surface-muted dark:hover:bg-slate-800" aria-label="Close batch analysis">
            <X size={15} />
          </button>
        </div>
      </div>
      <div className="px-5 pt-3">
        <div className="h-2 rounded-full bg-surface-muted dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full bg-brand-600 transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {error && <p className="px-5 pt-2 text-xs text-red-600">{error}</p>}
      {batch?.jobs?.length > 0 && (
        <ul className="px-5 py-3 max-h-56 overflow-y-auto divide-y divide-surface-border dark:divide-slate-800">
          {batch.jobs.map((j) => (
            <li key={j._id} className="py-1.5 flex items-center gap-2 text-xs">
              {STATUS_ICON[j.status]}
              <button className="font-mono text-brand-600 hover:underline" onClick={() => onOpenClaim?.(j.claimId)}>{j.claimId}</button>
              <span className="text-ink-500 dark:text-slate-400 truncate">
                {j.status === "succeeded" && j.result ? `${j.result.score} · ${j.result.classification}` : null}
                {j.status === "failed" ? j.error : null}
                {j.status === "queued" && j.attempts > 0 ? `retrying (${j.error || "temporary error"})` : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}
