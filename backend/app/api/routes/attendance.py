from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import ensure_can_see, get_current_user, require_role, visible_employee_ids
from app.db.session import get_db
from app.models import Attendance, User
from app.schemas import AttendanceBulkIn, AttendanceIn, AttendanceOut, ClockAction, Page
from app.services import hr

router = APIRouter(prefix="/attendance", tags=["attendance"])


@router.get("", response_model=Page[AttendanceOut])
def list_attendance(
    employee_id: int | None = None,
    date_: date | None = Query(None, alias="date"),
    start: date | None = None,
    end: date | None = None,
    status: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    q = select(Attendance).options(joinedload(Attendance.employee))
    scope = visible_employee_ids(db, user)
    if scope is not None:
        q = q.where(Attendance.employee_id.in_(scope))
    if employee_id:
        ensure_can_see(db, user, employee_id)
        q = q.where(Attendance.employee_id == employee_id)
    if date_:
        q = q.where(Attendance.date == date_)
    if start:
        q = q.where(Attendance.date >= start)
    if end:
        q = q.where(Attendance.date <= end)
    if status:
        q = q.where(Attendance.status == status)
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(
        q.order_by(Attendance.date.desc(), Attendance.employee_id).offset((page - 1) * page_size).limit(page_size)
    ).unique()
    return Page(items=[hr.attendance_dict(a) for a in rows], total=total, page=page, page_size=page_size)


@router.post("", response_model=AttendanceOut)
def mark_attendance(body: AttendanceIn, db: Session = Depends(get_db), user: User = Depends(require_role("manager"))):
    ensure_can_see(db, user, body.employee_id)
    row, _ = hr.upsert_attendance(db, body.model_dump())
    db.commit()
    db.refresh(row)
    return hr.attendance_dict(row)


@router.post("/bulk")
def bulk_attendance(body: AttendanceBulkIn, db: Session = Depends(get_db), user: User = Depends(require_role("manager"))):
    created = updated = 0
    for rec in body.records:
        ensure_can_see(db, user, rec.employee_id)
        data = rec.model_dump()
        data["date"] = body.date
        _, was_created = hr.upsert_attendance(db, data)
        created += was_created
        updated += not was_created
    db.commit()
    return {"created": created, "updated": updated}


@router.post("/clock", response_model=AttendanceOut)
def clock(body: ClockAction, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return hr.attendance_dict(hr.clock(db, user, body.action))


@router.get("/today")
def today(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not user.employee_id:
        return {"employee_id": None, "record": None}
    row = db.scalar(
        select(Attendance).where(Attendance.employee_id == user.employee_id, Attendance.date == date.today())
    )
    return {"employee_id": user.employee_id, "record": hr.attendance_dict(row) if row else None}


@router.get("/summary")
def summary(
    start: date | None = None,
    end: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_role("manager")),
):
    end = end or date.today()
    start = start or end - timedelta(days=30)
    if start > end:
        raise HTTPException(400, "start must be before end")
    return hr.attendance_summary(db, start, end, visible_employee_ids(db, user))
