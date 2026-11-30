import React from "react";
import { motion } from "framer-motion";
import { ListOrdered, X, AlertCircle } from "lucide-react";
import DeadlineBadge from "./DeadlineBadge";
import { formatINR } from "../utils/format";

const RESOLUTION_LABEL = {
  appeal: "Appeal",
  corrected_claim: "Corrected claim",
  not_appealable: "Not appealable",
};

// Triage view after a batch upload: new claims ranked by estimated
// recoverable dollars (denial-code overturn likelihood x amount).
export default function BatchUploadResults({ result, onOpenClaim, onClose, onAnalyzeAll, analyzing }) {
  const { created, skipped, totalRows } = result;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="card mb-6 overflow-hidden">
      <div className="px-5 py-3 border-b border-surface-border dark:border-slate-800 flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
            <ListOrdered size={16} /> Batch Triage
          </h3>
          <p className="text-xs text-ink-500 dark:text-slate-400 mt-0.5">
            {created.length} of {totalRows} rows imported, ranked by estimated recoverable amount. Start at the top.
          </p>
        </div>
        <div className="flex items-center gap-1">
          {onAnalyzeAll && (
            <button onClick={onAnalyzeAll} disabled={analyzing} className="btn-secondary text-xs h-8 px-2">
              Analyze all {created.length}
            </button>
          )}
          <button onClick={onClose} className="p-1.5 rounded-md text-ink-500 dark:text-slate-400 hover:bg-surface-muted dark:hover:bg-slate-800" aria-label="Close batch results">
            <X size={15} />
          </button>
        </div>
      </div>

      {created.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="bg-surface-muted dark:bg-slate-800/60 text-left text-xs text-ink-500 dark:text-slate-400 uppercase tracking-wide">
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-4 py-2 font-medium">Claim</th>
                <th className="px-4 py-2 font-medium">Rejection</th>
                <th className="px-4 py-2 font-medium">Next Step</th>
                <th className="px-4 py-2 font-medium text-right">Amount</th>
                <th className="px-4 py-2 font-medium text-right" title="Typical overturn likelihood for the rejection reason × amount">Est. Recoverable</th>
                <th className="px-4 py-2 font-medium">Due</th>
              </tr>
            </thead>
            <tbody>
              {created.map((c, i) => (
                <tr
                  key={c.claimId}
                  onClick={() => onOpenClaim(c.claimId)}
                  className="border-t border-surface-border dark:border-slate-800 hover:bg-surface-muted/60 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <td className="px-4 py-2.5 text-ink-400 dark:text-slate-500 tabular-nums">{i + 1}</td>
                  <td className="px-4 py-2.5">
                    <p className="mono font-medium text-ink-900 dark:text-slate-100">{c.claimId}</p>
                    <p className="text-xs text-ink-500 dark:text-slate-400">{c.payer} · {c.procedure}</p>
                  </td>
                  <td className="px-4 py-2.5">
                    <p className="mono text-ink-900 dark:text-slate-100">{c.denialCode || "—"}</p>
                    {c.denialCategory && <p className="text-xs text-ink-500 dark:text-slate-400">{c.denialCategory}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-ink-700 dark:text-slate-300">{RESOLUTION_LABEL[c.resolution] || "Review"}</td>
                  <td className="px-4 py-2.5 text-right text-ink-700 dark:text-slate-300 tabular-nums">{formatINR(c.amount)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-ink-900 dark:text-white tabular-nums">{formatINR(c.priorityScore)}</td>
                  <td className="px-4 py-2.5"><DeadlineBadge deadline={c.deadline} date={c.appealDeadline} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {skipped.length > 0 && (
        <div className="px-5 py-3 border-t border-surface-border dark:border-slate-800 bg-amber-50/60 dark:bg-amber-950/20">
          <p className="flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 mb-1.5">
            <AlertCircle size={13} /> {skipped.length} row{skipped.length === 1 ? "" : "s"} skipped
          </p>
          <ul className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
            {skipped.map((s) => (
              <li key={`${s.row}-${s.claimId}`}>Row {s.row}{s.claimId ? ` (${s.claimId})` : ""}: {s.reason}</li>
            ))}
          </ul>
        </div>
      )}
    </motion.div>
  );
}
