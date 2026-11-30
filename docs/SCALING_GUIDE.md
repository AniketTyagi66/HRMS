# Scaling Nexus HRMS: many users at the same time

This guide makes the app ready for many people at once. It was built and tested on a
copy of this backend with PostgreSQL + Redis + 4 workers (results at the end).

| # | What | Why |
|---|---|---|
| 1 | **PostgreSQL** instead of SQLite | SQLite lets one writer at a time; PostgreSQL handles many |
| 2 | **Redis** | shared memory for all worker processes (counters, queue) |
| 3 | **Rate limiting** in Redis, per user | one user / script can't overload the server |
| 4 | **MCP queue** | at most N MCP server processes (~110 MB, ~1 s each) run at once; the rest wait their turn |
| 5 | **Outbox in the database** | the Meetings "Sent" history was a file; files break with many writers |
| 6 | **Google token lock** | only one process refreshes the Google login at a time |
| 7 | **4 workers + LAN access** | use all CPU cores; let other computers open the app |
| 8 | **Load test** | prove it works, with numbers |

Do the steps in order. After each step the app still works, so you can stop anywhere.

---

## Step 1: Start PostgreSQL and Redis (Docker)

Create **`docker-compose.dev.yml`** in the project root (next to `docker-compose.yml`):

```yaml
# Only the services the backend needs while developing: PostgreSQL + Redis.
#   docker compose -f docker-compose.dev.yml up -d     start (in the background)
#   docker compose -f docker-compose.dev.yml down      stop (data is kept in volumes)
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: nexus
      POSTGRES_USER: nexus
      POSTGRES_PASSWORD: nexus
    ports:
      - "127.0.0.1:5432:5432"   # only this computer can reach it
    volumes:
      - pgdata_dev:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U nexus -d nexus"]
      interval: 5s
      retries: 20

  redis:
    image: redis:7-alpine
    ports:
      - "127.0.0.1:6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 20

volumes:
  pgdata_dev:
```

Then:

```bash
cd /Users/mac/Documents/aniket/Multi_Agent_HRMS
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml ps        # both should say "healthy"
```

## Step 2: Install the Redis library

Add to **`backend/requirements.txt`**:

```text
redis==8.2.0
```

```bash
cd backend && source .venv/bin/activate
uv pip install --python .venv/bin/python redis==8.2.0
```

## Step 3: New settings (`backend/app/core/config.py`)

**3a.** Below the line `AI_RATE_LIMIT: str = "20/minute"` add:

```python

    # Scaling: shared state for several workers / servers (see app/core/redis.py)
    REDIS_URL: str | None = None  # e.g. redis://localhost:6379/0 ; unset = per-process memory (one process only)
    API_RATE_LIMIT: str = "300/minute"  # per signed-in user (or IP), all endpoints together
    MCP_MAX_CONCURRENT: int = 4  # MCP server processes allowed at once, across all workers (~110 MB each)
    MCP_QUEUE_TIMEOUT_S: int = 30  # how long a request waits for a free MCP slot before "busy, try again"
    DB_POOL_SIZE: int = 5  # database connections kept open per process (PostgreSQL only)
    DB_MAX_OVERFLOW: int = 10  # extra connections a process may open under load
```

**3b.** Delete this line (the outbox moves into the database in Step 8):

```python
    OUTBOX_FILE: Path = BASE_DIR / "var" / "outbox.jsonl"
```

**3c.** (cosmetic) in the `GOOGLE_MODE` comment change `write to the outbox file only` to `save to the outbox table only`.

## Step 4: Database connection pool (`backend/app/db/session.py`)

In `create_engine(...)`, after `pool_pre_ping=not _is_sqlite,` add:

```python
    # PostgreSQL connection pool per process. Total connections =
    # (workers + running MCP servers) x (pool_size + max_overflow); keep it under
    # PostgreSQL's max_connections (100 by default).
    **({} if _is_sqlite else {"pool_size": settings.DB_POOL_SIZE, "max_overflow": settings.DB_MAX_OVERFLOW}),
```

## Step 5: New file `backend/app/core/redis.py`

```python
"""One shared Redis connection for the whole backend.

Why Redis? When the backend runs as several worker processes (or on several
servers), each process has its own memory. Anything that must be shared between
them, such as "how many requests has this user made this minute?" or "how many MCP
servers are running right now?", has to live somewhere all of them can see.
Redis is a small, very fast in-memory database made for exactly that.

Set REDIS_URL in backend/.env (e.g. redis://localhost:6379/0). Without it the app
still works, but each process keeps its own counters, which is only correct with a
single process.
"""
from __future__ import annotations

import logging
from functools import lru_cache

import redis.asyncio as aioredis

from app.core.config import settings

log = logging.getLogger(__name__)


@lru_cache
def get_redis() -> aioredis.Redis | None:
    """The shared async Redis client, or None when REDIS_URL is not set.

    The client holds a connection pool, so it is created once per process and reused
    by every request (lru_cache makes this function return the same object each time).
    """
    if not settings.REDIS_URL:
        return None
    return aioredis.from_url(
        settings.REDIS_URL,
        decode_responses=True,       # give back str, not bytes
        socket_connect_timeout=2,    # fail fast if Redis is down instead of hanging requests
        socket_timeout=5,
        health_check_interval=30,
    )


async def ping() -> bool | None:
    """True if Redis answers, False if it is configured but unreachable, None if not configured."""
    r = get_redis()
    if r is None:
        return None
    try:
        return bool(await r.ping())
    except Exception as e:  # connection refused, timeout, ...
        log.warning("Redis ping failed: %s", e)
        return False
```

## Step 6: Replace `backend/app/core/ratelimit.py` completely

Important: slowapi's own app-wide middleware **does not work** with this FastAPI version
(0.162). It can't find the routes and silently lets every request through. (I found this in
the load test: 360 requests, zero refused.) So the app-wide limit is our own small
middleware, `GlobalRateLimit`. The `@limiter.limit(...)` decorators on login and AI routes
keep using slowapi, and those do work.

```python
"""Rate limiting: stop one user (or one script) from overloading the server.

Two kinds of limits:

  * Per-route limits, written as decorators on a route, e.g. @limiter.limit("10/minute")
    on login, or AI_RATE_LIMIT on the AI endpoints.
  * One app-wide limit (API_RATE_LIMIT) covering all /api endpoints together,
    applied by GlobalRateLimit, a small middleware added in app/main.py.
    (slowapi's own middleware can't see routes in this FastAPI version, so it
    would silently skip every request; that's why we have our own.)

Who is "one user"? rate_limit_key() uses the signed-in user's id when the request
has a valid token, and the IP address otherwise (e.g. the login page). Counting by
user is fairer than by IP: many employees in one office share one public IP.

Where are the counters kept? In Redis when REDIS_URL is set, so all workers and
servers share one count. Without Redis they live in each process's memory, so with
4 workers a user could make 4x the limit.
"""
from __future__ import annotations

import time

from fastapi import Request
from limits import parse
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.core.config import settings
from app.core.redis import get_redis
from app.core.security import decode_token


def rate_limit_key(request: Request) -> str:
    """Who to count this request against: "user:<id>" if signed in, else "ip:<address>".

    The token is only decoded here to read the user id; real authentication still
    happens in the route's dependencies.
    """
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        try:
            return f"user:{decode_token(auth[7:].strip())['sub']}"
        except Exception:  # expired / invalid token: fall back to the IP
            pass
    return f"ip:{get_remote_address(request)}"


limiter = Limiter(
    key_func=rate_limit_key,
    storage_uri=settings.REDIS_URL or "memory://",     # shared counters when Redis is configured
    in_memory_fallback_enabled=bool(settings.REDIS_URL),  # if Redis goes down, keep limiting in memory
    key_prefix="nexus",
    enabled=settings.ENVIRONMENT != "test",
)


def rate_limit_exceeded(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    """The 429 reply. Uses {"detail": ...} like every other error, so the UI can show it."""
    return JSONResponse(
        status_code=429,
        content={"detail": f"Too many requests ({exc.detail}). Please wait a moment and try again."},
        headers={"Retry-After": "60"},
    )


class GlobalRateLimit:
    """App-wide limit: at most API_RATE_LIMIT requests per user, all /api routes together.

    A "fixed window" counter: for each user and each window (e.g. each minute) Redis
    keeps one number, "nexus:rl:user:7:29213345". Every request adds 1 (INCR). Past
    the limit the request is refused with 429 until the next window starts. The key
    expires by itself shortly after its window ends, so Redis cleans up after us.

    Written as plain ASGI middleware (not BaseHTTPMiddleware) so it doesn't buffer
    streaming responses such as the AI agent's live updates.
    """

    EXEMPT = {"/api/health"}  # uptime checks / load balancers must never be refused

    def __init__(self, app):
        self.app = app
        rule = parse(settings.API_RATE_LIMIT)  # "300/minute" -> amount 300, window 60 s
        self.amount, self.window = rule.amount, rule.get_expiry()
        self._local: dict[str, int] = {}  # fallback counters when Redis is not available
        self._local_window = 0

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if (scope["type"] != "http" or not path.startswith("/api/") or path in self.EXEMPT
                or not limiter.enabled):
            return await self.app(scope, receive, send)
        key = rate_limit_key(Request(scope))
        count, retry_after = await self._hit(key)
        if count > self.amount:
            response = JSONResponse(
                status_code=429,
                content={"detail": f"Too many requests (limit {settings.API_RATE_LIMIT}). "
                                   f"Please wait {retry_after} s and try again."},
                headers={"Retry-After": str(retry_after)},
            )
            return await response(scope, receive, send)
        return await self.app(scope, receive, send)

    async def _hit(self, key: str) -> tuple[int, int]:
        """Count one request for `key`; return (requests so far in this window, seconds left)."""
        now = time.time()
        window_no = int(now // self.window)
        retry_after = max(1, int(self.window - now % self.window))
        r = get_redis()
        if r is not None:
            rkey = f"nexus:rl:{key}:{window_no}"
            try:
                async with r.pipeline(transaction=True) as pipe:  # both commands in one round trip
                    pipe.incr(rkey)
                    pipe.expire(rkey, self.window + 5)
                    count, _ = await pipe.execute()
                return int(count), retry_after
            except Exception:  # Redis down: keep limiting per process rather than not at all
                pass
        if window_no != self._local_window:  # new window: forget the old counts
            self._local, self._local_window = {}, window_no
        self._local[key] = self._local.get(key, 0) + 1
        return self._local[key], retry_after
```

## Step 7: New file `backend/app/core/mcp_queue.py`

```python
"""The MCP queue: a limit on how many MCP server processes run at the same time.

Every MCP request (Playground, Meetings) starts a new `python -m app.mcp_server`
process, which takes about 1 second and about 110 MB of memory. If 50 people click
at once, 50 processes start and the machine runs out of memory.

So each request first takes a "slot":

    async with mcp_slot():
        ... start the MCP server and call tools ...

Only MCP_MAX_CONCURRENT slots exist. When all are taken, new requests WAIT in line
(checking again every 0.25 s) until a slot frees up. After MCP_QUEUE_TIMEOUT_S they
give up with QueueFull, which the API turns into "503 busy, try again".

How the slots are shared:
  * With Redis: one sorted set (ZSET) "nexus:mcp:slots" holds one entry per running
    MCP request, so the limit counts across ALL workers and servers. Each entry
    stores when it was taken; entries older than LEASE_S are treated as left over
    from a crashed worker and removed, so a crash can't leak slots forever.
  * Without Redis (or if Redis is down): a normal asyncio.Semaphore inside this one
    process. Correct for one process; with N workers the real limit becomes N x the setting.
"""
from __future__ import annotations

import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager

import anyio

from app.core.config import settings
from app.core.redis import get_redis

log = logging.getLogger(__name__)

KEY = "nexus:mcp:slots"
LEASE_S = 360  # longer than the longest MCP request (the AI agent may take 300 s)

# Runs inside Redis as ONE atomic step, so two workers can never both take the last slot:
#   1. forget slots older than the lease (crashed workers)
#   2. if fewer than the limit are in use, add ours and return 1, otherwise return 0
_TRY_ACQUIRE = """
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', tonumber(ARGV[1]) - tonumber(ARGV[2]))
if redis.call('ZCARD', KEYS[1]) < tonumber(ARGV[3]) then
  redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
  return 1
end
return 0
"""

_local_sem: asyncio.Semaphore | None = None


class QueueFull(Exception):
    """No MCP slot became free within MCP_QUEUE_TIMEOUT_S."""


def _local() -> asyncio.Semaphore:
    """The in-process fallback semaphore (created lazily, inside the running event loop)."""
    global _local_sem
    if _local_sem is None:
        _local_sem = asyncio.Semaphore(settings.MCP_MAX_CONCURRENT)
    return _local_sem


@asynccontextmanager
async def mcp_slot():
    """Wait for a free MCP slot, hold it while the block runs, then give it back.

    Yields how long we waited, in milliseconds (useful for logs and the UI).
    Raises QueueFull if no slot frees up in time.
    """
    r = get_redis()
    if r is not None:
        token = uuid.uuid4().hex
        try:
            waited = await _acquire_redis(r, token)
        except QueueFull:
            raise
        except Exception as e:  # Redis down: degrade to the per-process limit instead of failing
            log.warning("MCP queue: Redis unavailable (%s); using the in-process limit", e)
        else:
            try:
                yield waited
            finally:
                # Always give the slot back, even if the request was cancelled
                # (shield = this cleanup itself can't be cancelled half-way).
                with anyio.CancelScope(shield=True):
                    try:
                        await r.zrem(KEY, token)
                    except Exception as e:
                        log.warning("MCP queue: couldn't release slot (expires in %ss): %s", LEASE_S, e)
            return

    t0 = time.perf_counter()
    sem = _local()
    try:
        await asyncio.wait_for(sem.acquire(), timeout=settings.MCP_QUEUE_TIMEOUT_S)
    except TimeoutError:
        raise QueueFull() from None
    try:
        yield round((time.perf_counter() - t0) * 1000)
    finally:
        sem.release()


async def _acquire_redis(r, token: str) -> int:
    """Try for a Redis slot every 0.25 s until we get one or the queue timeout passes."""
    t0 = time.perf_counter()
    deadline = t0 + settings.MCP_QUEUE_TIMEOUT_S
    while True:
        got = await r.eval(_TRY_ACQUIRE, 1, KEY, time.time(), LEASE_S, settings.MCP_MAX_CONCURRENT, token)
        if got == 1:
            waited = round((time.perf_counter() - t0) * 1000)
            if waited > 500:
                log.info("MCP queue: waited %d ms for a slot", waited)
            return waited
        if time.perf_counter() >= deadline:
            raise QueueFull()
        await asyncio.sleep(0.25)


async def stats() -> dict:
    """How many MCP slots are in use right now (shown by /api/health)."""
    r = get_redis()
    info = {"limit": settings.MCP_MAX_CONCURRENT, "shared": False, "in_use": None}
    if r is not None:
        try:
            await r.zremrangebyscore(KEY, "-inf", time.time() - LEASE_S)
            info.update(shared=True, in_use=await r.zcard(KEY))
            return info
        except Exception:
            pass
    sem = _local()
    info["in_use"] = settings.MCP_MAX_CONCURRENT - sem._value  # noqa: SLF001 (read-only peek)
    return info
```

### 7b. Use the queue in `backend/app/api/routes/mcp_playground.py`

Add the import under `from app.core.config import settings`:

```python
from app.core.mcp_queue import QueueFull, mcp_slot
```

Then find the start of `mcp_session`:

```python
@asynccontextmanager
async def mcp_session(email: str, trace: Trace):
    """Start the MCP server as `email` and yield an initialised client session."""
    params = StdioServerParameters(
```

and replace **only those 3 lines (not `params = ...`)** with this, so the old body becomes `_start_mcp`:

```python
@asynccontextmanager
async def mcp_session(email: str, trace: Trace):
    """Start the MCP server as `email` and yield an initialised client session.

    First waits for a free slot in the MCP queue (app/core/mcp_queue.py), so only
    MCP_MAX_CONCURRENT server processes run at once however many people click.
    If the queue is still full after MCP_QUEUE_TIMEOUT_S, answers 503 "busy".
    """
    try:
        async with mcp_slot() as waited_ms:
            if waited_ms > 500:
                log.info("MCP request for %s waited %d ms in the queue", email, waited_ms)
            async with _start_mcp(email, trace) as started:
                yield started
    except QueueFull:
        raise HTTPException(503, "The MCP server is busy right now (too many people at once). "
                                 "Please try again in a few seconds.", headers={"Retry-After": "5"}) from None


@asynccontextmanager
async def _start_mcp(email: str, trace: Trace):
    """Spawn `python -m app.mcp_server` as `email` and do the MCP initialize handshake."""
```

The rest of the old function (`params = StdioServerParameters(...)` through `yield session, init`) stays exactly as it is.
Meetings uses `mcp_session` too, so it's queued automatically.

## Step 8: Outbox in the database

**8a.** At the very end of `backend/app/models/__init__.py` add:

```python
# ---------------------------------------------------------------- meetings & email
class OutboxMessage(Base):
    """One calendar event or email the Meetings feature created (the "Sent" history).

    Used to be a file (var/outbox.jsonl). A database table works when several
    workers or servers write at the same time, and survives redeploys.
    `data` holds the whole record exactly as the UI shows it.
    """

    __tablename__ = "outbox_messages"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)  # evt_… or msg_…
    kind: Mapped[str] = mapped_column(String(10))  # event | email
    sent_by: Mapped[str] = mapped_column(String(255), index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    data: Mapped[dict] = mapped_column(JSON)
```

**8b.** New migration file **`backend/migrations/versions/7b1e2c9d4f10_outbox_messages.py`**:

```python
"""outbox_messages: Meetings "Sent" history in the database instead of a file

Revision ID: 7b1e2c9d4f10
Revises: 42c79a2e0700
Create Date: 2026-11-29 12:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "7b1e2c9d4f10"
down_revision: Union[str, Sequence[str], None] = "42c79a2e0700"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create the table and its two indexes (who sent it, and when)."""
    op.create_table(
        "outbox_messages",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("sent_by", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_outbox_messages_sent_by", "outbox_messages", ["sent_by"])
    op.create_index("ix_outbox_messages_created_at", "outbox_messages", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_outbox_messages_created_at", table_name="outbox_messages")
    op.drop_index("ix_outbox_messages_sent_by", table_name="outbox_messages")
    op.drop_table("outbox_messages")
```

**8c.** In `backend/app/integrations/google_workspace.py`:

- imports: remove `import threading`, add `from contextlib import contextmanager` under `import uuid`,
  and make the app imports look like this (two new lines around the existing config import):

```python
from sqlalchemy import select

from app.core.config import BASE_DIR, settings
from app.db.session import SessionLocal
```

- delete `_outbox_lock = threading.Lock()`
- replace the whole `_log` and `outbox` functions with:

```python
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
```

## Step 9: Google token lock (same file, `google_workspace.py`)

In `_credentials()`, replace everything from `creds = Credentials.from_authorized_user_file(...)`
to `return creds` with the code below, and add `_token_lock` under it:

```python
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
```

## Step 10: Wire it up in `backend/app/main.py`

**10a.** Imports. Add `import os` under `import logging`. Then replace

```python
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
```

with

```python
from slowapi.errors import RateLimitExceeded
```

and replace `from app.core.ratelimit import limiter` with

```python
from app.core import mcp_queue
from app.core.ratelimit import GlobalRateLimit, limiter, rate_limit_exceeded
from app.core.redis import ping as redis_ping
```

**10b.** Replace

```python
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(GZipMiddleware, minimum_size=1024)
```

with

```python
app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded)

# App-wide rate limit (API_RATE_LIMIT per user, see app/core/ratelimit.py). Added
# before CORS so CORS wraps it and even 429 replies carry CORS headers.
app.add_middleware(GlobalRateLimit)
app.add_middleware(GZipMiddleware, minimum_size=1024)
```

**10c.** Replace the whole `health()` function with:

```python
def _db_ok() -> bool:
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


@app.get("/api/health", tags=["meta"])
async def health():
    """Is everything up? Also shows the scaling setup: database type, Redis, MCP queue usage.

    Exempt from rate limits so load balancers / uptime checks can call it freely.
    """
    import anyio

    db_ok = await anyio.to_thread.run_sync(_db_ok)  # DB call is blocking: run it off the event loop
    redis_ok = await redis_ping()  # None = not configured
    ok = db_ok and redis_ok is not False
    return {
        "status": "ok" if ok else "degraded",
        "database": db_ok,
        "database_kind": engine.dialect.name,  # sqlite | postgresql
        "redis": redis_ok,
        "mcp_queue": await mcp_queue.stats(),
        "worker_pid": os.getpid(),  # differs between requests when several workers run
        "ai_enabled": settings.ai_enabled,
    }
```

## Step 11: Configure `backend/.env`

Add (keep your Google lines):

```bash
DATABASE_URL=postgresql://nexus:nexus@localhost:5432/nexus
REDIS_URL=redis://localhost:6379/0
AUTO_CREATE_TABLES=false     # Alembic creates tables (Step 12); workers must not race to do it
SEED_DEMO_DATA=false         # seed once by hand (Step 12), not in every worker
API_RATE_LIMIT=300/minute
MCP_MAX_CONCURRENT=4
```

> PostgreSQL starts **empty**: you get fresh demo data, not what's in `hrms.db`. The SQLite file is
> untouched; remove the `DATABASE_URL` line to go back to it. Steps 2–10 also work on SQLite.

## Step 12: Create tables and demo data in PostgreSQL

```bash
cd backend && source .venv/bin/activate
alembic upgrade head          # creates all tables (incl. outbox_messages)
python -m app.cli seed        # demo users, employees, ...
```

## Step 13: Run with 4 workers, reachable from other computers

**Backend** (no `--reload`: it can't be combined with `--workers`):

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4 --proxy-headers
```

**Frontend: option A** (quick, for testing with colleagues): `npm run dev -- --host`

**Frontend: option B** (recommended for many users, one address): build once and let the backend serve it:

```bash
cd frontend && npm run build
rm -rf ../backend/static && cp -r dist ../backend/static
# now everyone opens http://<your-ip>:8000
```

Find your IP with `ipconfig getifaddr en0`. Others on the same Wi-Fi open `http://<that-ip>:5173` (A)
or `http://<that-ip>:8000` (B). If macOS asks "accept incoming connections?", click **Allow**.

## Step 14: Check it

```bash
curl -s localhost:8000/api/health
```

Expected: `"database_kind":"postgresql"`, `"redis":true`, `"mcp_queue":{"limit":4,"shared":true,"in_use":0}`.

## Step 15: Load test

Create **`backend/scripts/loadtest.py`**:

```python
"""Load test: pretend many people use Nexus HRMS at the same time, and measure it.

Run from the backend folder while the backend is running:

    python scripts/loadtest.py                      # 50 users, against http://localhost:8000
    python scripts/loadtest.py --users 100 --url http://192.168.1.20:8000

It runs three rounds and prints, for each: how many requests succeeded, how many
were refused (429 = rate limit, 503 = MCP queue full), and response times
(p50 = typical, p95 = the slow end).

  1. Normal pages  every virtual user loads the dashboard, employees and leave list.
  2. MCP queue     many users open the MCP Playground at once. Each opens an MCP server
                   process, so you should see the queue at work: at most
                   MCP_MAX_CONCURRENT run together, the rest wait their turn.
  3. Rate limit    one user fires requests as fast as possible until it gets 429s.

The demo has 4 accounts, so the virtual users share their 4 logins.
"""
from __future__ import annotations

import argparse
import asyncio
import statistics
import time
from collections import Counter

import httpx

ACCOUNTS = ["admin@nexus.io", "hr@nexus.io", "manager@nexus.io", "employee@nexus.io"]
PASSWORD = "Demo@1234"


async def login(client: httpx.AsyncClient, email: str) -> str:
    """Sign in once and return the access token."""
    r = await client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    r.raise_for_status()
    return r.json()["access_token"]


async def timed_get(client, path, token, results):
    """GET one path, record (status code, seconds)."""
    t = time.perf_counter()
    try:
        r = await client.get(path, headers={"Authorization": f"Bearer {token}"})
        code = r.status_code
    except httpx.HTTPError as e:
        code = type(e).__name__
    results.append((code, time.perf_counter() - t))


def report(name: str, results, wall: float) -> None:
    """Print one round's numbers."""
    codes = Counter(c for c, _ in results)
    times = sorted(s for _, s in results)
    p = lambda q: times[min(len(times) - 1, int(q * len(times)))] * 1000  # noqa: E731
    print(f"\n== {name}: {len(results)} requests in {wall:.1f}s")
    print("   status codes:", dict(codes))
    if times:
        print(f"   p50 {p(0.5):.0f} ms   p95 {p(0.95):.0f} ms   max {times[-1]*1000:.0f} ms"
              f"   mean {statistics.mean(times)*1000:.0f} ms")


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8000")
    ap.add_argument("--users", type=int, default=50)
    ap.add_argument("--mcp-users", type=int, default=12)
    args = ap.parse_args()

    limits = httpx.Limits(max_connections=args.users * 2)
    async with httpx.AsyncClient(base_url=args.url, timeout=120, limits=limits) as client:
        tokens = [await login(client, e) for e in ACCOUNTS]
        health = (await client.get("/api/health")).json()
        print("backend:", {k: health.get(k) for k in ("database_kind", "redis", "mcp_queue")})

        # 1. normal pages
        results, t = [], time.perf_counter()
        pages = ["/api/dashboard/overview", "/api/employees", "/api/leaves"]
        await asyncio.gather(*[timed_get(client, page, tokens[i % len(tokens)], results)
                               for i in range(args.users) for page in pages])
        report(f"1. {args.users} users x {len(pages)} pages", results, time.perf_counter() - t)
        pids = Counter()
        for _ in range(20):  # a fresh connection each time, so the OS can hand it to any worker
            async with httpx.AsyncClient(base_url=args.url, timeout=10) as fresh:
                pids[(await fresh.get("/api/health")).json().get("worker_pid")] += 1
        print(f"   answered by {len(pids)} worker process(es): {dict(pids)}")

        # 2. MCP queue
        results, t = [], time.perf_counter()
        await asyncio.gather(*[timed_get(client, "/api/mcp/tools", tokens[i % len(tokens)], results)
                               for i in range(args.mcp_users)])
        report(f"2. {args.mcp_users} users open the MCP Playground at once", results, time.perf_counter() - t)
        print("   (each MCP request takes ~1 s alone; with a limit of "
              f"{health.get('mcp_queue', {}).get('limit')} the rest queue, so later ones take longer)")

        # 3. rate limit, one user
        results, t = [], time.perf_counter()
        for _ in range(6):
            await asyncio.gather(*[timed_get(client, "/api/departments", tokens[3], results) for _ in range(60)])
        report("3. one user sends 360 requests fast", results, time.perf_counter() - t)
        print("   429 = the rate limit (API_RATE_LIMIT) stopped this user; other users are unaffected")


if __name__ == "__main__":
    asyncio.run(main())
```

```bash
python scripts/loadtest.py --users 50
```

### Results from my test run (copy of this backend, 4 workers, PostgreSQL + Redis)

| Round | Result |
|---|---|
| 50 users × 3 pages (150 requests) | all 200, done in 1.0 s, p95 967 ms |
| 12 users open the MCP Playground at once | all 200; max 4 MCP processes at a time, the rest queued, last finished at 4.1 s |
| one user, 360 fast requests | **300 OK, 60 refused (429)**, while other users kept getting 200 |
| MCP limit 1, wait 2 s, 6 at once | 3 OK, 3 got **503 "busy, try again"** with `Retry-After: 5` |
| Redis stopped | app kept working (health "degraded", limits fall back to per-process) and recovered when Redis restarted |
| Meetings plan + send (mock) | saved in PostgreSQL `outbox_messages`, history shows it |
| AI agent (live streaming) | still streams through the new middleware |

## What is still single-machine

- **Ollama** answers one question at a time on a laptop. With many AI users set
  `OLLAMA_NUM_PARALLEL=4` before `ollama serve`, or use the Anthropic API.
- **Uploads** (`backend/uploads/`) and the **Google token** are files on this machine. For
  several servers behind a load balancer, move uploads to S3 and the token to a secret store.
- **Gmail** personal accounts send about 500 emails/day.
