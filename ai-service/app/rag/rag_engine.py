"""
RAGEngine: hybrid retrieval over one policy's chunks.

  score = w * cosine(MiniLM query, chunk)  +  (1 - w) * BM25(query, chunk) / max BM25

Dense similarity captures meaning ("tried physiotherapy" ~ "conservative care");
BM25 rewards the exact terms policies are written in ("six (6) weeks", "NSAIDs").
If the embedding model cannot be loaded, or a policy was indexed while it was
unavailable, retrieval degrades automatically to BM25 instead of failing.

RETRIEVAL_MODE: "hybrid" (default) | "dense" | "keyword".
HYBRID_DENSE_WEIGHT: w, default 0.6.
"""

import os
import logging
from typing import List, Dict, Any

from app.rag.keyword import BM25
from app.rag.policy_indexer import try_get_embedding_model
from app.rag.vector_store import get_vector_store

logger = logging.getLogger("claimassist.rag")

RETRIEVAL_MODE = os.getenv("RETRIEVAL_MODE", "hybrid").strip().lower() or "hybrid"
DENSE_WEIGHT = float(os.getenv("HYBRID_DENSE_WEIGHT", "0.6"))


class PolicyNotIndexedError(Exception):
    pass


def fuse_scores(dense: List[float], keyword: List[float], weight: float = DENSE_WEIGHT) -> List[float]:
    """Weighted fusion of cosine similarity (clipped at 0) and max-normalised BM25."""
    return [weight * max(d, 0.0) + (1 - weight) * k for d, k in zip(dense, keyword)]


def retrieve_policy_sections(policy_id: str, query: str, top_k: int = 5) -> List[Dict[str, Any]]:
    store = get_vector_store()
    chunks = store.get_chunks(policy_id)
    if not chunks:
        raise PolicyNotIndexedError(f"Policy '{policy_id}' has not been indexed yet.")

    keyword = BM25([f"{c['section']} {c['text']}" for c in chunks]).normalized_scores(query)

    dense = None
    if RETRIEVAL_MODE != "keyword":
        model = try_get_embedding_model()
        if model is not None and store.has_vectors(policy_id):
            query_vec = model.encode([query], normalize_embeddings=True)[0]
            hits = store.search(policy_id, query_vec, len(chunks)) or []
            by_idx = {h.get("chunkIndex"): h["relevance"] for h in hits}
            dense = [float(by_idx.get(c["chunkIndex"], 0.0)) for c in chunks]

    if dense is None:
        method, scores = "keyword", keyword
    elif RETRIEVAL_MODE == "dense":
        method, scores = "dense", dense
    else:
        method, scores = "hybrid", fuse_scores(dense, keyword)

    order = sorted(range(len(chunks)), key=lambda i: scores[i], reverse=True)[:top_k]
    results = []
    for i in order:
        c = chunks[i]
        results.append({
            "policyName": c["policyName"],
            "payer": c["payer"],
            "section": c["section"],
            "page": c["page"],
            "text": c["text"],
            "relevance": round(float(scores[i]), 4),
            "denseScore": None if dense is None else round(dense[i], 4),
            "keywordScore": round(keyword[i], 4),
            "retrieval": method,
        })
    return results
