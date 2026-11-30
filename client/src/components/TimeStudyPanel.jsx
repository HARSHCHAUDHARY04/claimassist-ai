import React, { useEffect, useState } from "react";
import { Timer, Plus, Trash2, Loader2 } from "lucide-react";
import api, { errorMessage } from "../services/api";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";

const EMPTY = { participant: "", mode: "manual", claimId: "", minutes: "", citationsChecked: false, notes: "" };

/**
 * Records how long it takes to prepare an appeal by hand versus with ClaimAssist,
 * and compares the two. Use it to run a small study (e.g. 3–5 classmates each
 * timing one manual and one assisted appeal for the same demo claim).
 */
export default function TimeStudyPanel() {
  const toast = useToast();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const res = await api.get("/time-study");
      setData(res.data.data);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post("/time-study", { ...form, minutes: Number(form.minutes) });
      setForm({ ...EMPTY, mode: form.mode });
      await load();
      toast.success("Timing recorded.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    try {
      await api.delete(`/time-study/${id}`);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const s = data?.summary;
  const cell = "px-3 py-2 text-sm text-ink-700 dark:text-slate-300";
  return (
    <section className="card p-5 mb-6" aria-labelledby="time-study-heading">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 id="time-study-heading" className="text-sm font-semibold text-ink-900 dark:text-white flex items-center gap-2">
            <Timer size={16} /> Time-saved study
          </h2>
          <p className="text-xs text-ink-400 dark:text-slate-400 mt-0.5">
            Time each participant preparing an appeal by hand and with ClaimAssist for the same claim, then compare medians.
          </p>
        </div>
        {s?.minutesSaved != null && (
          <div className="text-right">
            <p className="text-2xl font-semibold text-green-600">{s.manual.medianMinutes} → {s.assisted.medianMinutes} min</p>
            <p className="text-xs text-ink-500 dark:text-slate-400">{s.percentSaved}% less time · {s.speedup}× faster (median)</p>
          </div>
        )}
      </div>

      {s && (
        <div className="overflow-x-auto mb-4">
          <table className="w-full text-left">
            <thead>
              <tr className="text-xs uppercase text-ink-400 dark:text-slate-500">
                <th className="px-3 py-2">Method</th><th className="px-3 py-2">Attempts</th><th className="px-3 py-2">Participants</th>
                <th className="px-3 py-2">Median (min)</th><th className="px-3 py-2">Mean (min)</th><th className="px-3 py-2">Citations checked</th>
              </tr>
            </thead>
            <tbody>
              {[["By hand", s.manual], ["With ClaimAssist", s.assisted]].map(([label, m]) => (
                <tr key={label} className="border-t border-surface-border dark:border-slate-800">
                  <td className={`${cell} font-medium`}>{label}</td><td className={cell}>{m.n}</td><td className={cell}>{m.participants}</td>
                  <td className={cell}>{m.medianMinutes ?? "—"}</td><td className={cell}>{m.meanMinutes ?? "—"}</td>
                  <td className={cell}>{m.citationsCheckedPct != null ? `${m.citationsCheckedPct}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form onSubmit={submit} className="grid grid-cols-2 lg:grid-cols-7 gap-2 items-end">
        <input className="input lg:col-span-2" placeholder="Participant (e.g. P1)" value={form.participant}
          onChange={(e) => setForm({ ...form, participant: e.target.value })} required />
        <select className="input" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} aria-label="Method">
          <option value="manual">By hand</option>
          <option value="assisted">With ClaimAssist</option>
        </select>
        <input className="input" placeholder="Claim ID" value={form.claimId} onChange={(e) => setForm({ ...form, claimId: e.target.value })} />
        <input className="input" type="number" min="0.5" max="600" step="0.5" placeholder="Minutes" value={form.minutes}
          onChange={(e) => setForm({ ...form, minutes: e.target.value })} required />
        <label className="flex items-center gap-2 text-xs text-ink-600 dark:text-slate-300">
          <input type="checkbox" checked={form.citationsChecked} onChange={(e) => setForm({ ...form, citationsChecked: e.target.checked })} />
          Citations checked
        </label>
        <button className="btn-primary" disabled={saving}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Record</button>
      </form>

      {data?.entries?.length > 0 && (
        <details className="mt-4">
          <summary className="text-xs text-ink-500 dark:text-slate-400 cursor-pointer">{data.entries.length} recorded attempt(s)</summary>
          <ul className="mt-2 space-y-1">
            {data.entries.map((e) => (
              <li key={e._id} className="flex items-center justify-between text-xs text-ink-600 dark:text-slate-300 border-b border-surface-border dark:border-slate-800 py-1">
                <span>{e.participant} · {e.mode === "manual" ? "by hand" : "with ClaimAssist"} · {e.minutes} min{e.claimId ? ` · ${e.claimId}` : ""}{e.citationsChecked ? " · citations checked" : ""}</span>
                {user?.role === "admin" && (
                  <button onClick={() => remove(e._id)} title="Delete" className="p-1 text-ink-400 hover:text-red-600"><Trash2 size={13} /></button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
