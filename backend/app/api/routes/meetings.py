"""Meetings page API: schedule a team meeting and email employees, through MCP.

The browser calls these normal REST endpoints. Each endpoint then acts as an MCP
client: it starts the MCP server (app.mcp_server) as the signed-in user and calls
the meeting tools over MCP, exactly like Claude Desktop would.

    Browser ──REST──► /api/meetings/... ──MCP (stdio)──► app.mcp_server ──► Google / outbox

  GET  /api/meetings/status   is Google connected? which mode? (no MCP needed)
  POST /api/meetings/plan     MCP tools/call  plan_meeting
  POST /api/meetings/send     MCP tools/call  create_calendar_event (with a Google Meet link), then send_email
  GET  /api/meetings/sent     MCP tools/call  list_sent_messages

Every MCP response includes the `trace` of protocol messages, so the UI can show
what happened on the wire.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.agents.meeting_tools import PlanMeetingArgs
from app.api.deps import require_role
from app.api.routes.mcp_playground import Trace, _call, _guarded, mcp_session
from app.integrations import google_workspace as gw
from app.models import User

router = APIRouter(prefix="/meetings", tags=["meetings"])


@router.get("/status")
def status(_: User = Depends(require_role("manager"))):
    """Tell the UI the mode (mock/google), whether Google is connected, and the safety redirect."""
    return gw.status()


@router.post("/plan")
async def plan(body: PlanMeetingArgs, user: User = Depends(require_role("manager"))):
    """Step 1 (safe): ask the MCP server to plan the meeting. Nothing is sent.

    The request body has the same fields as the plan_meeting tool, so it is passed
    straight through as the tool's arguments.
    """
    trace = Trace()

    async def run():
        async with mcp_session(user.email, trace) as (session, _init):
            result = await _call(session, trace, "plan_meeting", body.model_dump())
        return {**result, "trace": trace.items}

    return await _guarded(run)


class SendIn(BaseModel):
    """What the UI sends after the user has reviewed the plan and clicked "Schedule & send"."""

    title: str = Field(..., min_length=2, max_length=200)
    start: str
    end: str
    attendees: list[str] = Field(..., min_length=1, max_length=100)
    cc: list[str] = Field(default_factory=list, max_length=20)
    location: str | None = Field(None, max_length=300)
    description: str | None = Field(None, max_length=8000)
    send_invites: bool = True
    add_meet: bool = True
    send_email: bool = True
    email_subject: str = Field("", max_length=200)
    email_body: str = Field("", max_length=10000)


@router.post("/send")
async def send(body: SendIn, user: User = Depends(require_role("manager"))):
    """Step 2 (WRITE): create the event, then send the email, over ONE MCP connection.

    If creating the event fails, the email is not sent. Both results and the full
    MCP trace are returned to the UI.
    """
    trace = Trace()

    async def run():
        email = None
        async with mcp_session(user.email, trace) as (session, _init):
            event = await _call(session, trace, "create_calendar_event", {
                "title": body.title,
                "start": body.start,
                "end": body.end,
                "attendees": body.attendees,
                "cc": body.cc,
                "description": body.description,
                "location": body.location,
                "send_invites": body.send_invites,
                "add_meet": body.add_meet,
            })
            if body.send_email and not event["is_error"]:
                text = body.email_body or body.description or body.title
                # The Meet link only exists after Google created the event, so it is
                # taken from the create_calendar_event result and added to the email.
                meet = ((event.get("json") or {}).get("event") or {}).get("meet_link")
                if meet:
                    text += f"\n\nJoin with Google Meet: {meet}"
                email = await _call(session, trace, "send_email", {
                    "to": body.attendees,
                    "cc": body.cc,
                    "subject": body.email_subject or f"Invitation: {body.title}",
                    "body": text,
                })
        return {"event": event, "email": email, "trace": trace.items}

    return await _guarded(run)


@router.get("/sent")
async def sent(limit: int = 20, user: User = Depends(require_role("manager"))):
    """History of events and emails, read through the list_sent_messages MCP tool."""
    trace = Trace()

    async def run():
        async with mcp_session(user.email, trace) as (session, _init):
            result = await _call(session, trace, "list_sent_messages", {"limit": max(1, min(limit, 100))})
        return {**result, "trace": trace.items}

    return await _guarded(run)
