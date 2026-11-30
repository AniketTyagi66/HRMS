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
