import { useState } from 'react';
import { CaretDown, CheckCircle, Lightning, Plus, Stack, Trash, Warning } from '@phosphor-icons/react';
import { errorMessage, mcpAPI } from '../../lib/api';
import { cn } from '../../lib/utils';
import { Badge, Button, Card, CardHeader, Select, Textarea } from '../ui';
import { JsonBlock, isWriteTool, pretty, starterArgs } from './shared';

const PRESETS = [
  {
    label: 'Company snapshot',
    calls: [
      ['headcount_stats', {}],
      ['list_departments', {}],
      ['who_is_on_leave', {}],
      ['list_holidays', {}],
    ],
  },
  {
    label: 'My leave',
    calls: [
      ['leave_balance', {}],
      ['list_leave_types', {}],
      ['list_leave_requests', { limit: 5 }],
    ],
  },
  {
    label: 'Policies',
    calls: [
      ['search_policies', { query: 'sick leave' }],
      ['search_policies', { query: 'work from home' }],
      ['explain_payroll_policy', {}],
    ],
  },
];

let nextId = 1;
const row = (name, args) => ({ id: nextId++, name, raw: pretty(args) });

function ResultRow({ index, r }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-xl ring-1 ring-slate-900/[0.06]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-900/[0.025]"
      >
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-slate-900/[0.05] text-[11px] tabular-nums text-zinc-400">
          {index + 1}
        </span>
        <span className="flex-1 truncate font-mono text-[12.5px] text-zinc-100">{r.name}</span>
        {r.is_error ? (
          <Badge tone="rose" dot>error</Badge>
        ) : (
          <Badge tone="emerald">
            <CheckCircle size={12} weight="bold" /> ok
          </Badge>
        )}
        <span className="w-14 text-right text-xs tabular-nums text-zinc-500">{r.call_ms} ms</span>
        <CaretDown size={13} className={cn('text-zinc-500 transition-transform', open && 'rotate-180')} />
      </button>
      {!open && (
        <p className="truncate px-4 pb-3 pl-[52px] font-mono text-[11.5px] text-zinc-500">{r.text}</p>
      )}
      {open && <JsonBlock value={r.json ?? r.text} className="mx-4 mb-4" />}
    </li>
  );
}

export default function BatchRunner({ tools, onTrace }) {
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  const [rows, setRows] = useState(() => PRESETS[0].calls.map(([n, a]) => row(n, a)));
  const [stopOnError, setStopOnError] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  const update = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function run() {
    const calls = [];
    for (const [i, r] of rows.entries()) {
      try {
        calls.push({ name: r.name, arguments: JSON.parse(r.raw || '{}') });
      } catch (e) {
        setResult({ localError: `Step ${i + 1} (${r.name}): arguments are not valid JSON — ${e.message}` });
        return;
      }
    }
    const writes = calls.filter((c) => isWriteTool(byName[c.name])).map((c) => c.name);
    if (writes.length && !window.confirm(`${writes.join(', ')} will change real HRMS data. Run the batch?`)) return;
    setRunning(true);
    setResult(null);
    try {
      const d = await mcpAPI.batch(calls, stopOnError);
      setResult(d);
      onTrace(d.trace);
    } catch (e) {
      setResult({ localError: errorMessage(e) });
    } finally {
      setRunning(false);
    }
  }

  const ok = result?.results?.filter((r) => !r.is_error).length ?? 0;
  const callTime = result?.results?.reduce((s, r) => s + r.call_ms, 0) ?? 0;

  return (
    <Card>
      <CardHeader
        icon={Stack}
        title="Batch: many tools, one MCP connection"
        subtitle="One handshake, then each tools/call in order over the same session"
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-xs text-zinc-500">Presets:</span>
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => {
              setRows(p.calls.map(([n, a]) => row(n, a)));
              setResult(null);
            }}
            className="rounded-full bg-slate-900/[0.04] px-3 py-1 text-xs text-zinc-300 ring-1 ring-slate-900/[0.06] hover:bg-sky-500/10 hover:text-sky-700"
          >
            {p.label}
          </button>
        ))}
      </div>

      <ol className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.id} className="grid gap-2 rounded-xl bg-slate-900/[0.025] p-3 ring-1 ring-slate-900/[0.05] sm:grid-cols-[28px_220px_minmax(0,1fr)_36px]">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-sky-500/10 text-xs font-medium tabular-nums text-sky-700">
              {i + 1}
            </span>
            <div>
              <Select
                value={r.name}
                onChange={(e) => update(r.id, { name: e.target.value, raw: pretty(starterArgs(byName[e.target.value])) })}
                className="font-mono text-[12.5px]"
              >
                {tools.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}{isWriteTool(t) ? ' ✎' : ''}
                  </option>
                ))}
              </Select>
              {isWriteTool(byName[r.name]) && (
                <p className="mt-1 text-[11px] text-amber-600">changes data</p>
              )}
            </div>
            <Textarea
              value={r.raw}
              onChange={(e) => update(r.id, { raw: e.target.value })}
              spellCheck={false}
              className="min-h-[42px] font-mono text-[12px]"
              rows={Math.min(5, r.raw.split('\n').length)}
            />
            <button
              type="button"
              aria-label={`Remove step ${i + 1}`}
              onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
              disabled={rows.length === 1}
              className="grid h-9 w-9 place-items-center rounded-lg text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-30"
            >
              <Trash size={15} />
            </button>
          </li>
        ))}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          icon={Plus}
          disabled={rows.length >= 10}
          onClick={() => setRows((rs) => [...rs, row(tools[0].name, starterArgs(tools[0]))])}
        >
          Add tool
        </Button>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={stopOnError} onChange={(e) => setStopOnError(e.target.checked)} className="accent-sky-500" />
          Stop at the first error
        </label>
        <span className="text-xs text-zinc-500">{rows.length}/10 steps</span>
        <Button variant="primary" icon={Lightning} loading={running} onClick={run} className="ml-auto">
          Run batch
        </Button>
      </div>

      {result && (
        <div className="mt-6 border-t border-slate-900/[0.06] pt-5">
          {result.localError ? (
            <div className="flex items-start gap-2 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-400/20">
              <Warning size={17} className="mt-0.5 shrink-0" />
              {result.localError}
            </div>
          ) : (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-4">
                {[
                  ['Succeeded', `${ok} / ${result.results.length}`],
                  ['Handshake (once)', `${result.handshake_ms} ms`],
                  ['All tool calls', `${callTime} ms`],
                  ['Total', `${result.duration_ms} ms`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-slate-900/[0.03] px-4 py-2.5 ring-1 ring-slate-900/[0.05]">
                    <div className="text-[11px] uppercase tracking-[0.12em] text-zinc-500">{k}</div>
                    <div className="mt-0.5 text-sm font-medium tabular-nums text-zinc-100">{v}</div>
                  </div>
                ))}
              </div>
              {result.skipped > 0 && (
                <p className="mb-3 text-xs text-amber-600">
                  Stopped at the first error: {result.skipped} step(s) skipped.
                </p>
              )}
              <ol className="space-y-2">
                {result.results.map((r, i) => <ResultRow key={i} index={i} r={r} />)}
              </ol>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
