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
