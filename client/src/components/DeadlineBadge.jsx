import React from "react";
import { CalendarClock } from "lucide-react";
import { deadlineLabel } from "../utils/deadline";
import { formatDate } from "../utils/format";

const STYLES = {
  overdue: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300",
  urgent: "bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300",
  soon: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  ok: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

// Shows how long is left to file the appeal. Renders nothing once the
// appeal is submitted ("closed") or when no deadline is known.
export default function DeadlineBadge({ deadline, date, className = "" }) {
  const label = deadlineLabel(deadline);
  if (!label) return null;
  const title = date ? `Escalation deadline: ${formatDate(date, { timeZone: "UTC" })}` : undefined;
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${STYLES[deadline.level]} ${className}`}
    >
      <CalendarClock size={12} />
      {label}
    </span>
  );
}
