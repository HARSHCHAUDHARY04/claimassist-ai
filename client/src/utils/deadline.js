export function deadlineLabel({ level, daysLeft } = {}) {
  if (level === "overdue") return `Overdue ${Math.abs(daysLeft)}d`;
  if (daysLeft === 0) return "Due today";
  if (daysLeft === 1) return "Due tomorrow";
  if (["urgent", "soon", "ok"].includes(level)) return `Due in ${daysLeft}d`;
  return null;
}
