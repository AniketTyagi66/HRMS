"""Google Calendar + Gmail for Nexus HRMS, with a safe "mock" mode.

This is the only file that talks to Google. The MCP tools in
app/agents/meeting_tools.py call the functions here.

Two modes, chosen by GOOGLE_MODE in backend/.env:

  mock    (default) Nothing leaves your machine. Events and emails are only saved
          in the outbox (the outbox_messages table), so you can test the whole
          flow before setting up Google.
  google  Real Google Calendar events and real Gmail messages, sent from the Google
          account you authorise once with:
              python -m app.integrations.google_workspace auth

In both modes every event and email is also saved in the outbox_messages database
table, which the UI shows as the "Sent" history.

Safety switch for development: set GOOGLE_REDIRECT_ALL_TO=you@gmail.com and every
invite and email goes to that one inbox instead of the real employees.
"""
from __future__ import annotations

import base64
import json
import sys
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path

from sqlalchemy import select

from app.core.config import BASE_DIR, settings
from app.db.session import SessionLocal

# What we ask Google permission for: create calendar events, and send (not read) email.
SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/gmail.send",
]


class IntegrationError(Exception):
    """Google isn't set up, or Google rejected a request. The message is shown to the user."""


# ---------------------------------------------------------------- small helpers
def _path(p: Path | str) -> Path:
    """Resolve a path from settings; relative paths are taken from the backend folder."""
    p = Path(p)
    return p if p.is_absolute() else BASE_DIR / p


def mode() -> str:
    """The active mode: "mock" or "google"."""
    return "google" if settings.GOOGLE_MODE.strip().lower() == "google" else "mock"


def _redirect(recipients: list[str]) -> tuple[list[str], bool]:
    """Apply the GOOGLE_REDIRECT_ALL_TO safety switch.

    Returns (who will actually receive it, whether it was redirected). With the switch
    off, the real recipients are returned unchanged.
    """
    target = (settings.GOOGLE_REDIRECT_ALL_TO or "").strip()
    if target:
        return [target], True
    return recipients, False


def cc_allowlist() -> list[str]:
    """Outside addresses that may be CC'd (EMAIL_CC_ALLOWLIST in .env), lower-cased."""
    return sorted({a.strip().lower() for a in settings.EMAIL_CC_ALLOWLIST.split(",") if a.strip()})


def _redirect_cc(cc: list[str] | None, to: list[str], redirected: bool) -> list[str]:
    """Decide who really gets CC'd.

    With the redirect switch on, only allow-listed (real, outside) addresses are CC'd
    directly; employee CCs are covered by the redirect like the To line. Anyone
    already on the To line is not repeated.
    """
    cc = cc or []
    if redirected:
        allowed = set(cc_allowlist())
        cc = [c for c in cc if c in allowed]
    return [c for c in cc if c not in to]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _log(record: dict) -> dict:
    """Save one event/email record in the outbox_messages table.

    The database handles many workers writing at once (a file did not), and every
    server sees the same history.
    """
    from app.models import OutboxMessage  # imported here: models import the DB setup

    with SessionLocal() as db:
        db.add(OutboxMessage(id=record["id"], kind=record["kind"], sent_by=record["sent_by"],
                             data=json.loads(json.dumps(record, default=str))))  # plain-JSON copy
        db.commit()
    return record


def outbox(limit: int = 50, sent_by: str | None = None) -> list[dict]:
    """Newest-first records from the outbox table, optionally only those sent by one user."""
    from app.models import OutboxMessage

    q = select(OutboxMessage.data).order_by(OutboxMessage.created_at.desc()).limit(limit)
    if sent_by:
        q = q.where(OutboxMessage.sent_by == sent_by)
    with SessionLocal() as db:
        return list(db.execute(q).scalars().all())


# ---------------------------------------------------------------- Google auth
def _credentials():
    """Load the saved Google login (token file) and refresh it if it has expired.

    The token is created once by `python -m app.integrations.google_workspace auth`.
    Google libraries are imported here, not at the top, so mock mode works even
    when they are not installed.
    """
    try:
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
    except ImportError as e:
        raise IntegrationError("Google libraries are missing: pip install -r requirements.txt") from e

    token = _path(settings.GOOGLE_TOKEN_FILE)
    if not token.exists():
        raise IntegrationError(
            "Google isn't connected yet. Run: python -m app.integrations.google_workspace auth"
        )
    creds = Credentials.from_authorized_user_file(str(token), SCOPES)
    if creds.valid:
        return creds
    if not (creds.expired and creds.refresh_token):
        raise IntegrationError("The saved Google login is no longer valid. Run the auth command again.")
    # The login expired (Google logins last about 1 hour). Several MCP processes may
    # notice at the same moment, so only one refreshes at a time (_token_lock); the
    # others then just read the fresh token it saved.
    with _token_lock(token):
        creds = Credentials.from_authorized_user_file(str(token), SCOPES)
        if not creds.valid:
            try:
                creds.refresh(Request())
            except Exception as e:
                raise IntegrationError(f"Couldn't refresh the Google login ({e}). Run the auth command again.") from e
            tmp = token.with_suffix(".tmp")
            tmp.write_text(creds.to_json())
            tmp.replace(token)  # atomic swap: readers never see a half-written file
    return creds


@contextmanager
def _token_lock(token: Path):
    """Cross-process lock (an OS file lock on google_token.lock) around the token refresh."""
    import fcntl

    with open(token.with_suffix(".lock"), "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)  # waits here while another process holds it
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def _service(api: str, version: str):
    """Build a Google API client, e.g. _service("gmail", "v1")."""
    from googleapiclient.discovery import build

    return build(api, version, credentials=_credentials(), cache_discovery=False)


def _google_error(e: Exception) -> str:
    """Turn a Google HttpError into a short readable reason."""
    try:
        return json.loads(e.content)["error"]["message"]  # type: ignore[attr-defined]
    except Exception:
        return str(e)


def status() -> dict:
    """What the UI shows at the top of the Meetings page: mode, connection state, safety switch."""
    info = {
        "mode": mode(),
        "timezone": settings.MEETING_TIMEZONE,
        "redirect_all_to": settings.GOOGLE_REDIRECT_ALL_TO or None,
        "cc_allowlist": cc_allowlist(),
        "connected": False,
        "problem": None,
    }
    if info["mode"] == "mock":
        info["connected"] = True
        return info
    if not _path(settings.GOOGLE_CLIENT_SECRET_FILE).exists():
        info["problem"] = f"Missing {settings.GOOGLE_CLIENT_SECRET_FILE}: download the OAuth client file from Google Cloud."
        return info
    try:
        _credentials()
        info["connected"] = True
    except IntegrationError as e:
        info["problem"] = str(e)
    return info


# ---------------------------------------------------------------- the two actions
def create_event(*, title: str, start: datetime, end: datetime, attendees: list[str],
                 description: str | None, location: str | None, send_invites: bool, sent_by: str,
                 cc: list[str] | None = None, add_meet: bool = False) -> dict:
    """Create a calendar event and (optionally) let Google email the invitations.

    mock:   only logged to the outbox.
    google: inserted into the primary calendar of the authorised Google account.
            sendUpdates="all" makes Google send the invite emails to attendees.

    Calendars have no "CC", so CC addresses are added as extra guests: they get the
    invite too. With the redirect switch on, only allow-listed CCs are added (see _redirect_cc).

    add_meet=True asks Google to attach a Google Meet video call. Google creates the
    link itself (conferenceData.createRequest) and returns it as "hangoutLink"; it
    also appears as a "Join with Google Meet" button in the invite. Mock mode has
    no real link, so meet_link stays None there.
    """
    to, redirected = _redirect(attendees)
    cc = _redirect_cc(cc, to, redirected)
    record = {
        "id": f"evt_{uuid.uuid4().hex[:10]}",
        "kind": "event",
        "mode": mode(),
        "at": _now(),
        "sent_by": sent_by,
        "title": title,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "to": to,
        "cc": cc,
        "intended_to": attendees if redirected else None,
        "description": description,
        "location": location,
        "external_id": None,
        "link": None,
        "meet_link": None,
    }
    if mode() == "google":
        from googleapiclient.errors import HttpError

        body = {
            "summary": title,
            "description": description or "",
            "location": location or "",
            "start": {"dateTime": start.isoformat(), "timeZone": settings.MEETING_TIMEZONE},
            "end": {"dateTime": end.isoformat(), "timeZone": settings.MEETING_TIMEZONE},
            "attendees": [{"email": a} for a in to + cc],
        }
        if add_meet:
            # requestId just has to be unique per request; Google uses it to avoid duplicates.
            body["conferenceData"] = {"createRequest": {
                "requestId": uuid.uuid4().hex, "conferenceSolutionKey": {"type": "hangoutsMeet"}}}
        try:
            event = _service("calendar", "v3").events().insert(
                calendarId="primary", body=body, sendUpdates="all" if send_invites else "none",
                conferenceDataVersion=1 if add_meet else 0,  # 1 = "yes, read my conferenceData"
            ).execute()
        except HttpError as e:
            raise IntegrationError(f"Google Calendar rejected the event: {_google_error(e)}") from e
        record.update(external_id=event.get("id"), link=event.get("htmlLink"), meet_link=event.get("hangoutLink"))
    return _log(record)


def send_email(*, to: list[str], subject: str, body: str, sent_by: str, cc: list[str] | None = None) -> dict:
    """Send one plain-text email to a list of people, with optional CC.

    mock:   only logged to the outbox.
    google: sent through the Gmail API from the authorised account. Gmail needs the
            message as a base64url-encoded RFC 822 email, which EmailMessage builds.

    With the redirect switch on, To goes to the redirect address and only allow-listed
    CC addresses are kept (see _redirect_cc).
    """
    actual, redirected = _redirect(to)
    cc = _redirect_cc(cc, actual, redirected)
    if redirected:
        body = f"[Test mode: this email was meant for {', '.join(to)}]\n\n{body}"
    record = {
        "id": f"msg_{uuid.uuid4().hex[:10]}",
        "kind": "email",
        "mode": mode(),
        "at": _now(),
        "sent_by": sent_by,
        "subject": subject,
        "body": body,
        "to": actual,
        "cc": cc,
        "intended_to": to if redirected else None,
        "external_id": None,
    }
    if mode() == "google":
        from googleapiclient.errors import HttpError

        msg = EmailMessage()
        msg["To"] = ", ".join(actual)
        if cc:
            msg["Cc"] = ", ".join(cc)
        msg["Subject"] = subject
        msg.set_content(body)
        raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
        try:
            sent = _service("gmail", "v1").users().messages().send(userId="me", body={"raw": raw}).execute()
        except HttpError as e:
            raise IntegrationError(f"Gmail rejected the email: {_google_error(e)}") from e
        record["external_id"] = sent.get("id")
    return _log(record)


# ---------------------------------------------------------------- one-time setup command
def authorize() -> None:
    """Open a browser, let you sign in to Google, and save the token file.

    Run once from the backend folder:  python -m app.integrations.google_workspace auth
    """
    from google_auth_oauthlib.flow import InstalledAppFlow

    secret = _path(settings.GOOGLE_CLIENT_SECRET_FILE)
    if not secret.exists():
        sys.exit(f"Missing {secret}. Download your OAuth client (Desktop app) JSON from Google Cloud first.")
    flow = InstalledAppFlow.from_client_secrets_file(str(secret), SCOPES)
    creds = flow.run_local_server(port=0, prompt="consent")
    token = _path(settings.GOOGLE_TOKEN_FILE)
    token.parent.mkdir(parents=True, exist_ok=True)
    token.write_text(creds.to_json())
    print(f"Saved Google login to {token}. Set GOOGLE_MODE=google in backend/.env and restart the backend.")


if __name__ == "__main__":
    if sys.argv[1:2] == ["auth"]:
        authorize()
    else:
        print("usage: python -m app.integrations.google_workspace auth")
