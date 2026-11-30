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
