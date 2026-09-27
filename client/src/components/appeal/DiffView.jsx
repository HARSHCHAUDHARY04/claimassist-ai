import React, { useMemo } from "react";
import { diffLines, diffStats } from "../../utils/diff";

const LINE_STYLES = {
  add: "bg-green-50 text-green-900 dark:bg-green-950/40 dark:text-green-200 border-l-2 border-green-500",
  del: "bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200 border-l-2 border-red-500 line-through decoration-red-400/60",
  change: "bg-amber-50/60 dark:bg-amber-950/20 border-l-2 border-amber-400",
  same: "text-ink-500 dark:text-slate-400 border-l-2 border-transparent",
};

// Unified diff of two letter versions. Unchanged runs longer than
// 2 * CONTEXT lines are collapsed so the changes stand out.
const CONTEXT = 2;

function collapse(entries) {
  const out = [];
  let run = [];
  const flush = (isEdge) => {
    if (run.length > CONTEXT * 2 + 1) {
      const head = isEdge === "start" ? [] : run.slice(0, CONTEXT);
      const tail = isEdge === "end" ? [] : run.slice(-CONTEXT);
      out.push(...head, { type: "gap", count: run.length - head.length - tail.length }, ...tail);
    } else {
      out.push(...run);
    }
    run = [];
  };
  entries.forEach((e) => {
    if (e.type === "same") run.push(e);
    else {
      flush(out.length === 0 ? "start" : null);
      out.push(e);
    }
  });
  flush(out.length === 0 ? null : "end");
  return out;
}

export default function DiffView({ before, after, beforeLabel, afterLabel }) {
  const entries = useMemo(() => diffLines(before, after), [before, after]);
  const stats = diffStats(entries);
  const unchanged = stats.added + stats.removed + stats.changed === 0;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs mb-2">
        <span className="text-ink-500 dark:text-slate-400">{beforeLabel} → {afterLabel}</span>
        <span className="text-green-700 dark:text-green-400">+{stats.added} added</span>
        <span className="text-red-700 dark:text-red-400">−{stats.removed} removed</span>
        <span className="text-amber-700 dark:text-amber-400">~{stats.changed} changed</span>
      </div>
      {unchanged ? (
        <p className="text-sm text-ink-500 dark:text-slate-400 py-6 text-center">No differences.</p>
      ) : (
        <div className="rounded-lg border border-surface-border dark:border-slate-800 max-h-[28rem] overflow-y-auto text-sm leading-relaxed font-sans">
          {collapse(entries).map((e, i) =>
            e.type === "gap" ? (
              <div key={i} className="px-3 py-1 text-xs text-ink-400 dark:text-slate-500 bg-surface-muted dark:bg-slate-800/60 select-none">
                ⋯ {e.count} unchanged line{e.count === 1 ? "" : "s"}
              </div>
            ) : (
              <div key={i} className={`px-3 py-0.5 whitespace-pre-wrap ${LINE_STYLES[e.type]}`}>
                {e.type === "change"
                  ? e.segments.map((seg, j) => (
                      <span
                        key={j}
                        className={
                          seg.type === "add"
                            ? "bg-green-200/80 text-green-900 dark:bg-green-800/60 dark:text-green-100 rounded-sm"
                            : seg.type === "del"
                              ? "bg-red-200/80 text-red-900 dark:bg-red-800/60 dark:text-red-100 line-through rounded-sm"
                              : "text-ink-700 dark:text-slate-300"
                        }
                      >
                        {seg.text}
                      </span>
                    ))
                  : e.text || " "}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
