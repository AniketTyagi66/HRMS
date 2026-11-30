"""MCP Playground: test the MCP server from the web UI.

A browser can't launch a stdio MCP server, so these endpoints act as the MCP
*client* on its behalf. Each request starts `python -m app.mcp_server` as the
signed-in user (NEXUS_MCP_USER = their email), talks real MCP over stdin/stdout,
and returns the result plus a trace of the protocol messages exchanged.

  GET  /mcp/tools   handshake + tools/list
  POST /mcp/call    one tools/call
  POST /mcp/batch   several tools/call in ONE MCP session
  POST /mcp/agent   an LLM picks and calls tools over MCP (streamed as SSE)
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import time
from collections.abc import Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import anyio
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from mcp.client.session import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client
from pydantic import BaseModel, Field

from app.agents.orchestrator import _check_stop, _context_block, _model_turn, _tool_results, friendly_error
from app.agents.turn import AgentError
from app.api.deps import get_current_user
from app.core.config import settings
from app.core.mcp_queue import QueueFull, mcp_slot
from app.core.ratelimit import limiter
from app.models import User

log = logging.getLogger(__name__)
router = APIRouter(prefix="/mcp", tags=["mcp"])

BACKEND_DIR = Path(__file__).resolve().parents[3]
TIMEOUT_S = 60
MAX_BATCH = 10
MAX_AGENT_TURNS = 6
AGENT_TIMEOUT_S = 300


# ---------------------------------------------------------------- shared helpers
class ToolCallIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    arguments: dict[str, Any] = Field(default_factory=dict)


def _dump(model: Any) -> Any:
    if hasattr(model, "model_dump"):
        return model.model_dump(mode="json", by_alias=True, exclude_none=True)
    return model


class Trace:
    """Records the MCP messages of one connection, for display in the UI."""

    def __init__(self, listener: Callable[[dict], None] | None = None) -> None:
        self.t0 = time.perf_counter()
        self.items: list[dict] = []
        self.listener = listener

    def elapsed(self) -> int:
        return round((time.perf_counter() - self.t0) * 1000)

    def add(self, direction: str, method: str, payload: Any) -> None:
        item = {"direction": direction, "method": method, "payload": payload, "ms": self.elapsed()}
        self.items.append(item)
        if self.listener:
            self.listener(item)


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
    params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "app.mcp_server"],
        cwd=str(BACKEND_DIR),
        env={**os.environ, "NEXUS_MCP_USER": email},
    )
    trace.add("send", "initialize", {"clientInfo": {"name": "nexus-mcp-playground"}})
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            init = await session.initialize()
            trace.add("receive", "initialize", {
                "protocolVersion": init.protocol_version,
                "serverInfo": _dump(init.server_info),
                "capabilities": _dump(init.capabilities),
                "instructions": init.instructions,
            })
            yield session, init


async def _call(session: ClientSession, trace: Trace, name: str, arguments: dict) -> dict:
    """One tools/call, recorded in the trace and returned in a UI-friendly shape."""
    trace.add("send", "tools/call", {"name": name, "arguments": arguments})
    t = time.perf_counter()
    result = await session.call_tool(name, arguments)
    call_ms = round((time.perf_counter() - t) * 1000)
    trace.add("receive", "tools/call", _dump(result))
    text = "\n".join(c.text for c in result.content if getattr(c, "type", None) == "text")
    try:
        parsed = json.loads(text)
    except ValueError:
        parsed = None
    return {"name": name, "arguments": arguments, "is_error": bool(result.is_error),
            "text": text, "json": parsed, "call_ms": call_ms}


async def _guarded(coro_fn, timeout: int = TIMEOUT_S):
    try:
        with anyio.fail_after(timeout):
            return await coro_fn()
    except TimeoutError:
        raise HTTPException(504, f"MCP server did not answer within {timeout}s")
    except HTTPException:
        raise
    except Exception as e:  # server failed to start, crashed, etc.
        raise HTTPException(502, f"MCP server error: {type(e).__name__}: {e}")


# ---------------------------------------------------------------- single tool
@router.get("/tools")
async def list_tools(user: User = Depends(get_current_user)):
    trace = Trace()

    async def run():
        async with mcp_session(user.email, trace) as (session, init):
            trace.add("send", "tools/list", {})
            result = await session.list_tools()
            tools = [_dump(t) for t in result.tools]
            trace.add("receive", "tools/list", {"tools": [t["name"] for t in tools], "count": len(tools)})
            return {
                "server": {**_dump(init.server_info), "protocol_version": init.protocol_version},
                "acting_as": {"email": user.email, "role": user.role},
                "tools": tools,
                "trace": trace.items,
                "duration_ms": trace.elapsed(),
            }

    return await _guarded(run)


@router.post("/call")
async def call_tool(body: ToolCallIn, user: User = Depends(get_current_user)):
    trace = Trace()

    async def run():
        async with mcp_session(user.email, trace) as (session, _init):
            r = await _call(session, trace, body.name, body.arguments)
            return {**r, "duration_ms": trace.elapsed(), "trace": trace.items}

    return await _guarded(run)


# ---------------------------------------------------------------- batch
class BatchIn(BaseModel):
    calls: list[ToolCallIn] = Field(..., min_length=1, max_length=MAX_BATCH)
    stop_on_error: bool = False


@router.post("/batch")
async def batch(body: BatchIn, user: User = Depends(get_current_user)):
    """Run several tools one after another over a single MCP connection."""
    trace = Trace()

    async def run():
        results = []
        async with mcp_session(user.email, trace) as (session, _init):
            handshake_ms = trace.elapsed()
            for c in body.calls:
                r = await _call(session, trace, c.name, c.arguments)
                results.append(r)
                if r["is_error"] and body.stop_on_error:
                    break
        return {
            "results": results,
            "skipped": len(body.calls) - len(results),
            "handshake_ms": handshake_ms,
            "duration_ms": trace.elapsed(),
            "trace": trace.items,
        }

    return await _guarded(run, timeout=TIMEOUT_S * 2)


# ---------------------------------------------------------------- AI agent over MCP
AGENT_SYSTEM = (
    "You are an HR assistant connected to the Nexus HRMS through MCP tools. Answer the user's "
    "question by calling tools. When the question needs several pieces of data, call several "
    "tools; you may call more than one tool in the same turn. Use only facts from tool results. "
    "Be concise: short bullet points, or a small markdown table when comparing things. "
    "If a tool returns an error, say plainly what was not allowed or not found."
)
AGENT_WRAP_UP = ("Now write the final answer to my question using only the tool results above. "
                 "Do not call tools and do not output JSON.")


def _clean_args(args: Any, schema: dict) -> dict:
    """Tidy the arguments small local models produce before they reach MCP.

    Models like llama3.2 often send "null"/"" for optional fields or numbers as
    strings ("100"). Drop the empty ones and coerce numeric strings where the
    tool's input schema expects a number; MCP validation still has the final say.
    """
    if not isinstance(args, dict):
        return {}
    props = schema.get("properties", {})
    out = {}
    for k, v in args.items():
        if v is None or (isinstance(v, str) and v.strip().lower() in ("", "null", "none")):
            continue
        spec = props.get(k, {})
        types = {spec.get("type")} | {x.get("type") for x in spec.get("anyOf", [])}
        if isinstance(v, str) and types & {"integer", "number"}:
            try:
                v = int(v) if "integer" in types else float(v)
            except ValueError:
                pass
        out[k] = v
    return out


class AgentIn(BaseModel):
    message: str = Field(..., min_length=2, max_length=2000)


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str, ensure_ascii=False)}\n\n"


@router.post("/agent")
@limiter.limit(settings.AI_RATE_LIMIT)
async def agent(request: Request, body: AgentIn, user: User = Depends(get_current_user)):
    """An LLM answers a question by discovering and calling tools over MCP.

    Read-only tools only: tools the server marks destructive are not offered to the
    model, so the agent can't change HR data on its own.
    """
    email = user.email
    context = _context_block(user)  # touches user.employee: do it while the DB session is open
    provider = await anyio.to_thread.run_sync(lambda: settings.ai_provider)
    model = settings.model_for(provider)

    async def stream():
        queue: asyncio.Queue = asyncio.Queue()
        emit = queue.put_nowait
        stats = {"rounds": 0, "tool_calls": 0}

        async def work():
            if not provider:
                raise AgentError(
                    f"No AI model is available. Start Ollama (`ollama serve`) with the "
                    f"`{settings.OLLAMA_MODEL}` model pulled, or set ANTHROPIC_API_KEY in backend/.env."
                )
            emit({"type": "status", "provider": provider, "model": model})
            trace = Trace(listener=lambda item: emit({"type": "mcp", **item}))

            async with mcp_session(email, trace) as (session, _init):
                trace.add("send", "tools/list", {})
                listed = (await session.list_tools()).tools
                trace.add("receive", "tools/list", {"tools": [t.name for t in listed], "count": len(listed)})
                offered = [t for t in listed if not (t.annotations and t.annotations.destructive_hint)]
                schemas = [{"name": t.name, "description": t.description or "", "input_schema": t.input_schema}
                           for t in offered]
                schema_of = {t.name: t.input_schema for t in offered}
                emit({"type": "tools", "offered": [t.name for t in offered],
                      "hidden": [t.name for t in listed if t not in offered]})

                async def on_text(delta: str):
                    emit({"type": "text", "delta": delta})

                messages: list = [{"role": "user", "content": body.message}]
                cap = settings.OLLAMA_MAX_TOOL_ROUNDS if provider == "ollama" else None
                for turn_no in range(1, MAX_AGENT_TURNS + 1):
                    wrap_up = (cap is not None and stats["rounds"] >= cap) or turn_no == MAX_AGENT_TURNS
                    emit({"type": "turn_start", "turn": turn_no, "wrap_up": wrap_up})
                    turn = await _model_turn(
                        provider, system_text=AGENT_SYSTEM, context=context,
                        tools=[] if wrap_up else schemas,
                        messages=[*messages, {"role": "user", "content": AGENT_WRAP_UP}] if wrap_up else messages,
                        effort=settings.SPECIALIST_EFFORT, max_tokens=8000, on_text=on_text,
                    )
                    if turn.stop_reason == "bad_tool_call":
                        if wrap_up:
                            raise AgentError("The model could not produce an answer. Try rephrasing.")
                        stats["rounds"] = cap if cap is not None else stats["rounds"] + 1
                        continue
                    _check_stop(turn)
                    if wrap_up or not turn.tool_calls:
                        return
                    messages.append(turn.assistant_message)
                    stats["rounds"] += 1
                    stats["tool_calls"] += len(turn.tool_calls)

                    for tc in turn.tool_calls:
                        emit({"type": "tool_call", "id": tc.id, "round": stats["rounds"], "tool": tc.name,
                              "input": _clean_args(tc.input, schema_of.get(tc.name, {}))})

                    async def run_one(tc):
                        args = _clean_args(tc.input, schema_of.get(tc.name, {}))
                        r = await _call(session, trace, tc.name, args)
                        emit({"type": "tool_result", "id": tc.id, "tool": tc.name, "ok": not r["is_error"],
                              "ms": r["call_ms"], "text": r["text"][:6000]})
                        return tc, not r["is_error"], r["text"]

                    # Every tool the model asked for in this turn runs at the same time,
                    # as concurrent requests on the one MCP connection.
                    results = await asyncio.gather(*(run_one(tc) for tc in turn.tool_calls))
                    messages.extend(_tool_results(provider, list(results)))

        t0 = time.perf_counter()
        task = asyncio.create_task(work())
        try:
            while True:
                getter = asyncio.create_task(queue.get())
                done, _ = await asyncio.wait({getter, task}, return_when=asyncio.FIRST_COMPLETED,
                                             timeout=AGENT_TIMEOUT_S)
                if not done:
                    getter.cancel()
                    task.cancel()
                    yield _sse({"type": "error", "message": "The agent took too long and was stopped."})
                    break
                if getter in done:
                    yield _sse(getter.result())
                    continue
                getter.cancel()
                while not queue.empty():
                    yield _sse(queue.get_nowait())
                try:
                    task.result()
                except Exception as exc:
                    log.exception("MCP agent run failed")
                    yield _sse({"type": "error", "message": friendly_error(exc)})
                break
            yield _sse({"type": "done", **stats, "duration_ms": round((time.perf_counter() - t0) * 1000)})
        finally:
            if not task.done():  # client disconnected mid-run
                task.cancel()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )
