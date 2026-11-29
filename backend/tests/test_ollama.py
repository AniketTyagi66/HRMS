"""Ollama provider: text tool-call recovery, round caps and wrap-up (no network)."""
import asyncio

from app.agents import ollama_llm, orchestrator
from app.agents.orchestrator import RunState
from app.agents.turn import ToolCall, Turn
from app.core.config import settings
from app.db.session import SessionLocal
from app.models import User


def test_text_tool_call_recovery():
    names = {"leave_balance"}
    calls = ollama_llm._text_tool_calls('<|python_tag|>{"name": "leave_balance", "parameters": {"employee": "EMP1"}}', names)
    assert calls and calls[0].name == "leave_balance" and calls[0].input == {"employee": "EMP1"}
    assert ollama_llm._text_tool_calls('{"name": "payslip", "parameters": {}}', names) == []
    assert ollama_llm._looks_like_tool_json('{"name": "payslip", "parameters": {}}')
    assert not ollama_llm._looks_like_tool_json("Here is your balance.")
    assert ollama_llm._parse_args('{"a": 1}') == {"a": 1}


def _turn(text="", calls=(), stop=None):
    calls = list(calls)
    return Turn(text=text, tool_calls=calls, stop_reason=stop or ("tool_use" if calls else "end_turn"),
                assistant_message=ollama_llm.assistant_message(text, calls))


def test_supervisor_caps_rounds_and_wraps_up(client, monkeypatch):
    seen = []

    async def fake_chat_turn(*, system, tools, messages, max_tokens, on_text=None):
        is_sup = system.startswith("You are Nexus")
        seen.append(("sup" if is_sup else "spec", bool(tools), messages[-1]))
        if is_sup:
            if tools:  # keeps trying to delegate; must be cut off after one round
                return _turn(calls=[ToolCall("x", "delegate_to_leave", {"task": "balance"})])
            if on_text:
                await on_text("You have 10 casual leaves.")
            return _turn("You have 10 casual leaves.")
        if tools and not any(m.get("role") == "tool" for m in messages):
            return _turn(calls=[ToolCall("t", "leave_balance", {})])
        return _turn("Casual leave: 10 days left.")

    monkeypatch.setattr(ollama_llm, "chat_turn", fake_chat_turn)
    monkeypatch.setattr(settings, "OLLAMA_MAX_DELEGATION_ROUNDS", 1)
    with SessionLocal() as db:
        uid = db.query(User).filter_by(email="employee@nexus.io").one().id
    state = RunState(queue=asyncio.Queue())
    answer = asyncio.run(orchestrator.run_supervisor([], "my balance?", uid, state, "ollama"))

    assert answer == "You have 10 casual leaves."
    sup_calls = [s for s in seen if s[0] == "sup"]
    assert [s[1] for s in sup_calls] == [True, False]  # one delegation round, then tools-free wrap-up
    assert sup_calls[-1][2]["content"] == orchestrator.SUPERVISOR_WRAP_UP
    tools_run = [s for s in state.trace if s["kind"] == "tool"]
    assert tools_run and tools_run[0]["tool"] == "leave_balance" and tools_run[0]["status"] == "done"


def test_bad_tool_json_never_reaches_user(client, monkeypatch):
    async def fake_chat_turn(*, system, tools, messages, max_tokens, on_text=None):
        if tools:
            return _turn(stop="bad_tool_call")
        if on_text:
            await on_text("Hello! How can I help?")
        return _turn("Hello! How can I help?")

    monkeypatch.setattr(ollama_llm, "chat_turn", fake_chat_turn)
    with SessionLocal() as db:
        uid = db.query(User).filter_by(email="employee@nexus.io").one().id
    state = RunState(queue=asyncio.Queue())
    answer = asyncio.run(orchestrator.run_supervisor([], "hi", uid, state, "ollama"))
    assert answer == "Hello! How can I help?"
