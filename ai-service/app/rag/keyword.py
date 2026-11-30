"""
Keyword retrieval (Okapi BM25) over policy chunks.

Used two ways:
  * as half of the hybrid retriever (rag_engine fuses BM25 with MiniLM cosine
    similarity), because exact terms such as "six (6) weeks", "NSAIDs" or a
    package code matter in insurance policies and dense embeddings can miss them;
  * as the automatic offline fallback when the embedding model cannot be
    loaded (no network on first run, blocked model host, etc.), so retrieval —
    and therefore the live demo — keeps working.

Pure Python, no extra dependencies.
"""

import math
import re
from collections import Counter
from typing import List

_TOKEN = re.compile(r"[a-z0-9]+")
_STOP = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "if", "in",
    "into", "is", "it", "its", "of", "on", "or", "that", "the", "their", "this", "to", "was",
    "were", "which", "with", "what", "when", "how", "must", "should", "does", "do", "any", "all",
}


def _stem(tok: str) -> str:
    # Light suffix stripping so "weeks"/"week" and "documented"/"document" meet.
    for suf in ("ing", "ed", "es", "s"):
        if len(tok) > len(suf) + 3 and tok.endswith(suf):
            return tok[: -len(suf)]
    return tok


def tokenize(text: str) -> List[str]:
    return [_stem(t) for t in _TOKEN.findall((text or "").lower()) if t not in _STOP]


class BM25:
    def __init__(self, documents: List[str], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.docs = [Counter(tokenize(d)) for d in documents]
        self.lens = [sum(d.values()) for d in self.docs]
        self.avg = (sum(self.lens) / len(self.lens)) if self.lens else 0.0
        n = len(self.docs)
        df = Counter(t for d in self.docs for t in d)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def scores(self, query: str) -> List[float]:
        q = tokenize(query)
        out = []
        for d, length in zip(self.docs, self.lens):
            s = 0.0
            for t in q:
                tf = d.get(t)
                if not tf:
                    continue
                denom = tf + self.k1 * (1 - self.b + self.b * (length / (self.avg or 1)))
                s += self.idf.get(t, 0.0) * tf * (self.k1 + 1) / denom
            out.append(s)
        return out

    def normalized_scores(self, query: str) -> List[float]:
        raw = self.scores(query)
        top = max(raw) if raw else 0.0
        return [(s / top) if top > 0 else 0.0 for s in raw]
