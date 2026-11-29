import asyncio
import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.quick_chat import run_quick_chat, web_search_available
from app.agents.orchestrator import SPECIALISTS, RunState, friendly_error, run_offline, run_supervisor
from app.agents.tools import SPECIALIST_TOOLS
from app.api.deps import get_current_user
from app.core.config import settings
from app.core.ratelimit import limiter
from app.db.session import SessionLocal, get_db
from app.models import ChatMessage, ChatSession, User, utcnow
from app.rag import embeddings
from app.rag.retriever import retrieval_mode
from app.schemas import ChatMessageOut, ChatRequest, ChatSessionOut, QuickChatRequest

router = APIRouter(prefix="/ai", tags=["ai"])
log = logging.getLogger(__name__)

HISTORY_TURNS = 10  # user+assistant pairs replayed to the supervisor


@router.get("/status")
def status(_=Depends(get_current_user)):  # sync: runs in the threadpool (probes Ollama)
    agents = [{"key": "supervisor", "name": "Orchestrator", "description": "Plans and delegates to specialists",
               "tools": [{"name": f"delegate_to_{k}", "description": s.description, "write": False}
                         for k, s in SPECIALISTS.items()]}]
    for k, s in SPECIALISTS.items():
        agents.append({
            "key": k, "name": s.name, "description": s.description,
            "tools": [{"name": t.name, "description": t.description, "write": t.write} for t in SPECIALIST_TOOLS[k]],
        })
    provider = settings.ai_provider
    return {
        "enabled": provider is not None,
        "provider": provider,
        "model": settings.model_for(provider) or settings.LLM_MODEL,
        "retrieval": retrieval_mode(),
        "embedding_model": embeddings.model_name(),
        "agents": agents,
        "web_search": web_search_available(provider),
    }


def _own_session(db: Session, user: User, session_id: int) -> ChatSession:
    s = db.get(ChatSession, session_id)
    if not s or s.user_id != user.id:
        raise HTTPException(404, "Conversation not found")
    return s


@router.get("/sessions", response_model=list[ChatSessionOut])
def sessions(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return db.scalars(
        select(ChatSession).where(ChatSession.user_id == user.id).order_by(ChatSession.updated_at.desc()).limit(50)
    ).all()


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageOut])
def session_messages(session_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return _own_session(db, user, session_id).messages


@router.delete("/sessions/{session_id}", status_code=204)
def delete_session(session_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.delete(_own_session(db, user, session_id))
    db.commit()


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str, ensure_ascii=False)}\n\n"


@router.post("/chat")
@limiter.limit(settings.AI_RATE_LIMIT)
async def chat(request: Request, body: ChatRequest, user: User = Depends(get_current_user)):
    user_id = user.id

    # Resolve/create the conversation and load history before streaming starts.
    db = SessionLocal()
    try:
        if body.session_id:
            session = db.get(ChatSession, body.session_id)
            if not session or session.user_id != user_id:
                raise HTTPException(404, "Conversation not found")
        else:
            title = body.message.strip().replace("\n", " ")
            session = ChatSession(user_id=user_id, title=title[:60] + ("…" if len(title) > 60 else ""))
            db.add(session)
            db.commit()
            db.refresh(session)
        prior = [m for m in session.messages if m.content][-HISTORY_TURNS * 2 :]
        history = [{"role": m.role, "content": m.content} for m in prior]
        if history and history[0]["role"] != "user":
            history = history[1:]
        session_id = session.id
    finally:
        db.close()

    provider = await asyncio.to_thread(lambda: settings.ai_provider)

    async def stream():
        state = RunState(queue=asyncio.Queue())
        yield _sse({"type": "session", "session_id": session_id})

        async def work():
            if provider:
                return await run_supervisor(history, body.message, user_id, state, provider)
            return await run_offline(body.message, state)

        task = asyncio.create_task(work())
        answer, error = "", None
        try:
            while True:
                getter = asyncio.create_task(state.queue.get())
                done, _ = await asyncio.wait({getter, task}, return_when=asyncio.FIRST_COMPLETED)
                if getter in done:
                    yield _sse(getter.result())
                    continue
                getter.cancel()
                while not state.queue.empty():
                    yield _sse(state.queue.get_nowait())
                break
            try:
                answer = task.result()
            except Exception as exc:  # surfaced to the UI; full detail goes to the log
                log.exception("Agent run failed")
                error = friendly_error(exc)
                yield _sse({"type": "error", "message": error})
        finally:
            if not task.done():  # client disconnected mid-run
                task.cancel()

        db2 = SessionLocal()
        try:
            db2.add(ChatMessage(session_id=session_id, role="user", content=body.message))
            reply = ChatMessage(
                session_id=session_id, role="assistant",
                content=answer or (f"_{error}_" if error else "_No answer was produced._"),
                meta={"trace": state.trace, "sources": state.sources},
            )
            db2.add(reply)
            s = db2.get(ChatSession, session_id)
            if s:
                s.updated_at = utcnow()
            db2.commit()
            yield _sse({"type": "done", "message_id": reply.id})
        finally:
            db2.close()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


@router.post("/quick")
@limiter.limit(settings.AI_RATE_LIMIT)
async def quick_chat(request: Request, body: QuickChatRequest, _: User = Depends(get_current_user)):
    """General-knowledge chat straight to the LLM (no HR agents, tools or data access)."""
    provider = await asyncio.to_thread(lambda: settings.ai_provider)
    messages = [m.model_dump() for m in body.messages]

    async def stream():
        if not provider:
            yield _sse({"type": "error", "message": "No AI model is connected. Start Ollama "
                        "(`ollama serve`) or set ANTHROPIC_API_KEY on the backend."})
            yield _sse({"type": "done"})
            return
        queue: asyncio.Queue = asyncio.Queue()

        async def on_text(delta: str):
            await queue.put({"type": "text", "delta": delta})

        task = asyncio.create_task(run_quick_chat(messages, provider, on_text))
        try:
            while True:
                getter = asyncio.create_task(queue.get())
                done, _ = await asyncio.wait({getter, task}, return_when=asyncio.FIRST_COMPLETED)
                if getter in done:
                    yield _sse(getter.result())
                    continue
                getter.cancel()
                while not queue.empty():
                    yield _sse(queue.get_nowait())
                break
            try:
                _, sources = task.result()
                if sources:
                    yield _sse({"type": "web_sources", "sources": sources})
            except Exception as exc:
                log.exception("Quick chat failed")
                yield _sse({"type": "error", "message": friendly_error(exc)})
            yield _sse({"type": "done"})
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )
