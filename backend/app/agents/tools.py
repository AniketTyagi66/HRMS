"""Tools available to each specialist agent.

Every tool runs with the *signed-in user's* permissions: it receives a ToolContext
holding that user and a database session, and reuses the same service functions
and access rules as the REST API. Inputs are validated with Pydantic before the
handler runs, so a malformed tool call becomes an error result, never a crash.
"""
from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import is_hr, is_manager, visible_employee_ids
from app.models import (
    Attendance,
    Candidate,
    Department,
    Employee,
    Holiday,
    JobOpening,
    LeaveRequest,
    LeaveType,
    PayrollRun,
    User,
)
from app.rag.retriever import search as rag_search
from app.services import hr
from app.services.hr import DomainError

MAX_RESULT_CHARS = 12000


@dataclass
class ToolContext:
    db: Session
    user: User
    sources: list[dict] = field(default_factory=list)

    @property
    def scope(self) -> set[int] | None:
        return visible_employee_ids(self.db, self.user)


class ToolError(Exception):
    pass


class Args(BaseModel):
    model_config = ConfigDict(extra="forbid")


@dataclass
class Tool:
    name: str
    description: str
    args: type[Args]
    handler: Callable[[ToolContext, Any], Any]
    write: bool = False

    def schema(self) -> dict:
        s = self.args.model_json_schema()
        s.pop("title", None)
        for p in s.get("properties", {}).values():
            p.pop("title", None)
        s.setdefault("properties", {})
        s["additionalProperties"] = False
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": s,
            "eager_input_streaming": True,
        }

    def run(self, ctx: ToolContext, raw: Any) -> tuple[bool, str, str]:
        """Execute the tool. Returns (ok, content_for_model, short_summary_for_ui)."""
        if not isinstance(raw, dict):
            return False, "Error: tool input must be a JSON object", "invalid input"
        try:
            args = self.args.model_validate(raw)
        except ValidationError as e:
            msg = "; ".join(f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors())
            return False, f"Invalid arguments: {msg}", "invalid arguments"
        try:
            result = self.handler(ctx, args)
        except (DomainError, ToolError) as e:
            ctx.db.rollback()
            msg = getattr(e, "message", str(e))
            return False, f"Error: {msg}", msg[:120]
        except Exception as e:  # never let a tool crash the agent loop
            ctx.db.rollback()
            return False, f"Error: unexpected failure ({type(e).__name__})", "unexpected error"
        text = json.dumps(result, default=str, ensure_ascii=False)
        if len(text) > MAX_RESULT_CHARS:
            text = text[:MAX_RESULT_CHARS] + '… [truncated — narrow the query for full results]'
        return True, text, summarize(result)


def summarize(result: Any) -> str:
    if isinstance(result, dict):
        if "summary" in result:
            return str(result["summary"])[:140]
        for k in ("items", "results", "rows"):
            if isinstance(result.get(k), list):
                return f"{len(result[k])} {k}"
        return ", ".join(list(result.keys())[:4])
    if isinstance(result, list):
        return f"{len(result)} result(s)"
    return str(result)[:140]


# ---------------------------------------------------------------- helpers
def _d(s: str | None, default: date | None = None) -> date | None:
    if not s:
        return default
    try:
        return date.fromisoformat(s)
    except ValueError as e:
        raise ToolError(f"'{s}' is not a valid ISO date (YYYY-MM-DD)") from e


def resolve(ctx: ToolContext, ref: str | None, *, private: bool) -> Employee:
    """Find an employee by id/code/email/name; `private` enforces record-level access."""
    if not ref:
        if not ctx.user.employee_id:
            raise ToolError("The current user has no employee record; specify an employee")
        return ctx.db.get(Employee, ctx.user.employee_id)
    emp = hr.find_employee(ctx.db, ref)
    if emp is None:
        matches = ctx.db.scalars(
            select(Employee.full_name).where(func.lower(Employee.full_name).like(f"%{ref.lower()}%")).limit(6)
        ).all()
        if matches:
            raise ToolError(f"'{ref}' is ambiguous — matches: {', '.join(matches)}. Use the employee code.")
        raise ToolError(f"No employee matches '{ref}'")
    if private:
        scope = ctx.scope
        if scope is not None and emp.id not in scope:
            raise ToolError(f"You don't have access to {emp.full_name}'s private HR records")
    return emp


def brief(e: Employee) -> dict:
    return {
        "id": e.id,
        "code": e.employee_code,
        "name": e.full_name,
        "designation": e.designation,
        "department": e.department.name if e.department else None,
        "status": e.status,
    }


# ================================================================ PEOPLE
class SearchEmployeesArgs(Args):
    query: str | None = Field(None, description="Name, email, code or designation fragment")
    department: str | None = Field(None, description="Department name")
    status: Literal["active", "on_leave", "terminated"] | None = None
    limit: int = Field(25, ge=1, le=100)


def search_employees(ctx: ToolContext, a: SearchEmployeesArgs):
    dept_id = None
    if a.department:
        dept_id = ctx.db.scalar(select(Department.id).where(func.lower(Department.name) == a.department.lower()))
        if not dept_id:
            raise ToolError(f"No department named '{a.department}'")
    rows, total = hr.search_employees(
        ctx.db, search=a.query, department_id=dept_id, status=a.status, page=1, page_size=a.limit
    )
    return {"total": total, "items": [brief(e) for e in rows]}


class EmployeeRefArgs(Args):
    employee: str | None = Field(None, description="Employee code, email, id or full name. Omit for the current user.")


def get_employee_profile(ctx: ToolContext, a: EmployeeRefArgs):
    e = resolve(ctx, a.employee, private=False)
    own = e.id == ctx.user.employee_id
    d = hr.employee_dict(e, is_hr(ctx.user) or own)
    d["direct_reports"] = [r.full_name for r in ctx.db.scalars(select(Employee).where(Employee.manager_id == e.id))]
    return d


class NoArgs(Args):
    pass


def list_departments(ctx: ToolContext, _: NoArgs):
    out = []
    for d in ctx.db.scalars(select(Department).options(joinedload(Department.head)).order_by(Department.name)).unique():
        n = ctx.db.scalar(
            select(func.count()).select_from(Employee).where(Employee.department_id == d.id, Employee.status != "terminated")
        )
        out.append({"name": d.name, "head": d.head.full_name if d.head else None, "headcount": n, "description": d.description})
    return {"items": out}


def headcount_stats(ctx: ToolContext, _: NoArgs):
    by_status = dict(ctx.db.execute(select(Employee.status, func.count()).group_by(Employee.status)).all())
    by_type = dict(
        ctx.db.execute(
            select(Employee.employment_type, func.count()).where(Employee.status != "terminated").group_by(Employee.employment_type)
        ).all()
    )
    since = date.today() - timedelta(days=90)
    joiners = ctx.db.scalars(select(Employee).where(Employee.date_of_joining >= since).order_by(Employee.date_of_joining.desc())).all()
    return {
        "by_status": by_status,
        "by_employment_type": by_type,
        "joined_last_90_days": [{"name": e.full_name, "joined": e.date_of_joining} for e in joiners],
        "summary": f"{sum(v for k, v in by_status.items() if k != 'terminated')} current employees",
    }


class ReviewsArgs(Args):
    employee: str | None = Field(None, description="Limit to one employee; omit for everyone visible to the user")


def performance_reviews(ctx: ToolContext, a: ReviewsArgs):
    emp_id = resolve(ctx, a.employee, private=True).id if a.employee else None
    rows = hr.reviews_for(ctx.db, ctx.scope, emp_id)
    avg = round(sum(r["rating"] for r in rows) / len(rows), 2) if rows else None
    return {"average_rating": avg, "items": rows[:40]}


# ================================================================ ATTENDANCE
class RangeArgs(Args):
    start: str | None = Field(None, description="ISO date; defaults to 30 days ago")
    end: str | None = Field(None, description="ISO date; defaults to today")
    department: str | None = Field(None, description="Optional department name filter")


def attendance_summary(ctx: ToolContext, a: RangeArgs):
    end = _d(a.end, date.today())
    start = _d(a.start, end - timedelta(days=30))
    rows = hr.attendance_summary(ctx.db, start, end, ctx.scope)
    if a.department:
        rows = [r for r in rows if (r["department_name"] or "").lower() == a.department.lower()]
    by_dept: dict[str, list[float]] = {}
    for r in rows:
        if r["total"]:
            by_dept.setdefault(r["department_name"] or "Unassigned", []).append(r["rate"])
    return {
        "period": f"{start} to {end}",
        "department_rates": {k: round(sum(v) / len(v), 1) for k, v in sorted(by_dept.items())},
        "items": rows,
        "summary": f"{len(rows)} employees, {start}→{end}",
    }


class EmployeeRangeArgs(Args):
    employee: str | None = Field(None, description="Employee ref; omit for the current user")
    start: str | None = None
    end: str | None = None


def employee_attendance(ctx: ToolContext, a: EmployeeRangeArgs):
    e = resolve(ctx, a.employee, private=True)
    end = _d(a.end, date.today())
    start = _d(a.start, end - timedelta(days=30))
    rows = ctx.db.scalars(
        select(Attendance).where(Attendance.employee_id == e.id, Attendance.date.between(start, end)).order_by(Attendance.date)
    ).all()
    s = hr.attendance_summary(ctx.db, start, end, {e.id})
    return {"employee": e.full_name, "summary_stats": s[0] if s else None,
            "records": [{"date": r.date, "status": r.status, "in": r.check_in, "out": r.check_out} for r in rows]}


class DayArgs(Args):
    day: str | None = Field(None, description="ISO date; defaults to today")


def daily_attendance(ctx: ToolContext, a: DayArgs):
    d = _d(a.day, date.today())
    q = select(Attendance).options(joinedload(Attendance.employee)).where(Attendance.date == d)
    if ctx.scope is not None:
        q = q.where(Attendance.employee_id.in_(ctx.scope))
    rows = ctx.db.scalars(q).unique().all()
    marked = {r.employee_id for r in rows}
    eq = select(Employee).where(Employee.status == "active")
    if ctx.scope is not None:
        eq = eq.where(Employee.id.in_(ctx.scope))
    unmarked = [e.full_name for e in ctx.db.scalars(eq) if e.id not in marked]
    counts: dict[str, int] = {}
    for r in rows:
        counts[r.status] = counts.get(r.status, 0) + 1
    return {"date": d, "counts": counts, "not_marked": unmarked,
            "items": [{"name": r.employee.full_name, "status": r.status, "in": r.check_in, "out": r.check_out} for r in rows]}


class MarkArgs(Args):
    employee: str
    day: str = Field(..., description="ISO date")
    status: Literal["present", "absent", "half_day", "on_leave", "wfh"]
    notes: str | None = None


def mark_attendance(ctx: ToolContext, a: MarkArgs):
    if not is_manager(ctx.user):
        raise ToolError("Only managers and HR can mark attendance for others")
    e = resolve(ctx, a.employee, private=True)
    row, created = hr.upsert_attendance(ctx.db, {"employee_id": e.id, "date": _d(a.day), "status": a.status, "notes": a.notes})
    ctx.db.commit()
    return {"summary": f"{'Marked' if created else 'Updated'} {e.full_name} as {a.status} on {a.day}"}


# ================================================================ LEAVE
def leave_balance(ctx: ToolContext, a: EmployeeRefArgs):
    e = resolve(ctx, a.employee, private=True)
    return {"employee": e.full_name, "year": date.today().year, "items": hr.leave_balances(ctx.db, e.id)}


class LeaveListArgs(Args):
    status: Literal["pending", "approved", "rejected", "cancelled"] | None = None
    employee: str | None = None
    limit: int = Field(30, ge=1, le=100)


def list_leave_requests(ctx: ToolContext, a: LeaveListArgs):
    q = select(LeaveRequest).options(joinedload(LeaveRequest.employee), joinedload(LeaveRequest.leave_type))
    if ctx.scope is not None:
        q = q.where(LeaveRequest.employee_id.in_(ctx.scope))
    if a.employee:
        q = q.where(LeaveRequest.employee_id == resolve(ctx, a.employee, private=True).id)
    if a.status:
        q = q.where(LeaveRequest.status == a.status)
    rows = ctx.db.scalars(q.order_by(LeaveRequest.created_at.desc()).limit(a.limit)).unique()
    return {"items": [hr.leave_dict(r) for r in rows]}


class OnLeaveArgs(Args):
    start: str | None = Field(None, description="ISO date; defaults to today")
    end: str | None = Field(None, description="ISO date; defaults to start + 6 days")


def who_is_on_leave(ctx: ToolContext, a: OnLeaveArgs):
    start = _d(a.start, date.today())
    end = _d(a.end, start + timedelta(days=6))
    rows = hr.who_is_on_leave(ctx.db, start, end, None)  # who's out is org-visible (no reasons shared)
    items = [{k: r[k] for k in ("employee_name", "department", "leave_type_name", "start_date", "end_date", "days")} for r in rows]
    by_dept: dict[str, int] = {}
    for r in items:
        by_dept[r["department"] or "Unassigned"] = by_dept.get(r["department"] or "Unassigned", 0) + 1
    dept_size = dict(
        ctx.db.execute(
            select(Department.name, func.count(Employee.id)).join(Employee, Employee.department_id == Department.id)
            .where(Employee.status == "active").group_by(Department.name)
        ).all()
    )
    return {"period": f"{start} to {end}", "items": items, "out_by_department": by_dept, "department_sizes": dept_size}


class HolidayArgs(Args):
    year: int | None = None
    upcoming_only: bool = True


def list_holidays(ctx: ToolContext, a: HolidayArgs):
    q = select(Holiday).order_by(Holiday.date)
    if a.year:
        q = q.where(func.extract("year", Holiday.date) == a.year)
    if a.upcoming_only:
        q = q.where(Holiday.date >= date.today())
    return {"items": [{"name": h.name, "date": h.date, "weekday": h.date.strftime("%A")} for h in ctx.db.scalars(q)]}


def list_leave_types(ctx: ToolContext, _: NoArgs):
    return {"items": [{"id": t.id, "name": t.name, "code": t.code, "annual_quota": t.annual_quota, "paid": t.is_paid}
                      for t in ctx.db.scalars(select(LeaveType))]}


class ApplyArgs(Args):
    leave_type: str = Field(..., description="Leave type name or code, e.g. 'Casual Leave' or 'CL'")
    start_date: str
    end_date: str
    reason: str | None = None
    employee: str | None = Field(None, description="Only for managers/HR applying on someone's behalf")


def apply_leave(ctx: ToolContext, a: ApplyArgs):
    lt = ctx.db.scalar(
        select(LeaveType).where(
            (func.lower(LeaveType.name) == a.leave_type.lower()) | (func.lower(LeaveType.code) == a.leave_type.lower())
        )
    )
    if not lt:
        raise ToolError(f"Unknown leave type '{a.leave_type}'. Call list_leave_types first.")
    emp_id = resolve(ctx, a.employee, private=True).id if a.employee else None
    req = hr.apply_leave(ctx.db, ctx.user, leave_type_id=lt.id, start_date=_d(a.start_date),
                         end_date=_d(a.end_date), reason=a.reason, employee_id=emp_id)
    return {"summary": f"Submitted request #{req.id}: {req.days:g} day(s) of {lt.name}, pending approval",
            "request": hr.leave_dict(req)}


class ReviewLeaveArgs(Args):
    leave_id: int
    decision: Literal["approved", "rejected"]
    note: str | None = None


def review_leave_request(ctx: ToolContext, a: ReviewLeaveArgs):
    req = hr.review_leave(ctx.db, ctx.user, a.leave_id, a.decision, a.note)
    return {"summary": f"Request #{req.id} for {req.employee.full_name} {req.status}"}


# ================================================================ PAYROLL
def my_payslips(ctx: ToolContext, _: NoArgs):
    if not ctx.user.employee_id:
        raise ToolError("The current user has no employee record")
    return {"items": [hr.payslip_dict(p) for p in hr.payslips_for(ctx.db, employee_id=ctx.user.employee_id)[:12]]}


class PayslipArgs(Args):
    employee: str
    period: str | None = Field(None, description="YYYY-MM; omit for all periods")


def employee_payslips(ctx: ToolContext, a: PayslipArgs):
    e = resolve(ctx, a.employee, private=True)
    if e.id != ctx.user.employee_id and not is_hr(ctx.user):
        raise ToolError("Only HR can view other employees' payslips")
    slips = [hr.payslip_dict(p) for p in hr.payslips_for(ctx.db, employee_id=e.id)]
    if a.period:
        slips = [s for s in slips if s["period"] == a.period]
    return {"employee": e.full_name, "items": slips[:12]}


def payroll_runs(ctx: ToolContext, _: NoArgs):
    if not is_hr(ctx.user):
        raise ToolError("Only HR can view company payroll runs")
    runs = ctx.db.scalars(select(PayrollRun).order_by(PayrollRun.period.desc()).limit(12))
    return {"items": [hr.payroll_run_dict(ctx.db, r) for r in runs]}


class PeriodArgs(Args):
    period: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="YYYY-MM")


def payroll_breakdown(ctx: ToolContext, a: PeriodArgs):
    if not is_hr(ctx.user):
        raise ToolError("Only HR can view payroll breakdowns")
    run = ctx.db.scalar(select(PayrollRun).where(PayrollRun.period == a.period))
    if not run:
        raise ToolError(f"No payroll run for {a.period}")
    slips = [hr.payslip_dict(p) for p in hr.payslips_for(ctx.db, run_id=run.id)]
    by_dept: dict[str, dict] = {}
    for s in slips:
        d = by_dept.setdefault(s["department_name"] or "Unassigned", {"employees": 0, "gross": 0.0, "net": 0.0, "lop": 0.0})
        d["employees"] += 1
        d["gross"] += float(s["gross"])
        d["net"] += float(s["net"])
        d["lop"] += float(s["lop_deduction"])
    return {"run": hr.payroll_run_dict(ctx.db, run),
            "by_department": {k: {kk: round(vv, 2) for kk, vv in v.items()} for k, v in by_dept.items()},
            "employees_with_lop": [{"name": s["employee_name"], "lop_deduction": s["lop_deduction"]} for s in slips if float(s["lop_deduction"]) > 0]}


def explain_payroll_policy(ctx: ToolContext, _: NoArgs):
    return {
        "structure": "Monthly gross = annual salary / 12. Basic 50% of gross, HRA 40% of basic, remainder special allowance.",
        "deductions": "PF 12% of basic (basic capped at ₹15,000). Income tax: simplified progressive slabs on annual salary minus ₹75,000 standard deduction, spread monthly. Loss of pay = gross / working days × (absent days + 0.5 × half days + unpaid leave days).",
        "working_days": "Monday–Friday excluding company holidays.",
    }


# ================================================================ RECRUITMENT
def _require_hr(ctx: ToolContext):
    if not is_hr(ctx.user):
        raise ToolError("Recruitment data is restricted to HR")


class JobsArgs(Args):
    status: Literal["open", "on_hold", "closed"] | None = None


def list_openings(ctx: ToolContext, a: JobsArgs):
    _require_hr(ctx)
    q = select(JobOpening).options(joinedload(JobOpening.department))
    if a.status:
        q = q.where(JobOpening.status == a.status)
    out = []
    for j in ctx.db.scalars(q).unique():
        stages = dict(ctx.db.execute(select(Candidate.stage, func.count()).where(Candidate.job_id == j.id).group_by(Candidate.stage)).all())
        out.append({"id": j.id, "title": j.title, "department": j.department.name if j.department else None,
                    "status": j.status, "openings": j.openings, "location": j.location, "pipeline": stages})
    return {"items": out}


class PipelineArgs(Args):
    job_id: int | None = None
    stage: Literal["applied", "screening", "interview", "offer", "hired", "rejected"] | None = None


def candidate_pipeline(ctx: ToolContext, a: PipelineArgs):
    _require_hr(ctx)
    q = select(Candidate).options(joinedload(Candidate.job))
    if a.job_id:
        q = q.where(Candidate.job_id == a.job_id)
    if a.stage:
        q = q.where(Candidate.stage == a.stage)
    return {"items": [{"id": c.id, "name": c.full_name, "job": c.job.title, "stage": c.stage, "rating": c.rating,
                       "years_experience": c.years_experience, "notes": c.notes}
                      for c in ctx.db.scalars(q.order_by(Candidate.rating.desc().nullslast())).unique()]}


class MoveArgs(Args):
    candidate_id: int
    stage: Literal["applied", "screening", "interview", "offer", "hired", "rejected"]


def move_candidate(ctx: ToolContext, a: MoveArgs):
    _require_hr(ctx)
    c = ctx.db.get(Candidate, a.candidate_id)
    if not c:
        raise ToolError("Candidate not found")
    old, c.stage = c.stage, a.stage
    ctx.db.commit()
    return {"summary": f"Moved {c.full_name} from {old} to {a.stage}"}


# ================================================================ KNOWLEDGE (RAG)
class PolicySearchArgs(Args):
    query: str = Field(..., min_length=2, description="A focused search query, e.g. 'sick leave carry forward'")
    k: int = Field(5, ge=1, le=10)


def search_policies(ctx: ToolContext, a: PolicySearchArgs):
    hits = rag_search(ctx.db, a.query, a.k)
    results = []
    for h in hits:
        n = len(ctx.sources) + 1
        existing = next((s for s in ctx.sources if s["chunk_id"] == h.chunk_id), None)
        if existing:
            n = existing["n"]
        else:
            ctx.sources.append({"n": n, "chunk_id": h.chunk_id, "document_id": h.document_id,
                                "document_title": h.document_title, "heading": h.heading,
                                "snippet": h.text[:280], "score": h.score})
        results.append({"source": n, "document": h.document_title, "section": h.heading, "text": h.text})
    return {"results": results, "summary": f"{len(results)} passages" if results else "no matching passages"}


# ================================================================ registry
def T(name, desc, args, fn, write=False) -> Tool:
    return Tool(name, desc, args, fn, write)


SPECIALIST_TOOLS: dict[str, list[Tool]] = {
    "people": [
        T("search_employees", "Search the employee directory by name/email/code/designation, department or status.", SearchEmployeesArgs, search_employees),
        T("get_employee_profile", "Full profile of one employee incl. manager and direct reports.", EmployeeRefArgs, get_employee_profile),
        T("list_departments", "All departments with heads and headcount.", NoArgs, list_departments),
        T("headcount_stats", "Headcount by status and employment type, plus recent joiners.", NoArgs, headcount_stats),
        T("performance_reviews", "Performance reviews and average rating, optionally for one employee.", ReviewsArgs, performance_reviews),
    ],
    "attendance": [
        T("attendance_summary", "Per-employee and per-department attendance rates over a date range.", RangeArgs, attendance_summary),
        T("employee_attendance", "Day-by-day attendance for one employee over a range.", EmployeeRangeArgs, employee_attendance),
        T("daily_attendance", "Who is present/absent/remote on a given day and who hasn't been marked.", DayArgs, daily_attendance),
        T("mark_attendance", "Mark or correct one employee's attendance for a day (manager/HR only).", MarkArgs, mark_attendance, True),
    ],
    "leave": [
        T("leave_balance", "Leave balances by type for an employee (defaults to the current user).", EmployeeRefArgs, leave_balance),
        T("list_leave_requests", "Leave requests, filterable by status and employee.", LeaveListArgs, list_leave_requests),
        T("who_is_on_leave", "Approved leave overlapping a date range, with per-department counts and sizes.", OnLeaveArgs, who_is_on_leave),
        T("list_holidays", "Company holidays.", HolidayArgs, list_holidays),
        T("list_leave_types", "Available leave types and annual quotas.", NoArgs, list_leave_types),
        T("apply_leave", "Submit a leave request (for the current user unless a manager/HR names someone).", ApplyArgs, apply_leave, True),
        T("review_leave_request", "Approve or reject a pending leave request (manager/HR only).", ReviewLeaveArgs, review_leave_request, True),
    ],
    "payroll": [
        T("my_payslips", "The current user's recent payslips.", NoArgs, my_payslips),
        T("employee_payslips", "Payslips for a named employee (HR, or the employee themselves).", PayslipArgs, employee_payslips),
        T("payroll_runs", "Recent company payroll runs with totals (HR only).", NoArgs, payroll_runs),
        T("payroll_breakdown", "Department-level totals and loss-of-pay cases for one payroll period (HR only).", PeriodArgs, payroll_breakdown),
        T("explain_payroll_policy", "How salary components, deductions and loss of pay are calculated.", NoArgs, explain_payroll_policy),
    ],
    "recruitment": [
        T("list_openings", "Job openings with per-stage candidate counts (HR only).", JobsArgs, list_openings),
        T("candidate_pipeline", "Candidates, filterable by job and stage, best-rated first (HR only).", PipelineArgs, candidate_pipeline),
        T("move_candidate", "Move a candidate to a different pipeline stage (HR only).", MoveArgs, move_candidate, True),
    ],
    "knowledge": [
        T("search_policies", "Search the HR knowledge base (handbook, policies, benefits). Returns numbered source passages.", PolicySearchArgs, search_policies),
    ],
}
