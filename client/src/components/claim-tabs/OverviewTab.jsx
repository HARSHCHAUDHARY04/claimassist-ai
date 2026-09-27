import React, { useState } from "react";
import { CalendarClock, Pencil } from "lucide-react";
import StatusBadge from "../StatusBadge";
import DeadlineBadge from "../DeadlineBadge";
import { Field } from "./Shared";
import api, { errorMessage } from "../../services/api";
import { useToast } from "../../context/ToastContext";
import { useAuth } from "../../context/AuthContext";

function formatUTCDate(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }) : "—";
}

export default function OverviewTab({ claim, onClaimUpdated }) {
  return (
    <div className="space-y-5">
      <div className="card p-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        <Field label="Claim ID" value={claim.claimId} />
        <Field label="Patient" value={claim.patientName || claim.patientId} />
        <Field label="Payer" value={claim.payer} />
        <Field label="Procedure" value={`${claim.procedure} ${claim.procedureCode ? `(${claim.procedureCode})` : ""}`} />
        <Field label="Amount" value={`$${(claim.amount || 0).toLocaleString()}`} />
        <Field label="Denial Code" value={claim.denialCode} />
        <Field label="Date of Service" value={claim.dateOfService} />
        <Field label="Provider" value={claim.provider} />
        <Field label="Status" value={<StatusBadge status={claim.status} />} />
      </div>
      <DeadlinePanel claim={claim} onClaimUpdated={onClaimUpdated} />
    </div>
  );
}

function DeadlinePanel({ claim, onClaimUpdated }) {
  const { user } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ denialDate: claim.denialDate || "", appealWindowDays: claim.appealWindowDays || 180 });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put(`/claims/${claim.claimId}`, {
        denialDate: form.denialDate || null,
        appealWindowDays: Number(form.appealWindowDays),
      });
      onClaimUpdated?.(res.data.data);
      setEditing(false);
      toast.success("Appeal deadline updated.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
          <CalendarClock size={16} /> Appeal Deadline
        </h3>
        {user?.role === "admin" && !editing && (
          <button onClick={() => setEditing(true)} className="btn-secondary text-xs px-2.5 py-1">
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>

      {editing ? (
        <form onSubmit={save} className="grid sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="label" htmlFor="denialDate">Denial Date</label>
            <input
              id="denialDate"
              type="date"
              className="input"
              value={form.denialDate}
              onChange={(e) => setForm({ ...form, denialDate: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="appealWindowDays">Payer Appeal Window (days)</label>
            <input
              id="appealWindowDays"
              type="number"
              min={1}
              max={730}
              className="input"
              value={form.appealWindowDays}
              onChange={(e) => setForm({ ...form, appealWindowDays: e.target.value })}
              required
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="btn-primary">{saving ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => setEditing(false)} className="btn-secondary">Cancel</button>
          </div>
        </form>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <Field label="Denial Date" value={claim.denialDate || "Not on file"} />
          <Field label="Appeal Window" value={`${claim.appealWindowDays || 180} days`} />
          <Field label="File Appeal By" value={formatUTCDate(claim.appealDeadline)} />
          <Field
            label="Time Left"
            value={
              claim.deadline?.level === "closed"
                ? <span className="text-ink-500 dark:text-slate-400 font-normal">Appeal submitted</span>
                : !claim.deadline || claim.deadline.level === "unknown"
                  ? "—"
                  : <DeadlineBadge deadline={claim.deadline} date={claim.appealDeadline} />
            }
          />
        </div>
      )}
      {!claim.denialDate && !editing && (
        <p className="text-xs text-ink-400 dark:text-slate-500 mt-4">
          No denial date on file, so the deadline counts from the date of service (earlier, so it errs on the safe side).
        </p>
      )}
    </div>
  );
}
