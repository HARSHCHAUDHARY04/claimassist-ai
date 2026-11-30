import React, { useEffect, useState } from "react";
import { Building2, Copy, RefreshCw } from "lucide-react";
import api, { errorMessage } from "../services/api";
import { useToast } from "../context/ToastContext";

// The signed-in user's hospital. Admins can rename it and share or rotate the
// invite code that lets colleagues join it.
export default function HospitalCard({ isAdmin }) {
  const toast = useToast();
  const [org, setOrg] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let alive = true;
    api.get("/organization")
      .then((res) => {
        if (!alive) return;
        setOrg(res.data.data);
        setName(res.data.data.name);
      })
      .catch((err) => alive && setLoadError(errorMessage(err)));
    return () => { alive = false; };
  }, []);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.put("/organization", { name });
      setOrg(res.data.data);
      toast.success("Hospital name updated");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function rotate() {
    setBusy(true);
    try {
      const res = await api.post("/organization/invite-code");
      setOrg(res.data.data);
      toast.success("New invite code created. The old one no longer works.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(org.inviteCode);
      toast.success("Invite code copied");
    } catch {
      toast.error("Could not copy. Select the code and copy it manually.");
    }
  }

  return (
    <div className="card p-6 space-y-4">
      <h2 className="text-sm font-semibold text-ink-900 dark:text-white flex items-center gap-2 pb-2 border-b border-surface-border dark:border-slate-800">
        <Building2 size={16} /> Hospital
      </h2>
      {loadError && <p className="text-sm text-red-600">{loadError}</p>}
      {!org && !loadError && <p className="text-sm text-ink-500">Loading…</p>}
      {org && (
        <>
          {isAdmin ? (
            <form onSubmit={save} className="space-y-2">
              <label className="label" htmlFor="hospital-name">Name</label>
              <div className="flex gap-2">
                <input id="hospital-name" className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
                <button type="submit" className="btn-secondary" disabled={busy || name.trim() === org.name}>Save</button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-ink-900 dark:text-white font-medium">{org.name}</p>
          )}
          <p className="text-xs text-ink-500">
            {org.memberCount} member{org.memberCount === 1 ? "" : "s"}. Claims, policies and appeals here are visible only to this hospital&apos;s staff.
          </p>
          {isAdmin && org.inviteCode && (
            <div className="space-y-2">
              <span className="label">Invite code</span>
              <div className="flex items-center gap-2">
                <code data-testid="invite-code" className="px-3 py-2 rounded-lg bg-surface-muted dark:bg-slate-800 font-mono text-sm tracking-wider">{org.inviteCode}</code>
                <button type="button" className="btn-secondary" onClick={copy} aria-label="Copy invite code"><Copy size={14} /></button>
                <button type="button" className="btn-secondary" onClick={rotate} disabled={busy} aria-label="Create a new invite code"><RefreshCw size={14} /></button>
              </div>
              <p className="text-xs text-ink-500">Colleagues choose &quot;Join my hospital&quot; when they sign up and enter this code. They join as reviewers.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
