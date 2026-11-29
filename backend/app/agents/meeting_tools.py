"""MCP tools for scheduling meetings and emailing employees.

These are normal HRMS tools (same Tool / Args / ToolContext as app/agents/tools.py),
so the MCP server publishes them next to the HR tools. Any MCP client can use them:
the Meetings page in our UI, the MCP Playground, Claude Desktop, Claude Code.

  plan_meeting           read-only   who to invite, who is on leave, a draft email
  create_calendar_event  WRITE       creates the calendar event (Google or mock)
  send_email             WRITE       sends an email to employees (Gmail or mock)
  list_sent_messages     read-only   history of events/emails from the outbox

Because the two WRITE tools have `write=True`, the MCP server marks them
`destructiveHint: true`, so MCP clients ask a human before running them.
Only managers, HR and admins may use these tools.
"""
from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from pydantic import Field
from sqlalchemy import func, select

from app.agents.tools import Args, Tool, ToolContext, ToolError, resolve
from app.api.deps import is_hr, is_manager
from app.core.config import settings
from app.integrations import google_workspace as gw
from app.integrations.google_workspace import IntegrationError
from app.models import Department, Employee
from app.services import hr


# ---------------------------------------------------------------- helpers
def _require_manager(ctx: ToolContext) -> None:
    """Stop employees from scheduling meetings or emailing people."""
    if not is_manager(ctx.user):
        raise ToolError("Only managers, HR and admins can schedule meetings and email employees")


def _tz() -> ZoneInfo:
    """The company time zone (MEETING_TIMEZONE in .env), e.g. Asia/Kolkata."""
    return ZoneInfo(settings.MEETING_TIMEZONE)


def _window(day: str, start_time: str, minutes: int) -> tuple[datetime, datetime]:
    """Turn "2026-12-02" + "10:30" + 45 into time-zone-aware start and end datetimes."""
    try:
        d = date_cls.fromisoformat(day)
    except ValueError as e:
        raise ToolError(f"'{day}' is not a valid date (YYYY-MM-DD)") from e
    hh, mm = (int(x) for x in start_time.split(":"))
    start = datetime.combine(d, time(hh, mm), tzinfo=_tz())
    return start, start + timedelta(minutes=minutes)


def _parse_dt(value: str, field: str) -> datetime:
    """Parse an ISO datetime; one without a time zone is taken as company time."""
    try:
        dt = datetime.fromisoformat(value)
    except ValueError as e:
        raise ToolError(f"{field}: '{value}' is not an ISO datetime") from e
    return dt if dt.tzinfo else dt.replace(tzinfo=_tz())


def _current_employee_emails(ctx: ToolContext, wanted: set[str]) -> set[str]:
    """Which of these (lower-case) addresses belong to current employees."""
    if not wanted:
        return set()
    return set(ctx.db.execute(
        select(func.lower(Employee.email)).where(
            func.lower(Employee.email).in_(wanted), Employee.status != "terminated"
        )
    ).scalars().all())


def _employee_emails(ctx: ToolContext, emails: list[str]) -> list[str]:
    """Allow only email addresses that belong to current employees.

    This guard means the tools can't be used to email outsiders, even if an AI
    model (or a person) asks them to.
    """
    wanted = {e.strip().lower() for e in emails if e.strip()}
    if not wanted:
        raise ToolError("At least one recipient is required")
    unknown = sorted(wanted - _current_employee_emails(ctx, wanted))
    if unknown:
        raise ToolError(f"Not current employees: {', '.join(unknown)}. Only employees can be invited or emailed.")
    return sorted(wanted)


def _cc_emails(ctx: ToolContext, emails: list[str]) -> list[str]:
    """Check CC addresses: each must be a current employee OR listed in EMAIL_CC_ALLOWLIST.

    The allow-list lets you add specific outside people (e.g. a tester's Gmail)
    without opening the tools up to any address.
    """
    wanted = {e.strip().lower() for e in emails if e.strip()}
    if not wanted:
        return []
    allowed = set(gw.cc_allowlist()) | _current_employee_emails(ctx, wanted)
    bad = sorted(wanted - allowed)
    if bad:
        raise ToolError(f"Can't CC {', '.join(bad)}: CC must be an employee or an address listed in "
                        "EMAIL_CC_ALLOWLIST in backend/.env")
    return sorted(wanted)


def _sender(ctx: ToolContext) -> str:
    return ctx.user.employee.full_name if ctx.user.employee else ctx.user.email


# ---------------------------------------------------------------- plan_meeting (read-only)
class PlanMeetingArgs(Args):
    title: str = Field(..., min_length=2, max_length=200, description="Meeting title")
    date: str = Field(..., description="Meeting date, ISO YYYY-MM-DD")
    start_time: str = Field(..., pattern=r"^([01]\d|2[0-3]):[0-5]\d$", description="Start time, 24h HH:MM, company time zone")
    duration_minutes: int = Field(30, ge=15, le=480)
    department: str | None = Field(None, description="Invite every current employee of this department")
    employees: list[str] = Field(default_factory=list, max_length=50,
                                 description="Extra people to invite: employee code, email or full name")
    agenda: str | None = Field(None, max_length=4000)
    skip_on_leave: bool = Field(True, description="Leave out people with approved leave on that day")


def plan_meeting(ctx: ToolContext, a: PlanMeetingArgs) -> dict:
    """Work out a meeting before anything is sent. Changes nothing.

    1. Collect people: everyone in `department` plus anyone named in `employees`.
    2. Drop the organiser (you) and anyone with approved leave on that day.
    3. Return the attendee list, who was left out and why, and a draft email,
       so a human can review it before calling the WRITE tools.
    """
    _require_manager(ctx)
    start, end = _window(a.date, a.start_time, a.duration_minutes)
    if start < datetime.now(_tz()):
        raise ToolError("That time is in the past. Pick a future date and time.")

    people: dict[int, Employee] = {}
    if a.department:
        dept = ctx.db.scalar(select(Department).where(func.lower(Department.name) == a.department.strip().lower()))
        if not dept:
            raise ToolError(f"No department named '{a.department}'")
        for e in ctx.db.scalars(select(Employee).where(Employee.department_id == dept.id, Employee.status != "terminated")):
            people[e.id] = e
    for ref in a.employees:
        e = resolve(ctx, ref, private=False)
        people[e.id] = e
    if not people:
        raise ToolError("No one to invite: choose a department and/or name some employees")

    on_leave = {r["employee_id"]: r for r in hr.who_is_on_leave(ctx.db, start.date(), end.date(), set(people))}
    attendees, excluded = [], []
    for e in sorted(people.values(), key=lambda x: x.full_name):
        if e.id == ctx.user.employee_id:
            excluded.append({"name": e.full_name, "reason": "You are the organiser"})
        elif e.status == "terminated":
            excluded.append({"name": e.full_name, "reason": "No longer employed"})
        elif a.skip_on_leave and e.id in on_leave:
            lv = on_leave[e.id]
            excluded.append({"name": e.full_name,
                             "reason": f"On {lv['leave_type_name']} ({lv['start_date']} to {lv['end_date']})"})
        else:
            attendees.append({"id": e.id, "code": e.employee_code, "name": e.full_name, "email": e.email,
                              "department": e.department.name if e.department else None,
                              "designation": e.designation})

    when = f"{start:%A, %d %B %Y}, {start:%H:%M}–{end:%H:%M} ({settings.MEETING_TIMEZONE})"
    body = (
        f"Hi team,\n\nYou're invited to \"{a.title}\".\n\nWhen: {when}\n"
        + (f"\nAgenda:\n{a.agenda.strip()}\n" if a.agenda and a.agenda.strip() else "")
        + f"\nA calendar invitation has been sent to you separately.\n\nThanks,\n{_sender(ctx)}"
    )
    return {
        "title": a.title,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "when": when,
        "timezone": settings.MEETING_TIMEZONE,
        "attendees": attendees,
        "excluded": excluded,
        "email_draft": {"subject": f"Invitation: {a.title} ({start:%a %d %b, %H:%M})", "body": body},
        "mode": gw.mode(),
        "summary": f"{len(attendees)} to invite, {len(excluded)} left out",
    }


# ---------------------------------------------------------------- create_calendar_event (WRITE)
class CreateEventArgs(Args):
    title: str = Field(..., min_length=2, max_length=200)
    start: str = Field(..., description="ISO datetime, e.g. 2026-12-02T10:30:00+05:30")
    end: str = Field(..., description="ISO datetime")
    attendees: list[str] = Field(..., min_length=1, max_length=100, description="Employee email addresses")
    cc: list[str] = Field(default_factory=list, max_length=20,
                          description="Extra guests: employees, or outside addresses in EMAIL_CC_ALLOWLIST")
    description: str | None = Field(None, max_length=8000)
    location: str | None = Field(None, max_length=300, description="Room or video-call link")
    send_invites: bool = Field(True, description="Let the calendar email the invitations")
    add_meet: bool = Field(True, description="Attach a Google Meet video-call link to the event")


def create_calendar_event(ctx: ToolContext, a: CreateEventArgs) -> dict:
    """Create the meeting in the calendar. WRITE: in google mode this is a real event.

    Checks the caller is a manager+, the times make sense and every attendee is a
    current employee, then hands over to google_workspace.create_event().
    """
    _require_manager(ctx)
    start, end = _parse_dt(a.start, "start"), _parse_dt(a.end, "end")
    if end <= start:
        raise ToolError("The end time must be after the start time")
    emails = _employee_emails(ctx, a.attendees)
    cc = _cc_emails(ctx, a.cc)
    try:
        rec = gw.create_event(title=a.title, start=start, end=end, attendees=emails, description=a.description,
                              location=a.location, send_invites=a.send_invites, sent_by=ctx.user.email, cc=cc,
                              add_meet=a.add_meet)
    except IntegrationError as e:
        raise ToolError(str(e)) from e
    where = "Google Calendar" if rec["mode"] == "google" else "the outbox (mock mode)"
    extra = f" + {len(rec['cc'])} CC" if rec["cc"] else ""
    if rec.get("meet_link"):
        extra += f", Meet link {rec['meet_link']}"
    return {"summary": f"Event '{a.title}' created in {where} for {len(rec['to'])} people{extra}", "event": rec}


# ---------------------------------------------------------------- send_email (WRITE)
class SendEmailArgs(Args):
    to: list[str] = Field(..., min_length=1, max_length=100, description="Employee email addresses")
    cc: list[str] = Field(default_factory=list, max_length=20,
                          description="CC: employees, or outside addresses in EMAIL_CC_ALLOWLIST")
    subject: str = Field(..., min_length=1, max_length=200)
    body: str = Field(..., min_length=1, max_length=10000, description="Plain-text email body")


def send_email(ctx: ToolContext, a: SendEmailArgs) -> dict:
    """Email employees. WRITE: in google mode this really sends through Gmail.

    Same guards as create_calendar_event: manager+ only, recipients must be employees.
    """
    _require_manager(ctx)
    emails = _employee_emails(ctx, a.to)
    cc = _cc_emails(ctx, a.cc)
    try:
        rec = gw.send_email(to=emails, subject=a.subject, body=a.body, sent_by=ctx.user.email, cc=cc)
    except IntegrationError as e:
        raise ToolError(str(e)) from e
    where = "Gmail" if rec["mode"] == "google" else "the outbox (mock mode)"
    extra = f", CC {', '.join(rec['cc'])}" if rec["cc"] else ""
    return {"summary": f"Email sent via {where} to {len(rec['to'])} recipient(s){extra}", "email": rec}


# ---------------------------------------------------------------- list_sent_messages (read-only)
class SentArgs(Args):
    limit: int = Field(20, ge=1, le=100)


def list_sent_messages(ctx: ToolContext, a: SentArgs) -> dict:
    """Recent events and emails from the outbox. HR sees everyone's; managers see their own."""
    _require_manager(ctx)
    items = gw.outbox(a.limit, sent_by=None if is_hr(ctx.user) else ctx.user.email)
    return {"items": items, "mode": gw.mode()}


# ---------------------------------------------------------------- registry
MEETING_TOOLS: list[Tool] = [
    Tool("plan_meeting",
         "Plan a meeting without sending anything: find attendees from a department and/or named employees, "
         "leave out people on approved leave, and draft the invitation email. Manager/HR only.",
         PlanMeetingArgs, plan_meeting),
    Tool("create_calendar_event",
         "Create a calendar event and send invites to employees. Call plan_meeting first. Manager/HR only.",
         CreateEventArgs, create_calendar_event, write=True),
    Tool("send_email",
         "Send a plain-text email to employees (only employee addresses are allowed). Manager/HR only.",
         SendEmailArgs, send_email, write=True),
    Tool("list_sent_messages",
         "Recent calendar events and emails sent from the HRMS. Manager/HR only.",
         SentArgs, list_sent_messages),
]
