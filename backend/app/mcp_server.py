"""MCP server for Nexus HRMS.

  Exposes the same tools the in-app agents use (app/agents/tools.py) to any MCP
  client: Claude Desktop, Claude Code, Cursor and others. Every call runs with the
  permissions of one HRMS user, chosen by the NEXUS_MCP_USER environment variable,
  so the existing access rules apply unchanged: an employee sees only their own
  records, HR sees everything.

  Run from the backend folder:
      NEXUS_MCP_USER=hr@nexus.io python -m app.mcp_server

  Optional:
      NEXUS_MCP_READ_ONLY=true   hide tools that change data (apply_leave, mark_attendance, ...)
  """
from __future__ import annotations

import logging
import os
import sys

import anyio
import mcp_types as types
from mcp.server import Server
from mcp.server.stdio import stdio_server
from sqlalchemy import func, select

from app.agents.tools import SPECIALIST_TOOLS, Tool, ToolContext
from app.db.session import SessionLocal
from app.models import User
# add this import next to the existing "from app.agents.tools import ..." line
from app.agents.meeting_tools import MEETING_TOOLS

# stdout carries the MCP protocol, so all logging must go to stderr.
logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(levelname)s mcp: %(message)s")
log = logging.getLogger("nexus.mcp")

READ_ONLY = os.getenv("NEXUS_MCP_READ_ONLY", "false").lower() in ("1", "true", "yes")


def _collect_tools() -> dict[str, Tool]:
    tools: dict[str, Tool] = {}
    for group in [*SPECIALIST_TOOLS.values(), MEETING_TOOLS]:
        for tool in group:
            if READ_ONLY and tool.write:
                continue
            tools.setdefault(tool.name, tool)
    return tools


TOOLS = _collect_tools()


def _resolve_user_id() -> int:
    email = os.getenv("NEXUS_MCP_USER", "").strip().lower()
    if not email:
        sys.exit("NEXUS_MCP_USER is not set: give the email of the HRMS user this server acts as")
    with SessionLocal() as db:
        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if user is None or not user.is_active:
            sys.exit(f"No active HRMS user with email {email!r}")
        log.info("acting as %s (role: %s), %d tools", user.email, user.role, len(TOOLS))
        return user.id


USER_ID = _resolve_user_id()


def _to_mcp_tool(tool: Tool) -> types.Tool:
    return types.Tool(
        name=tool.name,
        description=tool.description,
        input_schema=tool.schema()["input_schema"],
        annotations=types.ToolAnnotations(
            read_only_hint=not tool.write,
            destructive_hint=tool.write,
            open_world_hint=False,
        ),
    )


def _run_tool(tool: Tool, arguments: dict) -> tuple[bool, str]:
    """Run one tool in its own DB session (called in a worker thread)."""
    with SessionLocal() as db:
        user = db.get(User, USER_ID)
        if user is None or not user.is_active:
            return False, "Error: the MCP user account is no longer active"
        ok, content, _summary = tool.run(ToolContext(db=db, user=user), arguments)
        return ok, content


async def list_tools(ctx, params) -> types.ListToolsResult:
    return types.ListToolsResult(tools=[_to_mcp_tool(t) for t in TOOLS.values()])


async def call_tool(ctx, params: types.CallToolRequestParams) -> types.CallToolResult:
    tool = TOOLS.get(params.name)
    if tool is None:
        return types.CallToolResult(
            content=[types.TextContent(text=f"Unknown tool: {params.name}")], is_error=True
        )
    # Tools use the synchronous SQLAlchemy session, so keep them off the event loop.
    ok, content = await anyio.to_thread.run_sync(_run_tool, tool, params.arguments or {})
    log.info("%s -> %s", params.name, "ok" if ok else "error")
    return types.CallToolResult(content=[types.TextContent(text=content)], is_error=not ok)


server = Server(
    "nexus-hrms",
    version="1.0.0",
    instructions=(
        "HR tools for the Nexus HRMS: employees, departments, attendance, leave, payroll, "
        "recruitment and the policy knowledge base. Results are limited to what the "
        "signed-in HRMS user may see."
    ),
    on_list_tools=list_tools,
    on_call_tool=call_tool,
)


async def main() -> None:
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


if __name__ == "__main__":
    anyio.run(main)