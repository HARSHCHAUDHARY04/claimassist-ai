import React, { useEffect, useState } from "react";
import { History, RotateCcw, Loader2, Sparkles, Pencil, Undo2, X } from "lucide-react";
import DiffView from "./DiffView";
import api, { errorMessage } from "../../services/api";
import { useToast } from "../../context/ToastContext";
import { formatDateTime } from "../../utils/format";

const SOURCE_META = {
  generated: { label: "AI generated", icon: Sparkles },
  edited: { label: "Edited", icon: Pencil },
  restored: { label: "Restored", icon: Undo2 },
};

function SourceTag({ source }) {
  const meta = SOURCE_META[source] || SOURCE_META.edited;
  const Icon = meta.icon;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-500 dark:text-slate-400">
      <Icon size={12} /> {meta.label}
    </span>
  );
}

// Every earlier letter, newest first. Selecting one shows what changed
// between it and the current letter; restoring keeps the current letter in
// history, so it can be undone.
export default function VersionHistory({ appeal, onRestored, onClose }) {
  const toast = useToast();
  const [detail, setDetail] = useState(null);
  const [selected, setSelected] = useState(null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api.get(`/appeals/${appeal._id}`)
      .then((res) => {
        if (cancelled) return;
        setDetail(res.data.data);
        const count = res.data.data.versions.length;
        setSelected(count ? count - 1 : null);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => { cancelled = true; };
  }, [appeal._id, appeal.updatedAt]);

  async function restore(index) {
    setRestoring(true);
    try {
      const res = await api.post(`/appeals/${appeal._id}/versions/${index}/restore`);
      toast.success("Earlier version restored. The replaced letter was kept in history.");
      onRestored(res.data.data);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRestoring(false);
    }
  }

  const versions = detail?.versions || [];
  const chosen = selected != null ? versions[selected] : null;
  const who = (v) => v.editedBy?.name || "System";
  const when = (d) => (d ? formatDateTime(d) : "");

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
          <History size={16} /> Version History
        </h3>
        <button onClick={onClose} className="p-1.5 rounded-md text-ink-500 dark:text-slate-400 hover:bg-surface-muted dark:hover:bg-slate-800" aria-label="Close version history">
          <X size={15} />
        </button>
      </div>

      {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      {!detail && !error && <p className="text-sm text-ink-400"><Loader2 size={14} className="inline animate-spin mr-1" /> Loading history…</p>}
      {detail && versions.length === 0 && (
        <p className="text-sm text-ink-500 dark:text-slate-400">No earlier versions yet. Edits and regenerations will show up here.</p>
      )}

      {detail && versions.length > 0 && (
        <div className="grid lg:grid-cols-[16rem_1fr] gap-5">
          <ol className="space-y-1.5 lg:max-h-[30rem] lg:overflow-y-auto pr-1">
            <li className="rounded-lg border border-brand-300 dark:border-brand-800 bg-brand-50/60 dark:bg-brand-950/30 px-3 py-2">
              <p className="text-xs font-semibold text-ink-900 dark:text-white">Current</p>
              <SourceTag source={detail.contentSource} />
              <p className="text-[11px] text-ink-400 dark:text-slate-500">{detail.contentUpdatedBy?.name || "System"} · {when(detail.contentUpdatedAt)}</p>
            </li>
            {versions.map((v, i) => ({ v, i })).reverse().map(({ v, i }) => (
              <li key={i}>
                <button
                  onClick={() => setSelected(i)}
                  className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                    selected === i
                      ? "border-ink-400/40 bg-surface-muted dark:bg-slate-800 dark:border-slate-600"
                      : "border-surface-border dark:border-slate-800 hover:bg-surface-muted/60 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <p className="text-xs font-semibold text-ink-900 dark:text-white">Version {i + 1}</p>
                  <SourceTag source={v.source} />
                  <p className="text-[11px] text-ink-400 dark:text-slate-500">{who(v)} · {when(v.editedAt)}</p>
                </button>
              </li>
            ))}
          </ol>

          {chosen && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <p className="text-sm font-medium text-ink-900 dark:text-white">Changes from version {selected + 1} to the current letter</p>
                <button
                  onClick={() => restore(selected)}
                  disabled={restoring || chosen.content === detail.content}
                  className="btn-secondary text-xs px-3 py-1.5"
                  title={chosen.content === detail.content ? "Identical to the current letter" : ""}
                >
                  {restoring ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                  Restore version {selected + 1}
                </button>
              </div>
              <DiffView
                before={chosen.content}
                after={detail.content}
                beforeLabel={`Version ${selected + 1}`}
                afterLabel="Current"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
