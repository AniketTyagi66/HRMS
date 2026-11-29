# Nexus HRMS — AI-native HR with multi-agent orchestration and RAG

A full HR management system (people, departments, attendance, leave, payroll, recruitment,
performance, announcements) with an AI layer built in:

- **Multi-agent assistant.** An *orchestrator* agent plans each request and delegates to six
  specialist agents (People, Attendance, Leave, Payroll, Recruitment, Policy). Specialists run
  in parallel, each with its own tools over live HR data, and every step streams to the UI as a
  visible agent trace.
- **RAG knowledge base.** HR uploads handbooks and policies (PDF / Markdown / text). Documents
  are chunked by heading, indexed with BM25 (plus optional Voyage embeddings for hybrid
  retrieval), and the Policy Agent answers with numbered citations.
- **Permission-aware AI.** Agent tools run with the signed-in user's role: employees only reach
  their own records, managers their direct reports, HR/admin everything. Write actions
  (apply/approve leave, mark attendance, move candidates) only run when explicitly requested.
- **Quick Chat.** A plain chat with the model at `/quick-chat` for general questions, writing help
  and explanations, without agents or HR data. It uses web search when Claude is the provider.

> New to AI? Read **[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md)**. It is a beginner's walkthrough of the
> multi-agent pipeline, RAG, every backend folder and every function.

## Quick start (local dev)

```bash
# backend (Python 3.12)
cd backend
python3.12 -m venv .venv && source .venv/bin/activate      # or: uv venv --python 3.12 .venv
pip install -r requirements-dev.txt
cp .env.example .env            # optional: add ANTHROPIC_API_KEY to enable the agents
uvicorn app.main:app --reload   # http://localhost:8000/api/docs

# frontend (Node 20)
cd frontend
npm install
npm run dev                     # http://localhost:5173  (proxies /api → :8000)
```

On first start the database is created and seeded with a demo company (30 employees, attendance,
leave, two payroll runs, a hiring pipeline, reviews and two policy documents).

| Demo login | Role | Sees |
|---|---|---|
| `admin@nexus.io` | Admin | Everything |
| `hr@nexus.io` | HR | Everything, manages payroll / recruitment / knowledge base |
| `manager@nexus.io` | Manager | Own + direct reports' records; approves their leave |
| `employee@nexus.io` | Employee | Own records only |

Password for all: `Demo@1234`

### Run fully local with Ollama

```bash
ollama serve
ollama pull llama3.2            # agents (any tool-calling model; set OLLAMA_MODEL)
ollama pull nomic-embed-text    # RAG embeddings → hybrid BM25 + vector retrieval
```

With `LLM_PROVIDER=auto` (default) the backend uses Claude when `ANTHROPIC_API_KEY` is set,
otherwise the local Ollama model whenever it is reachable — no restart needed. Existing
knowledge-base chunks are embedded automatically in the background once the embedding model
is available. Small models (3B) can mis-route or embellish; an 8B tool-calling model such as
`qwen3:8b` or `llama3.1:8b` is noticeably more reliable. Local models get a capped number of
tool rounds (`OLLAMA_MAX_DELEGATION_ROUNDS`, `OLLAMA_MAX_TOOL_ROUNDS`) and are then asked to
write their answer, and malformed tool-call JSON is never shown to the user.

**With no model at all** the app is fully usable and the assistant degrades gracefully: it
answers from the knowledge base (top cited passages) instead of reasoning.

## Production

One container serves the API and the built SPA; PostgreSQL holds the data.

```bash
cp .env.example .env    # set SECRET_KEY and ANTHROPIC_API_KEY
docker compose up --build     # http://localhost:8000
```

The entrypoint runs `alembic upgrade head`, seeds demo data once if `SEED_ON_START=true`, then
starts uvicorn with `WEB_CONCURRENCY` workers. `render.yaml` deploys the same image with a
managed Postgres on Render.

| Variable | Purpose |
|---|---|
| `SECRET_KEY` | JWT signing key — **required** in production (startup fails without it) |
| `DATABASE_URL` | `postgresql://…` (also accepts `postgres://`); SQLite by default in dev |
| `LLM_PROVIDER` | `auto` / `anthropic` / `ollama` / `none` |
| `ANTHROPIC_API_KEY` | Enables the agents on Claude |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | Local agents via Ollama (in Docker use `http://host.docker.internal:11434`) |
| `OLLAMA_EMBED_MODEL` / `EMBEDDINGS_PROVIDER` | Local RAG embeddings (default `nomic-embed-text`) |
| `LLM_MODEL` | Default `claude-opus-5-5` |
| `SUPERVISOR_EFFORT` / `SPECIALIST_EFFORT` | Reasoning effort per agent tier (default `medium` / `low`) |
| `VOYAGE_API_KEY` | Optional dense embeddings → hybrid retrieval |
| `CORS_ORIGINS` | Comma-separated origins if the SPA is hosted separately |
| `AI_RATE_LIMIT` | Per-IP chat limit, default `20/minute` |

Production features: Alembic migrations, pinned dependencies, non-root container with a
health check, gzip, security headers, request IDs + access logs, per-IP rate limits on login
and chat, server-side refusal fallbacks for the model, structured error responses, and
upload size/type validation.

## Architecture

```
frontend/  React 18 · Vite · Tailwind · framer-motion · recharts
  src/components/ai/      useAgentChat (SSE client), agent trace, citations, copilot (⌘K)
  src/pages/              Command Center, Assistant, Agent Network, Knowledge Base + HR modules

backend/   FastAPI · SQLAlchemy 2 · Alembic · Anthropic SDK
  app/services/hr.py      business rules shared by REST routes AND agent tools
  app/agents/tools.py     31 typed tools (Pydantic-validated) grouped per specialist
  app/agents/orchestrator.py  supervisor → parallel specialists → streamed answer
  app/rag/                loader → heading-aware chunker → BM25 / hybrid retriever
  app/api/routes/         REST + /api/ai/chat (Server-Sent Events)
```

A chat turn streams these events to the browser: `session`, `agent_start`, `tool_call`,
`tool_result`, `agent_end`, `text`, `sources`, `error`, `done`. The full trace and citations
are stored with each assistant message, so history replays exactly as it ran.

## Tests

```bash
cd backend && pytest -q
```

Covers auth and role scoping, leave rules (balances, overlaps, weekend-only ranges, approval
flow), payroll maths, recruitment access, RAG upload → search → delete, config parsing, and
the orchestrator (parallel delegation, tool errors, invalid tool input, refusals) against a
scripted fake Claude client.
