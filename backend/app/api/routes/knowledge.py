from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_role
from app.core.config import settings
from app.db.session import get_db
from app.models import Document, User
from app.rag.ingest import ingest_document
from app.rag.loader import UnsupportedDocument
from app.rag.retriever import search as rag_search
from app.schemas import DocCategory, DocumentOut, SearchHit

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("/documents", response_model=list[DocumentOut])
def documents(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.scalars(select(Document).order_by(Document.created_at.desc())).all()


@router.post("/documents", response_model=DocumentOut, status_code=201)
async def upload(
    file: UploadFile = File(...),
    title: str | None = Form(None),
    category: DocCategory = Form("policy"),
    db: Session = Depends(get_db),
    user: User = Depends(require_role("hr")),
):
    limit = settings.MAX_UPLOAD_MB * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"File is larger than {settings.MAX_UPLOAD_MB} MB")
    if not data:
        raise HTTPException(400, "The file is empty")
    try:
        return ingest_document(
            db, data=data, filename=file.filename or "document.txt", content_type=file.content_type or "",
            title=title, category=category, uploaded_by_id=user.id,
        )
    except UnsupportedDocument as exc:
        raise HTTPException(415, str(exc)) from exc


@router.delete("/documents/{doc_id}", status_code=204)
def delete(doc_id: int, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    doc = db.get(Document, doc_id)
    if not doc:
        raise HTTPException(404, "Document not found")
    stored = settings.UPLOAD_DIR / f"{doc.id}_{doc.filename}"
    db.delete(doc)
    db.commit()
    stored.unlink(missing_ok=True)


@router.get("/search", response_model=list[SearchHit])
def search(
    q: str = Query(..., min_length=2, max_length=500),
    k: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    _=Depends(get_current_user),
):
    return [SearchHit(**h.__dict__) for h in rag_search(db, q, k)]
