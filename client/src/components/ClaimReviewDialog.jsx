import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, X, Loader2 } from "lucide-react";
import api, { errorMessage } from "../services/api";

const FIELDS = [
  { key: "claimId", label: "Claim ID", required: true },
  { key: "payer", label: "Insurer", required: true },
  { key: "procedure", label: "Procedure", required: true, wide: true },
  { key: "patientName", label: "Patient name" },
  { key: "patientId", label: "Patient ID" },
  { key: "provider", label: "Hospital", wide: true },
  { key: "procedureCode", label: "Package / procedure code" },
  { key: "diagnosisCode", label: "ICD-10 code" },
  { key: "denialCode", label: "Rejection code" },
  { key: "amount", label: "Claimed amount (₹)", type: "number" },
  { key: "dateOfService", label: "Date of admission", type: "date" },
  { key: "denialDate", label: "Rejection date", type: "date" },
  { key: "denialReason", label: "Reason for rejection", wide: true },
];

// Shown after an upload when the parser could not read the claim ID, or read
// the letter by OCR and wants a person to check fields such as the amount.
// Nothing is saved until the user confirms; the claim is then created from
// the corrected values (POST /claims) and linked to the uploaded file.
export default function ClaimReviewDialog({ review, onCancel, onCreated }) {
  const initial = useMemo(() => {
    const p = review?.parsed || {};
    return Object.fromEntries(FIELDS.map((f) => [f.key, p[f.key] ?? ""]));
  }, [review]);
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setForm(initial); setError(""); }, [initial]);

  const flagged = new Set((review?.warnings || []).map((w) => w.field).filter(Boolean));
  const missing = FIELDS.filter((f) => f.required && !String(form[f.key] || "").trim()).map((f) => f.label);

  async function submit(e) {
    e.preventDefault();
    if (missing.length) {
      setError(`Fill in: ${missing.join(", ")}.`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = { ...form, sourceFile: review.sourceFile, eobExplanation: review.parsed?.eobExplanation };
      for (const k of Object.keys(body)) if (body[k] === "") delete body[k];
      const res = await api.post("/claims", body);
      onCreated(res.data.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {review && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog" aria-modal="true" aria-labelledby="claim-review-title"
        >
          <motion.form
            onSubmit={submit}
            initial={{ scale: 0.97, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.97, opacity: 0 }}
            className="bg-white dark:bg-slate-900 rounded-xl border border-surface-border dark:border-slate-800 shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 relative"
          >
            <button type="button" onClick={onCancel} aria-label="Cancel" className="absolute top-4 right-4 text-ink-400 hover:text-ink-900 dark:hover:text-white">
              <X size={18} />
            </button>
            <h2 id="claim-review-title" className="text-base font-semibold text-ink-900 dark:text-white">Check the extracted details</h2>
            <p className="text-xs text-ink-500 dark:text-slate-400 mt-1">
              Nothing has been saved yet. Correct anything that doesn&apos;t match the letter, then create the claim.
            </p>
            {(review.warnings || []).length > 0 && (
              <ul className="mt-4 space-y-1.5" data-testid="review-warnings">
                {review.warnings.map((w, i) => (
                  <li key={i} className="flex gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" /> <span>{w.message}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              {FIELDS.map((f) => (
                <label key={f.key} className={f.wide ? "sm:col-span-2" : ""}>
                  <span className="label">
                    {f.label}{f.required && <span className="text-red-600"> *</span>}
                    {flagged.has(f.key) && <span className="ml-1 text-amber-700">(check)</span>}
                  </span>
                  <input
                    className={`input ${flagged.has(f.key) ? "border-amber-400 ring-1 ring-amber-300" : ""}`}
                    type={f.type || "text"}
                    min={f.type === "number" ? 0 : undefined}
                    value={form[f.key]}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    aria-invalid={flagged.has(f.key) || undefined}
                  />
                </label>
              ))}
            </div>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving && <Loader2 size={15} className="animate-spin" />} Create claim
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
