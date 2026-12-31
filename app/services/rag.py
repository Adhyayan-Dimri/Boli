"""Lightweight, zero-dependency BM25-style RAG retriever for Uttarakhand knowledge."""

import json
import math
import re
from collections import Counter
from pathlib import Path

from app.models.schemas import KnowledgeDocument, RetrievalHit

TOKEN_RE = re.compile(r"[\w\u0900-\u097F]+", re.UNICODE)


def _tokenize(text: str) -> list[str]:
    return [t.lower() for t in TOKEN_RE.findall(text)]


class KnowledgeBase:
    """In-memory BM25 retriever loaded from a curated JSON knowledge base."""

    def __init__(self, json_path: Path) -> None:
        self.json_path = json_path
        self.documents: list[KnowledgeDocument] = []
        self._doc_tokens: list[Counter[str]] = []
        self._doc_lengths: list[int] = []
        self._idf: dict[str, float] = {}
        self._avg_len: float = 1.0
        self.load()

    def load(self) -> None:
        """Load documents and precompute BM25 statistics."""
        if not self.json_path.exists():
            self.documents = []
            return

        raw = json.loads(self.json_path.read_text(encoding="utf-8"))
        self.documents = [KnowledgeDocument(**item) for item in raw]

        self._doc_tokens = []
        self._doc_lengths = []
        df: Counter[str] = Counter()

        for doc in self.documents:
            # Weight title and keywords higher by repeating them
            combined = " ".join(
                [
                    doc.title_hi,
                    doc.title_hi,
                    doc.title_en,
                    doc.title_en,
                    " ".join(doc.keywords),
                    " ".join(doc.keywords),
                    doc.summary_hi,
                    doc.details_hi,
                    doc.region,
                ]
            )
            tokens = _tokenize(combined)
            counts = Counter(tokens)
            self._doc_tokens.append(counts)
            self._doc_lengths.append(len(tokens))
            for term in counts:
                df[term] += 1

        n_docs = len(self.documents)
        self._avg_len = (sum(self._doc_lengths) / n_docs) if n_docs else 1.0
        self._idf = {
            term: math.log(1.0 + (n_docs - freq + 0.5) / (freq + 0.5))
            for term, freq in df.items()
        }

    def search(self, query: str, top_k: int = 3) -> list[RetrievalHit]:
        """Return top-k relevant Uttarakhand knowledge documents."""
        if not self.documents or not query.strip():
            return []

        q_tokens = _tokenize(query)
        if not q_tokens:
            return []

        k1 = 1.5
        b = 0.75
        hits: list[RetrievalHit] = []

        for idx, doc in enumerate(self.documents):
            doc_counts = self._doc_tokens[idx]
            doc_len = self._doc_lengths[idx] or 1
            score = 0.0

            for term in q_tokens:
                tf = doc_counts.get(term, 0)
                if tf > 0:
                    idf = self._idf.get(term, 0.0)
                    denom = tf + k1 * (1.0 - b + b * (doc_len / self._avg_len))
                    score += idf * ((tf * (k1 + 1.0)) / denom)
                elif len(term) >= 4:
                    # Mild substring fallback for Devanagari/inflected stems (e.g. गढ़वाल / गढ़वाली)
                    for doc_term, d_tf in doc_counts.items():
                        if len(doc_term) >= 4 and (term in doc_term or doc_term in term):
                            idf = self._idf.get(doc_term, 0.5)
                            score += 0.35 * idf * min(1.0, d_tf / 2.0)
                            break

            if score > 0.0:
                hits.append(RetrievalHit(document=doc, score=round(score, 3)))

        hits.sort(key=lambda h: h.score, reverse=True)
        return hits[:top_k]
