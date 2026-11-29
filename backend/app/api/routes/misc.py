"""Performance reviews, announcements and the dashboard."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import ensure_can_see, get_current_user, require_role, visible_employee_ids
from app.db.session import get_db
from app.models import Announcement, Employee, PerformanceReview, User
from app.schemas import AnnouncementIn, AnnouncementOut, ReviewIn, ReviewOut
from app.services import hr

performance = APIRouter(prefix="/performance", tags=["performance"])
announcements = APIRouter(prefix="/announcements", tags=["announcements"])
dashboard = APIRouter(prefix="/dashboard", tags=["dashboard"])


@performance.get("/reviews", response_model=list[ReviewOut])
def list_reviews(employee_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if employee_id:
        ensure_can_see(db, user, employee_id)
    return hr.reviews_for(db, visible_employee_ids(db, user), employee_id)


@performance.post("/reviews", response_model=ReviewOut, status_code=201)
def create_review(body: ReviewIn, db: Session = Depends(get_db), user: User = Depends(require_role("manager"))):
    if not db.get(Employee, body.employee_id):
        raise HTTPException(404, "Employee not found")
    ensure_can_see(db, user, body.employee_id)
    if body.employee_id == user.employee_id:
        raise HTTPException(400, "You can't review yourself")
    r = PerformanceReview(**body.model_dump(), reviewer_id=user.id, status="submitted")
    db.add(r)
    db.commit()
    return next(x for x in hr.reviews_for(db, None, body.employee_id) if x["id"] == r.id)


def _ann(a: Announcement, db: Session) -> dict:
    author = db.get(User, a.author_id) if a.author_id else None
    return {**{k: getattr(a, k) for k in ("id", "title", "body", "priority", "pinned", "created_at")},
            "author_email": author.email if author else None,
            "author_name": author.employee.full_name if author and author.employee else None}


@announcements.get("", response_model=list[AnnouncementOut])
def list_announcements(db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = db.scalars(select(Announcement).order_by(Announcement.pinned.desc(), Announcement.created_at.desc()))
    return [_ann(a, db) for a in rows]


@announcements.post("", response_model=AnnouncementOut, status_code=201)
def create_announcement(body: AnnouncementIn, db: Session = Depends(get_db), user: User = Depends(require_role("hr"))):
    a = Announcement(**body.model_dump(), author_id=user.id)
    db.add(a)
    db.commit()
    db.refresh(a)
    return _ann(a, db)


@announcements.delete("/{ann_id}", status_code=204)
def delete_announcement(ann_id: int, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    a = db.get(Announcement, ann_id)
    if not a:
        raise HTTPException(404, "Announcement not found")
    db.delete(a)
    db.commit()


@dashboard.get("/overview")
def overview(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return hr.dashboard_overview(db, user)
