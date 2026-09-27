import React, { useState } from "react";
import { Send, Trophy, CircleSlash, Scale, Loader2, Landmark } from "lucide-react";
import StatusBadge from "../StatusBadge";
import api, { errorMessage } from "../../services/api";
import { useToast } from "../../context/ToastContext";

const money = (n) => `$${Number(n || 0).toLocaleString()}`;

// Tracks the appeal after internal approval: submitted to the payer, then
// won / partially won / lost. Feeds the win-rate analytics.
export default function OutcomeCard({ appeal, claim, onUpdated }) {
  const toast = useToast();
  const [mode, setMode] = useState(null); // null | "PARTIAL" | "edit"
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState(appeal.outcomeNotes || "");
  const [busy, setBusy] = useState(false);

  async function record(outcome, recoveredAmount) {
    setBusy(true);
    try {
      const res = await api.post(`/appeals/${appeal._id}/outcome`, { outcome, recoveredAmount, notes });
      onUpdated(res.data.data);
      setMode(null);
      toast.success(outcome === "PENDING" ? "Marked as submitted to the payer." : "Payer outcome recorded.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const decided = ["WON", "PARTIAL", "LOST"].includes(appeal.outcome);

  return (
    <div className="card p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-slate-100 mb-3">
        <Landmark size={16} /> Payer Outcome
      </h3>

      {appeal.status !== "APPROVED" && (
        <p className="text-sm text-ink-500 dark:text-slate-400">
          Approve the appeal first. Then record when it's sent to the payer and what they decide.
        </p>
      )}

      {appeal.status === "APPROVED" && !appeal.outcome && (
        <div className="space-y-3">
          <p className="text-sm text-ink-500 dark:text-slate-400">Approved and ready. Mark it submitted once it's sent to {claim.payer}.</p>
          <button onClick={() => record("PENDING")} disabled={busy} className="btn-primary">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Mark as Submitted
          </button>
        </div>
      )}

      {appeal.status === "APPROVED" && (appeal.outcome === "PENDING" || mode === "edit" || mode === "PARTIAL") && (
        <div className="space-y-3">
          {appeal.submittedAt && (
            <p className="text-sm text-ink-500 dark:text-slate-400">
              Submitted {new Date(appeal.submittedAt).toLocaleDateString()}. What did the payer decide?
            </p>
          )}
          <textarea
            className="input text-sm"
            rows={2}
            placeholder="Notes (optional), e.g. reference number or payer's reasoning"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
          />
          {mode === "PARTIAL" ? (
            <form
              onSubmit={(e) => { e.preventDefault(); record("PARTIAL", Number(amount)); }}
              className="flex flex-wrap items-end gap-2"
            >
              <div>
                <label className="label" htmlFor="recoveredAmount">Amount recovered (billed {money(claim.amount)})</label>
                <input
                  id="recoveredAmount"
                  type="number"
                  min={0.01}
                  max={claim.amount}
                  step="0.01"
                  className="input w-44"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <button type="submit" disabled={busy} className="btn-primary">Save</button>
              <button type="button" onClick={() => setMode(appeal.outcome === "PENDING" ? null : "edit")} className="btn-secondary">Back</button>
            </form>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => record("WON")} disabled={busy} className="btn-primary bg-green-600 hover:bg-green-700">
                <Trophy size={15} /> Won ({money(claim.amount)})
              </button>
              <button onClick={() => setMode("PARTIAL")} disabled={busy} className="btn-secondary">
                <Scale size={15} /> Partially won
              </button>
              <button onClick={() => record("LOST")} disabled={busy} className="btn-danger">
                <CircleSlash size={15} /> Denial upheld
              </button>
              {mode === "edit" && <button onClick={() => setMode(null)} className="btn-secondary">Cancel</button>}
            </div>
          )}
        </div>
      )}

      {decided && mode !== "edit" && mode !== "PARTIAL" && (
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <StatusBadge status={appeal.outcome} />
            <span className="text-sm text-ink-900 dark:text-slate-100 font-medium">
              {appeal.outcome === "LOST" ? "No recovery" : `${money(appeal.recoveredAmount)} recovered`}
            </span>
            {appeal.outcomeRecordedAt && (
              <span className="text-xs text-ink-400 dark:text-slate-500 ml-auto">{new Date(appeal.outcomeRecordedAt).toLocaleDateString()}</span>
            )}
          </div>
          {appeal.outcomeNotes && <p className="text-sm text-ink-500 dark:text-slate-400">{appeal.outcomeNotes}</p>}
          <button onClick={() => setMode("edit")} className="text-xs font-medium text-brand-700 dark:text-brand-400 hover:underline">
            Change outcome
          </button>
        </div>
      )}
    </div>
  );
}
