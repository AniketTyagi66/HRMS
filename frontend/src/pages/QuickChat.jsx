import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChatCircleDots, Globe, Plus, Sparkle, WarningCircle, ArrowUpRight, LinkSimple } from '@phosphor-icons/react';
import { aiAPI, streamQuickChat } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../lib/utils';
import { EASE } from '../components/ui';
import { ChatMessage, Composer } from '../components/ai/ChatParts';

const HISTORY_SENT = 20; // recent messages replayed to the model each turn
const storageKey = (userId) => `nexus.quickchat.${userId ?? 'anon'}`;

const SUGGESTIONS = [
  'Explain how a large language model works, in simple words',
  'Write a polite email asking my manager for a day off',
  'What are 5 tips to prepare for a job interview?',
  'Convert 25 °C to Fahrenheit and show the formula',
  'Give me a 3-day beginner workout plan',
  'What is the difference between RAM and storage?',
];

function loadSaved(key) {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(rows) ? rows.filter((m) => m && m.role && typeof m.content === 'string') : [];
  } catch {
    return [];
  }
}

function useQuickChat(userId) {
  const key = storageKey(userId);
  const [messages, setMessages] = useState(() => loadSaved(key));
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);

  // Persist finished turns only (never a half-streamed answer).
  useEffect(() => {
    if (busy) return;
    try {
      localStorage.setItem(key, JSON.stringify(messages.slice(-60)));
    } catch {
      /* storage full or blocked: chat still works in-memory */
    }
  }, [messages, busy, key]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchLast = (fn) =>
    setMessages((prev) => {
      const next = prev.slice();
      next[next.length - 1] = fn(next[next.length - 1]);
      return next;
    });

  const send = useCallback(
    async (text) => {
      const content = text.trim();
      if (!content || busy) return;
      const history = messages
        .filter((m) => m.content && m.status !== 'error')
        .map((m) => ({ role: m.role, content: m.content }));
      const outgoing = [...history, { role: 'user', content }].slice(-HISTORY_SENT);
      while (outgoing.length && outgoing[0].role !== 'user') outgoing.shift();

      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      const now = Date.now();
      setMessages((prev) => [
        ...prev,
        { id: `u-${now}`, role: 'user', content, status: 'done' },
        { id: `a-${now}`, role: 'assistant', content: '', web: [], status: 'streaming' },
      ]);

      const onEvent = (ev) => {
        if (ev.type === 'text') patchLast((m) => ({ ...m, content: m.content + ev.delta }));
        else if (ev.type === 'web_sources') patchLast((m) => ({ ...m, web: ev.sources || [] }));
        else if (ev.type === 'error') patchLast((m) => ({ ...m, status: 'error', error: ev.message }));
      };

      try {
        await streamQuickChat({ messages: outgoing, onEvent, signal: controller.signal });
      } catch (err) {
        if (err.name !== 'AbortError') patchLast((m) => ({ ...m, status: 'error', error: err.message }));
      } finally {
        patchLast((m) => (m.status === 'streaming' ? { ...m, status: 'done' } : m));
        setBusy(false);
      }
    },
    [busy, messages],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
  }, []);

  return { messages, busy, send, stop, reset };
}

function WebSources({ sources }) {
  if (!sources?.length) return null;
  return (
    <div className="ml-[42px] mt-3 flex flex-wrap gap-1.5">
      {sources.map((s) => {
        let host = s.url;
        try {
          host = new URL(s.url).hostname.replace(/^www\./, '');
        } catch {
          /* keep raw url */
        }
        return (
          <a
            key={s.url}
            href={s.url}
            target="_blank"
            rel="noreferrer"
            title={s.title}
            className="group flex max-w-[16rem] items-center gap-1.5 rounded-full bg-sky-500/[0.07] px-2.5 py-1 text-[11px] text-sky-800 ring-1 ring-sky-500/15 transition-colors duration-300 ease-fluid hover:bg-sky-500/[0.12]"
          >
            <LinkSimple size={11} className="shrink-0" />
            <span className="truncate">{host}</span>
            <ArrowUpRight size={10} className="shrink-0 opacity-60 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </a>
        );
      })}
    </div>
  );
}

function ModelBadge({ status, className = 'justify-center' }) {
  if (!status) return null;
  const { enabled, provider, model, web_search: web } = status;
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] ${className}`}>
      <span
        className={
          enabled
            ? 'flex items-center gap-1.5 rounded-full bg-emerald-500/[0.08] px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-500/20'
            : 'flex items-center gap-1.5 rounded-full bg-amber-400/[0.1] px-2.5 py-1 text-amber-700 ring-1 ring-amber-400/25'
        }
      >
        <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        {enabled ? `${model}${provider === 'ollama' ? ' · local' : ''}` : 'No model connected'}
      </span>
      {enabled && (
        <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-2.5 py-1 text-zinc-500 ring-1 ring-slate-900/[0.06]">
          <Globe size={12} />
          {web ? 'Web search on' : 'Offline knowledge · no live web'}
        </span>
      )}
    </div>
  );
}

function Welcome({ onPick, status }) {
  const navigate = useNavigate();
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-2 pb-10 pt-6 text-center md:pt-12">
      <motion.div
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.9, ease: EASE }}
        className="grid h-16 w-16 place-items-center rounded-[1.4rem] bg-gradient-to-br from-sky-400 via-cyan-400 to-teal-400 text-white shadow-[0_18px_40px_-14px_rgba(14,165,233,0.7)]"
      >
        <ChatCircleDots size={30} weight="fill" />
      </motion.div>
      <motion.h1
        initial={{ opacity: 0, y: 16, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.9, delay: 0.1, ease: EASE }}
        className="mt-6 text-3xl font-semibold tracking-[-0.04em] text-zinc-50 md:text-[2.5rem]"
      >
        Ask <span className="text-gradient">anything.</span>
      </motion.h1>
      <p className="mt-3 max-w-md text-[15px] text-zinc-500">
        A plain chat with the AI model, for general questions, writing help, explanations and ideas. It does not
        look at company data.
      </p>
      <div className="mt-5">
        <ModelBadge status={status} />
      </div>

      <div className="mt-9 grid w-full gap-2.5 sm:grid-cols-2">
        {SUGGESTIONS.map((p, i) => (
          <motion.button
            key={p}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.2 + i * 0.05, ease: EASE }}
            onClick={() => onPick(p)}
            className="rounded-2xl bg-slate-900/[0.025] px-4 py-3.5 text-left text-sm text-zinc-300 ring-1 ring-slate-900/[0.06] transition-all duration-500 ease-fluid hover:-translate-y-0.5 hover:bg-slate-900/[0.05] hover:text-zinc-100"
          >
            {p}
          </motion.button>
        ))}
      </div>

      <button
        onClick={() => navigate('/assistant')}
        className="group mt-8 flex items-center gap-2 text-xs text-zinc-500 transition-colors hover:text-sky-700"
      >
        <Sparkle size={13} weight="fill" className="text-sky-600" />
        Need your leave balance, payslip or a policy? Use the HR AI Assistant
        <ArrowUpRight size={12} className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </button>
    </div>
  );
}

export default function QuickChat() {
  const { user } = useAuth();
  const status = useAsync(() => aiAPI.status(), []);
  const chat = useQuickChat(user?.id);
  const scrollRef = useRef(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [chat.messages]);

  const enabled = status.data?.enabled ?? true;

  return (
    <div className="-mb-10 flex h-[calc(100dvh-8.5rem)] flex-col md:h-[calc(100dvh-10rem)]">
      {chat.messages.length > 0 && (
        <div className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-2 px-1">
          <ModelBadge status={status.data} className="justify-start" />
          <button
            onClick={chat.reset}
            className="group flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-sky-500 via-cyan-500 to-teal-500 py-1 pl-3 pr-1 text-xs font-medium text-white transition-all duration-500 ease-fluid active:scale-[0.98]"
          >
            New chat
            <span className="grid h-6 w-6 place-items-center rounded-full bg-slate-900/20 transition-transform duration-500 ease-fluid group-hover:rotate-90">
              <Plus size={12} weight="bold" />
            </span>
          </button>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {chat.messages.length === 0 ? (
          <Welcome onPick={chat.send} status={status.data} />
        ) : (
          <div className="mx-auto max-w-3xl space-y-8 px-1 pb-6 pt-2">
            {chat.messages.map((m) => (
              <div key={m.id}>
                <ChatMessage message={m} />
                {m.role === 'assistant' && <WebSources sources={m.web} />}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mx-auto w-full max-w-3xl pt-3">
        {!enabled && (
          <div className="mb-2 flex items-start gap-2 rounded-2xl bg-amber-400/[0.08] px-4 py-2.5 text-left text-xs text-amber-800 ring-1 ring-amber-400/20">
            <WarningCircle size={16} className="mt-0.5 shrink-0" />
            <span>
              No AI model is connected. Run <code className="font-mono">ollama serve</code> or set{' '}
              <code className="font-mono">ANTHROPIC_API_KEY</code> on the backend.
            </span>
          </div>
        )}
        <Composer
          onSend={chat.send}
          onStop={chat.stop}
          busy={chat.busy}
          disabled={!enabled}
          autoFocus
          placeholder="Ask anything: facts, how-tos, writing, maths, code…"
        />
        <p className="mt-2 text-center text-[11px] text-zinc-600">
          General AI chat, not connected to HR data. Answers can be wrong or out of date, so double-check important
          facts.
        </p>
      </div>
    </div>
  );
}
