import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Scale, Loader2, AlertCircle, Trophy } from "lucide-react";
import ScoreGauge from "../ScoreGauge";
import StatusBadge from "../StatusBadge";
import { EmptyPanel } from "./Shared";
import api, { errorMessage } from "../../services/api";
import { useAuth } from "../../context/AuthContext";

const MAX_POLICIES = 4;

// Scores this claim's clinical evidence against several payers' policies at once.
export default function ComparePoliciesTab({ claimId, analysis }) {
  const { user } = useAuth();
  const [policies, setPolicies] = useState(null);
  const [selected, setSelected] = useState([]);
  const [results, setResults] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/policies")
      .then((res) => {
        const indexed = res.data.data.filter((p) => p.indexed);
        setPolicies(indexed);
        if (analysis?.policyId && indexed.some((p) => p.policyId === analysis.policyId)) {
          setSelected([analysis.policyId]);
        }
      })
      .catch((err) => setError(errorMessage(err)));
  }, [analysis?.policyId]);

  if (!analysis) return <EmptyPanel text='Run "Analyze Claim" first. The comparison reuses the extracted clinical evidence.' icon={Scale} />;
  if (user?.role !== "admin") return <EmptyPanel text="Only admins can run policy comparisons." icon={Scale} />;

  function toggle(policyId) {
    setSelected((prev) =>
      prev.includes(policyId)
        ? prev.filter((id) => id !== policyId)
        : prev.length < MAX_POLICIES ? [...prev, policyId] : prev
    );
  }

  async function run() {
    setRunning(true);
    setError("");
    try {
      const res = await api.post(`/claims/${claimId}/compare-policies`, { policyIds: selected });
      setResults(res.data.data.results);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRunning(false);
    }
  }

  const scored = results?.filter((r) => r.appealability) || [];
  const best = scored.length > 1 ? scored[0] : null;

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white mb-1">
          <Scale size={16} /> Compare Policies
        </h3>
        <p className="text-xs text-ink-500 dark:text-slate-400 mb-4">
          Pick up to {MAX_POLICIES} indexed policies. The claim's clinical evidence is matched against each one's requirements.
        </p>
        {policies === null ? (
          <p className="text-sm text-ink-400"><Loader2 size={14} className="inline animate-spin mr-1" /> Loading policies…</p>
        ) : policies.length === 0 ? (
          <p className="text-sm text-ink-500 dark:text-slate-400">No indexed policies yet. Upload and index policies in the Policy Library.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2 mb-4">
            {policies.map((p) => {
              const checked = selected.includes(p.policyId);
              const disabled = !checked && selected.length >= MAX_POLICIES;
              return (
                <label
                  key={p.policyId}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm cursor-pointer transition-colors ${
                    checked
                      ? "border-brand-400 bg-brand-50/60 dark:bg-brand-950/30 dark:border-brand-700"
                      : "border-surface-border dark:border-slate-700 hover:bg-surface-muted dark:hover:bg-slate-800"
                  } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                  <input type="checkbox" className="mt-0.5 accent-brand-600" checked={checked} disabled={disabled} onChange={() => toggle(p.policyId)} />
                  <span>
                    <span className="block font-medium text-ink-900 dark:text-slate-100">{p.policyName}</span>
                    <span className="block text-xs text-ink-500 dark:text-slate-400">
                      {p.payer}{p.policyId === analysis.policyId ? " · used in current analysis" : ""}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
        <button onClick={run} disabled={running || selected.length === 0} className="btn-primary">
          {running ? <Loader2 size={15} className="animate-spin" /> : <Scale size={15} />}
          {running ? "Comparing…" : `Compare ${selected.length || ""} ${selected.length === 1 ? "policy" : "policies"}`}
        </button>
        {error && (
          <p className="mt-3 text-sm text-red-700 dark:text-red-400 flex items-center gap-1.5"><AlertCircle size={14} /> {error}</p>
        )}
      </div>

      {results && (
        <div className={`grid gap-5 ${results.length > 1 ? "lg:grid-cols-2" : ""}`}>
          {results.map((r, i) => (
            <motion.div
              key={r.policyId}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              className={`card p-5 ${best?.policyId === r.policyId ? "ring-2 ring-green-500/60" : ""}`}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <p className="text-sm font-semibold text-ink-900 dark:text-white">{r.policyName}</p>
                  <p className="text-xs text-ink-500 dark:text-slate-400">{r.payer}</p>
                </div>
                {best?.policyId === r.policyId && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300 px-2.5 py-0.5 text-xs font-medium">
                    <Trophy size={12} /> Strongest fit
                  </span>
                )}
              </div>

              {r.error ? (
                <p className="text-sm text-red-700 dark:text-red-400">{r.error}</p>
              ) : (
                <>
                  <div className="flex items-center gap-5 mb-4">
                    <ScoreGauge score={r.appealability.score} classification={r.appealability.classification} size={96} strokeWidth={9} />
                    <div className="grid grid-cols-2 gap-x-5 gap-y-1 text-sm">
                      {["MATCH", "PARTIAL", "NOT_FOUND", "CONFLICT"].map((s) => (
                        <div key={s} className="flex items-center justify-between gap-3">
                          <StatusBadge status={s} />
                          <span className="tabular-nums text-ink-900 dark:text-slate-100 font-medium">{r.counts[s] || 0}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {r.matchedRequirements.map((m) => (
                      <li key={m.requirementId} className="flex items-start justify-between gap-3 text-xs border-b border-surface-border dark:border-slate-800 pb-2 last:border-0">
                        <span className="text-ink-700 dark:text-slate-300">{m.requirement}</span>
                        <StatusBadge status={m.status} />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
