import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  CaretDown,
  CheckCircle,
  CircleNotch,
  FileText,
  Lightning,
  Stop,
  WarningCircle,
  Sparkle,
} from '@phosphor-icons/react';
import { agentMeta } from '../../lib/agents';
import { cn } from '../../lib/utils';
import { EASE } from '../ui';

/* ------------------------------------------------------------------ orb */
export function AgentOrb({ size = 40, active = false, className }) {
  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <div
        className={cn(
          'absolute inset-0 rounded-full bg-[conic-gradient(from_180deg,#38bdf8,#22d3ee,#2dd4bf,#38bdf8)] opacity-80 blur-[6px]',
          active && 'animate-[spin_3s_linear_infinite]',
        )}
      />
      <div className="absolute inset-[2px] grid place-items-center rounded-full bg-ink-900">
        <Sparkle size={size * 0.42} weight="light" className="text-zinc-100" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ trace */
function StepIcon({ status }) {
  if (status === 'running') return <CircleNotch size={14} className="animate-spin text-zinc-400" />;
  if (status === 'error') return <WarningCircle size={14} weight="fill" className="text-rose-400" />;
  return <CheckCircle size={14} weight="fill" className="text-emerald-400/90" />;
}

/** Visualises the orchestrator → specialist → tool chain for one answer. */
export function AgentTrace({ trace, streaming }) {
  const [open, setOpen] = useState(true);
  const agents = trace.filter((s) => s.kind === 'agent');
  const tools = trace.filter((s) => s.kind === 'tool');

  useEffect(() => {
    if (!streaming && trace.length) setOpen(false);
  }, [streaming, trace.length]);

  if (!trace.length) return null;

  const specialists = [...new Set(agents.map((a) => a.agent).filter((a) => a !== 'supervisor'))];

  return (
    <div className="mb-3 overflow-hidden rounded-2xl bg-slate-900/[0.02] ring-1 ring-slate-900/[0.06]">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors duration-300 ease-fluid hover:bg-slate-900/[0.02]"
      >
        <Lightning size={15} weight="light" className="text-accent-violet" />
        <span className="flex-1 truncate text-xs text-zinc-400">
          {streaming ? 'Agents working' : 'Agent run'} ·{' '}
          <span className="text-zinc-300">
            {specialists.length
              ? specialists.map((a) => agentMeta(a).name).join(', ')
              : 'Orchestrator'}
          </span>
          {tools.length > 0 && <span className="text-zinc-500"> · {tools.length} tool calls</span>}
        </span>
        <div className="flex -space-x-1.5">
          {specialists.slice(0, 4).map((a) => {
            const m = agentMeta(a);
            const I = m.icon;
            return (
              <span
                key={a}
                className={cn('grid h-6 w-6 place-items-center rounded-full ring-2 ring-ink-900', m.bg)}
              >
                <I size={12} weight="regular" className={m.text} />
              </span>
            );
          })}
        </div>
        <CaretDown
          size={13}
          className={cn('text-zinc-500 transition-transform duration-500 ease-fluid', open && 'rotate-180')}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            <ol className="relative space-y-1 border-t border-slate-900/[0.05] px-3.5 py-3">
              {trace.map((s, i) => {
                const m = agentMeta(s.agent);
                const I = m.icon;
                if (s.kind === 'agent') {
                  return (
                    <motion.li
                      key={i}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.4, ease: EASE }}
                      className={cn('flex items-start gap-2.5 py-1', s.agent !== 'supervisor' && 'pl-4')}
                    >
                      <span className={cn('mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md', m.bg)}>
                        <I size={12} className={m.text} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className={cn('font-medium', m.text)}>{m.name}</span>
                          <StepIcon status={s.status} />
                        </div>
                        {s.task && <p className="mt-0.5 line-clamp-2 text-xs text-zinc-500">{s.task}</p>}
                      </div>
                    </motion.li>
                  );
                }
                return (
                  <motion.li
                    key={i}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.4, ease: EASE }}
                    className="flex items-start gap-2.5 py-0.5 pl-11"
                  >
                    <StepIcon status={s.status} />
                    <div className="min-w-0 flex-1 text-xs">
                      <code className="font-mono text-[11.5px] text-zinc-300">{s.tool}</code>
                      {s.input && Object.keys(s.input).length > 0 && (
                        <span className="ml-1.5 font-mono text-[11px] text-zinc-600">
                          {Object.entries(s.input)
                            .slice(0, 3)
                            .map(([k, v]) => `${k}=${typeof v === 'object' ? '…' : String(v).slice(0, 24)}`)
                            .join(' ')}
                        </span>
                      )}
                      {s.summary && <p className="mt-0.5 truncate text-zinc-500">{s.summary}</p>}
                    </div>
                  </motion.li>
                );
              })}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ sources */
export function Sources({ sources }) {
  if (!sources?.length) return null;
  const unique = [];
  const seen = new Set();
  for (const s of sources) {
    const key = `${s.document_id}-${s.heading}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(s);
    }
  }
  return (
    <div className="mt-4">
      <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-600">
        Sources
      </div>
      <div className="flex flex-wrap gap-2">
        {unique.slice(0, 6).map((s, i) => (
          <div
            key={i}
            title={s.snippet}
            className="group flex max-w-[260px] items-center gap-2 rounded-xl bg-slate-900/[0.03] px-2.5 py-1.5 ring-1 ring-slate-900/[0.06] transition-colors duration-300 ease-fluid hover:bg-slate-900/[0.05]"
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-cyan-300/10 text-[10px] font-medium text-cyan-300">
              {i + 1}
            </span>
            <FileText size={13} className="shrink-0 text-zinc-500" />
            <span className="truncate text-xs text-zinc-300">
              {s.document_title}
              {s.heading && <span className="text-zinc-500"> · {s.heading}</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ messages */
export function ChatMessage({ message, compact }) {
  if (message.role === 'user') {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="flex justify-end"
      >
        <div className="max-w-[85%] whitespace-pre-wrap rounded-[1.25rem] rounded-br-md bg-slate-900/[0.07] px-4 py-2.5 text-[14.5px] leading-relaxed text-zinc-100 ring-1 ring-slate-900/[0.06]">
          {message.content}
        </div>
      </motion.div>
    );
  }

  const streaming = message.status === 'streaming';
  const thinking = streaming && !message.content;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE }}
      className="flex gap-3"
    >
      {!compact && <AgentOrb size={30} active={streaming} className="mt-1" />}
      <div className="min-w-0 flex-1">
        <AgentTrace trace={message.trace || []} streaming={streaming} />
        {thinking && (message.trace || []).length === 0 && (
          <div className="flex items-center gap-1.5 py-2">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-zinc-400"
                style={{ animationDelay: `${i * 160}ms` }}
              />
            ))}
          </div>
        )}
        {message.content && (
          <div className="prose-ai">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
            {streaming && (
              <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-accent-violet" />
            )}
          </div>
        )}
        {message.status === 'error' && (
          <div className="mt-2 flex items-start gap-2 rounded-xl bg-rose-500/[0.07] px-3 py-2 text-sm text-rose-300 ring-1 ring-rose-400/15">
            <WarningCircle size={16} className="mt-0.5 shrink-0" />
            <span>{message.error || 'The agents could not complete this request.'}</span>
          </div>
        )}
        <Sources sources={message.sources} />
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ composer */
export function Composer({ onSend, onStop, busy, disabled, placeholder, autoFocus, compact }) {
  const [value, setValue] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const submit = () => {
    if (!value.trim() || busy || disabled) return;
    onSend(value);
    setValue('');
  };

  return (
    <div className="bezel p-1">
      <div className="flex items-end gap-2 rounded-[calc(1.75rem-0.25rem)] bg-ink-850 py-2 pl-4 pr-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
        <textarea
          ref={ref}
          rows={1}
          autoFocus={autoFocus}
          value={value}
          disabled={disabled}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder || 'Ask the HR agents anything…'}
          className={cn(
            'max-h-[180px] flex-1 resize-none bg-transparent py-2 text-[14.5px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-0 disabled:opacity-50',
            compact && 'text-sm',
          )}
        />
        {busy ? (
          <button
            onClick={onStop}
            aria-label="Stop"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-900/[0.08] text-zinc-200 transition-all duration-300 ease-fluid hover:bg-slate-900/[0.12] active:scale-95"
          >
            <Stop size={16} weight="fill" />
          </button>
        ) : (
          <button
            onClick={submit}
            disabled={!value.trim() || disabled}
            aria-label="Send"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-500 via-cyan-500 to-teal-500 text-white shadow-[0_8px_24px_-8px_rgba(14,165,233,0.8)] transition-all duration-500 ease-fluid hover:scale-105 active:scale-95 disabled:scale-100 disabled:bg-slate-900/[0.08] disabled:text-zinc-600"
          >
            <ArrowUp size={17} weight="bold" />
          </button>
        )}
      </div>
    </div>
  );
}
