from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import extract, func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import ensure_can_see, get_current_user, require_role, visible_employee_ids
from app.db.session import get_db
from app.models import Holiday, LeaveRequest, LeaveType, User
from app.schemas import (
    HolidayIn,
    HolidayOut,
    LeaveBalance,
    LeaveRequestIn,
    LeaveRequestOut,
    LeaveReview,
    LeaveTypeOut,
    Page,
)
from app.services import hr

router = APIRouter(prefix="/leaves", tags=["leave"])
holidays_router = APIRouter(prefix="/holidays", tags=["leave"])


@router.get("/types", response_model=list[LeaveTypeOut])
def leave_types(db: Session = Depends(get_db), _=Depends(get_current_user)):
    return db.scalars(select(LeaveType).order_by(LeaveType.id)).all()


@router.get("/balance", response_model=list[LeaveBalance])
def balance(
    employee_id: int | None = None,
    year: int | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    target = employee_id or user.employee_id
    if not target:
        raise HTTPException(400, "Your account isn't linked to an employee record")
    ensure_can_see(db, user, target)
    return hr.leave_balances(db, target, year)


@router.get("", response_model=Page[LeaveRequestOut])
def list_leaves(
    status: str | None = None,
    employee_id: int | None = None,
    mine: bool = False,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    q = select(LeaveRequest).options(joinedload(LeaveRequest.employee), joinedload(LeaveRequest.leave_type))
    if mine:
        q = q.where(LeaveRequest.employee_id == (user.employee_id or -1))
    else:
        scope = visible_employee_ids(db, user)
        if scope is not None:
            q = q.where(LeaveRequest.employee_id.in_(scope))
    if employee_id:
        ensure_can_see(db, user, employee_id)
        q = q.where(LeaveRequest.employee_id == employee_id)
    if status:
        q = q.where(LeaveRequest.status == status)
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(
        q.order_by(LeaveRequest.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    ).unique()
    return Page(items=[hr.leave_dict(r) for r in rows], total=total, page=page, page_size=page_size)


@router.post("", response_model=LeaveRequestOut, status_code=201)
def apply(body: LeaveRequestIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    req = hr.apply_leave(db, user, **body.model_dump())
    return hr.leave_dict(req)


@router.post("/{leave_id}/review", response_model=LeaveRequestOut)
def review(leave_id: int, body: LeaveReview, db: Session = Depends(get_db), user: User = Depends(require_role("manager"))):
    return hr.leave_dict(hr.review_leave(db, user, leave_id, body.status, body.note))


@router.post("/{leave_id}/cancel", response_model=LeaveRequestOut)
def cancel(leave_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return hr.leave_dict(hr.cancel_leave(db, user, leave_id))


@holidays_router.get("", response_model=list[HolidayOut])
def list_holidays(year: int | None = None, db: Session = Depends(get_db), _=Depends(get_current_user)):
    q = select(Holiday).order_by(Holiday.date)
    if year:
        q = q.where(extract("year", Holiday.date) == year)
    return db.scalars(q).all()


@holidays_router.post("", response_model=HolidayOut, status_code=201)
def create_holiday(body: HolidayIn, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    if db.scalar(select(Holiday.id).where(Holiday.date == body.date)):
        raise HTTPException(409, f"There's already a holiday on {body.date}")
    h = Holiday(**body.model_dump())
    db.add(h)
    db.commit()
    db.refresh(h)
    return h


@holidays_router.delete("/{holiday_id}", status_code=204)
def delete_holiday(holiday_id: int, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    h = db.get(Holiday, holiday_id)
    if not h:
        raise HTTPException(404, "Holiday not found")
    db.delete(h)
    db.commit()
