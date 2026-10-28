import React from "react";
import { CalendarClock, CheckCircle2 } from "lucide-react";
import DeadlineBadge from "./DeadlineBadge";
import { formatINR } from "../utils/format";

// Open claims whose appeal deadline has passed or is within 30 days.
export default function UpcomingDeadlines({ items, onOpenClaim }) {
  return (
    <div className="card p-5">
      <div className="mb-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
          <CalendarClock size={16} /> Upcoming Appeal Deadlines
        </h3>
        <p className="text-xs text-ink-400 dark:text-slate-400 mt-0.5">Overdue or due within 30 days, soonest first</p>
      </div>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-ink-500 dark:text-slate-400 py-3">
          <CheckCircle2 size={16} className="text-green-600 dark:text-green-400" /> Nothing due in the next 30 days.
        </p>
      ) : (
        <ul className="divide-y divide-surface-border dark:divide-slate-800">
          {items.map((c) => (
            <li key={c.claimId}>
              <button
                onClick={() => onOpenClaim(c.claimId)}
                className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-surface-muted/60 dark:hover:bg-slate-800/50 rounded-md px-1 -mx-1 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-ink-900 dark:text-slate-100 mono">{c.claimId}</p>
                  <p className="text-xs text-ink-500 dark:text-slate-400 truncate">
                    {c.payer}{c.patientName ? ` · ${c.patientName}` : ""} · {formatINR(c.amount)}
                  </p>
                </div>
                <DeadlineBadge deadline={c.deadline} date={c.appealDeadline} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
