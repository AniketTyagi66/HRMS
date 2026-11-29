"""HR business logic shared by the REST API and the AI agents' tools.

Everything that enforces a business rule (leave balances, overlap checks, payroll
maths, access scoping) lives here so both entry points behave identically.
"""
from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import is_hr, is_manager, visible_employee_ids
from app.models import (
    Announcement,
    Attendance,
    Candidate,
    Department,
    Document,
    DocumentChunk,
    Employee,
    Holiday,
    JobOpening,
    LeaveRequest,
    LeaveType,
    PayrollRun,
    Payslip,
    PerformanceReview,
    User,
)


class DomainError(Exception):
    """A business-rule violation. `status` maps to the HTTP status code."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- serializers
def employee_dict(e: Employee, show_salary: bool) -> dict:
    return {
        "id": e.id,
        "employee_code": e.employee_code,
        "full_name": e.full_name,
        "email": e.email,
        "phone": e.phone,
        "department_id": e.department_id,
        "department_name": e.department.name if e.department else None,
        "designation": e.designation,
        "employment_type": e.employment_type,
        "status": e.status,
        "date_of_joining": e.date_of_joining,
        "date_of_birth": e.date_of_birth,
        "manager_id": e.manager_id,
        "manager_name": e.manager.full_name if e.manager else None,
        "annual_salary": e.annual_salary if show_salary else None,
        "location": e.location,
        "created_at": e.created_at,
    }


def _hours(a: Attendance) -> float | None:
    if a.check_in and a.check_out:
        delta = datetime.combine(a.date, a.check_out) - datetime.combine(a.date, a.check_in)
        return round(delta.total_seconds() / 3600, 2)
    return None


def attendance_dict(a: Attendance) -> dict:
    return {
        "id": a.id,
        "employee_id": a.employee_id,
        "employee_name": a.employee.full_name if a.employee else None,
        "employee_code": a.employee.employee_code if a.employee else None,
        "date": a.date,
        "status": a.status,
        "check_in": a.check_in,
        "check_out": a.check_out,
        "hours": _hours(a),
        "notes": a.notes,
    }


def leave_dict(r: LeaveRequest) -> dict:
    return {
        "id": r.id,
        "employee_id": r.employee_id,
        "employee_name": r.employee.full_name if r.employee else None,
        "leave_type_id": r.leave_type_id,
        "leave_type_name": r.leave_type.name if r.leave_type else None,
        "start_date": r.start_date,
        "end_date": r.end_date,
        "days": r.days,
        "reason": r.reason,
        "status": r.status,
        "review_note": r.review_note,
        "reviewed_at": r.reviewed_at,
        "created_at": r.created_at,
    }


def payslip_dict(p: Payslip) -> dict:
    return {
        "id": p.id,
        "run_id": p.run_id,
        "period": p.run.period if p.run else None,
        "employee_id": p.employee_id,
        "employee_name": p.employee.full_name if p.employee else None,
        "employee_code": p.employee.employee_code if p.employee else None,
        "department_name": p.employee.department.name if p.employee and p.employee.department else None,
        **{
            k: getattr(p, k)
            for k in (
                "working_days", "paid_days", "basic", "hra", "allowances", "gross",
                "provident_fund", "tax", "lop_deduction", "net",
            )
        },
    }


# ---------------------------------------------------------------- calendar helpers
def holiday_dates(db: Session, start: date, end: date) -> set[date]:
    return set(db.scalars(select(Holiday.date).where(Holiday.date.between(start, end))))


def working_days(db: Session, start: date, end: date) -> list[date]:
    """Mon–Fri between start and end inclusive, excluding company holidays."""
    hols = holiday_dates(db, start, end)
    days, d = [], start
    while d <= end:
        if d.weekday() < 5 and d not in hols:
            days.append(d)
        d += timedelta(days=1)
    return days


# ---------------------------------------------------------------- employees
def next_employee_code(db: Session) -> str:
    codes = db.scalars(select(Employee.employee_code).where(Employee.employee_code.like("EMP%")))
    nums = [int(c[3:]) for c in codes if c[3:].isdigit()]
    return f"EMP{(max(nums) + 1 if nums else 1001):04d}"


def search_employees(
    db: Session,
    *,
    search: str | None = None,
    department_id: int | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Employee], int]:
    q = select(Employee).options(joinedload(Employee.department), joinedload(Employee.manager))
    if search:
        like = f"%{search.strip().lower()}%"
        q = q.where(
            or_(
                func.lower(Employee.full_name).like(like),
                func.lower(Employee.email).like(like),
                func.lower(Employee.employee_code).like(like),
                func.lower(Employee.designation).like(like),
            )
        )
    if department_id:
        q = q.where(Employee.department_id == department_id)
    if status:
        q = q.where(Employee.status == status)
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery()))
    rows = db.scalars(
        q.order_by(Employee.full_name).offset((page - 1) * page_size).limit(page_size)
    ).unique().all()
    return list(rows), total or 0


def find_employee(db: Session, ref: str | int) -> Employee | None:
    """Resolve an employee by numeric id, employee code, email, or (unique) name match."""
    if isinstance(ref, int) or (isinstance(ref, str) and ref.isdigit()):
        return db.get(Employee, int(ref))
    ref = ref.strip()
    e = db.scalar(
        select(Employee).where(
            or_(func.lower(Employee.employee_code) == ref.lower(), func.lower(Employee.email) == ref.lower())
        )
    )
    if e:
        return e
    matches = db.scalars(select(Employee).where(func.lower(Employee.full_name).like(f"%{ref.lower()}%"))).all()
    return matches[0] if len(matches) == 1 else None


# ---------------------------------------------------------------- attendance
def upsert_attendance(db: Session, data: dict) -> tuple[Attendance, bool]:
    emp = db.get(Employee, data["employee_id"])
    if not emp:
        raise DomainError(f"Employee {data['employee_id']} not found", 404)
    if data["date"] > date.today():
        raise DomainError("Attendance can't be marked for a future date")
    row = db.scalar(
        select(Attendance).where(
            Attendance.employee_id == data["employee_id"], Attendance.date == data["date"]
        )
    )
    created = row is None
    if created:
        row = Attendance(employee_id=data["employee_id"], date=data["date"], status=data["status"])
        db.add(row)
    for k in ("status", "check_in", "check_out", "notes"):
        if k in data:
            setattr(row, k, data[k])
    return row, created


def clock(db: Session, user: User, action: str) -> Attendance:
    if not user.employee_id:
        raise DomainError("Your account isn't linked to an employee record")
    today = date.today()
    now = datetime.now().time().replace(microsecond=0)
    row = db.scalar(
        select(Attendance).where(Attendance.employee_id == user.employee_id, Attendance.date == today)
    )
    if action == "in":
        if row and row.check_in:
            raise DomainError(f"You already clocked in at {row.check_in.strftime('%H:%M')}")
        if not row:
            row = Attendance(employee_id=user.employee_id, date=today, status="present")
            db.add(row)
        row.check_in = now
        if row.status in ("absent", "on_leave"):
            row.status = "present"
    else:
        if not row or not row.check_in:
            raise DomainError("You haven't clocked in today")
        if row.check_out:
            raise DomainError(f"You already clocked out at {row.check_out.strftime('%H:%M')}")
        row.check_out = now
        hours = _hours(row) or 0
        if hours < 4 and row.status == "present":
            row.status = "half_day"
    db.commit()
    db.refresh(row)
    return row


def attendance_summary(
    db: Session, start: date, end: date, employee_ids: set[int] | None = None
) -> list[dict]:
    q = (
        select(Attendance.employee_id, Attendance.status, func.count())
        .where(Attendance.date.between(start, end))
        .group_by(Attendance.employee_id, Attendance.status)
    )
    if employee_ids is not None:
        q = q.where(Attendance.employee_id.in_(employee_ids))
    counts: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for emp_id, st, n in db.execute(q):
        counts[emp_id][st] = n

    eq = select(Employee).options(joinedload(Employee.department)).where(Employee.status != "terminated")
    if employee_ids is not None:
        eq = eq.where(Employee.id.in_(employee_ids))
    out = []
    for e in db.scalars(eq.order_by(Employee.full_name)).unique():
        c = counts.get(e.id, {})
        total = sum(c.values())
        attended = c.get("present", 0) + c.get("wfh", 0) + 0.5 * c.get("half_day", 0)
        out.append(
            {
                "employee_id": e.id,
                "employee_name": e.full_name,
                "employee_code": e.employee_code,
                "department_name": e.department.name if e.department else None,
                "present": c.get("present", 0),
                "absent": c.get("absent", 0),
                "half_day": c.get("half_day", 0),
                "on_leave": c.get("on_leave", 0),
                "wfh": c.get("wfh", 0),
                "total": total,
                "rate": round(attended / total * 100, 1) if total else 0.0,
            }
        )
    return out


# ---------------------------------------------------------------- leave
def leave_balances(db: Session, employee_id: int, year: int | None = None) -> list[dict]:
    year = year or date.today().year
    start, end = date(year, 1, 1), date(year, 12, 31)
    rows = db.execute(
        select(LeaveRequest.leave_type_id, LeaveRequest.status, func.sum(LeaveRequest.days))
        .where(
            LeaveRequest.employee_id == employee_id,
            LeaveRequest.start_date.between(start, end),
            LeaveRequest.status.in_(("approved", "pending")),
        )
        .group_by(LeaveRequest.leave_type_id, LeaveRequest.status)
    ).all()
    used: dict[int, float] = defaultdict(float)
    pending: dict[int, float] = defaultdict(float)
    for lt_id, st, days in rows:
        (used if st == "approved" else pending)[lt_id] += float(days or 0)
    out = []
    for lt in db.scalars(select(LeaveType).order_by(LeaveType.id)):
        out.append(
            {
                "leave_type_id": lt.id,
                "leave_type": lt.name,
                "code": lt.code,
                "color": lt.color,
                "quota": lt.annual_quota,
                "used": used[lt.id],
                "pending": pending[lt.id],
                "available": max(0.0, lt.annual_quota - used[lt.id] - pending[lt.id])
                if lt.is_paid
                else lt.annual_quota,
            }
        )
    return out


def apply_leave(
    db: Session,
    user: User,
    *,
    leave_type_id: int,
    start_date: date,
    end_date: date,
    reason: str | None,
    employee_id: int | None = None,
) -> LeaveRequest:
    target = employee_id or user.employee_id
    if not target:
        raise DomainError("Your account isn't linked to an employee record")
    if target != user.employee_id and not is_hr(user):
        allowed = visible_employee_ids(db, user)
        if allowed is None or target not in allowed:
            raise DomainError("You can only apply for leave for yourself or your reports", 403)
    if end_date < start_date:
        raise DomainError("End date must be on or after the start date")
    lt = db.get(LeaveType, leave_type_id)
    if not lt:
        raise DomainError("Unknown leave type", 404)

    days = float(len(working_days(db, start_date, end_date)))
    if days == 0:
        raise DomainError("The selected range has no working days (weekends/holidays only)")

    overlap = db.scalar(
        select(LeaveRequest.id).where(
            LeaveRequest.employee_id == target,
            LeaveRequest.status.in_(("pending", "approved")),
            LeaveRequest.start_date <= end_date,
            LeaveRequest.end_date >= start_date,
        )
    )
    if overlap:
        raise DomainError("This overlaps an existing pending or approved leave request", 409)

    if lt.is_paid:
        bal = next(b for b in leave_balances(db, target, start_date.year) if b["leave_type_id"] == lt.id)
        if days > bal["available"]:
            raise DomainError(
                f"Insufficient {lt.name} balance: requested {days:g} day(s), {bal['available']:g} available"
            )

    req = LeaveRequest(
        employee_id=target,
        leave_type_id=lt.id,
        start_date=start_date,
        end_date=end_date,
        days=days,
        reason=reason,
        status="pending",
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def review_leave(db: Session, user: User, leave_id: int, status: str, note: str | None) -> LeaveRequest:
    req = db.get(LeaveRequest, leave_id)
    if not req:
        raise DomainError("Leave request not found", 404)
    if not is_manager(user):
        raise DomainError("Only managers and HR can review leave", 403)
    allowed = visible_employee_ids(db, user)
    if allowed is not None and req.employee_id not in allowed:
        raise DomainError("You can only review leave for your direct reports", 403)
    if req.employee_id == user.employee_id and not is_hr(user):
        raise DomainError("You can't approve your own leave", 403)
    if req.status != "pending":
        raise DomainError(f"This request is already {req.status}", 409)

    req.status = status
    req.review_note = note
    req.reviewed_by_id = user.id
    req.reviewed_at = utcnow()

    if status == "approved":
        # Reflect approved leave in attendance so reports stay consistent.
        for d in working_days(db, req.start_date, min(req.end_date, date.today())):
            row, _ = upsert_attendance(db, {"employee_id": req.employee_id, "date": d, "status": "on_leave"})
            row.notes = f"Approved leave #{req.id}"
    db.commit()
    db.refresh(req)
    return req


def cancel_leave(db: Session, user: User, leave_id: int) -> LeaveRequest:
    req = db.get(LeaveRequest, leave_id)
    if not req:
        raise DomainError("Leave request not found", 404)
    if req.employee_id != user.employee_id and not is_hr(user):
        raise DomainError("You can only cancel your own requests", 403)
    if req.status != "pending":
        raise DomainError("Only pending requests can be cancelled", 409)
    req.status = "cancelled"
    db.commit()
    db.refresh(req)
    return req


def who_is_on_leave(db: Session, start: date, end: date, employee_ids: set[int] | None = None) -> list[dict]:
    q = (
        select(LeaveRequest)
        .options(joinedload(LeaveRequest.employee).joinedload(Employee.department), joinedload(LeaveRequest.leave_type))
        .where(
            LeaveRequest.status == "approved",
            LeaveRequest.start_date <= end,
            LeaveRequest.end_date >= start,
        )
        .order_by(LeaveRequest.start_date)
    )
    if employee_ids is not None:
        q = q.where(LeaveRequest.employee_id.in_(employee_ids))
    return [
        {
            **leave_dict(r),
            "department": r.employee.department.name if r.employee.department else None,
        }
        for r in db.scalars(q).unique()
    ]


# ---------------------------------------------------------------- payroll
TWO = Decimal("0.01")


def _money(x: Decimal | float) -> Decimal:
    return Decimal(str(x)).quantize(TWO, rounding=ROUND_HALF_UP)


def _annual_tax(annual_taxable: Decimal) -> Decimal:
    """Simplified progressive slab (illustrative, new-regime style)."""
    slabs = [
        (Decimal(400000), Decimal("0")),
        (Decimal(800000), Decimal("0.05")),
        (Decimal(1200000), Decimal("0.10")),
        (Decimal(1600000), Decimal("0.15")),
        (Decimal(2000000), Decimal("0.20")),
        (Decimal(2400000), Decimal("0.25")),
        (None, Decimal("0.30")),
    ]
    tax, prev = Decimal(0), Decimal(0)
    for upper, rate in slabs:
        if upper is None or annual_taxable > upper:
            band = (annual_taxable if upper is None else upper) - prev
        else:
            band = annual_taxable - prev
        if band > 0:
            tax += band * rate
        if upper is None or annual_taxable <= upper:
            break
        prev = upper
    return tax


def compute_payslip(db: Session, emp: Employee, year: int, month: int) -> dict:
    start = date(year, month, 1)
    end = date(year, month, calendar.monthrange(year, month)[1])
    wdays = working_days(db, start, end)
    n_working = len(wdays)

    # Loss of pay: absences + unpaid leave + half of half-days.
    att = dict(
        db.execute(
            select(Attendance.status, func.count())
            .where(Attendance.employee_id == emp.id, Attendance.date.between(start, end))
            .group_by(Attendance.status)
        ).all()
    )
    unpaid_leave_days = 0.0
    for r in db.scalars(
        select(LeaveRequest)
        .join(LeaveType)
        .where(
            LeaveRequest.employee_id == emp.id,
            LeaveRequest.status == "approved",
            LeaveType.is_paid.is_(False),
            LeaveRequest.start_date <= end,
            LeaveRequest.end_date >= start,
        )
    ):
        unpaid_leave_days += len([d for d in wdays if r.start_date <= d <= r.end_date])
    lop_days = att.get("absent", 0) + 0.5 * att.get("half_day", 0) + unpaid_leave_days
    lop_days = min(lop_days, n_working)
    paid_days = n_working - lop_days

    monthly = Decimal(emp.annual_salary or 0) / 12
    basic = monthly * Decimal("0.50")
    hra = basic * Decimal("0.40")
    allowances = monthly - basic - hra
    gross = monthly
    lop = (gross / n_working * Decimal(str(lop_days))) if n_working else Decimal(0)
    pf = min(basic, Decimal(15000)) * Decimal("0.12")
    annual_taxable = max(Decimal(0), Decimal(emp.annual_salary or 0) - Decimal(75000))
    tax = _annual_tax(annual_taxable) / 12
    net = gross - lop - pf - tax
    return {
        "employee_id": emp.id,
        "working_days": n_working,
        "paid_days": paid_days,
        "basic": _money(basic),
        "hra": _money(hra),
        "allowances": _money(allowances),
        "gross": _money(gross),
        "provident_fund": _money(pf),
        "tax": _money(tax),
        "lop_deduction": _money(lop),
        "net": _money(max(Decimal(0), net)),
    }


def run_payroll(db: Session, period: str) -> PayrollRun:
    year, month = map(int, period.split("-"))
    if date(year, month, 1) > date.today().replace(day=1):
        raise DomainError("Payroll can't be run for a future month")
    if db.scalar(select(PayrollRun.id).where(PayrollRun.period == period)):
        raise DomainError(f"Payroll for {period} has already been run", 409)
    run = PayrollRun(period=period, status="processed")
    db.add(run)
    db.flush()
    month_end = date(year, month, calendar.monthrange(year, month)[1])
    emps = db.scalars(
        select(Employee).where(Employee.status != "terminated", Employee.date_of_joining <= month_end)
    ).all()
    if not emps:
        raise DomainError("No eligible employees for this period")
    total_gross = total_net = Decimal(0)
    for e in emps:
        slip = compute_payslip(db, e, year, month)
        db.add(Payslip(run_id=run.id, **slip))
        total_gross += slip["gross"]
        total_net += slip["net"]
    run.total_gross = _money(total_gross)
    run.total_net = _money(total_net)
    db.commit()
    db.refresh(run)
    return run


def payroll_run_dict(db: Session, run: PayrollRun) -> dict:
    count = db.scalar(select(func.count()).select_from(Payslip).where(Payslip.run_id == run.id))
    return {
        "id": run.id,
        "period": run.period,
        "status": run.status,
        "total_gross": run.total_gross,
        "total_net": run.total_net,
        "employee_count": count or 0,
        "created_at": run.created_at,
        "paid_at": run.paid_at,
    }


def payslips_for(db: Session, *, run_id: int | None = None, employee_id: int | None = None) -> list[Payslip]:
    q = select(Payslip).options(
        joinedload(Payslip.run), joinedload(Payslip.employee).joinedload(Employee.department)
    )
    if run_id:
        q = q.where(Payslip.run_id == run_id)
    if employee_id:
        q = q.where(Payslip.employee_id == employee_id)
    q = q.join(PayrollRun).order_by(PayrollRun.period.desc(), Payslip.employee_id)
    return list(db.scalars(q).unique())


# ---------------------------------------------------------------- dashboard
def dashboard_overview(db: Session, user: User) -> dict:
    from app.core.config import settings
    from app.rag.retriever import retrieval_mode  # local import avoids a cycle

    today = date.today()
    scope = visible_employee_ids(db, user)

    headcount = db.scalar(select(func.count()).select_from(Employee).where(Employee.status != "terminated")) or 0
    active = db.scalar(select(func.count()).select_from(Employee).where(Employee.status == "active")) or 0

    today_counts = dict(
        db.execute(
            select(Attendance.status, func.count()).where(Attendance.date == today).group_by(Attendance.status)
        ).all()
    )
    on_leave_today = db.scalar(
        select(func.count(func.distinct(LeaveRequest.employee_id))).where(
            LeaveRequest.status == "approved",
            LeaveRequest.start_date <= today,
            LeaveRequest.end_date >= today,
        )
    ) or 0

    start30 = today - timedelta(days=30)
    agg = dict(
        db.execute(
            select(Attendance.status, func.count())
            .where(Attendance.date.between(start30, today))
            .group_by(Attendance.status)
        ).all()
    )
    total30 = sum(agg.values())
    rate30 = (
        round((agg.get("present", 0) + agg.get("wfh", 0) + 0.5 * agg.get("half_day", 0)) / total30 * 100, 1)
        if total30
        else 0.0
    )

    # 14 most recent working days
    days: list[date] = []
    d = today
    hols = holiday_dates(db, today - timedelta(days=40), today)
    while len(days) < 14 and d > today - timedelta(days=40):
        if d.weekday() < 5 and d not in hols:
            days.append(d)
        d -= timedelta(days=1)
    days.reverse()
    trend_rows = db.execute(
        select(Attendance.date, Attendance.status, func.count())
        .where(Attendance.date.in_(days))
        .group_by(Attendance.date, Attendance.status)
    ).all()
    trend: dict[date, dict] = {
        x: {"date": x, "present": 0, "wfh": 0, "on_leave": 0, "absent": 0, "half_day": 0} for x in days
    }
    for dt, st, n in trend_rows:
        trend[dt][st] = trend[dt].get(st, 0) + n
    for row in trend.values():  # fold half-days into present for the stacked chart
        row["present"] += row.pop("half_day", 0)

    dept = db.execute(
        select(Department.name, func.count(Employee.id))
        .join(Employee, Employee.department_id == Department.id, isouter=True)
        .where(or_(Employee.id.is_(None), Employee.status != "terminated"))
        .group_by(Department.name)
        .order_by(func.count(Employee.id).desc())
    ).all()

    stages = ["applied", "screening", "interview", "offer", "hired"]
    stage_counts = dict(
        db.execute(
            select(Candidate.stage, func.count())
            .join(JobOpening)
            .where(JobOpening.status != "closed")
            .group_by(Candidate.stage)
        ).all()
    )

    lq = (
        select(LeaveRequest)
        .options(joinedload(LeaveRequest.employee), joinedload(LeaveRequest.leave_type))
        .order_by(LeaveRequest.created_at.desc())
        .limit(5)
    )
    if scope is not None:
        lq = lq.where(LeaveRequest.employee_id.in_(scope))

    last_run = db.scalar(select(PayrollRun).order_by(PayrollRun.period.desc()).limit(1))
    show_payroll = is_hr(user)

    return {
        "ai_enabled": (provider := settings.ai_provider) is not None,
        "ai_provider": provider,
        "model": settings.model_for(provider) or settings.LLM_MODEL,
        "retrieval": retrieval_mode(),
        "documents_indexed": db.scalar(select(func.count()).select_from(Document).where(Document.status == "indexed")) or 0,
        "chunks_indexed": db.scalar(select(func.count()).select_from(DocumentChunk)) or 0,
        "headcount": headcount,
        "active": active,
        "present_today": today_counts.get("present", 0) + today_counts.get("wfh", 0) + today_counts.get("half_day", 0),
        "wfh_today": today_counts.get("wfh", 0),
        "absent_today": today_counts.get("absent", 0),
        "on_leave_today": on_leave_today,
        "attendance_rate_30d": rate30,
        "pending_leaves": db.scalar(
            select(func.count()).select_from(LeaveRequest).where(
                LeaveRequest.status == "pending",
                *( [LeaveRequest.employee_id.in_(scope)] if scope is not None else [] ),
            )
        ) or 0,
        "open_positions": db.scalar(
            select(func.coalesce(func.sum(JobOpening.openings), 0)).where(JobOpening.status == "open")
        ) or 0,
        "candidates_in_pipeline": sum(stage_counts.get(s, 0) for s in stages[:-1]),
        "last_payroll_period": last_run.period if (last_run and show_payroll) else None,
        "last_payroll_net": last_run.total_net if (last_run and show_payroll) else None,
        "department_breakdown": [{"name": n, "count": c} for n, c in dept],
        "attendance_trend": list(trend.values()),
        "hiring_funnel": [{"stage": s, "count": stage_counts.get(s, 0)} for s in stages],
        "upcoming_holidays": [
            {"name": h.name, "date": h.date}
            for h in db.scalars(select(Holiday).where(Holiday.date >= today).order_by(Holiday.date).limit(4))
        ],
        "recent_leaves": [leave_dict(r) for r in db.scalars(lq).unique()],
        "announcements": [
            {"id": a.id, "title": a.title, "priority": a.priority, "created_at": a.created_at}
            for a in db.scalars(
                select(Announcement).order_by(Announcement.pinned.desc(), Announcement.created_at.desc()).limit(3)
            )
        ],
    }


def reviews_for(db: Session, employee_ids: set[int] | None, employee_id: int | None = None) -> list[dict]:
    q = select(PerformanceReview).options(joinedload(PerformanceReview.employee)).order_by(
        PerformanceReview.created_at.desc()
    )
    if employee_ids is not None:
        q = q.where(PerformanceReview.employee_id.in_(employee_ids))
    if employee_id:
        q = q.where(PerformanceReview.employee_id == employee_id)
    return [
        {
            "id": r.id,
            "employee_id": r.employee_id,
            "employee_name": r.employee.full_name if r.employee else None,
            "period": r.period,
            "rating": r.rating,
            "goals": r.goals,
            "strengths": r.strengths,
            "improvements": r.improvements,
            "status": r.status,
            "created_at": r.created_at,
        }
        for r in db.scalars(q).unique()
    ]


__all__ = [n for n in dir() if not n.startswith("_")] + ["and_", "time"]
