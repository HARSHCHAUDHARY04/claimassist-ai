import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Upload, CheckCircle2, Loader2, BookOpen, Compass, ExternalLink } from "lucide-react";
import DashboardLayout from "../layouts/DashboardLayout";
import { POLICY_NAVIGATOR_URL } from "../utils/links";
import { SkeletonTable } from "../components/Skeletons";
import api, { errorMessage } from "../services/api";
import { useToast } from "../context/ToastContext";
import { formatDate } from "../utils/format";

export default function Policies() {
  const [policies, setPolicies] = useState(null);
  const [form, setForm] = useState({ payer: "", policyName: "", policyType: "Medical Necessity", version: "1.0" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [indexingId, setIndexingId] = useState(null);
  const fileInput = useRef(null);
  const toast = useToast();

  async function load() {
    try {
      const res = await api.get("/policies");
      setPolicies(res.data.data);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) return toast.error("Please select a policy PDF/TXT file.");
    setBusy(true);
    const formData = new FormData();
    formData.append("file", file);
    Object.entries(form).forEach(([k, v]) => formData.append(k, v));
    let policyId;
    try {
      const res = await api.post("/policies/upload", formData, { headers: { "Content-Type": "multipart/form-data" } });
      policyId = res.data.data.policyId;
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setForm({ payer: "", policyName: "", policyType: "Medical Necessity", version: "1.0" });
      toast.success("Policy uploaded.");
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
    // Index straight away so the policy is usable for analysis; the row still
    // shows Uploaded -> Indexing… -> Indexed, and "Index Now" remains for retries.
    if (policyId) await handleIndex(policyId);
  }

  async function handleIndex(policyId) {
    setIndexingId(policyId);
    try {
      await api.post(`/policies/${policyId}/index`);
      toast.success("Policy indexed — ready for retrieval.");
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setIndexingId(null);
    }
  }

  return (
    <DashboardLayout title="Policy Library">
      <div className="mb-5 bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg px-4 py-2.5">
        This educational prototype uses synthetic healthcare data. Do not upload real patient information.
      </div>

      <div className="card p-4 mb-5 flex flex-wrap items-center gap-3">
        <div className="h-9 w-9 rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950 dark:text-brand-400 flex items-center justify-center shrink-0">
          <Compass size={18} />
        </div>
        <div className="flex-1 min-w-[220px]">
          <p className="text-sm font-medium text-ink-900 dark:text-white">Need to find or compare an insurance policy?</p>
          <p className="text-xs text-ink-500 dark:text-slate-400">
            AI Policy Navigator gives personalized policy recommendations and side-by-side comparisons.
          </p>
        </div>
        <a href={POLICY_NAVIGATOR_URL} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs px-3 py-1.5">
          Open AI Policy Navigator <ExternalLink size={13} />
        </a>
      </div>

      <form onSubmit={handleUpload} className="card p-5 mb-6 grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label">Insurer</label>
          <input className="input" value={form.payer} onChange={(e) => setForm({ ...form, payer: e.target.value })} placeholder="e.g. Bharat Suraksha Health Insurance Ltd." required />
        </div>
        <div>
          <label className="label">Policy Name</label>
          <input className="input" value={form.policyName} onChange={(e) => setForm({ ...form, policyName: e.target.value })} placeholder="e.g. Lumbar Disc Surgery Guideline" required />
        </div>
        <div>
          <label className="label">Policy Type</label>
          <input className="input" value={form.policyType} onChange={(e) => setForm({ ...form, policyType: e.target.value })} />
        </div>
        <div>
          <label className="label">Version</label>
          <input className="input" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Policy Document (PDF or TXT)</label>
          <input ref={fileInput} type="file" accept=".pdf,.txt" onChange={(e) => setFile(e.target.files[0])} className="text-sm" />
        </div>
        <div className="sm:col-span-2">
          <motion.button whileTap={{ scale: 0.98 }} type="submit" disabled={busy} className="btn-primary">
            <Upload size={15} /> {busy ? "Uploading…" : "Upload Policy"}
          </motion.button>
        </div>
      </form>

      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-surface-border bg-surface-muted text-left text-xs text-ink-500 uppercase">
              <th className="px-4 py-3 font-medium">Policy Name</th>
              <th className="px-4 py-3 font-medium">Insurer</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Version</th>
              <th className="px-4 py-3 font-medium">Uploaded</th>
              <th className="px-4 py-3 font-medium">Indexed Status</th>
            </tr>
          </thead>
          <tbody>
            {policies === null && <SkeletonTable rows={3} cols={6} />}
            {policies?.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-14 text-center">
                <BookOpen size={26} className="mx-auto text-ink-400/50 mb-2" />
                <p className="text-ink-400 text-sm">No policies uploaded yet.</p>
              </td></tr>
            )}
            {policies?.map((p) => (
              <tr key={p.policyId} className="border-b border-surface-border last:border-0 hover:bg-surface-muted/50 transition-colors">
                <td className="px-4 py-3 font-medium text-ink-900">{p.policyName}</td>
                <td className="px-4 py-3 text-ink-700">{p.payer}</td>
                <td className="px-4 py-3 text-ink-700">{p.policyType}</td>
                <td className="px-4 py-3 text-ink-700">{p.version}</td>
                <td className="px-4 py-3 text-ink-500">{formatDate(p.createdAt)}</td>
                <td className="px-4 py-3">
                  {p.indexed ? (
                    <span className="inline-flex items-center gap-1 text-green-700 text-xs font-medium">
                      <CheckCircle2 size={14} /> Indexed ({p.chunkCount} chunks)
                    </span>
                  ) : (
                    <button
                      onClick={() => handleIndex(p.policyId)}
                      disabled={indexingId === p.policyId}
                      className="btn-secondary text-xs px-2.5 py-1"
                    >
                      {indexingId === p.policyId ? <Loader2 size={13} className="animate-spin" /> : null}
                      {indexingId === p.policyId ? "Indexing…" : "Index Now"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashboardLayout>
  );
}
