from pathlib import Path

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import Document, DocumentChunk
from app.rag import embeddings
from app.rag.chunker import chunk_text
from app.rag.loader import extract_text


def ingest_document(
    db: Session,
    *,
    data: bytes,
    filename: str,
    content_type: str,
    title: str | None,
    category: str,
    uploaded_by_id: int | None,
) -> Document:
    """Extract → chunk → (embed) → store. Raises UnsupportedDocument for bad input."""
    text = extract_text(data, filename)
    chunks = chunk_text(text, settings.CHUNK_SIZE, settings.CHUNK_OVERLAP)
    vectors = embeddings.embed([f"{c.heading or ''}\n{c.text}" for c in chunks], input_type="document")

    doc = Document(
        title=(title or Path(filename).stem.replace("_", " ").replace("-", " ")).strip()[:200],
        filename=Path(filename).name[:255],
        content_type=content_type or "application/octet-stream",
        category=category,
        size_bytes=len(data),
        chunk_count=len(chunks),
        status="indexed",
        uploaded_by_id=uploaded_by_id,
    )
    db.add(doc)
    db.flush()
    for i, c in enumerate(chunks):
        db.add(DocumentChunk(
            document_id=doc.id, idx=i, heading=(c.heading or None) and c.heading[:255], text=c.text,
            embedding=vectors[i] if vectors else None,
        ))
    db.commit()
    db.refresh(doc)

    # Keep the original for audit/re-indexing.
    (settings.UPLOAD_DIR / f"{doc.id}_{doc.filename}").write_bytes(data)
    return doc
