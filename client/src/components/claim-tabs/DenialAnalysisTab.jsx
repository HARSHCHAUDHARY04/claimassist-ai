import React from "react";
import { ListChecks, Lightbulb } from "lucide-react";
import { Field, EmptyPanel } from "./Shared";

const RESOLUTION_LABELS = {
  appeal: { text: "Appeal", style: "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300" },
  corrected_claim: { text: "Corrected claim", style: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300" },
  not_appealable: { text: "Not appealable", style: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};

export default function DenialAnalysisTab({ analysis }) {
  if (!analysis) return <EmptyPanel text='Run "Analyze Claim" to see denial analysis.' />;
  const d = analysis.denialInfo;
  const resolution = RESOLUTION_LABELS[d.resolution];
  return (
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <div className="card p-6">
        <div className="grid grid-cols-2 gap-6 mb-5">
          <Field label="Rejection Code" value={<span className="mono">{d.code}</span>} />
          <Field label="Rejection Category" value={d.category} />
          {resolution && (
            <Field
              label="Typical Resolution"
              value={<span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${resolution.style}`}>{resolution.text}</span>}
            />
          )}
          {d.appealPrior != null && (
            <Field
              label="Typical Overturn Likelihood"
              value={<span title="Illustrative prior for this rejection type, used for triage before analysis">{Math.round(d.appealPrior * 100)}%</span>}
            />
          )}
        </div>
        <p className="text-xs text-ink-400 dark:text-slate-400 mb-1.5">Explanation</p>
        <p className="text-sm text-ink-700 dark:text-slate-300 leading-relaxed">{d.explanation}</p>
      </div>

      {(d.recommendedAction || d.requiredDocuments?.length > 0) && (
        <div className="card p-6 space-y-5">
          {d.recommendedAction && (
            <div>
              <p className="flex items-center gap-1.5 text-xs font-medium text-ink-500 dark:text-slate-400 mb-1.5">
                <Lightbulb size={14} /> Recommended Next Step
              </p>
              <p className="text-sm text-ink-900 dark:text-slate-100 leading-relaxed">{d.recommendedAction}</p>
            </div>
          )}
          {d.requiredDocuments?.length > 0 && (
            <div>
              <p className="flex items-center gap-1.5 text-xs font-medium text-ink-500 dark:text-slate-400 mb-2">
                <ListChecks size={14} /> Documents to Gather
              </p>
              <ul className="space-y-1.5">
                {d.requiredDocuments.map((doc) => (
                  <li key={doc} className="flex gap-2 text-sm text-ink-700 dark:text-slate-300">
                    <span className="mt-2 h-1.5 w-1.5 rounded-full bg-brand-500 shrink-0" />
                    {doc}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-ink-400 dark:text-slate-500 italic">
            Demo guidance based on a simplified denial-code dictionary. Always check the payer's remark codes.
          </p>
        </div>
      )}
    </div>
  );
}
