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
