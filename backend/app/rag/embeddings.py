"""Optional dense embeddings for hybrid retrieval.

Providers: Voyage AI (VOYAGE_API_KEY) or a local Ollama embedding model
(OLLAMA_EMBED_MODEL, default nomic-embed-text). With neither, retrieval is BM25 only.
"""
import logging

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import ollama
from app.core.config import settings

log = logging.getLogger(__name__)
_voyage = None

# nomic-embed-text was trained with task prefixes; other models ignore them harmlessly.
_NOMIC_PREFIX = {"document": "search_document: ", "query": "search_query: "}


def provider() -> str | None:
    mode = settings.EMBEDDINGS_PROVIDER.lower()
    if mode in ("auto", "voyage") and settings.VOYAGE_API_KEY:
        return "voyage"
    if mode in ("auto", "ollama") and ollama.has_model(settings.OLLAMA_EMBED_MODEL):
        return "ollama"
    return None


def enabled() -> bool:
    return provider() is not None


def model_name() -> str | None:
    return {"voyage": settings.VOYAGE_MODEL, "ollama": settings.OLLAMA_EMBED_MODEL}.get(provider() or "")


def _voyage_client():
    global _voyage
    if _voyage is None:
        import voyageai

        _voyage = voyageai.Client(api_key=settings.VOYAGE_API_KEY, max_retries=2, timeout=30)
    return _voyage


def _embed_ollama(texts: list[str], input_type: str) -> list[list[float]]:
    prefix = _NOMIC_PREFIX.get(input_type, "") if "nomic" in settings.OLLAMA_EMBED_MODEL else ""
    out: list[list[float]] = []
    with httpx.Client(base_url=settings.OLLAMA_BASE_URL.rstrip("/"), timeout=120) as c:
        for i in range(0, len(texts), 32):
            r = c.post("/api/embed", json={
                "model": settings.OLLAMA_EMBED_MODEL,
                "input": [prefix + t for t in texts[i : i + 32]],
                "keep_alive": settings.OLLAMA_KEEP_ALIVE,
            })
            r.raise_for_status()
            out.extend(r.json()["embeddings"])
    return out


def embed(texts: list[str], input_type: str) -> list[list[float]] | None:
    """Embed texts; returns None (and logs) on failure so ingestion never hard-fails."""
    p = provider()
    if not p or not texts:
        return None
    try:
        if p == "ollama":
            return _embed_ollama(texts, input_type)
        out: list[list[float]] = []
        for i in range(0, len(texts), 64):
            res = _voyage_client().embed(texts[i : i + 64], model=settings.VOYAGE_MODEL, input_type=input_type)
            out.extend(res.embeddings)
        return out
    except Exception:  # network/quota errors shouldn't break uploads or chat
        log.exception("Embedding request failed; continuing with keyword retrieval only")
        return None


def backfill(db: Session) -> int:
    """Embed chunks that have no vector yet (e.g. ingested before embeddings were enabled)."""
    from app.models import DocumentChunk

    if not enabled():
        return 0
    # JSON columns store None as JSON 'null', so filter in Python rather than with IS NULL.
    chunks = [c for c in db.scalars(select(DocumentChunk)).all() if not c.embedding]
    if not chunks:
        return 0
    vectors = embed([f"{c.heading or ''}\n{c.text}" for c in chunks], input_type="document")
    if not vectors:
        return 0
    for c, v in zip(chunks, vectors):
        c.embedding = v
    db.commit()
    log.info("Embedded %d knowledge-base chunks with %s", len(chunks), model_name())
    return len(chunks)
