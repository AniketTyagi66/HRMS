import { useEffect, useMemo, useState } from 'react';
import {
  ArrowClockwise,
  CaretDown,
  CheckCircle,
  Code,
  LockSimple,
  MagnifyingGlass,
  PencilSimple,
  Play,
  Warning,
} from '@phosphor-icons/react';
import { errorMessage, mcpAPI } from '../lib/api';
import { cn } from '../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Reveal,
  Select,
  Skeleton,
  Textarea,
  Tabs,
} from '../components/ui';
import AgentRunner from '../components/mcp/AgentRunner';
import BatchRunner from '../components/mcp/BatchRunner';
import TraceCard from '../components/mcp/TraceCard';
import { JsonBlock, buildArgs, initialValues, pretty, specsFor } from '../components/mcp/shared';

/* ------------------------------------------------------------------ pieces */

function ConnectionCard({ info, loading, error, onReconnect }) {
  if (loading && !info) {
    return (
      <Card>
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}
        </div>
      </Card>
    );
  }
  if (error) return <ErrorState message={errorMessage(error)} onRetry={onReconnect} />;
  const stats = [
    { label: 'Server', value: `${info.server.name} v${info.server.version}` },
    { label: 'Protocol', value: info.server.protocol_version },
    { label: 'Acting as', value: info.acting_as.email, sub: `role: ${info.acting_as.role}` },
    { label: 'Tools', value: info.tools.length, sub: `handshake + list in ${info.duration_ms} ms` },
  ];
  return (
    <Card glow="bg-gradient-to-r from-sky-400/20 via-cyan-300/20 to-teal-300/20">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
        </span>
        <span className="text-sm font-medium text-zinc-100">Connected over stdio</span>
        <span className="text-xs text-zinc-500">· python -m app.mcp_server</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl bg-slate-900/[0.03] px-4 py-3 ring-1 ring-slate-900/[0.05]">
            <div className="text-[11px] uppercase tracking-[0.14em] text-zinc-500">{s.label}</div>
            <div className="mt-1 truncate text-sm font-medium text-zinc-100">{s.value}</div>
            {s.sub && <div className="mt-0.5 truncate text-xs text-zinc-500">{s.sub}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}

function ToolList({ tools, selected, onSelect }) {
  const [q, setQ] = useState('');
  const shown = tools.filter(
    (t) => t.name.includes(q.toLowerCase()) || (t.description || '').toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <Card coreClassName="p-4">
      <div className="relative mb-3">
        <MagnifyingGlass size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tools…" className="pl-9" />
      </div>
      <div className="-mx-1 max-h-[560px] space-y-1 overflow-y-auto px-1">
        {shown.map((t) => {
          const write = t.annotations?.destructiveHint;
          const active = selected === t.name;
          return (
            <button
              key={t.name}
              type="button"
              onClick={() => onSelect(t.name)}
              className={cn(
                'w-full rounded-xl px-3 py-2.5 text-left transition-colors duration-300',
                active ? 'bg-sky-500/10 ring-1 ring-sky-400/30' : 'hover:bg-slate-900/[0.04]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn('truncate font-mono text-[12.5px]', active ? 'text-sky-700' : 'text-zinc-100')}>
                  {t.name}
                </span>
                {write ? (
                  <PencilSimple size={13} className="shrink-0 text-amber-500" aria-label="changes data" />
                ) : (
                  <LockSimple size={13} className="shrink-0 text-zinc-500" aria-label="read only" />
                )}
              </div>
              <div className="mt-0.5 line-clamp-1 text-xs text-zinc-500">{t.description}</div>
            </button>
          );
        })}
        {!shown.length && <p className="px-3 py-6 text-center text-xs text-zinc-500">No tools match “{q}”.</p>}
      </div>
    </Card>
  );
}

function FieldInput({ spec, value, onChange }) {
  if (spec.type === 'boolean') {
    return (
      <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-300">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 accent-sky-500"
        />
        {value ? 'true' : 'false'}
      </label>
    );
  }
  if (spec.type === 'enum') {
    return (
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{spec.required ? 'Choose…' : '— any —'}</option>
        {spec.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    );
  }
  const numeric = spec.type === 'integer' || spec.type === 'number';
  return (
    <Input
      type={numeric ? 'number' : 'text'}
      min={spec.min}
      max={spec.max}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={spec.pattern ? `pattern ${spec.pattern}` : spec.required ? 'required' : 'optional'}
    />
  );
}

function ToolRunner({ tool, onResult }) {
  const specs = useMemo(() => specsFor(tool), [tool]);
  const [values, setValues] = useState(() => initialValues(specs));
  const [rawMode, setRawMode] = useState(false);
  const [raw, setRaw] = useState('{}');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [showSchema, setShowSchema] = useState(false);
  const write = tool.annotations?.destructiveHint;

  useEffect(() => {
    setValues(initialValues(specs));
    setRaw(pretty(buildArgs(specs, initialValues(specs))));
    setResult(null);
    setShowSchema(false);
  }, [specs]);

  async function run() {
    let args;
    if (rawMode) {
      try {
        args = JSON.parse(raw || '{}');
      } catch (e) {
        setResult({ localError: `Arguments are not valid JSON: ${e.message}` });
        return;
      }
    } else {
      args = buildArgs(specs, values);
    }
    if (write && !window.confirm(`${tool.name} changes real HRMS data. Run it?`)) return;
    setRunning(true);
    setResult(null);
    try {
      const r = await mcpAPI.call(tool.name, args);
      setResult({ ...r, args });
      onResult(r.trace);
    } catch (e) {
      setResult({ localError: errorMessage(e) });
    } finally {
      setRunning(false);
    }
  }

  return (
    <Card>
      <CardHeader
        icon={Code}
        title={<span className="font-mono">{tool.name}</span>}
        subtitle={write ? 'Changes data · asks before running' : 'Read only'}
        action={
          write ? <Badge tone="amber" dot>write</Badge> : <Badge tone="emerald" dot>read only</Badge>
        }
      />
      <p className="-mt-2 mb-5 text-sm leading-relaxed text-zinc-400">{tool.description}</p>

      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-500">Arguments</span>
        <button
          type="button"
          onClick={() => {
            if (!rawMode) setRaw(pretty(buildArgs(specs, values)));
            setRawMode((m) => !m);
          }}
          className="text-xs text-sky-700 hover:underline"
        >
          {rawMode ? 'Use form' : 'Edit as JSON'}
        </button>
      </div>

      {rawMode ? (
        <Textarea value={raw} onChange={(e) => setRaw(e.target.value)} className="min-h-[140px] font-mono text-[12.5px]" />
      ) : specs.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {specs.map((s) => (
            <div key={s.name}>
              <div className="mb-1.5 flex items-baseline gap-2">
                <span className="font-mono text-[12.5px] text-zinc-200">{s.name}</span>
                <span className="text-[11px] text-zinc-500">{s.type}{s.required ? ' · required' : ''}</span>
              </div>
              <FieldInput spec={s} value={values[s.name]} onChange={(v) => setValues((x) => ({ ...x, [s.name]: v }))} />
              {s.description && <p className="mt-1 text-[11.5px] text-zinc-500">{s.description}</p>}
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-slate-900/[0.03] px-4 py-3 text-sm text-zinc-500">This tool takes no arguments.</p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" icon={Play} loading={running} onClick={run}>
          Call tool
        </Button>
        <button
          type="button"
          onClick={() => setShowSchema((s) => !s)}
          className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-200"
        >
          <CaretDown size={12} className={cn('transition-transform', showSchema && 'rotate-180')} />
          {showSchema ? 'Hide' : 'Show'} input schema
        </button>
      </div>
      {showSchema && <JsonBlock value={tool.inputSchema} className="mt-3" />}

      {result && (
        <div className="mt-6 border-t border-slate-900/[0.06] pt-5">
          {result.localError ? (
            <div className="flex items-start gap-2 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-400/20">
              <Warning size={17} className="mt-0.5 shrink-0" />
              {result.localError}
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {result.is_error ? (
                  <Badge tone="rose" dot>isError: true</Badge>
                ) : (
                  <Badge tone="emerald" dot>
                    <CheckCircle size={12} weight="bold" /> success
                  </Badge>
                )}
                <span className="text-xs text-zinc-500">
                  tool ran in {result.call_ms} ms · {result.duration_ms} ms incl. starting the server
                </span>
              </div>
              <JsonBlock value={result.json ?? result.text} />
            </>
          )}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */

export default function McpPlayground() {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [trace, setTrace] = useState([]);
  const [mode, setMode] = useState('single');

  async function connect() {
    setLoading(true);
    setError(null);
    try {
      const d = await mcpAPI.tools();
      setInfo(d);
      setTrace(d.trace);
      setSelected((s) => (s && d.tools.some((t) => t.name === s) ? s : d.tools[0]?.name ?? null));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    connect();
  }, []);

  const tool = info?.tools.find((t) => t.name === selected);

  return (
    <>
      <PageHeader
        eyebrow="Model Context Protocol"
        title="MCP Playground"
        description="Test the Nexus MCP server from your browser. The backend starts app.mcp_server as you, speaks real MCP to it, and shows every tool, its result and the protocol messages."
        actions={
          <Button icon={ArrowClockwise} loading={loading} onClick={connect}>
            Reconnect
          </Button>
        }
      />

      <div className="space-y-6">
        <Reveal>
          <ConnectionCard info={info} loading={loading} error={error} onReconnect={connect} />
        </Reveal>

        {info && (
          <Reveal delay={0.05} className="space-y-4">
            <Tabs
              value={mode}
              onChange={setMode}
              tabs={[
                { value: 'single', label: 'Single tool' },
                { value: 'batch', label: 'Batch (multi-tool)' },
                { value: 'agent', label: 'AI agent (multi-tool)' },
              ]}
            />
            {mode === 'single' && (
              <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
                <ToolList tools={info.tools} selected={selected} onSelect={setSelected} />
                {tool ? (
                  <ToolRunner key={tool.name} tool={tool} onResult={setTrace} />
                ) : (
                  <EmptyState icon={Code} title="Pick a tool" message="Choose a tool on the left to call it." />
                )}
              </div>
            )}
            {mode === 'batch' && <BatchRunner tools={info.tools} onTrace={setTrace} />}
            {mode === 'agent' && <AgentRunner onTrace={setTrace} />}
          </Reveal>
        )}

        {info && (
          <Reveal delay={0.1}>
            <TraceCard trace={trace} />
          </Reveal>
        )}
      </div>
    </>
  );
}
