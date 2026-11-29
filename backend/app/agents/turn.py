"""Provider-neutral result of one model turn."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


class AgentError(Exception):
    pass


@dataclass
class ToolCall:
    id: str
    name: str
    input: Any


@dataclass
class Turn:
    text: str
    tool_calls: list[ToolCall]
    stop_reason: str | None
    assistant_message: dict  # provider-native message to append to the conversation
