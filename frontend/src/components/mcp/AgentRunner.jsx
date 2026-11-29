import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CaretDown,
  CheckCircle,
  CircleNotch,
  PaperPlaneRight,
  Robot,
  Stop,
  Warning,
  XCircle,
} from '@phosphor-icons/react';
import { streamMcpAgent } from '../../lib/api';
import { cn } from '../../lib/utils';
import { Badge, Button, Card, CardHeader, Textarea } from '../ui';
import { JsonBlock, resultValue } from './shared';

const EXAMPLES = [
  'How many employees do we have, which departments exist, and who is on leave this week?',
  'What is the sick leave policy, and how many sick days do I have left?',
  'Compare attendance rates by department for the last 30 days.',
  'Show the October 2026 payroll breakdown and explain how loss of pay is calculated.',
];

const empty = () => ({ status: null, tools: null, turns: [], mcpCount: 0, error: null, done: null });

/** Fold one streamed event into the run state. */
function reduce(state, e) {
  const s = { ...state, turns: state.turns.map((t) => ({ ...t, calls: [...t.calls] })) };
  const cur = s.turns[s.turns.length - 1];
  switch (e.type) {
    case 'status':
      s.status = e;
      break;
    case 'tools':
      s.tools = e;
      break;
    case 'mcp':
      s.mcpCount += 1;
      break;
    case 'turn_start':
      s.turns.push({ turn: e.turn, wrapUp: e.wrap_up, text: '', calls: [] });
      break;
    case 'text':
      if (cur) cur.text += e.delta;
      break;
    case 'tool_call':
      cur?.calls.push({ id: e.id, tool: e.tool, input: e.input, status: 'running' });
      break;
    case 'tool_result':
      for (const t of s.turns) {
        const c = t.calls.find((x) => x.id === e.id);
        if (c) Object.assign(c, { status: e.ok ? 'ok' : 'error', ms: e.ms, text: e.text });
      }
      break;
    case 'error':
      s.error = e.message;
      break;
    case 'done':
      s.done = e;
      break;
    default:
  }
  return s;
}

function ToolCard({ c }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl bg-white/60 ring-1 ring-slate-900/[0.07]">
      <button
        type="button"
        onClick={() => c.text != null && setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left"
      >
        {c.status === 'running' && <CircleNotch size={15} className="shrink-0 animate-spin text-sky-600" />}
        {c.status === 'ok' && <CheckCircle size={15} weight="fill" className="shrink-0 text-emerald-500" />}
        {c.status === 'error' && <XCircle size={15} weight="fill" className="shrink-0 text-rose-500" />}
        <span className="flex-1 truncate font-mono text-[12.5px] text-zinc-100">{c.tool}</span>
        {c.ms != null && <span className="text-[11px] tabular-nums text-zinc-500">{c.ms} ms</span>}
        {c.text != null && (
          <CaretDown size={12} className={cn('text-zinc-500 transition-transform', open && 'rotate-180')} />
        )}
      </button>
      <div className="truncate px-3.5 pb-2.5 font-mono text-[11px] text-zinc-500">
        {JSON.stringify(c.input)}
      </div>
      {c.status === 'error' && !open && (
        <p className="px-3.5 pb-2.5 text-[11.5px] text-rose-400">{c.text}</p>
      )}
      {open && <JsonBlock value={resultValue(c.text)} className="mx-3 mb-3 max-h-[300px]" />}
    </div>
  );
}

export default function AgentRunner({ onTrace }) {
  const [message, setMessage] = useState(EXAMPLES[0]);
  const [run, setRun] = useState(null);
  const [running, setRunning] = useState(false);
  const abortRef = useRef(null);

  async function start() {
    if (message.trim().length < 2 || running) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const trace = [];
    let state = empty();
    setRun(state);
    setRunning(true);
    try {
      await streamMcpAgent({
        message: message.trim(),
        signal: ctrl.signal,
        onEvent: (e) => {
          if (e.type === 'mcp') {
            trace.push(e);
            onTrace([...trace]);
          }
          state = reduce(state, e);
          setRun(state);
        },
      });
    } catch (e) {
      if (e.name !== 'AbortError') setRun((s) => ({ ...(s || empty()), error: e.message }));
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  const turns = run?.turns || [];
  const last = turns[turns.length - 1];
  const answer = last && !last.calls.length ? last.text : '';
  const toolTurns = turns.filter((t) => t.calls.length);

  return (
    <Card>
      <CardHeader
        icon={Robot}
        title="AI agent over MCP"
        subtitle="The model reads the MCP tool list, picks tools by itself, and may call several at once"
      />

      <Textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) start();
        }}
        className="min-h-[80px]"
        placeholder="Ask something that needs several pieces of HR data…"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => setMessage(ex)}
            className="max-w-full truncate rounded-full bg-slate-900/[0.04] px-3 py-1 text-xs text-zinc-400 ring-1 ring-slate-900/[0.06] hover:bg-sky-500/10 hover:text-sky-700"
          >
            {ex}
          </button>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <p className="text-xs text-zinc-500">Read-only tools only: the agent can't change HR data.</p>
        {running ? (
          <Button variant="danger" icon={Stop} onClick={() => abortRef.current?.abort()} className="ml-auto">
            Stop
          </Button>
        ) : (
          <Button variant="primary" icon={PaperPlaneRight} onClick={start} className="ml-auto">
            Ask agent
          </Button>
        )}
      </div>

      {run && (
        <div className="mt-6 space-y-5 border-t border-slate-900/[0.06] pt-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            {run.status ? (
              <Badge tone="cyan" dot>
                {run.status.provider} · {run.status.model}
              </Badge>
            ) : (
              running && <span className="flex items-center gap-1.5"><CircleNotch size={13} className="animate-spin" /> starting MCP server…</span>
            )}
            {run.tools && (
              <span>
                {run.tools.offered.length} tools offered to the model
                {run.tools.hidden.length > 0 && ` · ${run.tools.hidden.length} write tools hidden`}
              </span>
            )}
            {run.mcpCount > 0 && <span>· {run.mcpCount} MCP messages</span>}
          </div>

          {toolTurns.map((t, i) => (
            <div key={t.turn}>
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-md bg-sky-500/10 text-[11px] font-medium text-sky-700">
                  {i + 1}
                </span>
                <span className="text-sm text-zinc-200">
                  Round {i + 1}: model chose {t.calls.length} tool{t.calls.length > 1 ? 's' : ''}
                </span>
                {t.calls.length > 1 && <Badge tone="emerald">ran in parallel</Badge>}
              </div>
              {t.text.trim() && <p className="mb-2 text-xs italic text-zinc-500">“{t.text.trim()}”</p>}
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {t.calls.map((c) => <ToolCard key={c.id} c={c} />)}
              </div>
            </div>
          ))}

          {running && last && !last.calls.length && !answer && (
            <p className="flex items-center gap-2 text-sm text-zinc-500">
              <CircleNotch size={14} className="animate-spin" /> The model is thinking…
            </p>
          )}

          {answer && (
            <div className="rounded-2xl bg-gradient-to-br from-sky-500/[0.06] to-teal-400/[0.05] p-5 ring-1 ring-sky-400/20">
              <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-sky-700">Answer</div>
              <div className="prose-ai">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
              </div>
            </div>
          )}

          {run.error && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-400/20">
              <Warning size={17} className="mt-0.5 shrink-0" />
              {run.error}
            </div>
          )}

          {run.done && !run.error && (
            <p className="text-xs text-zinc-500">
              Done in {(run.done.duration_ms / 1000).toFixed(1)} s · {run.done.rounds} tool round
              {run.done.rounds === 1 ? '' : 's'} · {run.done.tool_calls} tool call{run.done.tool_calls === 1 ? '' : 's'} over MCP
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
