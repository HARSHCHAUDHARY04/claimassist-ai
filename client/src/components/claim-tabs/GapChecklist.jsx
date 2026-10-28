import React from "react";
import { motion } from "framer-motion";
import { ClipboardList, TrendingUp, CheckCircle2 } from "lucide-react";
import StatusBadge from "../StatusBadge";

// "What to collect next": each unmet requirement, the documents that would
// satisfy it, and how far the appealability score would move if it did.
export default function GapChecklist({ advice }) {
  if (!advice) return null;

  if (!advice.gaps.length) {
    return (
      <div className="card p-5 flex items-center gap-3">
        <CheckCircle2 size={20} className="text-green-600 dark:text-green-400 shrink-0" />
        <p className="text-sm text-ink-700 dark:text-slate-300">
          Every extracted policy requirement has supporting documentation. No evidence gaps to fix.
        </p>
      </div>
    );
  }

  const totalGain = Math.round((advice.scoreIfAllResolved - advice.baselineScore) * 10) / 10;

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-4 border-b border-surface-border dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
            <ClipboardList size={16} /> Fix the Gaps
          </h3>
          <p className="text-xs text-ink-500 dark:text-slate-400 mt-0.5">
            {advice.gaps.length} requirement{advice.gaps.length === 1 ? "" : "s"} missing or only partly documented, biggest score gain first.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-ink-500 dark:text-slate-400 tabular-nums">{advice.baselineScore}</span>
          <TrendingUp size={15} className="text-green-600 dark:text-green-400" />
          <span className="font-semibold text-ink-900 dark:text-white tabular-nums">{advice.scoreIfAllResolved}</span>
          <span className="text-xs text-green-700 dark:text-green-400 tabular-nums">(+{totalGain})</span>
          <StatusBadge status={advice.classificationIfAllResolved} />
        </div>
      </div>

      <ol className="divide-y divide-surface-border dark:divide-slate-800">
        {advice.gaps.map((gap, i) => (
          <motion.li
            key={gap.requirementId}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
            className="px-5 py-4 grid md:grid-cols-[1fr_auto] gap-3"
          >
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <StatusBadge status={gap.status} />
                <span className="text-xs text-ink-400 dark:text-slate-500">
                  {gap.section}{gap.page ? `, Page ${gap.page}` : ""}
                </span>
              </div>
              <p className="text-sm text-ink-900 dark:text-slate-100 mb-2">{gap.requirement}</p>
              <p className="text-xs font-medium text-ink-500 dark:text-slate-400 mb-1">Collect:</p>
              <ul className="space-y-1">
                {gap.recommendedDocuments.map((doc) => (
                  <li key={doc} className="flex gap-2 text-sm text-ink-700 dark:text-slate-300">
                    <input type="checkbox" className="mt-1 accent-brand-600" aria-label={doc} />
                    <span>{doc}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="md:text-right md:min-w-[7rem]">
              <p className="text-xs text-ink-400 dark:text-slate-500">If resolved</p>
              <p className="text-lg font-display font-semibold text-ink-900 dark:text-white tabular-nums">{gap.scoreIfResolved}</p>
              <p className="text-xs font-medium text-green-700 dark:text-green-400 tabular-nums">+{gap.scoreDelta} pts</p>
            </div>
          </motion.li>
        ))}
      </ol>

      {advice.denialDocuments?.length > 0 && (
        <div className="px-5 py-3 border-t border-surface-border dark:border-slate-800 bg-surface-muted/60 dark:bg-slate-800/40">
          <p className="text-xs font-medium text-ink-500 dark:text-slate-400 mb-1">Also expected for this rejection reason:</p>
          <p className="text-xs text-ink-700 dark:text-slate-300">{advice.denialDocuments.join(" · ")}</p>
        </div>
      )}
      <p className="px-5 py-2.5 text-xs text-ink-400 dark:text-slate-500 italic border-t border-surface-border dark:border-slate-800">{advice.note}</p>
    </div>
  );
}
