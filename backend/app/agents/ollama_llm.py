"""One streamed model turn against a local Ollama server (native tool calling).

Returns the same provider-neutral `Turn` the orchestrator gets from Claude, so the
supervisor → specialist loop is identical for both backends.
"""
from __future__ import annotations

import asyncio
import json
import re
import uuid
from typing import Any, Awaitable, Callable

import httpx

from app.agents.turn import AgentError, ToolCall, Turn
from app.core.config import settings

_clients: dict[int, httpx.AsyncClient] = {}


def client() -> httpx.AsyncClient:
    """One pooled client per event loop (an AsyncClient can't cross loops)."""
    loop = asyncio.get_running_loop()
    c = _clients.get(id(loop))
    if c is None or c.is_closed:
        c = httpx.AsyncClient(base_url=settings.OLLAMA_BASE_URL.rstrip("/"), timeout=httpx.Timeout(300, connect=5))
        _clients[id(loop)] = c
    return c


def to_ollama_tools(tools: list[dict]) -> list[dict]:
    return [
        {"type": "function",
         "function": {"name": t["name"], "description": t["description"], "parameters": t["input_schema"]}}
        for t in tools
    ]


def _parse_args(raw: Any) -> Any:
    if isinstance(raw, str):
        try:
            return json.loads(raw) if raw.strip() else {}
        except ValueError:
            return raw  # tool.run reports "must be a JSON object"
    return raw if raw is not None else {}


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")


def _text_tool_calls(text: str, names: set[str]) -> list[ToolCall]:
    """Small local models sometimes print a tool call as JSON text instead of using the
    tool-calling channel. Recover it when it names one of the offered tools."""
    body = _FENCE.sub("", text.replace("<|python_tag|>", "").strip()).strip()
    if not body or body[0] not in "[{":
        return []
    try:
        data = json.loads(body)
    except ValueError:
        return []
    items = data if isinstance(data, list) else [data]
    calls = []
    for it in items:
        if not isinstance(it, dict):
            return []
        fn = it.get("function") if isinstance(it.get("function"), dict) else it
        name = fn.get("name")
        args = fn.get("parameters", fn.get("arguments", {}))
        if name not in names:
            return []
        calls.append(ToolCall(id=f"call_{uuid.uuid4().hex[:12]}", name=name, input=_parse_args(args)))
    return calls


def _looks_like_tool_json(text: str) -> bool:
    body = _FENCE.sub("", text.replace("<|python_tag|>", "").strip()).strip()
    if not body or body[0] not in "[{":
        return False
    try:
        data = json.loads(body)
    except ValueError:
        return '"name"' in body[:200]
    items = data if isinstance(data, list) else [data]
    return any(isinstance(it, dict) and ("name" in it or "function" in it) for it in items)


def assistant_message(text: str, calls: list[ToolCall]) -> dict:
    msg: dict = {"role": "assistant", "content": text}
    if calls:
        msg["tool_calls"] = [{"function": {"name": c.name, "arguments": c.input}} for c in calls]
    return msg


def tool_result_messages(results: list[tuple[ToolCall, bool, str]]) -> list[dict]:
    return [{"role": "tool", "tool_name": c.name, "content": content if ok else f"ERROR: {content}"}
            for c, ok, content in results]


async def chat_turn(
    *,
    system: str,
    tools: list[dict],
    messages: list[dict],
    max_tokens: int,
    on_text: Callable[[str], Awaitable[None]] | None = None,
) -> Turn:
    names = {t["name"] for t in tools}
    payload = {
        "model": settings.OLLAMA_MODEL,
        "messages": [{"role": "system", "content": system}, *messages],
        "stream": True,
        "keep_alive": settings.OLLAMA_KEEP_ALIVE,
        "options": {
            "temperature": settings.OLLAMA_TEMPERATURE,
            "num_ctx": settings.OLLAMA_NUM_CTX,
            "num_predict": min(max_tokens, 4096),
        },
    }

    if tools:
        payload["tools"] = to_ollama_tools(tools)

    parts: list[str] = []
    calls: list[ToolCall] = []
    done_reason = None
    # Stream text live unless it looks like a JSON tool call printed as text; hold that
    # back until the turn ends so it never flashes in the UI.
    mode: str | None = None  # None = undecided, "live", "hold"

    async with client().stream("POST", "/api/chat", json=payload) as r:
        if r.status_code != 200:
            body = (await r.aread()).decode(errors="replace")
            try:
                body = json.loads(body).get("error", body)
            except ValueError:
                pass
            raise AgentError(f"The local model returned an error: {body[:300]}")
        async for line in r.aiter_lines():
            if not line.strip():
                continue
            chunk = json.loads(line)
            if chunk.get("error"):
                raise AgentError(f"The local model returned an error: {chunk['error'][:300]}")
            m = chunk.get("message") or {}
            for tc in m.get("tool_calls") or []:
                fn = tc.get("function") or {}
                calls.append(ToolCall(id=tc.get("id") or f"call_{uuid.uuid4().hex[:12]}",
                                      name=fn.get("name", ""), input=_parse_args(fn.get("arguments"))))
            delta = m.get("content") or ""
            if delta:
                parts.append(delta)
                if on_text:
                    if mode is None:
                        so_far = "".join(parts).lstrip()
                        if so_far:
                            mode = "hold" if so_far[0] in "[{<`" else "live"
                            if mode == "live":
                                await on_text("".join(parts))
                    elif mode == "live":
                        await on_text(delta)
            if chunk.get("done"):
                done_reason = chunk.get("done_reason")

    text = "".join(parts)
    bad_call = False
    if not calls:
        calls = _text_tool_calls(text, names)
        if calls:
            text = ""
        elif _looks_like_tool_json(text):
            bad_call, text = True, ""  # a malformed/unknown tool call: never show raw JSON
    if on_text and mode == "hold" and text:
        await on_text(text)

    if bad_call:
        stop = "bad_tool_call"
    else:
        stop = "max_tokens" if done_reason == "length" else ("tool_use" if calls else "end_turn")
    return Turn(text=text.strip(), tool_calls=calls, stop_reason=stop,
                assistant_message=assistant_message(text, calls))
