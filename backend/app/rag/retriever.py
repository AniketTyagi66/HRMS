"""Hybrid retriever: BM25 keyword search, fused with vector search when embeddings exist.

The index is rebuilt lazily whenever the set of chunks in the database changes, so it
stays correct across multiple API workers without any shared cache.
"""
import math
import re
import logging
import threading
import time
from dataclasses import dataclass

from rank_bm25 import BM25Okapi
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Document, DocumentChunk
from app.rag import embeddings

log = logging.getLogger(__name__)

STOPWORDS = set(
    """a an and are as at be but by can do does for from has have how i if in into is it its
    me my of on or our so than that the their them then there these they this to us was we
    what when where which who why will with you your about any all also am been being did
    get got may might must should would could per""".split()
)


def _stem(w: str) -> str:
    for suf in ("ization", "ations", "ation", "ments", "ment", "ness", "ings", "ing", "ies", "ied", "ed", "es", "s"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            return w[: -len(suf)] + ("y" if suf in ("ies", "ied") else "")
    return w


def tokenize(text: str) -> list[str]:
    return [_stem(t) for t in re.findall(r"[a-z0-9]+", text.lower()) if t not in STOPWORDS and len(t) > 1]


@dataclass
class Hit:
    chunk_id: int
    document_id: int
    document_title: str
    heading: str | None
    text: str
    score: float


class _Index:
    def __init__(self):
        self.signature = None
        self.rows: list[tuple[int, int, str, str | None, str, list[float] | None]] = []
        self.bm25: BM25Okapi | None = None
        self.lock = threading.Lock()
        self.loaded_at = 0.0
        self.missing_vectors = 0


_index = _Index()


def retrieval_mode() -> str:
    return "hybrid" if embeddings.enabled() else "bm25"


def _signature(db: Session):
    return db.execute(select(func.count(DocumentChunk.id), func.max(DocumentChunk.id))).one()


_backfilling = threading.Lock()


def _backfill_async() -> None:
    """Embed chunks lacking vectors in the background (e.g. Ollama came up after ingest)."""
    if not _backfilling.acquire(blocking=False):
        return

    def work():
        from app.db.session import SessionLocal

        try:
            with SessionLocal() as db:
                if embeddings.backfill(db):
                    invalidate()
        except Exception:
            log.exception("Embedding backfill failed")
        finally:
            _backfilling.release()

    threading.Thread(target=work, name="embed-backfill", daemon=True).start()


def invalidate() -> None:
    _index.signature = None


def _stale(sig) -> bool:
    if sig != _index.signature:
        return True
    # Vectors may have been added by another worker's backfill; recheck periodically.
    return bool(_index.missing_vectors) and embeddings.enabled() and time.monotonic() - _index.loaded_at > 30


def _ensure_index(db: Session) -> _Index:
    sig = tuple(_signature(db))
    if not _stale(sig):
        return _index
    with _index.lock:
        if not _stale(sig):
            return _index
        rows = db.execute(
            select(
                DocumentChunk.id, DocumentChunk.document_id, Document.title,
                DocumentChunk.heading, DocumentChunk.text, DocumentChunk.embedding,
            )
            .join(Document)
            .where(Document.status == "indexed")
            .order_by(DocumentChunk.id)
        ).all()
        _index.rows = [tuple(r) for r in rows]
        corpus = [tokenize(f"{r[2]} {r[3] or ''} {r[4]}") for r in _index.rows]
        _index.bm25 = BM25Okapi(corpus) if corpus else None
        _index.signature = sig
        _index.loaded_at = time.monotonic()
        _index.missing_vectors = sum(1 for r in _index.rows if not r[5])
    if _index.missing_vectors and embeddings.enabled():
        _backfill_async()
    return _index


def _cosine(a: list[float], b: list[float]) -> float:
    if len(a) != len(b):  # vectors from a different embedding model
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


MIN_RELATIVE_SCORE = 0.3  # drop keyword hits far weaker than the best match
MIN_VECTOR_SCORE = 0.56   # cosine floor for semantic-only hits (tuned for nomic-embed-text)
VECTOR_WINDOW = 0.12      # keep semantic hits close to the best one


def search(db: Session, query: str, k: int = 5) -> list[Hit]:
    idx = _ensure_index(db)
    if not idx.rows or idx.bm25 is None:
        return []
    q_tokens = tokenize(query)
    bm = idx.bm25.get_scores(q_tokens) if q_tokens else [0.0] * len(idx.rows)

    ranked_bm = sorted(range(len(idx.rows)), key=lambda i: bm[i], reverse=True)
    top = bm[ranked_bm[0]] if ranked_bm else 0
    candidates = [i for i in ranked_bm[: max(k * 4, 20)] if bm[i] > 0 and bm[i] >= top * MIN_RELATIVE_SCORE]

    vec_scores: dict[int, float] = {}
    if embeddings.enabled() and any(r[5] for r in idx.rows):
        qv = embeddings.embed([query], input_type="query")
        if qv:
            for i, r in enumerate(idx.rows):
                if r[5] and len(r[5]) == len(qv[0]):
                    vec_scores[i] = _cosine(qv[0], r[5])

    if vec_scores:
        # Reciprocal-rank fusion of keyword and vector rankings.
        ranked_vec = sorted(vec_scores, key=vec_scores.get, reverse=True)[: max(k * 4, 20)]
        best = vec_scores[ranked_vec[0]]
        ranked_vec = [i for i in ranked_vec if vec_scores[i] >= max(MIN_VECTOR_SCORE, best - VECTOR_WINDOW)]
        fused: dict[int, float] = {}
        for rank, i in enumerate(candidates):
            fused[i] = fused.get(i, 0) + 1 / (60 + rank)
        for rank, i in enumerate(ranked_vec):
            fused[i] = fused.get(i, 0) + 1 / (60 + rank)
        order = sorted(fused, key=fused.get, reverse=True)[:k]
        scores = {i: fused[i] * 100 for i in order}
    else:
        order = candidates[:k]
        scores = {i: float(bm[i]) for i in order}

    return [
        Hit(chunk_id=idx.rows[i][0], document_id=idx.rows[i][1], document_title=idx.rows[i][2],
            heading=idx.rows[i][3], text=idx.rows[i][4], score=round(scores[i], 4))
        for i in order
    ]
