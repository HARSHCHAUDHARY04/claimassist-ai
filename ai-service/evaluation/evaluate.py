"""
Measures the ClaimAssist AI pipeline against the hand-labelled set in
dataset.py and writes the results to evaluation/RESULTS.md.

    cd ai-service
    python -m evaluation.evaluate                 # everything
    python -m evaluation.evaluate --no-embeddings # skip the MiniLM model

What is measured:
  1. Clinical evidence extraction - precision / recall / F1 per field.
  2. Claim rejection-letter parsing - per-field accuracy.
  3. Policy retrieval (RAG) - Hit@1, Hit@3, MRR and Recall@6 for the real
     MiniLM embedding retriever, compared with a TF-IDF keyword baseline.
  4. Requirement matching - accuracy of MATCH / PARTIAL / NOT_FOUND against
     a reviewer's judgement, plus the appealability score per demo case.

The LLM is forced to the deterministic mock provider so the numbers measure
the rule-based pipeline itself and are reproducible.
"""

import argparse
import json
import math
import os
import re
import sys
from collections import Counter
from datetime import date

os.environ["LLM_PROVIDER"] = "mock"

from app.services.clinical_extractor import extract_clinical_evidence  # noqa: E402
from app.services.claim_parser import parse_claim_text  # noqa: E402
from app.services.requirement_matcher import match_all_requirements, _duration_weeks  # noqa: E402
from app.services.scoring import compute_appealability_score  # noqa: E402
from app.extraction.requirement_extractor import extract_requirements  # noqa: E402
from app.rag.policy_indexer import chunk_policy_text  # noqa: E402

from evaluation import dataset  # noqa: E402

HERE = os.path.dirname(__file__)
TOP_K = 6


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def prf(tp: int, fp: int, fn: int):
    p = tp / (tp + fp) if tp + fp else 1.0
    r = tp / (tp + fn) if tp + fn else 1.0
    f = 2 * p * r / (p + r) if p + r else 0.0
    return p, r, f


def pct(x: float) -> str:
    return f"{x * 100:.0f}%"


def md_table(headers, rows) -> str:
    out = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
    out += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(out)


# ---------------------------------------------------------------------------
# 1. clinical extraction
# ---------------------------------------------------------------------------

def eval_clinical():
    counts = {f: Counter() for f in ["duration", "conservative_treatment", "treatment_failed", "physician_recommendation", "symptoms"]}
    failures = []

    for case in dataset.CLINICAL_CASES:
        ev = extract_clinical_evidence(case["text"]())
        gold = case["gold"]

        # duration: a scalar; a wrong value is both a false positive and a false negative
        pred_w = round(_duration_weeks(ev["duration"])) if ev["duration"] else None
        gold_w = gold["duration_weeks"]
        c = counts["duration"]
        if pred_w is not None and gold_w is not None and pred_w == gold_w:
            c["tp"] += 1
        else:
            if pred_w is not None:
                c["fp"] += 1
            if gold_w is not None:
                c["fn"] += 1
            if pred_w != gold_w:
                failures.append((case["id"], "duration", gold_w, pred_w))

        for field, pred, gold_v in [
            ("conservative_treatment", set(ev["conservative_treatment"]), gold["conservative_treatment"]),
            ("symptoms", set(ev["symptoms"]), gold["symptoms"]),
        ]:
            c = counts[field]
            c["tp"] += len(pred & gold_v)
            c["fp"] += len(pred - gold_v)
            c["fn"] += len(gold_v - pred)
            if pred != gold_v:
                failures.append((case["id"], field, sorted(gold_v), sorted(pred)))

        for field, pred, gold_v in [
            ("treatment_failed", bool(ev["treatment_failed"]), gold["treatment_failed"]),
            ("physician_recommendation", bool(ev["physician_recommendation"]), gold["physician_recommendation"]),
        ]:
            c = counts[field]
            if pred and gold_v:
                c["tp"] += 1
            elif pred and not gold_v:
                c["fp"] += 1
            elif gold_v and not pred:
                c["fn"] += 1
            else:
                c["tn"] += 1
            if pred != gold_v:
                failures.append((case["id"], field, gold_v, pred))

    rows, tot = [], Counter()
    for field, c in counts.items():
        p, r, f = prf(c["tp"], c["fp"], c["fn"])
        tot.update(c)
        rows.append([field, c["tp"], c["fp"], c["fn"], pct(p), pct(r), f"{f:.2f}"])
    p, r, f = prf(tot["tp"], tot["fp"], tot["fn"])
    rows.append(["**all fields (micro)**", tot["tp"], tot["fp"], tot["fn"], pct(p), pct(r), f"**{f:.2f}**"])
    return {"rows": rows, "micro": {"precision": p, "recall": r, "f1": f}, "failures": failures}


# ---------------------------------------------------------------------------
# 2. claim parsing
# ---------------------------------------------------------------------------

def _norm(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return round(float(v), 2)
    return re.sub(r"\s+", " ", str(v)).strip().lower()


def eval_claims():
    per_field = Counter()
    correct = Counter()
    failures = []
    for case in dataset.CLAIM_CASES:
        parsed = parse_claim_text(case["text"]())
        for field in dataset.CLAIM_FIELDS:
            gold_v, pred_v = _norm(case["gold"][field]), _norm(parsed.get(field))
            per_field[field] += 1
            if gold_v == pred_v:
                correct[field] += 1
            else:
                failures.append((case["id"], field, case["gold"][field], parsed.get(field)))
    rows = [[f, f"{correct[f]}/{per_field[f]}", pct(correct[f] / per_field[f])] for f in dataset.CLAIM_FIELDS]
    total_c, total_n = sum(correct.values()), sum(per_field.values())
    rows.append(["**all fields**", f"{total_c}/{total_n}", f"**{pct(total_c / total_n)}**"])
    return {"rows": rows, "accuracy": total_c / total_n, "failures": failures}


# ---------------------------------------------------------------------------
# 3. retrieval
# ---------------------------------------------------------------------------

_STOP = set("a an and are as at be by can do does for from has have how i if in is it its of on or the this to "
            "was what when which who will with must be before after".split())


def _tokens(text):
    return [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOP and len(w) > 1]


class TfidfRetriever:
    """Keyword baseline: TF-IDF vectors + cosine similarity."""
    name = "TF-IDF keyword baseline"

    def fit(self, chunks):
        self.chunks = chunks
        docs = [Counter(_tokens(c["text"] + " " + c["section"])) for c in chunks]
        n = len(docs)
        df = Counter(t for d in docs for t in d)
        self.idf = {t: math.log((1 + n) / (1 + df[t])) + 1 for t in df}
        self.vecs = [self._vec(d) for d in docs]
        return self

    def _vec(self, counts):
        v = {t: tf * self.idf.get(t, 0.0) for t, tf in counts.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        return {t: x / norm for t, x in v.items()}

    def rank(self, query):
        q = self._vec(Counter(_tokens(query)))
        scores = [sum(w * d.get(t, 0.0) for t, w in q.items()) for d in self.vecs]
        return sorted(range(len(self.chunks)), key=lambda i: scores[i], reverse=True)


class EmbeddingRetriever:
    """The production retriever: all-MiniLM-L6-v2 via fastembed, cosine similarity
    (same model, normalisation and scoring as app/rag)."""
    name = "MiniLM embeddings only"

    def __init__(self):
        from app.rag.policy_indexer import get_embedding_model
        self.model = get_embedding_model()

    def fit(self, chunks):
        self.chunks = chunks
        self.mat = self.model.encode([c["text"] for c in chunks], normalize_embeddings=True)
        return self

    def rank(self, query):
        import numpy as np
        q = self.model.encode([query], normalize_embeddings=True)[0]
        scores = self.mat @ q
        return list(np.argsort(-scores))


class BM25Retriever:
    """Production keyword retriever (app/rag/keyword.py) — also the offline fallback."""
    name = "BM25 keyword (offline fallback)"

    def fit(self, chunks):
        from app.rag.keyword import BM25
        self.chunks = chunks
        self.bm25 = BM25([f"{c['section']} {c['text']}" for c in chunks])
        return self

    def rank(self, query):
        scores = self.bm25.scores(query)
        return sorted(range(len(self.chunks)), key=lambda i: scores[i], reverse=True)


class HybridRetriever(EmbeddingRetriever):
    """Production default: weighted fusion of MiniLM cosine and normalised BM25
    (same fuse_scores() as app/rag/rag_engine.py)."""
    name = "Hybrid MiniLM + BM25 (production)"
    weight = None

    def fit(self, chunks):
        from app.rag.keyword import BM25
        super().fit(chunks)
        self.bm25 = BM25([f"{c['section']} {c['text']}" for c in chunks])
        return self

    def rank(self, query):
        from app.rag.rag_engine import fuse_scores, DENSE_WEIGHT
        q = self.model.encode([query], normalize_embeddings=True)[0]
        dense = [float(x) for x in (self.mat @ q)]
        fused = fuse_scores(dense, self.bm25.normalized_scores(query), self.weight if self.weight is not None else DENSE_WEIGHT)
        return sorted(range(len(self.chunks)), key=lambda i: fused[i], reverse=True)


def _hybrid_with(weight):
    class _H(HybridRetriever):
        pass
    _H.weight = weight
    _H.name = f"Hybrid, dense weight {weight}"
    return _H


def _is_relevant(chunk, prefixes):
    # "Section 4" must not match "Section 4x"; allow "Section 4" and "Section 4.2".
    sec = chunk["section"]
    return any(sec == p or sec.startswith(p + " ") or sec.startswith(p + ".") for p in prefixes)


def eval_retrieval(retriever_factory):
    chunks_by_policy = {}
    for key, (name, payer, fname) in dataset.POLICIES.items():
        chunks = chunk_policy_text(dataset.demo_file("policies", fname))
        for c in chunks:
            c["policyName"] = name
        chunks_by_policy[key] = chunks

    retrievers = {key: retriever_factory().fit(chunks) for key, chunks in chunks_by_policy.items()}
    hit1 = hit3 = rr = recall = 0.0
    per_query = []
    for key, query, relevant in dataset.RETRIEVAL_QUERIES:
        chunks = chunks_by_policy[key]
        order = retrievers[key].rank(query)
        flags = [_is_relevant(chunks[i], relevant) for i in order]
        first = next((i for i, f in enumerate(flags) if f), None)
        n_rel = sum(1 for c in chunks if _is_relevant(c, relevant))
        hit1 += 1 if first == 0 else 0
        hit3 += 1 if first is not None and first < 3 else 0
        rr += 1 / (first + 1) if first is not None else 0
        recall += (sum(flags[:TOP_K]) / n_rel) if n_rel else 1.0
        per_query.append((key, query, None if first is None else first + 1, chunks[order[0]]["section"]))
    n = len(dataset.RETRIEVAL_QUERIES)
    return {"hit1": hit1 / n, "hit3": hit3 / n, "mrr": rr / n, "recall6": recall / n, "per_query": per_query}


# ---------------------------------------------------------------------------
# 4. matching + scoring
# ---------------------------------------------------------------------------

def eval_matching():
    total = correct = 0
    confusion = Counter()
    case_rows = []
    failures = []
    for case in dataset.MATCH_CASES:
        name, payer, fname = dataset.POLICIES[case["policy"]]
        chunks = chunk_policy_text(dataset.demo_file("policies", fname))
        for c in chunks:
            c["policyName"] = name
        # All policy chunks, not the top-k: this isolates matching from retrieval.
        reqs = extract_requirements(chunks)
        evidence = extract_clinical_evidence(case["notes"]())
        matched = match_all_requirements(reqs, evidence)
        for m in matched:
            gold = case["gold"].get(m["label"])
            if gold is None:
                continue  # "general" requirements have no gold label
            total += 1
            confusion[(gold, m["status"])] += 1
            if gold == m["status"]:
                correct += 1
            else:
                failures.append((case["id"], m["label"], gold, m["status"]))
        score = compute_appealability_score(matched, evidence["extractionCompleteness"], True)
        statuses = Counter(m["status"] for m in matched)
        case_rows.append([case["id"], len(matched), statuses["MATCH"], statuses["PARTIAL"], statuses["NOT_FOUND"],
                          score["score"], score["classification"]])
    labels = ["MATCH", "PARTIAL", "NOT_FOUND"]
    conf_rows = [[f"gold {g}"] + [confusion[(g, p)] for p in labels] for g in labels]
    return {"accuracy": correct / total if total else 0, "n": total, "case_rows": case_rows,
            "confusion": conf_rows, "failures": failures}


# ---------------------------------------------------------------------------

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-embeddings", action="store_true", help="skip the MiniLM retriever (no model download)")
    args = ap.parse_args(argv)

    clinical = eval_clinical()
    claims = eval_claims()
    tfidf = eval_retrieval(TfidfRetriever)
    bm25 = eval_retrieval(BM25Retriever)
    emb, hyb, sweep, emb_error = None, None, [], None
    if not args.no_embeddings:
        try:
            emb = eval_retrieval(EmbeddingRetriever)
            hyb = eval_retrieval(HybridRetriever)
            sweep = [(w, eval_retrieval(_hybrid_with(w))) for w in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8)]
        except Exception as err:  # model not downloadable offline
            emb_error = f"{type(err).__name__}: {err}"
    matching = eval_matching()

    lines = [
        "# ClaimAssist AI - Evaluation Results",
        "",
        f"Generated {date.today().isoformat()} by `python -m evaluation.evaluate`. "
        f"Dataset: `evaluation/dataset.py` ({len(dataset.CLINICAL_CASES)} clinical notes, "
        f"{len(dataset.CLAIM_CASES)} rejection letters, {len(dataset.RETRIEVAL_QUERIES)} retrieval queries over "
        f"{len(dataset.POLICIES)} policies, {len(dataset.MATCH_CASES)} end-to-end cases). "
        "All data is synthetic and hand-labelled; LLM fallback disabled (mock provider), so these numbers "
        "measure the deterministic pipeline. Hard cases are included on purpose.",
        "",
        "## 1. Clinical evidence extraction",
        "",
        md_table(["Field", "TP", "FP", "FN", "Precision", "Recall", "F1"], clinical["rows"]),
        "",
        "## 2. Claim rejection-letter parsing (regex, no LLM)",
        "",
        md_table(["Field", "Correct", "Accuracy"], claims["rows"]),
        "",
        "## 3. Policy retrieval (RAG)",
        "",
    ]
    ret_rows = [[tfidf_name, pct(r["hit1"]), pct(r["hit3"]), f"{r['mrr']:.2f}", pct(r["recall6"])]
                for tfidf_name, r in [(TfidfRetriever.name, tfidf), (BM25Retriever.name, bm25)]
                + ([(EmbeddingRetriever.name, emb), (HybridRetriever.name, hyb)] if emb else [])]
    lines.append(md_table(["Retriever", "Hit@1", "Hit@3", "MRR", f"Recall@{TOP_K}"], ret_rows))
    if sweep:
        lines += ["", "Sensitivity of the hybrid to the dense weight w (production default 0.6, chosen before this sweep):", "",
                  md_table(["w", "Hit@1", "Hit@3", "MRR", f"Recall@{TOP_K}"],
                           [[w, pct(r["hit1"]), pct(r["hit3"]), f"{r['mrr']:.2f}", pct(r["recall6"])] for w, r in sweep])]
    if emb_error:
        lines += ["", f"_MiniLM retriever not run: the model could not be loaded ({emb_error[:160]}). "
                      "Run this script where the model can download (or is cached) to fill in that row._"]
    lines += [
        "",
        "## 4. Requirement matching and scores",
        "",
        f"Status accuracy vs. reviewer labels: **{pct(matching['accuracy'])}** ({matching['n']} labelled requirements).",
        "",
        md_table(["", "pred MATCH", "pred PARTIAL", "pred NOT_FOUND"], matching["confusion"]),
        "",
        md_table(["Case", "Requirements", "MATCH", "PARTIAL", "NOT_FOUND", "Score", "Class"], matching["case_rows"]),
        "",
        "## 5. Where it fails",
        "",
        md_table(["Case", "Field", "Expected", "Got"],
                 [[c, f, json.dumps(g, default=list), json.dumps(p, default=list)]
                  for c, f, g, p in clinical["failures"] + claims["failures"] + matching["failures"]]),
        "",
    ]
    report = "\n".join(lines)
    with open(os.path.join(HERE, "RESULTS.md"), "w", encoding="utf-8") as f:
        f.write(report)
    print(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
