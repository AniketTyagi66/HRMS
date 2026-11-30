import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text

from app.api.routes import (
    ai,
    attendance,
    auth,
    departments,
    employees,
    knowledge,
    leaves,
    mcp_playground,
    meetings,
    misc,
    payroll,
    recruitment,
)
from app.core.config import settings
from app.core import mcp_queue
from app.core.ratelimit import GlobalRateLimit, limiter, rate_limit_exceeded
from app.core.redis import ping as redis_ping
from app.db.session import Base, SessionLocal, engine
from app.services.hr import DomainError

logging.basicConfig(
    level=settings.LOG_LEVEL,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
log = logging.getLogger("nexus")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.AUTO_CREATE_TABLES:
        Base.metadata.create_all(bind=engine)
    if settings.SEED_DEMO_DATA:
        from app.seed import seed_if_empty

        with SessionLocal() as db:
            seed_if_empty(db)
    provider = settings.ai_provider
    log.info("Nexus HRMS started (env=%s, ai=%s, model=%s)", settings.ENVIRONMENT, provider or "offline",
             settings.model_for(provider))
    from app.rag import retriever

    with SessionLocal() as db:  # builds the index and backfills missing vectors in the background
        retriever._ensure_index(db)
    yield


app = FastAPI(
    title=f"{settings.APP_NAME} API",
    description="AI-native HRMS with multi-agent orchestration and RAG over HR documents.",
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded)

# App-wide rate limit (API_RATE_LIMIT per user, see app/core/ratelimit.py). Added
# before CORS so CORS wraps it and even 429 replies carry CORS headers.
app.add_middleware(GlobalRateLimit)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    start = time.perf_counter()
    response = await call_next(request)
    ms = (time.perf_counter() - start) * 1000
    response.headers["X-Request-ID"] = rid
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Frame-Options"] = "DENY"
    if request.url.path.startswith("/api"):
        log.info("%s %s %s %.0fms rid=%s", request.method, request.url.path, response.status_code, ms, rid)
    return response


@app.exception_handler(DomainError)
async def domain_error_handler(_: Request, exc: DomainError):
    return JSONResponse(status_code=exc.status, content={"detail": exc.message})


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errors = [{"loc": e.get("loc"), "msg": e.get("msg", "").removeprefix("Value error, ")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("Unhandled error")
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


api_routers = [
    auth.router,
    departments.router,
    employees.router,
    attendance.router,
    leaves.router,
    leaves.holidays_router,
    payroll.router,
    recruitment.router,
    misc.performance,
    misc.announcements,
    misc.dashboard,
    knowledge.router,
    ai.router,
    mcp_playground.router,
    meetings.router,
]
for r in api_routers:
    app.include_router(r, prefix=settings.API_PREFIX)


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


# Serve the built SPA when present (single-container deploys). In dev, Vite serves it.
STATIC_DIR = Path(__file__).resolve().parents[1] / "static"
if STATIC_DIR.exists():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        candidate = STATIC_DIR / full_path
        if full_path and candidate.is_file() and STATIC_DIR in candidate.resolve().parents:
            return FileResponse(candidate)
        return FileResponse(STATIC_DIR / "index.html")
