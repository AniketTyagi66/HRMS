# How Nexus HRMS works: a beginner's guide

This guide explains the AI side of the project from scratch, then walks through the backend
folder by folder and function by function. It assumes you know some Python but are new to AI.

Contents:

1. [AI ideas you need first](#1-ai-ideas-you-need-first)
2. [The big picture](#2-the-big-picture)
3. [Pipeline 1: what happens when you ask the assistant a question](#3-pipeline-1-asking-the-assistant-a-question)
4. [Pipeline 2: RAG, from uploading a PDF to citing it in an answer](#4-pipeline-2-rag)
5. [What each backend folder is for](#5-what-each-backend-folder-is-for)
6. [What each function does](#6-what-each-function-does)
7. [Try it yourself](#7-try-it-yourself)

---

## 1. AI ideas you need first

| Term | Plain-English meaning | Where it lives in this project |
|---|---|---|
| **LLM** (Large Language Model) | A program that reads text and predicts the next words. It can answer questions, summarise and follow instructions. | `llama3.2` running locally in Ollama, or Claude through the Anthropic API |
| **Ollama** | A free app that runs LLMs on your own computer, so no internet or API key is needed. It listens on `http://localhost:11434`. | `app/agents/ollama_llm.py`, `app/core/ollama.py` |
| **Prompt / system prompt** | The text sent to the LLM. The *system prompt* is a hidden instruction block ("You are the Leave Agent…") that sets its role and rules. | `SUPERVISOR_SYSTEM`, `SPECIALIST_SYSTEM` in `orchestrator.py` |
| **Tool (function calling)** | An LLM can't read a database by itself. We give it a menu of tools (name, description, inputs). It replies "call `leave_balance` with `employee=EMP1004`". **Our Python code** runs the function and sends the result back. The LLM never touches the database directly. | `app/agents/tools.py` |
| **Agent** | An LLM in a loop: think, call a tool, read the result, call another tool if needed, then answer. | `run_specialist()` |
| **Multi-agent system** | Several agents with different jobs. Here a *supervisor* (orchestrator) splits your question into parts and hands each part to a *specialist* agent (People, Attendance, Leave, Payroll, Recruitment, Policy). | `run_supervisor()` |
| **RAG** (Retrieval-Augmented Generation) | The LLM doesn't know *your* company's policies. Before answering, we **retrieve** the relevant paragraphs from your documents and give them to the LLM, so it can **generate** an answer grounded in them, with citations. | `app/rag/` |
| **Chunk** | A small piece of a document (about 900 characters). We search chunks, not whole files. | `chunker.py` |
| **Embedding / vector** | A list of numbers (768 of them for `nomic-embed-text`) that captures a text's *meaning*. Texts with similar meaning get similar vectors, even with different words ("my kid is sick" ≈ "sick leave"). | `embeddings.py` |
| **BM25** | A classic keyword search score: how often the query words appear in a chunk, adjusted for how rare the words are. | `retriever.py` |
| **Hybrid search** | Combine BM25 (exact words) with vector search (meaning) to get the best of both. | `retriever.search()` |
| **Streaming** | The answer is sent to the browser word by word as it is generated, instead of all at once at the end. We use **SSE** (Server-Sent Events) for this. | `routes/ai.py` |

---

## 2. The big picture

```
 Browser (React, frontend/)                     Backend (FastAPI, backend/app/)
 ───────────────────────────                    ─────────────────────────────────────────────
  Pages: People, Leave, Payroll…  ── REST ──▶   api/routes/*.py ──▶ services/hr.py ──▶ database
                                                                   (business rules)    (models/)
  AI Assistant / Copilot          ── SSE  ──▶   api/routes/ai.py
                                                    │
                                                    ▼
                                      agents/orchestrator.py  (supervisor + specialists)
                                         │              │
                                         ▼              ▼
                               agents/tools.py     LLM: Ollama (local) or Claude (cloud)
                                 │         │
                     services/hr.py     rag/retriever.py ──▶ document chunks + embeddings
                     (same rules as        (search_policies tool)
                      the normal pages)
```

The most important design choice: **AI tools reuse the same business functions as the normal
pages** (`services/hr.py`). If the Leave page refuses to let an employee approve their own leave,
the AI cannot do it either. The rule lives in one place.

---

## 3. Pipeline 1: asking the assistant a question

Here is a real run from this project. A manager asks:

> **"Who is on leave today and what is the work from home policy?"**

### Step 1: The browser sends the question
`frontend/src/components/ai/useAgentChat.js` → `streamChat()` in `frontend/src/lib/api.js` sends
`POST /api/ai/chat` with `{ message, session_id }` and the user's login token, then keeps the
connection open to receive a stream of events.

### Step 2: The API route prepares the run (`app/api/routes/ai.py` → `chat()`)
1. Checks the login token, giving us the **user** and their **role**.
2. Rate-limits (20 requests a minute) so nobody can flood the AI.
3. Finds or creates a **chat session** and loads the last 10 question/answer pairs as *history*,
   so the AI remembers the conversation.
4. Decides which LLM to use: `settings.ai_provider` returns `"anthropic"` if a Claude key is set,
   otherwise `"ollama"` if Ollama is running with the model, otherwise `None` (offline mode).
5. Starts the agents in the background and forwards every event they produce to the browser as
   an SSE line: `data: {"type": "agent_start", ...}`.

### Step 3: The supervisor plans (`orchestrator.run_supervisor()`)
The supervisor LLM receives:
- the **system prompt** (`SUPERVISOR_SYSTEM`): "You are Nexus, the orchestrator… delegate to specialists… never invent data";
- a **context block** (`_context_block()`): today's date, who the user is, and their role;
- the **conversation**: history plus the new question;
- **tools**: one per specialist, such as `delegate_to_leave(task)` and `delegate_to_knowledge(task)`.

The LLM replies with **two tool calls at once**:
```
delegate_to_leave(task="List all employees on leave today")
delegate_to_knowledge(task="What is the work from home policy?")
```

### Step 4: The specialists run in parallel (`run_specialist()`)
`asyncio.gather` starts both specialists **at the same time**. Each one is its own agent loop:

```
Leave Agent                                   Policy Agent (RAG)
  LLM sees: Leave system prompt + its tools     LLM sees: Policy system prompt + search_policies
  LLM → who_is_on_leave(start=2026-11-09)       LLM → search_policies(query="work from home policy")
  Python runs the tool with the user's          Python runs hybrid search over document chunks
  permissions → 3 people                        → 4 passages, numbered [1]..[4]
  LLM writes a short report                     LLM writes a report quoting the rules with [n]
```

Each tool call goes through `Tool.run()`, which:
1. **validates** the LLM's arguments with Pydantic (the LLM can make mistakes);
2. runs the Python function **with the signed-in user's permissions** (an employee asking about
   someone else's salary gets "permission denied");
3. turns the result into JSON text for the LLM, plus a short summary for the UI ("3 items").

### Step 5: The supervisor writes the final answer
Both reports go back to the supervisor as *tool results*. It now has everything it needs, so it
writes one combined answer. That text is **streamed** token by token through `on_text()`, then
through the SSE stream, to the browser.

### Step 6: The UI shows it and it is saved
- The browser renders the **agent trace** (which agents ran, which tools, success or failure),
  the streaming markdown answer, and the **source chips** for citations.
- The route saves both messages to the database (`ChatMessage`), including the trace and sources,
  so reopening the conversation replays exactly what happened.

### Safety rails for small local models
`llama3.2` is a small model (3B parameters), so it can drift. The orchestrator adds limits for Ollama:
- After `OLLAMA_MAX_DELEGATION_ROUNDS` (1) rounds of delegation, the supervisor is called **without
  tools** and told "write the final answer now" (`SUPERVISOR_WRAP_UP`). Specialists get
  `OLLAMA_MAX_TOOL_ROUNDS` (3).
- If the model prints a broken tool call as JSON text, the code either recovers it
  (`_text_tool_calls`) or hides it (`bad_tool_call`), so raw JSON never reaches you.
- If no model is available at all, `run_offline()` still searches the documents and shows the
  best passages.

### The events the browser receives
`session` → `agent_start` → `tool_call` → `tool_result` → `agent_end` → `text` (many) → `sources` → `done`
(or `error`). That is how the UI animates the agents while they work.

---

## 4. Pipeline 2: RAG

RAG has two halves: **indexing** (done once, when a document is uploaded) and **retrieval**
(done every time someone asks a question).

### 4a. Indexing: upload, then the document becomes searchable
`POST /api/knowledge/documents` → `routes/knowledge.py: upload()` → `rag/ingest.py: ingest_document()`

```
PDF / .md / .txt
   │  loader.extract_text()        read the text out of the file (pypdf for PDFs)
   ▼
"Employee Handbook … ## Sick Leave … Employees get 10 days …"
   │  chunker.chunk_text()         split by headings, then into ~900-char pieces
   ▼                               with 150 chars of overlap so no sentence is cut off
[ Chunk(heading="Sick Leave", text="Employees get 10 days…"), Chunk(...), … ]
   │  embeddings.embed()           Ollama nomic-embed-text turns each chunk into 768 numbers
   ▼
[ [0.021, -0.113, …], … ]
   │  saved to the database        Document row + one DocumentChunk row per chunk (text + vector)
   ▼
ready to search
```

Why split into chunks? An LLM can only read a limited amount of text at once, and a small precise
passage gives a better answer than a whole 30-page handbook.

Why overlap? If a rule starts at the end of one chunk, the next chunk repeats those last ~150
characters, so the rule isn't cut in half.

### 4b. Retrieval: question in, best passages out
`search_policies` tool (or `GET /api/knowledge/search`) → `retriever.search(query)`

```
"can I work remotely?"
   │
   ├─▶ Keyword side (BM25): tokenize → ["work", "remotely"] → score every chunk
   │      drop chunks scoring below 30% of the best match (MIN_RELATIVE_SCORE)
   │
   ├─▶ Meaning side (vectors): embed the question → cosine similarity with every chunk's vector
   │      keep only similarity ≥ 0.56 (MIN_VECTOR_SCORE) and close to the best (VECTOR_WINDOW)
   │
   ▼
Reciprocal Rank Fusion: a chunk ranked high in either list gets a high combined score
   ▼
Top 5 chunks → numbered sources [1]…[5] → given to the Policy Agent → answer with citations
```

- **Cosine similarity** measures how closely two vectors point in the same direction:
  1.0 means the same meaning, around 0.5 means unrelated (for this model).
- **Why both searches?** BM25 is excellent for exact terms ("POSH", "EL", "₹6,000"). Vectors catch
  paraphrases ("my kid is sick" → *Sick Leave*). Together they beat either one alone.
- The index is cached in memory and rebuilt automatically when documents change. If chunks have
  no vectors yet (for example, Ollama was started later), `_backfill_async()` embeds them in the
  background.

---

## 4c. Quick Chat: the plain LLM, no agents

The **Quick Chat** page (sidebar → *Quick Chat*, URL `/quick-chat`) is the simplest possible
use of an LLM. Use it for general questions you might type into Google: facts, explanations,
writing an email, maths, code. It is a useful contrast with the AI Assistant:

| | AI Assistant | Quick Chat |
|---|---|---|
| Who answers | Supervisor + 6 specialist agents | The model directly |
| Tools / HR data | 31 tools, with your permissions | None (it cannot see company data) |
| RAG | Yes, cites policy documents | No |
| History | Saved in the database | Saved in your browser (`localStorage`) |
| Best for | "What is my leave balance?" | "Explain photosynthesis simply" |

```
 You type "How far is it from Sydney?"
   │ QuickChat.jsx sends the last 20 messages → POST /api/ai/quick   (routes/ai.py: quick_chat())
   ▼
 agents/quick_chat.py: run_quick_chat()
   │ system prompt "You are Nexus Quick Chat…" + today's date + your messages, and NO tools
   ▼
 Ollama llama3.2 (or Claude) streams the answer word by word ─▶ shown in the browser
```

Because the whole conversation is sent each time, the model understands follow-ups ("it" = the
city from your previous question). Its knowledge comes **only from training**, so a local
llama3.2 does not know recent news, and the page shows *"Offline knowledge · no live web"*.
If you set `ANTHROPIC_API_KEY`, Quick Chat uses Claude **with Anthropic's web-search tool**, so it can
look things up online and shows the websites it used as link chips under the answer.

---

## 5. What each backend folder is for

```
backend/
├── app/                    all application code (the Python package)
│   ├── main.py             creates the FastAPI app: middleware, error handlers, routes, startup
│   ├── cli.py              command line: `python -m app.cli seed`
│   ├── seed.py             fills an empty database with a demo company
│   ├── core/               app-wide plumbing: settings, passwords/JWT, rate limiting, Ollama discovery
│   ├── db/                 database connection and session handling
│   ├── models/             database tables, defined as Python classes (SQLAlchemy ORM)
│   ├── schemas/            shapes of API input/output with validation (Pydantic)
│   ├── services/           business rules (leave balance, payroll maths…) shared by API and AI
│   ├── api/                the HTTP layer
│   │   ├── deps.py         "who is calling and what may they see" helpers
│   │   └── routes/         one file per feature: auth, employees, leaves, payroll, ai, …
│   ├── agents/             the multi-agent AI: orchestrator, tools, LLM providers
│   └── rag/                document pipeline: load → chunk → embed → search
├── migrations/             Alembic database migrations (versioned schema changes for PostgreSQL)
├── seed_docs/              the demo policy documents (handbook, benefits guide) loaded into RAG
├── tests/                  pytest tests (30): API rules, RAG, orchestrator with a fake LLM, Ollama path
├── uploads/                original copies of uploaded documents
├── hrms.db                 the local SQLite database file (dev only; production uses PostgreSQL)
├── requirements*.txt       pinned Python dependencies
├── alembic.ini             migration tool config
├── docker-entrypoint.sh    container start: migrate → seed (optional) → start server
└── .env / .env.example     your local settings (model names, keys…)
```

How a normal (non-AI) request flows through the layers:
`routes/*.py` (HTTP + permissions) → `services/hr.py` (rules) → `models/` (tables) → database.
`schemas/` checks what comes in and shapes what goes out.

---

## 6. What each function does

> Names starting with `_` are internal helpers used only inside their own file.

### `app/main.py`: the application entry point
| Function | What it does |
|---|---|
| `lifespan()` | Runs once at startup: creates tables, seeds demo data if the DB is empty, logs which LLM is active, builds the search index (and starts embedding chunks that lack vectors). |
| `request_context()` | Middleware on every request: adds a request ID, security headers and an access log line. |
| `domain_error_handler()` | Turns a `DomainError` (a business-rule violation like "insufficient leave balance") into a clean JSON error with the right HTTP status. |
| `validation_handler()` | Formats bad-input errors (422) readably. |
| `unhandled()` | Catches any crash and returns a generic 500, so internals never leak. |
| `health()` | `GET /api/health`: is the DB reachable, and is AI enabled? |
| `spa()` | In production, serves the built React app for any non-API URL. |

### `app/core/`: settings and security
| File · Function | What it does |
|---|---|
| `config.py · Settings` | All configuration, read from environment variables or `.env` (database URL, secret key, model names, Ollama URL, chunk size…). |
| `config.py · normalize_db_url()` | Converts `postgres://…` into the form SQLAlchemy needs. |
| `config.py · split_origins()` | Lets `CORS_ORIGINS` be a comma list or JSON. |
| `config.py · ai_provider` | **Decides which LLM runs the agents**: `anthropic` (key set) → `ollama` (running with the model) → `None` (offline). |
| `config.py · ai_enabled` / `model_for()` | Whether any LLM is available, and the model name for a provider. |
| `config.py · get_settings()` | Builds settings once; refuses to start in production with the default secret key. |
| `ollama.py · models()` | Asks Ollama which models are installed (`/api/tags`), cached for 15 seconds. |
| `ollama.py · has_model()` | Is a given model (e.g. `llama3.2`) pulled and available? |
| `ollama.py · reset_cache()` | Forces a fresh check next time. |
| `security.py · hash_password()` / `verify_password()` | Stores passwords safely with bcrypt and checks them at login. |
| `security.py · create_access_token()` / `decode_token()` | Creates and reads the JWT login token (contains user ID and role, expires after 12h). |
| `ratelimit.py · limiter` | Per-IP rate limiting (login 10/min, chat 20/min). |

### `app/db/session.py`: database connection
| Function | What it does |
|---|---|
| `engine` / `SessionLocal` | The connection pool and the factory for DB sessions. |
| `_sqlite_pragmas()` | For SQLite: enables foreign keys and WAL mode (better concurrency). |
| `Base` | Parent class of all table models. |
| `get_db()` | FastAPI dependency: opens a session per request and always closes it. |

### `app/models/__init__.py`: database tables
| Class | Table / purpose |
|---|---|
| `utcnow()`, `UTCDateTime` | Store all times in UTC so "5h ago" is always correct. |
| `TimestampMixin` | Adds `created_at` / `updated_at` to a table. |
| `User` | Login account: email, password hash, role (admin/hr/manager/employee), linked employee. |
| `Department` | Department name, code, head. |
| `Employee` | Profile: code, name, job, department, manager, salary, status. |
| `Attendance` | One row per employee per day: status, check-in/out times. |
| `LeaveType` / `LeaveRequest` / `Holiday` | Leave kinds and yearly quotas, requests with approval status, company holidays. |
| `PayrollRun` / `Payslip` | A month's payroll and each employee's payslip (earnings, deductions, net pay). |
| `JobOpening` / `Candidate` | Recruitment: open roles and applicants moving through stages. |
| `PerformanceReview` | Ratings and feedback per review period. |
| `Announcement` | Company news posts. |
| `Document` / `DocumentChunk` | **RAG storage**: uploaded files, and their chunks with text + embedding vector. |
| `ChatSession` / `ChatMessage` | AI conversations; assistant messages also store the agent trace and sources. |

### `app/schemas/__init__.py`: request/response shapes
Pydantic classes that **validate input** and **shape output**. `…In` / `…Create` / `…Update` are
what the client may send; `…Out` is what the API returns. Examples: `LoginRequest`,
`EmployeeCreate` (validates email, salary ≥ 0), `LeaveRequestIn` (its `_range()` validator rejects
an end date before the start date), `AttendanceIn._times()` (check-out must be after check-in),
`Page[T]` (paginated list), `ChatRequest` (the assistant question), `SearchHit` (one RAG result).

### `app/services/hr.py`: business rules (shared by REST and AI)
| Function | What it does |
|---|---|
| `DomainError` | Error type for "this action breaks a rule"; carries an HTTP status. |
| `employee_dict()`, `attendance_dict()`, `leave_dict()`, `payslip_dict()` | Convert DB rows into clean dicts; `employee_dict` hides salary unless allowed. |
| `holiday_dates()` / `working_days()` | Holidays in a range; Mon–Fri working days minus holidays (used for leave days and payroll). |
| `next_employee_code()` | Generates the next `EMP10xx` code. |
| `search_employees()` / `find_employee()` | Directory search; find one employee by ID, code, email or name. |
| `upsert_attendance()` | Create or update one attendance record (no future dates). |
| `clock()` | Clock in / clock out for the current user; under 4 hours counts as a half day. |
| `attendance_summary()` | Attendance rates per employee/department over a date range. |
| `leave_balances()` | Quota − used − pending, per leave type, for a year. |
| `apply_leave()` | Validates and creates a leave request (no overlaps, enough balance, at least one working day). |
| `review_leave()` | Manager/HR approves or rejects; no self-approval; marks attendance as on leave. |
| `cancel_leave()` | Employee cancels their own pending/approved leave. |
| `who_is_on_leave()` | Approved leave overlapping a date range. |
| `_money()` / `_annual_tax()` | Rounding to paise; income-tax slab calculation. |
| `compute_payslip()` | One employee's month: basic (50%), HRA, PF (12%, capped), tax, loss-of-pay, net. |
| `run_payroll()` | Generates payslips for everyone for a month (refuses duplicates or future months). |
| `payroll_run_dict()` / `payslips_for()` | Payroll run summary; list payslips by run or employee. |
| `dashboard_overview()` | Everything the Command Center dashboard shows (headcount, attendance chart, pending leave, AI status…), scoped to the user's role. |
| `reviews_for()` | Performance reviews the user is allowed to see. |

### `app/api/deps.py`: who is calling, and what may they see
| Function | What it does |
|---|---|
| `get_current_user()` | Reads the `Authorization: Bearer <token>` header, verifies the JWT and loads the `User`. |
| `require_role(min_role)` | Blocks the route unless the user is at least that role (employee < manager < hr < admin). |
| `is_hr()` / `is_manager()` | Role checks. |
| `visible_employee_ids()` | **Core of permissions**: HR → everyone (`None`), manager → self + direct reports, employee → self. |
| `ensure_can_see()` | Raises 403 if the user may not see that employee's private data. |

### `app/api/routes/`: HTTP endpoints (all under `/api`)
| File | Endpoints |
|---|---|
| `auth.py` | `login()` checks the password and returns a token; `me()` returns the current user; `change_password()`. |
| `departments.py` | List/create/update/delete departments (`_check` validates unique name/code and the head). |
| `employees.py` | List (search, filter, paginate), get, create (also creates a login), update, delete; salary hidden for non-HR. |
| `attendance.py` | `list_attendance`, `mark_attendance` (manager+), `bulk_attendance`, `clock` (self clock in/out), `today`, `summary`. |
| `leaves.py` | `leave_types`, `balance`, `list_leaves`, `apply`, `review` (manager+), `cancel`, plus holiday list/create/delete. |
| `payroll.py` | Payroll runs (HR): list, create, payslips per run, mark paid; `my_payslips` for everyone. |
| `recruitment.py` | Jobs and candidates (HR only): list/create/update, move candidates between stages. |
| `misc.py` | Performance reviews, announcements (`_ann` adds the author name), `overview()` for the dashboard. |
| `knowledge.py` | **RAG endpoints**: list documents, `upload()` (size/type checks → `ingest_document`), delete, `search()`. |
| `ai.py` | **AI endpoints**: `status()` (provider, model, retrieval mode, agents and tools), `sessions()`, `session_messages()`, `delete_session()`, **`chat()`**, the streaming multi-agent run (see section 3), and **`quick_chat()`**, the plain LLM chat (section 4c). `_sse()` formats one event line. |

### `app/agents/turn.py`: shared vocabulary
| Class | What it is |
|---|---|
| `AgentError` | A user-friendly error from the agent layer. |
| `ToolCall` | One tool request from the LLM: `id`, `name`, `input`. |
| `Turn` | One LLM reply, normalised: `text`, `tool_calls`, `stop_reason`, and the message to append to the conversation. This lets Claude and Ollama plug into the **same** loop. |

### `app/agents/orchestrator.py`: the multi-agent brain
| Function / constant | What it does |
|---|---|
| `SPECIALISTS` | The six specialist definitions (key, name, description, focus). |
| `SUPERVISOR_SYSTEM` / `SPECIALIST_SYSTEM` | The system prompts: roles and rules for each agent. |
| `SUPERVISOR_WRAP_UP` / `SPECIALIST_WRAP_UP` | "Write your answer now, no more tools" messages used to rein in small models. |
| `_tool_round_cap()` | How many tool rounds an agent gets before it must answer (only limited for Ollama). |
| `_context_block()` | Today's date + who the user is + what they may see, added to every prompt. |
| `RunState.emit()` | Sends an event to the browser queue **and** records it in the trace that is saved with the message. |
| `client()` / `_params()` / `_stream_turn()` | Claude-specific: the API client, the request parameters, and streaming one reply (retrying if a tool call can't be parsed). |
| `_check_stop()` | Stops the run on refusal, or if a tool call was cut off by the length limit. |
| `_text_of()` | Extracts plain text from a Claude reply. |
| **`_model_turn()`** | **Asks the LLM for one reply**, either through Ollama (`ollama_llm.chat_turn`) or Claude, and returns a `Turn`. |
| `_tool_results()` | Packs tool results into the message format the provider expects. |
| **`run_specialist()`** | **The agent loop for one specialist**: ask LLM → run requested tools with the user's permissions → feed results back → repeat until it writes its report. |
| `_delegate_tools()` | Builds the supervisor's tools: one `delegate_to_<specialist>(task)` per specialist. |
| **`run_supervisor()`** | **The whole turn**: plan → run the delegated specialists in parallel → write and stream the final answer → send sources. |
| `run_offline()` | No LLM available: search the documents directly and show the top passages. |
| `friendly_error()` | Turns technical errors (bad key, Ollama not running, timeout…) into messages a user understands. |

### `app/agents/ollama_llm.py`: talking to the local model
| Function | What it does |
|---|---|
| `client()` | One reusable HTTP connection to Ollama per event loop. |
| `to_ollama_tools()` | Converts our tool definitions into Ollama's `{"type": "function", ...}` format. |
| `_parse_args()` | Tool arguments may arrive as a JSON string; turn them into a dict. |
| `_text_tool_calls()` | Small models sometimes *print* a tool call as text; recover it if it names a real tool. |
| `_looks_like_tool_json()` | Detects broken tool-call JSON so it is never shown to the user. |
| `assistant_message()` / `tool_result_messages()` | Build the conversation messages in Ollama's format. |
| **`chat_turn()`** | **Sends one request to `POST /api/chat`** with the system prompt, conversation and tools (temperature 0.2, 16k context). Streams the reply, forwards text live to the UI, collects tool calls, and returns a `Turn`. |

### `app/agents/quick_chat.py`: the plain LLM chat (section 4c)
| Function / constant | What it does |
|---|---|
| `QUICK_SYSTEM` | The system prompt: a friendly general assistant, concise Markdown, admits when unsure. |
| `web_search_available()` | True only for Claude (Ollama has no web access). |
| **`run_quick_chat()`** | Keeps the last 20 messages, then asks Ollama (`chat_turn` with **no tools**) or Claude, streaming text to the browser. Returns the answer plus any web sources. |
| `_claude()` | The Claude path: streams a reply with the `web_search` server tool, resumes if the search pauses mid-turn, and collects the cited URLs. |

### `app/agents/tools.py`: the 31 tools the agents can use
Framework pieces:
| Name | What it does |
|---|---|
| `ToolContext` | What every tool receives: the DB session, the signed-in user, and the shared list of citation sources. `scope()` = which employees this user may see. |
| `Args` | Base class for tool inputs (Pydantic) and forbids unknown fields. |
| `Tool.schema()` | Produces the JSON description the LLM reads (name, description, input fields). |
| `Tool.run()` | Validates the LLM's input → runs the handler → returns `(ok, text_for_LLM, summary_for_UI)`; never crashes the loop. |
| `summarize()` | Short UI summary of a result ("3 items", "4 passages"). |
| `_d()` / `resolve()` / `brief()` | Parse dates; find an employee **and check permission**; compact employee info. |
| `T()` / `SPECIALIST_TOOLS` | Registers the tools and groups them per specialist. |

The tools, by specialist ("✎" = changes data, only used when you explicitly ask):
| Specialist | Tools |
|---|---|
| People | `search_employees`, `get_employee_profile`, `list_departments`, `headcount_stats`, `performance_reviews` |
| Attendance | `attendance_summary`, `employee_attendance`, `daily_attendance`, `mark_attendance` ✎ |
| Leave | `leave_balance`, `list_leave_requests`, `who_is_on_leave`, `list_holidays`, `list_leave_types`, `apply_leave` ✎, `review_leave_request` ✎ |
| Payroll | `my_payslips`, `employee_payslips`, `payroll_runs`, `payroll_breakdown`, `explain_payroll_policy` |
| Recruitment (HR only, `_require_hr`) | `list_openings`, `candidate_pipeline`, `move_candidate` ✎ |
| Policy (RAG) | `search_policies`: runs hybrid search and numbers each passage as a source `[n]` for citations |

### `app/rag/`: the document pipeline
| File · Function | What it does |
|---|---|
| `loader.py · extract_text()` | Reads text out of PDF / Markdown / TXT; rejects other types (`UnsupportedDocument`). |
| `chunker.py · _is_heading()` | Detects headings (`## Sick Leave` or `3.2 Sick Leave`). |
| `chunker.py · _sections()` | Splits the text into (heading, body) sections. |
| `chunker.py · _split_long()` | Breaks an over-long paragraph at sentence boundaries. |
| `chunker.py · chunk_text()` | Builds ~900-char chunks per section with 150-char overlap; each chunk remembers its heading. |
| `embeddings.py · provider()` / `enabled()` / `model_name()` | Which embedding service is active: Voyage (API key) → Ollama `nomic-embed-text` → none (keyword only). |
| `embeddings.py · _embed_ollama()` | Calls Ollama `POST /api/embed` in batches of 32; adds the `search_document:` / `search_query:` prefixes nomic expects. |
| `embeddings.py · embed()` | Turns texts into vectors; returns `None` on failure, so uploads never break. |
| `embeddings.py · backfill()` | Adds vectors to chunks saved without one. |
| `ingest.py · ingest_document()` | **Indexing pipeline**: extract → chunk → embed → save `Document` + `DocumentChunk`s → keep the original file. |
| `retriever.py · _stem()` / `tokenize()` | Normalises words for keyword search ("leaves" → "leav", drops "the/is/and"). |
| `retriever.py · Hit` | One search result (chunk, document title, heading, text, score). |
| `retriever.py · _Index` / `_ensure_index()` | In-memory search index (BM25 + vectors), rebuilt only when chunks change. |
| `retriever.py · _signature()` / `_stale()` / `invalidate()` | Detect when the index is out of date. |
| `retriever.py · _backfill_async()` | Embeds vector-less chunks in a background thread. |
| `retriever.py · _cosine()` | Similarity between two vectors (1 = same meaning). |
| `retriever.py · search()` | **Retrieval pipeline**: BM25 + vector search → filter weak matches → fuse rankings → top-k hits. |
| `retriever.py · retrieval_mode()` | `"hybrid"` or `"bm25"`, shown on the Agent Network page. |

### `app/seed.py` and `app/cli.py`
| Function | What it does |
|---|---|
| `seed_if_empty()` | Creates the demo company if the DB is empty: 7 departments, 30 employees, 4 demo logins, holidays, leave history, ~45 days of attendance, 2 payroll runs, a hiring pipeline, reviews, announcements, and ingests the two policy documents in `seed_docs/`. |
| `_email()` | Builds `first.last@nexus.io` from a name. |
| `cli.main()` | `python -m app.cli seed`: seeds from the command line (used in Docker). |

---

## 7. Try it yourself

**Watch the agents think.** In the app, open **AI Assistant** and ask
*"What's my leave balance and can sick leave be carried forward?"*, then expand the
**Agent run** panel above the answer to see the agents and tool calls.

**Call the RAG search directly** (no LLM involved, just retrieval):
```bash
TOKEN=$(curl -s -X POST localhost:8000/api/auth/login -H 'content-type: application/json' \
  -d '{"email":"employee@nexus.io","password":"Demo@1234"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')
curl -s "localhost:8000/api/knowledge/search?q=my%20kid%20is%20sick" -H "Authorization: Bearer $TOKEN"
```

**Talk to Ollama directly** to see what the raw LLM does without our system:
```bash
ollama run llama3.2 "What is our company's sick leave policy?"   # it will guess, because it has no RAG
```
Compare that with the assistant's cited answer. That difference is exactly what RAG adds.

**Explore the API** in your browser at http://localhost:8000/api/docs (every endpoint, try it live).

**Change things and observe:**
- `backend/.env` → `OLLAMA_MODEL=qwen3:8b` (after `ollama pull qwen3:8b`) for a smarter agent.
- `CHUNK_SIZE` / `CHUNK_OVERLAP` change how documents are split.
- `MIN_VECTOR_SCORE` in `retriever.py` makes semantic search stricter or looser.
- Run the tests with `cd backend && .venv/bin/pytest -q`.
