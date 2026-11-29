"""Quick Chat: a plain, general-purpose conversation with the LLM.

No supervisor, no specialists, no HR tools and no database access - the model just
answers from its own knowledge (like asking a search engine or ChatGPT). When the
provider is Claude, it may also use Anthropic's server-side web search tool so it can
answer questions about current events; a local Ollama model answers from training data.
"""
from __future__ import annotations

from datetime import date
from typing import Awaitable, Callable

from app.agents import ollama_llm
from app.agents.turn import AgentError
from app.core.config import settings

QUICK_SYSTEM = """You are Nexus Quick Chat, a friendly general-purpose assistant.
Answer any everyday question clearly: facts, explanations, how-tos, writing help, maths,
coding, recommendations. Keep answers concise and well structured (short paragraphs,
bullet points or small tables when they help). Use Markdown.
If you are not sure about a fact, say so instead of guessing. If a question needs live or
very recent information you do not have, say that your knowledge may be out of date.
Today's date is {today}."""

MAX_QUICK_MESSAGES = 20  # recent turns replayed to the model
WEB_SEARCH_TOOL = {"type": "web_search_20260209", "name": "web_search", "max_uses": 3}

OnText = Callable[[str], Awaitable[None]]


def web_search_available(provider: str | None) -> bool:
    return provider == "anthropic"


async def run_quick_chat(messages: list[dict], provider: str, on_text: OnText) -> tuple[str, list[dict]]:
    """Stream one answer. Returns (answer_text, web_sources)."""
    system = QUICK_SYSTEM.format(today=date.today().isoformat())
    messages = messages[-MAX_QUICK_MESSAGES:]
    if provider == "ollama":
        turn = await ollama_llm.chat_turn(system=system, tools=[], messages=messages,
                                          max_tokens=2048, on_text=on_text)
        return turn.text, []
    return await _claude(system, messages, on_text)


async def _claude(system: str, messages: list[dict], on_text: OnText) -> tuple[str, list[dict]]:
    from app.agents.orchestrator import client  # shared AsyncAnthropic client

    convo = list(messages)
    parts: list[str] = []
    sources: dict[str, dict] = {}
    # A server tool loop can pause mid-way (stop_reason "pause_turn"); resume it a few times.
    for _ in range(4):
        async with client().messages.stream(
            model=settings.LLM_MODEL, max_tokens=4096, system=system,
            tools=[WEB_SEARCH_TOOL], messages=convo,
        ) as stream:
            async for event in stream:
                if event.type == "text":
                    await on_text(event.text)
            msg = await stream.get_final_message()
        for block in msg.content:
            if block.type == "text":
                parts.append(block.text)
                for c in getattr(block, "citations", None) or []:
                    url = getattr(c, "url", None)
                    if url and url not in sources:
                        sources[url] = {"url": url, "title": getattr(c, "title", None) or url}
        if msg.stop_reason == "refusal":
            raise AgentError("This request was declined by the model's safety policy.")
        if msg.stop_reason != "pause_turn":
            break
        convo = [*convo, {"role": "assistant", "content": msg.content}]
    return "".join(parts).strip(), list(sources.values())[:8]
