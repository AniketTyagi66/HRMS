"""Orchestrator tests with a scripted fake Claude client (no network)."""
import asyncio
from types import SimpleNamespace as NS

import pytest

from app.agents import orchestrator
from app.agents.orchestrator import RunState
from app.agents.tools import SPECIALIST_TOOLS, ToolContext
from app.db.session import SessionLocal
from app.models import User


def text(t):
    return NS(type="text", text=t)


def tool(id_, name, inp):
    return NS(type="tool_use", id=id_, name=name, input=inp)


class FakeStream:
    def __init__(self, msg):
        self.msg = msg

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    def __aiter__(self):
        async def gen():
            for b in self.msg.content:
                if b.type == "text":
                    yield NS(type="text", text=b.text)
        return gen()

    async def get_final_message(self):
        return self.msg


class FakeClient:
    """Routes each request to a script keyed by the agent (detected from its system prompt)."""

    def __init__(self, scripts):
        self.scripts = scripts
        self.calls = []
        self.beta = NS(messages=NS(stream=self.stream))

    def stream(self, **params):
        sys_text = params["system"][0]["text"]
        key = "supervisor" if sys_text.startswith("You are Nexus") else next(
            k for k, s in orchestrator.SPECIALISTS.items() if s.name in sys_text)
        self.calls.append((key, params))
        content, stop = self.scripts[key].pop(0)
        return FakeStream(NS(content=content, stop_reason=stop))


def run(scripts, user_email="employee@nexus.io", message="hi"):
    fake = FakeClient(scripts)
    orchestrator._client = fake
    with SessionLocal() as db:
        uid = db.query(User).filter_by(email=user_email).one().id
    state = RunState(queue=asyncio.Queue())
    try:
        answer = asyncio.run(orchestrator.run_supervisor([], message, uid, state))
    finally:
        orchestrator._client = None
    events = []
    while not state.queue.empty():
        events.append(state.queue.get_nowait())
    return answer, events, state, fake


def test_parallel_delegation_and_tools(client):
    scripts = {
        "supervisor": [
            ([tool("d1", "delegate_to_leave", {"task": "Leave balance for current user"}),
              tool("d2", "delegate_to_knowledge", {"task": "Sick leave carry-forward rule"})], "tool_use"),
            ([text("You have 11 casual days left. Up to 5 sick days carry forward [1].")], "end_turn"),
        ],
        "leave": [
            ([tool("t1", "leave_balance", {})], "tool_use"),
            ([text("CL available 11")], "end_turn"),
        ],
        "knowledge": [
            ([tool("t2", "search_policies", {"query": "sick leave carry forward"})], "tool_use"),
            ([text("Up to 5 days carry forward [1]")], "end_turn"),
        ],
    }
    answer, events, state, fake = run(scripts)
    assert "11 casual days" in answer
    agents_started = [e["agent"] for e in events if e["type"] == "agent_start"]
    assert agents_started[0] == "supervisor" and {"leave", "knowledge"} <= set(agents_started)
    results = {e["tool"]: e for e in events if e["type"] == "tool_result"}
    assert results["leave_balance"]["ok"] and results["search_policies"]["ok"]
    assert any(s["heading"] == "Sick Leave" for s in state.sources)
    assert events[-1]["type"] == "sources"
    # The specialist's report was fed back to the supervisor as a tool_result.
    last_sup = [p for k, p in fake.calls if k == "supervisor"][-1]
    fed = next(m["content"] for m in reversed(last_sup["messages"])
               if isinstance(m, dict) and m["role"] == "user" and isinstance(m["content"], list))
    assert {r["tool_use_id"] for r in fed} == {"d1", "d2"}
    assert all(t.get("eager_input_streaming") for t in last_sup["tools"])
    assert last_sup["fallbacks"] == "default"


def test_tool_permission_error_is_reported_not_raised(client):
    scripts = {
        "supervisor": [([tool("d1", "delegate_to_payroll", {"task": "Company payroll runs"})], "tool_use"),
                       ([text("You don't have access to company payroll.")], "end_turn")],
        "payroll": [([tool("t1", "payroll_runs", {})], "tool_use"), ([text("Permission denied")], "end_turn")],
    }
    _, events, *_ = run(scripts)
    r = next(e for e in events if e["type"] == "tool_result")
    assert r["ok"] is False and "HR" in r["summary"]


def test_invalid_tool_args_return_error_result(client):
    with SessionLocal() as db:
        user = db.query(User).filter_by(email="hr@nexus.io").one()
        t = next(t for t in SPECIALIST_TOOLS["leave"] if t.name == "review_leave_request")
        ok, content, _ = t.run(ToolContext(db=db, user=user), {"leave_id": "x", "decision": "maybe"})
    assert not ok and "Invalid arguments" in content


def test_refusal_surfaces_as_agent_error(client):
    scripts = {"supervisor": [([], "refusal")]}
    with pytest.raises(orchestrator.AgentError):
        run(scripts)
