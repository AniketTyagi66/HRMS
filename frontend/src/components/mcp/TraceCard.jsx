import { useState } from 'react';
import { ArrowLeft, ArrowRight, CaretDown, PlugsConnected } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';
import { Card, CardHeader } from '../ui';
import { JsonBlock } from './shared';

/** The MCP messages of the last request (initialize, tools/list, tools/call…), each expandable. */
export default function TraceCard({ trace, subtitle }) {
  const [open, setOpen] = useState(null);
  if (!trace?.length) return null;
  return (
    <Card>
      <CardHeader
        icon={PlugsConnected}
        title="Protocol trace"
        subtitle={subtitle || 'The MCP messages exchanged in the last request (JSON-RPC over stdin/stdout)'}
      />
      <ol className="space-y-2">
        {trace.map((m, i) => {
          const send = m.direction === 'send';
          return (
            <li key={i} className="rounded-xl ring-1 ring-slate-900/[0.06]">
              <button
                type="button"
                onClick={() => setOpen(open === i ? null : i)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-900/[0.025]"
              >
                <span
                  className={cn(
                    'grid h-7 w-7 shrink-0 place-items-center rounded-lg',
                    send ? 'bg-sky-500/10 text-sky-700' : 'bg-teal-500/10 text-teal-700',
                  )}
                >
                  {send ? <ArrowRight size={14} weight="bold" /> : <ArrowLeft size={14} weight="bold" />}
                </span>
                <span className="w-36 shrink-0 text-xs text-zinc-500">
                  {send ? 'UI client → server' : 'server → UI client'}
                </span>
                <span className="flex-1 truncate font-mono text-[12.5px] text-zinc-100">
                  {m.method}
                  {!send && m.method !== 'initialize' ? ' (result)' : ''}
                  {send && m.method === 'tools/call' && m.payload?.name ? `  ·  ${m.payload.name}` : ''}
                </span>
                <span className="text-xs tabular-nums text-zinc-500">{m.ms} ms</span>
                <CaretDown size={13} className={cn('text-zinc-500 transition-transform', open === i && 'rotate-180')} />
              </button>
              {open === i && <JsonBlock value={m.payload} className="mx-4 mb-4" />}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
