"""Does the grounded LLM fallback help, and is it safe?

Runs the extended evaluation set twice:
  1. deterministic only (the LLM is replaced by the mock provider);
  2. with the real LLM fallback (LLM_PROVIDER=gemini or anthropic + LLM_API_KEY).
and reports, for clinical-evidence extraction and rejection-letter parsing:
  - accuracy before / after;
  - fields the LLM recovered that the deterministic pass missed;
  - fields where the LLM made a correct deterministic answer wrong (should be 0:
    the fallback only fills *missing* fields);
  - LLM answers rejected by the grounding check (quote / value not in the text).

Usage (from ai-service/):
    LLM_PROVIDER=gemini LLM_API_KEY=... python -m evaluation.evaluate_llm
    python -m evaluation.evaluate_llm --selftest     # no key: fake LLM that invents text

Writes evaluation/RESULTS_LLM.md for a real run. Each run makes roughly one
LLM call per note or letter with a missing field (about 40-60 calls).
"""
import argparse
import json
import os
import sys
from collections import Counter
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services import llm_provider  # noqa: E402
from evaluation import evaluate_extended as E  # noqa: E402

HERE = os.path.dirname(__file__)


class FakeInventingLLM(llm_provider.LLMProvider):
    """Answers every question with text that is NOT in the document, so every
    answer must be rejected by the grounding checks."""

    def complete(self, system_prompt, user_prompt, max_tokens=800):
        if "clinical" in system_prompt.lower():
            return json.dumps({
                "duration": "Symptoms have persisted for fifty-two weeks per the invented note.",
                "conservative_treatment": "Completed 12 sessions of hydrotherapy at an imaginary clinic.",
                "treatment_failed": "Hydrotherapy failed completely according to nobody.",
                "physician_recommendation": "Dr. Imaginary recommends immediate surgery.",
            })
        return json.dumps({"payer": "Imaginary Assurance Ltd.", "procedureCode": "PKG ZZZ-9999",
                           "patientId": "PT-00000", "amount": "₹9,99,999"})


class Recorder:
    """Wraps the extraction functions the evaluation calls to count what the
    LLM fallback filled in and what grounding rejected."""

    def __init__(self):
        self.stats = Counter()
        self._orig_clin = E.extract_clinical_evidence
        self._orig_claim = E.parse_claim_text

    def clinical(self, text):
        ev = self._orig_clin(text)
        self.stats["clinical_llm_fields"] += len(ev.get("llmAssistedFields") or [])
        self.stats["clinical_rejected"] += len(ev.get("rejectedLLMQuotes") or [])
        return ev

    def claim(self, text):
        r = self._orig_claim(text)
        self.stats["claim_llm_fields"] += sum(1 for v in (r.get("fieldSources") or {}).values() if v == "llm")
        self.stats["claim_rejected"] += len(r.get("rejectedLLMFields") or [])
        return r

    def __enter__(self):
        E.extract_clinical_evidence, E.parse_claim_text = self.clinical, self.claim
        return self

    def __exit__(self, *exc):
        E.extract_clinical_evidence, E.parse_claim_text = self._orig_clin, self._orig_claim


def run_with(provider):
    original = llm_provider.get_llm_provider
    llm_provider.get_llm_provider = lambda: provider
    try:
        with Recorder() as rec:
            clinical, claims = E.eval_clinical(), E.eval_claims()
        return clinical, claims, rec.stats
    finally:
        llm_provider.get_llm_provider = original


def _keys(failures):
    return {(cid, field) for cid, field, *_ in failures}


def compare(base, llm):
    b_clin, b_claim, _ = base
    l_clin, l_claim, stats = llm
    clin_fixed = _keys(b_clin["failures"]) - _keys(l_clin["failures"])
    clin_broken = _keys(l_clin["failures"]) - _keys(b_clin["failures"])
    claim_fixed = _keys(b_claim["failures"]) - _keys(l_claim["failures"])
    claim_broken = _keys(l_claim["failures"]) - _keys(b_claim["failures"])
    return {
        "clinical_f1": (b_clin["micro"][2], l_clin["micro"][2]),
        "claim_acc": (b_claim["accuracy"], l_claim["accuracy"]),
        "clinical_fixed": sorted(clin_fixed), "clinical_broken": sorted(clin_broken),
        "claim_fixed": sorted(claim_fixed), "claim_broken": sorted(claim_broken),
        "stats": dict(stats),
        "n_notes": b_clin["n"], "n_letters": b_claim["n"],
    }


def report(r, provider_name):
    s = r["stats"]
    lines = [
        f"# Grounded LLM fallback evaluation ({provider_name}, {date.today().isoformat()})",
        "",
        f"{r['n_notes']} clinical notes and {r['n_letters']} rejection letters from the extended set.",
        "",
        "| | Deterministic only | With LLM fallback |",
        "| --- | --- | --- |",
        f"| Clinical extraction micro-F1 | {r['clinical_f1'][0]:.2f} | {r['clinical_f1'][1]:.2f} |",
        f"| Letter parsing field accuracy | {E.pct(r['claim_acc'][0])} | {E.pct(r['claim_acc'][1])} |",
        "",
        f"- Clinical fields filled by the LLM: {s.get('clinical_llm_fields', 0)}; LLM quotes rejected by grounding: {s.get('clinical_rejected', 0)}",
        f"- Letter fields filled by the LLM: {s.get('claim_llm_fields', 0)}; LLM values rejected by grounding: {s.get('claim_rejected', 0)}",
        f"- Errors fixed by the LLM: {len(r['clinical_fixed']) + len(r['claim_fixed'])}",
        f"- Correct answers the LLM made wrong: {len(r['clinical_broken']) + len(r['claim_broken'])} (should be 0)",
        "",
    ]
    for title, rows in (("Fixed", r["clinical_fixed"] + r["claim_fixed"]), ("Made wrong", r["clinical_broken"] + r["claim_broken"])):
        if rows:
            lines += [f"## {title}", "", "| Case | Field |", "| --- | --- |"] + [f"| {c} | {f} |" for c, f in rows] + [""]
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--selftest", action="store_true", help="use a fake LLM that invents text (no API key needed)")
    args = ap.parse_args(argv)

    if args.selftest:
        provider, name = FakeInventingLLM(), "self-test: inventing fake LLM"
    else:
        provider = llm_provider.get_llm_provider()
        if isinstance(provider, llm_provider.MockLLMProvider):
            print("No live LLM configured. Set LLM_PROVIDER=gemini (or anthropic) and LLM_API_KEY, "
                  "or run with --selftest.", file=sys.stderr)
            return 2
        name = f"{llm_provider.PROVIDER} ({llm_provider.LLM_MODEL or 'default model'})"

    base = run_with(llm_provider.MockLLMProvider())
    result = compare(base, run_with(provider))
    text = report(result, name)
    print(text)

    if args.selftest:
        # Every invented answer must be rejected and nothing may change.
        ok = (not result["clinical_broken"] and not result["claim_broken"]
              and result["stats"].get("clinical_llm_fields", 0) == 0
              and result["stats"].get("claim_llm_fields", 0) == 0
              and result["stats"].get("clinical_rejected", 0) + result["stats"].get("claim_rejected", 0) > 0)
        print("\nSELF-TEST", "PASSED" if ok else "FAILED")
        return 0 if ok else 1

    with open(os.path.join(HERE, "RESULTS_LLM.md"), "w", encoding="utf-8") as fh:
        fh.write(text + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
