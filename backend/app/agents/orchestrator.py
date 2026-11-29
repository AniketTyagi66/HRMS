"""Supervisor → specialist multi-agent orchestration (Claude API or a local Ollama model).

Flow for one user turn:
  1. The supervisor (orchestrator) sees the conversation and one `delegate_to_<agent>`
     tool per specialist. It may delegate to several specialists in one turn; those
     run concurrently.
  2. Each specialist runs its own tool-use loop over HR tools (tools.py) with the
     signed-in user's permissions, then reports findings back as the tool result.
  3. The supervisor writes the final answer, which is streamed token-by-token.

Every step is pushed to an asyncio.Queue as a UI event (agent_start, tool_call,
tool_result, agent_end, text, sources, error) and mirrored into a `trace` list that
is persisted with the assistant message.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import anthropic
import httpx

from app.agents import ollama_llm
from app.agents.turn import AgentError, ToolCall, Turn
from app.agents.tools import SPECIALIST_TOOLS, Tool, ToolContext
from app.core.config import settings
from app.db.session import SessionLocal
from app.models import User

log = logging.getLogger(__name__)

# Models that accept server-side refusal fallbacks (`fallbacks: "default"`).
FALLBACK_MODELS = {"claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-sonnet-5-5"}
FALLBACK_BETA = "server-side-fallback-2026-07-01"

MAX_SUPERVISOR_TURNS = 6
MAX_SPECIALIST_TURNS = 8

SUPERVISOR_WRAP_UP = ("Now write the final answer to my request using only the specialist reports above. "
                      "Do not call tools and do not output JSON.")
SPECIALIST_WRAP_UP = ("Now write your report using only the tool results above. "
                      "Do not call tools and do not output JSON.")


def _tool_round_cap(provider: str, specialist: bool) -> int | None:
    """Tool rounds allowed before a tools-free wrap-up turn (local models only)."""
    if provider != "ollama":
        return None
    return settings.OLLAMA_MAX_TOOL_ROUNDS if specialist else settings.OLLAMA_MAX_DELEGATION_ROUNDS


@dataclass
class Specialist:
    key: str
    name: str
    description: str
    focus: str


SPECIALISTS: dict[str, Specialist] = {
    s.key: s
    for s in [
        Specialist("people", "People Agent", "Employee directory, org structure, departments, headcount and performance reviews.",
                   "You own employee profiles, reporting lines, departments, headcount and performance reviews."),
        Specialist("attendance", "Attendance Agent", "Daily presence, check-ins, attendance rates and corrections.",
                   "You own attendance: daily presence, check-in/out times, attendance rates and corrections."),
        Specialist("leave", "Leave Agent", "Leave balances, requests, approvals, who's out, and holidays.",
                   "You own leave: balances, requests, approvals, who is out, and company holidays."),
        Specialist("payroll", "Payroll Agent", "Payslips, salary structure, deductions and payroll runs.",
                   "You own payroll: payslips, salary structure, deductions, loss of pay and payroll runs."),
        Specialist("recruitment", "Recruitment Agent", "Job openings, candidates and the hiring pipeline (HR only).",
                   "You own recruitment: job openings, candidates and pipeline stages."),
        Specialist("knowledge", "Policy Agent (RAG)", "Answers questions from the company's HR documents with citations.",
                   "You answer policy questions strictly from the HR knowledge base via search_policies. "
                   "Run 1–3 focused searches. Quote the relevant rules and cite them as [n] using the "
                   "source numbers returned. If the documents don't cover the question, say so plainly — never invent policy."),
    ]
}

SUPERVISOR_SYSTEM = """You are Nexus, the orchestrator of a multi-agent HR assistant inside an HRMS.

You never access data directly. You delegate to specialist agents through your tools, then synthesise their findings into one clear answer for the user.

Specialists:
{roster}

How to work:
- Break the request into sub-tasks and delegate each to the right specialist with a precise, self-contained task (include names, dates, and IDs the specialist needs — it cannot see the conversation).
- When sub-tasks are independent, delegate to several specialists in the same turn; they run in parallel.
- Any question about rules, entitlements, benefits, conduct or "what is our policy on…" goes to the knowledge specialist, even when you also need live data.
- Only ask a specialist to perform a write action (apply for leave, approve/reject leave, mark attendance, move a candidate) when the user explicitly asked for that action in this conversation. Never perform one speculatively.
- If a specialist reports a permission error, tell the user what they can't access; don't retry around it.
- Do not write any text to the user before or between delegations — delegate first, then write the final answer once.
- Greetings, thanks and small talk need no delegation: reply briefly and offer help.

Final answer:
- Lead with the direct answer. Use short paragraphs, bullet lists or a compact Markdown table when it helps.
- Use exact numbers and names from the specialists; never invent data.
- Keep policy citations exactly as the knowledge specialist gave them, e.g. [1], [2].
- Dates in a friendly form (e.g. 12 Nov 2026). Currency in INR (₹)."""

SPECIALIST_SYSTEM = """You are the {name} in a multi-agent HR assistant. {focus}

You receive a task from the orchestrator. Use your tools to gather exactly what the task needs, then reply with a concise, factual report: key numbers, names, dates, and anything notable. The orchestrator writes the final user-facing answer, so no greetings or filler.

Rules:
- Tools run with the signed-in user's permissions. If a tool returns a permission error, report it plainly and stop.
- Only call write tools (marked as changing data) when the task explicitly instructs you to perform that action.
- If a lookup is ambiguous (e.g. several employees match a name), report the candidates instead of guessing.
- Never fabricate data that the tools did not return."""


def _context_block(user: User) -> str:
    who = user.employee.full_name if user.employee else user.email
    role_note = {
        "admin": "full access",
        "hr": "full HR access",
        "manager": "can see their own and their direct reports' private records",
        "employee": "can see only their own private records",
    }[user.role]
    return (
        f"Today is {date.today().isoformat()} ({date.today().strftime('%A')}).\n"
        f"Signed-in user: {who} <{user.email}>, role: {user.role} ({role_note})"
        + (f", employee code {user.employee.employee_code}." if user.employee else ".")
    )


# ---------------------------------------------------------------- event plumbing
@dataclass
class RunState:
    queue: asyncio.Queue
    trace: list[dict] = field(default_factory=list)
    sources: list[dict] = field(default_factory=list)

    async def emit(self, event: dict):
        t = event["type"]
        if t == "agent_start":
            self.trace.append({"kind": "agent", "agent": event["agent"], "task": event.get("task"), "status": "running"})
        elif t == "agent_end":
            for s in reversed(self.trace):
                if s["kind"] == "agent" and s["agent"] == event["agent"] and s["status"] == "running":
                    s["status"] = "done"
                    break
        elif t == "tool_call":
            self.trace.append({"kind": "tool", "agent": event["agent"], "tool": event["tool"],
                               "input": event.get("input"), "status": "running"})
        elif t == "tool_result":
            for s in reversed(self.trace):
                if s["kind"] == "tool" and s["tool"] == event["tool"] and s["status"] == "running":
                    s.update(status="done" if event["ok"] else "error", summary=event.get("summary"), ok=event["ok"])
                    break
        await self.queue.put(event)


# ---------------------------------------------------------------- Claude calls
_client: anthropic.AsyncAnthropic | None = None


def client() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        _client = anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY, max_retries=2, timeout=180)
    return _client


def _params(*, system: list[dict], tools: list[dict], messages: list, effort: str, max_tokens: int) -> dict:
    p: dict[str, Any] = {
        "model": settings.LLM_MODEL,
        "max_tokens": max_tokens,
        "system": system,
        "tools": tools,
        "messages": messages,
        "output_config": {"effort": effort},
    }
    if settings.LLM_MODEL in FALLBACK_MODELS:
        p["betas"] = [FALLBACK_BETA]
        p["fallbacks"] = "default"
    return p


async def _stream_turn(params: dict, on_text=None):
    """One streamed model turn. Retries a turn whose tool JSON could not be parsed at all."""
    for attempt in range(3):
        try:
            async with client().beta.messages.stream(**params) as stream:
                async for event in stream:
                    if on_text and event.type == "text":
                        await on_text(event.text)
                return await stream.get_final_message()
        except ValueError:
            # The SDK could not parse a streamed tool input; there is no tool_use id to
            # answer, so re-issue the turn (bounded). API errors are not ValueError.
            if attempt == 2:
                raise AgentError("The model produced an unreadable tool call. Please try again.")
    raise AgentError("unreachable")


def _check_stop(turn: Turn) -> None:
    if turn.stop_reason == "refusal":
        raise AgentError("This request was declined by the model's safety policy.")
    if turn.stop_reason == "max_tokens" and turn.tool_calls:
        raise AgentError("A tool call was cut off (output limit reached). Try a narrower question.")


def _text_of(msg) -> str:
    return "".join(b.text for b in msg.content if b.type == "text").strip()


async def _model_turn(provider: str, *, system_text: str, context: str, tools: list[dict], messages: list,
                      effort: str, max_tokens: int, on_text=None) -> Turn:
    """One model turn on the configured backend, normalised to a Turn."""
    if provider == "ollama":
        return await ollama_llm.chat_turn(system=f"{system_text}\n\n{context}", tools=tools,
                                          messages=messages, max_tokens=max_tokens, on_text=on_text)
    system = [
        {"type": "text", "text": system_text, "cache_control": {"type": "ephemeral"}},
        {"type": "text", "text": context},
    ]
    msg = await _stream_turn(_params(system=system, tools=tools, messages=messages,
                                     effort=effort, max_tokens=max_tokens), on_text=on_text)
    calls = [ToolCall(b.id, b.name, b.input) for b in msg.content if b.type == "tool_use"]
    return Turn(text=_text_of(msg), tool_calls=calls, stop_reason=msg.stop_reason,
                assistant_message={"role": "assistant", "content": msg.content})


def _tool_results(provider: str, results: list[tuple[ToolCall, bool, str]]) -> list[dict]:
    """Messages that hand tool results back to the model, in the provider's format."""
    if provider == "ollama":
        return ollama_llm.tool_result_messages(results)
    return [{"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": c.id, "content": content, **({} if ok else {"is_error": True})}
        for c, ok, content in results
    ]}]


# ---------------------------------------------------------------- specialists
async def run_specialist(key: str, task: str, user_id: int, state: RunState, provider: str = "anthropic") -> str:
    spec = SPECIALISTS[key]
    tools: list[Tool] = SPECIALIST_TOOLS[key]
    by_name = {t.name: t for t in tools}
    tool_schemas = []
    for t in tools:
        s = t.schema()
        if t.write:
            s["description"] = "[CHANGES DATA] " + s["description"]
        tool_schemas.append(s)

    await state.emit({"type": "agent_start", "agent": key, "task": task})
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        ctx = ToolContext(db=db, user=user, sources=state.sources)
        system_text = SPECIALIST_SYSTEM.format(name=spec.name, focus=spec.focus)
        context = _context_block(user)
        messages: list = [{"role": "user", "content": task}]
        cap, rounds = _tool_round_cap(provider, specialist=True), 0

        for _ in range(MAX_SPECIALIST_TURNS):
            wrap_up = cap is not None and rounds >= cap
            turn = await _model_turn(
                provider, system_text=system_text, context=context, tools=[] if wrap_up else tool_schemas,
                messages=[*messages, {"role": "user", "content": SPECIALIST_WRAP_UP}] if wrap_up else messages,
                effort=settings.SPECIALIST_EFFORT, max_tokens=16000)
            if turn.stop_reason == "bad_tool_call":
                if wrap_up:
                    return "(the specialist could not produce a report)"
                rounds = cap if cap is not None else rounds
                continue
            _check_stop(turn)
            if wrap_up or not turn.tool_calls:
                return turn.text or "(no findings)"
            messages.append(turn.assistant_message)
            rounds += 1

            results = []
            for tc in turn.tool_calls:  # sequential: one DB session per specialist
                await state.emit({"type": "tool_call", "agent": key, "tool": tc.name, "input": tc.input})
                tool = by_name.get(tc.name)
                if tool is None:
                    ok, content, summary = False, f"Error: unknown tool {tc.name}", "unknown tool"
                else:
                    ok, content, summary = await asyncio.to_thread(tool.run, ctx, tc.input)
                await state.emit({"type": "tool_result", "agent": key, "tool": tc.name, "ok": ok, "summary": summary})
                results.append((tc, ok, content))
            messages.extend(_tool_results(provider, results))
        return "Stopped after reaching the step limit; partial findings above may be incomplete."
    finally:
        db.close()
        await state.emit({"type": "agent_end", "agent": key})


# ---------------------------------------------------------------- supervisor
def _delegate_tools() -> list[dict]:
    return [
        {
            "name": f"delegate_to_{s.key}",
            "description": f"Delegate a sub-task to the {s.name}: {s.description}",
            "input_schema": {
                "type": "object",
                "properties": {
                    "task": {"type": "string", "description": "Precise, self-contained instruction for the specialist."}
                },
                "required": ["task"],
                "additionalProperties": False,
            },
            "eager_input_streaming": True,
        }
        for s in SPECIALISTS.values()
    ]


async def run_supervisor(history: list[dict], user_message: str, user_id: int, state: RunState,
                         provider: str = "anthropic") -> str:
    """Runs the full multi-agent turn; returns the final answer text (also streamed)."""
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        context = _context_block(user)
    finally:
        db.close()

    roster = "\n".join(f"- {s.key}: {s.description}" for s in SPECIALISTS.values())
    system_text = SUPERVISOR_SYSTEM.format(roster=roster)
    messages: list = [*history, {"role": "user", "content": user_message}]
    tools = _delegate_tools()
    answer_parts: list[str] = []

    async def on_text(delta: str):
        answer_parts.append(delta)
        await state.emit({"type": "text", "delta": delta})

    await state.emit({"type": "agent_start", "agent": "supervisor", "task": "Planning and routing your request"})
    cap, rounds = _tool_round_cap(provider, specialist=False), 0
    try:
        for _ in range(MAX_SUPERVISOR_TURNS):
            wrap_up = cap is not None and rounds >= cap
            turn = await _model_turn(
                provider, system_text=system_text, context=context, tools=[] if wrap_up else tools,
                messages=[*messages, {"role": "user", "content": SUPERVISOR_WRAP_UP}] if wrap_up else messages,
                effort=settings.SUPERVISOR_EFFORT, max_tokens=32000, on_text=on_text)
            if turn.stop_reason == "bad_tool_call":
                if wrap_up:
                    await on_text("I couldn't put together an answer for that. Please try rephrasing the question.")
                    break
                rounds = cap if cap is not None else rounds
                continue
            _check_stop(turn)
            delegations = [] if wrap_up else turn.tool_calls
            messages.append(turn.assistant_message)
            if not delegations:
                break
            rounds += 1
            if answer_parts and not answer_parts[-1].endswith("\n"):
                await on_text("\n\n")

            async def run_one(tc: ToolCall):
                key = tc.name.removeprefix("delegate_to_")
                task = (tc.input or {}).get("task") if isinstance(tc.input, dict) else None
                if key not in SPECIALISTS or not isinstance(task, str) or not task.strip():
                    return tc, False, "Invalid delegation: expected a known specialist and a non-empty 'task'."
                try:
                    return tc, True, await run_specialist(key, task, user_id, state, provider)
                except AgentError as e:
                    return tc, False, str(e)

            results = await asyncio.gather(*(run_one(tc) for tc in delegations))
            messages.extend(_tool_results(provider, list(results)))
        else:
            await on_text("\n\n_I reached my step limit before finishing. Try breaking the request into smaller questions._")
    finally:
        await state.emit({"type": "agent_end", "agent": "supervisor"})

    if state.sources:
        await state.emit({"type": "sources", "sources": state.sources})
    return "".join(answer_parts).strip()


# ---------------------------------------------------------------- offline fallback
async def run_offline(user_message: str, state: RunState) -> str:
    """No API key: answer from the knowledge base alone so the assistant still helps."""
    from app.agents.tools import PolicySearchArgs, search_policies

    await state.emit({"type": "agent_start", "agent": "knowledge", "task": "Searching HR documents (AI offline)"})
    await state.emit({"type": "tool_call", "agent": "knowledge", "tool": "search_policies", "input": {"query": user_message}})
    db = SessionLocal()
    try:
        ctx = ToolContext(db=db, user=None, sources=state.sources)  # type: ignore[arg-type]
        result = await asyncio.to_thread(search_policies, ctx, PolicySearchArgs(query=user_message[:500], k=4))
    finally:
        db.close()
    await state.emit({"type": "tool_result", "agent": "knowledge", "tool": "search_policies", "ok": True,
                      "summary": result["summary"]})
    await state.emit({"type": "agent_end", "agent": "knowledge"})

    if result["results"]:
        parts = ["**AI reasoning is offline** (no model configured), so here are the most relevant "
                 "passages from your HR documents:\n"]
        for r in result["results"]:
            title = r["document"] + (f" — {r['section']}" if r["section"] else "")
            excerpt = r["text"][:600] + ("…" if len(r["text"]) > 600 else "")
            parts.append(f"**[{r['source']}] {title}**\n\n> {excerpt}\n")
        text = "\n".join(parts)
    else:
        text = ("**AI reasoning is offline** (no model configured) and no HR document matched "
                "your question. Ask an administrator to configure the AI service, or upload relevant policies.")
    for i in range(0, len(text), 60):
        await state.emit({"type": "text", "delta": text[i : i + 60]})
        await asyncio.sleep(0.01)
    await state.emit({"type": "sources", "sources": state.sources})
    return text


def friendly_error(exc: Exception) -> str:
    if isinstance(exc, AgentError):
        return str(exc)
    if isinstance(exc, httpx.ConnectError):
        return f"Couldn't reach the local Ollama server at {settings.OLLAMA_BASE_URL}. Is `ollama serve` running?"
    if isinstance(exc, httpx.TimeoutException):
        return "The local model took too long to respond. Try a shorter question or a smaller model."
    if isinstance(exc, anthropic.AuthenticationError):
        return "The AI service rejected the configured API key."
    if isinstance(exc, anthropic.RateLimitError):
        return "The AI service is rate-limited right now. Please try again in a minute."
    if isinstance(exc, anthropic.BadRequestError):
        return f"The AI request was rejected: {getattr(exc, 'message', exc)}"
    if isinstance(exc, anthropic.APIStatusError):
        return "The AI service had a temporary problem. Please try again."
    if isinstance(exc, anthropic.APIConnectionError):
        return "Couldn't reach the AI service. Check the server's network connection."
    return "Something went wrong while the agents were working."
