"""
Extended evaluation across 4 specialities (spine, orthopaedics, cardiology,
maternity). Writes evaluation/RESULTS_EXTENDED.md.

    cd ai-service
    python -m evaluation.evaluate_extended                    # deterministic pipeline
    python -m evaluation.evaluate_extended --no-embeddings    # skip MiniLM (offline)
    EMBEDDING_MODEL_PATH=/path/to/all-MiniLM-L6-v2-onnx python -m evaluation.evaluate_extended

LLM fallback is off (mock provider), so the numbers measure the rule-based
pipeline. See evaluation/evaluate_llm.py for the grounded-LLM comparison.
"""

import argparse
import os
from collections import Counter, defaultdict
from datetime import date

os.environ["LLM_PROVIDER"] = "mock"

from app.services.clinical_extractor import extract_clinical_evidence  # noqa: E402
from app.services.claim_parser import parse_claim_text  # noqa: E402
from app.services.requirement_matcher import match_all_requirements, _duration_weeks  # noqa: E402
from app.services.scoring import compute_appealability_score  # noqa: E402
from app.extraction.requirement_extractor import extract_requirements  # noqa: E402
from app.rag.policy_indexer import chunk_policy_text  # noqa: E402

from evaluation import dataset, dataset_extended as X  # noqa: E402
from evaluation.evaluate import (  # noqa: E402
    prf, pct, md_table, _norm, _is_relevant, TOP_K,
    TfidfRetriever, BM25Retriever, EmbeddingRetriever, HybridRetriever, _hybrid_with,
)

HERE = os.path.dirname(__file__)
SET_FIELDS = ["conservative_treatment", "symptoms", "investigations"]
BOOL_FIELDS = ["treatment_failed", "physician_recommendation", "emergency_admission", "ped_disclosed"]
VALUE_FIELDS = ["duration", "pre_authorisation", "room_category", "room_rent_per_day"]
ALL_FIELDS = ["duration"] + SET_FIELDS[:1] + ["treatment_failed", "physician_recommendation", "symptoms",
                                               "investigations", "pre_authorisation", "emergency_admission",
                                               "room_category", "room_rent_per_day", "ped_disclosed"]
CLINICAL_CORE = {"duration", "conservative_treatment", "treatment_failed", "physician_recommendation", "symptoms"}


def clinical_cases():
    cases = [dict(c, speciality=c["speciality"]) for c in X.GENERATED_CLINICAL]
    for key, (text, gold) in X.MATCH_NOTES.items():
        if gold is not None:
            cases.append({"id": key, "speciality": key.split("-")[0].replace("knee", "ortho"), "text": text, "gold": gold})
    for c in dataset.CLINICAL_CASES:   # original spine set (core fields only)
        cases.append({"id": c["id"], "speciality": "spine", "text": c["text"](), "gold": c["gold"]})
    return cases


def _score_field(counter, field, pred, gold, failures, cid):
    if field in SET_FIELDS:
        counter["tp"] += len(pred & gold)
        counter["fp"] += len(pred - gold)
        counter["fn"] += len(gold - pred)
        ok = pred == gold
    elif field in BOOL_FIELDS:
        if pred and gold:
            counter["tp"] += 1
        elif pred:
            counter["fp"] += 1
        elif gold:
            counter["fn"] += 1
        ok = bool(pred) == bool(gold)
    else:
        if pred is not None and gold is not None and pred == gold:
            counter["tp"] += 1
            ok = True
        else:
            if pred is not None:
                counter["fp"] += 1
            if gold is not None:
                counter["fn"] += 1
            ok = pred == gold
    if not ok:
        failures.append((cid, field, sorted(gold) if isinstance(gold, set) else gold,
                         sorted(pred) if isinstance(pred, set) else pred))


def eval_clinical():
    by_field = defaultdict(Counter)
    by_spec = defaultdict(Counter)
    failures = []
    cases = clinical_cases()
    for c in cases:
        ev = extract_clinical_evidence(c["text"])
        g = c["gold"]
        preds = {
            "duration": round(_duration_weeks(ev["duration"])) if ev["duration"] else None,
            "conservative_treatment": set(ev["conservative_treatment"]),
            "treatment_failed": bool(ev["treatment_failed"]),
            "physician_recommendation": bool(ev["physician_recommendation"]),
            "symptoms": set(ev["symptoms"]),
            "investigations": set(ev.get("investigations") or []),
            "pre_authorisation": ev.get("pre_authorisation"),
            "emergency_admission": bool(ev.get("emergency_admission")),
            "room_category": (ev.get("room_category") or None),
            "room_rent_per_day": ev.get("room_rent_per_day"),
            "ped_disclosed": bool(ev.get("ped_disclosed")),
        }
        golds = dict(g)
        golds["duration"] = g.get("duration_weeks")
        for f in ALL_FIELDS:
            if f not in golds or golds[f] is None and f == "symptoms":
                continue       # field not labelled for this note (e.g. symptoms outside spine)
            if f not in CLINICAL_CORE and "investigations" not in g:
                continue       # original set has core fields only
            cnt = Counter()
            _score_field(cnt, f, preds[f], golds[f], failures, c["id"])
            by_field[f].update(cnt)
            by_spec[c["speciality"]].update(cnt)
    rows, tot = [], Counter()
    for f in ALL_FIELDS:
        c = by_field[f]
        p, r, fs = prf(c["tp"], c["fp"], c["fn"])
        tot.update(c)
        rows.append([f, c["tp"], c["fp"], c["fn"], pct(p), pct(r), f"{fs:.2f}"])
    p, r, fs = prf(tot["tp"], tot["fp"], tot["fn"])
    rows.append(["**all fields (micro)**", tot["tp"], tot["fp"], tot["fn"], pct(p), pct(r), f"**{fs:.2f}**"])
    spec_rows = []
    for s in ("spine", "ortho", "cardiac", "maternity"):
        c = by_spec[s]
        sp, sr, sf = prf(c["tp"], c["fp"], c["fn"])
        spec_rows.append([s, sum(1 for x in cases if x["speciality"] == s), pct(sp), pct(sr), f"{sf:.2f}"])
    return {"rows": rows, "spec_rows": spec_rows, "n": len(cases), "micro": (p, r, fs), "failures": failures}


def eval_claims():
    cases = [{"id": c["id"], "format": "original", "text": c["text"](), "gold": c["gold"]} for c in dataset.CLAIM_CASES]
    cases += X.CLAIM_CASES
    per_field, correct, by_fmt, failures = Counter(), Counter(), defaultdict(Counter), []
    for c in cases:
        parsed = parse_claim_text(c["text"])
        for f in X.CLAIM_FIELDS:
            ok = _norm(c["gold"][f]) == _norm(parsed.get(f))
            per_field[f] += 1
            correct[f] += ok
            by_fmt[c["format"]]["n"] += 1
            by_fmt[c["format"]]["ok"] += ok
            if not ok:
                failures.append((c["id"], f, c["gold"][f], parsed.get(f)))
    rows = [[f, f"{correct[f]}/{per_field[f]}", pct(correct[f] / per_field[f])] for f in X.CLAIM_FIELDS]
    tc, tn = sum(correct.values()), sum(per_field.values())
    rows.append(["**all fields**", f"{tc}/{tn}", f"**{pct(tc / tn)}**"])
    fmt_rows = [[k, sum(1 for c in cases if c["format"] == k), pct(v["ok"] / v["n"])] for k, v in by_fmt.items()]
    return {"rows": rows, "fmt_rows": fmt_rows, "n": len(cases), "accuracy": tc / tn, "failures": failures}


def eval_retrieval(factory):
    chunks_by_policy = {}
    for key, (name, _payer, loader) in X.POLICIES.items():
        chunks = chunk_policy_text(loader())
        for c in chunks:
            c["policyName"] = name
        chunks_by_policy[key] = chunks
    queries = list(dataset.RETRIEVAL_QUERIES) + list(X.RETRIEVAL_QUERIES)
    retrievers = {k: factory().fit(c) for k, c in chunks_by_policy.items()}
    hit1 = hit3 = rr = recall = 0.0
    for key, query, relevant in queries:
        chunks = chunks_by_policy[key]
        order = retrievers[key].rank(query)
        flags = [_is_relevant(chunks[i], relevant) for i in order]
        first = next((i for i, f in enumerate(flags) if f), None)
        n_rel = sum(1 for c in chunks if _is_relevant(c, relevant))
        hit1 += first == 0
        hit3 += first is not None and first < 3
        rr += 1 / (first + 1) if first is not None else 0
        recall += (sum(flags[:TOP_K]) / n_rel) if n_rel else 1.0
    n = len(queries)
    return {"hit1": hit1 / n, "hit3": hit3 / n, "mrr": rr / n, "recall6": recall / n, "n": n}


def eval_matching():
    confusion, total, correct, missing_reqs, failures, case_rows = Counter(), 0, 0, 0, [], []
    orig_gold = {c["id"].split(" vs ")[0]: c["gold"] for c in dataset.MATCH_CASES}
    orig_by_note = {"spine-strong": orig_gold["demo-001"], "spine-weak": orig_gold["demo-002"], "spine-preauth": orig_gold["demo-003"]}
    for case_id, policy_key, note_key, gold in X.MATCH_CASES:
        name, _payer, loader = X.POLICIES[policy_key]
        chunks = chunk_policy_text(loader())
        for c in chunks:
            c["policyName"] = name
        reqs = extract_requirements(chunks)
        ev = extract_clinical_evidence(X.note_text(note_key))
        matched = match_all_requirements(reqs, ev)
        if gold is None:   # original spine cases: label-level gold
            pairs = [(m["status"], orig_by_note[note_key].get(m["label"]), m["requirement"]) for m in matched
                     if orig_by_note[note_key].get(m["label"])]
        else:
            pairs = []
            for needle, g in gold:
                m = next((m for m in matched if needle.lower() in m["requirement"].lower()), None)
                if m is None:
                    missing_reqs += 1
                    pairs.append(("NOT_EXTRACTED", g, needle))
                else:
                    pairs.append((m["status"], g, m["requirement"]))
        for pred, g, text in pairs:
            total += 1
            confusion[(g, pred)] += 1
            if pred == g:
                correct += 1
            else:
                failures.append((case_id, text[:70], g, pred))
        score = compute_appealability_score(matched, ev["extractionCompleteness"], True)
        st = Counter(m["status"] for m in matched)
        case_rows.append([case_id, len(matched), st["MATCH"], st["PARTIAL"], st["NOT_FOUND"], st["CONFLICT"],
                          score["score"], score["classification"]])
    labels = ["MATCH", "PARTIAL", "NOT_FOUND", "CONFLICT"]
    conf_rows = [[f"gold {g}"] + [confusion[(g, p)] for p in labels + ["NOT_EXTRACTED"]] for g in labels]
    return {"accuracy": correct / total, "n": total, "missing": missing_reqs, "confusion": conf_rows,
            "case_rows": case_rows, "failures": failures}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-embeddings", action="store_true")
    args = ap.parse_args(argv)
    cl, cm, mt = eval_clinical(), eval_claims(), eval_matching()
    ret = [(TfidfRetriever.name, eval_retrieval(TfidfRetriever)), (BM25Retriever.name, eval_retrieval(BM25Retriever))]
    sweep, emb_error = [], None
    if not args.no_embeddings:
        try:
            ret.append((EmbeddingRetriever.name, eval_retrieval(EmbeddingRetriever)))
            ret.append((HybridRetriever.name, eval_retrieval(HybridRetriever)))
            sweep = [(w, eval_retrieval(_hybrid_with(w))) for w in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8)]
        except Exception as err:
            emb_error = f"{type(err).__name__}: {err}"
    nq = ret[0][1]["n"]
    lines = [
        "# ClaimAssist AI - Extended Evaluation (4 specialities)", "",
        f"Generated {date.today().isoformat()} by `python -m evaluation.evaluate_extended`. "
        f"{cl['n']} clinical notes, {cm['n']} rejection letters, {nq} retrieval queries over {len(X.POLICIES)} policies, "
        f"{len(X.MATCH_CASES)} end-to-end matching cases ({mt['n']} labelled requirements). All synthetic; gold labels come from the "
        "facts each note was written with, and several notes are deliberately phrased in ways the extractor was not written for. "
        "LLM fallback off (deterministic pipeline).", "",
        "## 1. Clinical and administrative evidence extraction", "",
        md_table(["Field", "TP", "FP", "FN", "Precision", "Recall", "F1"], cl["rows"]), "",
        "By speciality (micro over all scored fields):", "",
        md_table(["Speciality", "Notes", "Precision", "Recall", "F1"], cl["spec_rows"]), "",
        "## 2. Rejection-letter parsing (regex, no LLM)", "",
        md_table(["Field", "Correct", "Accuracy"], cm["rows"]), "",
        md_table(["Letter format", "Letters", "Field accuracy"], cm["fmt_rows"]), "",
        "## 3. Policy retrieval", "",
        md_table(["Retriever", "Hit@1", "Hit@3", "MRR", f"Recall@{TOP_K}"],
                 [[n, pct(r["hit1"]), pct(r["hit3"]), f"{r['mrr']:.2f}", pct(r["recall6"])] for n, r in ret]),
    ]
    if sweep:
        lines += ["", "Hybrid dense weight w (default 0.6, fixed before this sweep):", "",
                  md_table(["w", "Hit@1", "Hit@3", "MRR", f"Recall@{TOP_K}"],
                           [[w, pct(r["hit1"]), pct(r["hit3"]), f"{r['mrr']:.2f}", pct(r["recall6"])] for w, r in sweep])]
    if emb_error:
        lines += ["", f"_Embedding retrievers not run: {emb_error[:160]}_"]
    lines += [
        "", "## 4. Requirement matching", "",
        f"Status accuracy: **{pct(mt['accuracy'])}** ({mt['n']} labelled requirements; "
        f"{mt['missing']} gold requirements were not extracted from the policy at all).", "",
        md_table(["", "pred MATCH", "pred PARTIAL", "pred NOT_FOUND", "pred CONFLICT", "not extracted"], mt["confusion"]), "",
        md_table(["Case", "Requirements", "MATCH", "PARTIAL", "NOT_FOUND", "CONFLICT", "Score", "Class"], mt["case_rows"]), "",
        "## 5. Where it fails", "",
        md_table(["Case", "Field / requirement", "Expected", "Got"],
                 [[a, b, str(c), str(d)] for a, b, c, d in cl["failures"] + cm["failures"] + mt["failures"]]),
    ]
    with open(os.path.join(HERE, "RESULTS_EXTENDED.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines))
    return {"clinical": cl, "claims": cm, "matching": mt, "retrieval": dict(ret)}


if __name__ == "__main__":
    main()
