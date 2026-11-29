import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { ChatsCircle, Plus, Trash, WarningCircle, ClockCounterClockwise } from '@phosphor-icons/react';
import { aiAPI, errorMessage } from '../lib/api';
import { AGENTS, SUGGESTED_PROMPTS } from '../lib/agents';
import { cn, fmtRelative, useAsync } from '../lib/utils';
import { EASE, IconButton, Spinner } from '../components/ui';
import { useAgentChat } from '../components/ai/useAgentChat';
import { AgentOrb, ChatMessage, Composer } from '../components/ai/ChatParts';

function SessionList({ sessions, activeId, onSelect, onNew, onDelete, loading }) {
  return (
    <div className="flex h-full flex-col">
      <button
        onClick={onNew}
        className="group mb-4 flex items-center justify-between rounded-full bg-gradient-to-r from-sky-500 via-cyan-500 to-teal-500 py-1.5 pl-4 pr-1.5 text-sm font-medium text-white transition-all duration-500 ease-fluid active:scale-[0.98]"
      >
        New conversation
        <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-900/20 transition-transform duration-500 ease-fluid group-hover:rotate-90">
          <Plus size={14} weight="bold" />
        </span>
      </button>
      <div className="mb-2 flex items-center gap-1.5 px-2 text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-600">
        <ClockCounterClockwise size={12} /> History
      </div>
      <div className="-mx-1 flex-1 space-y-0.5 overflow-y-auto px-1">
        {loading && <Spinner className="mx-auto mt-6 block" />}
        {!loading && sessions.length === 0 && (
          <p className="px-2 py-4 text-xs text-zinc-600">Your conversations will appear here.</p>
        )}
        {sessions.map((s) => (
          <div
            key={s.id}
            className={cn(
              'group flex items-center rounded-xl transition-colors duration-300 ease-fluid',
              s.id === activeId ? 'bg-slate-900/[0.06]' : 'hover:bg-slate-900/[0.03]',
            )}
          >
            <button onClick={() => onSelect(s.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
              <div className={cn('truncate text-[13px]', s.id === activeId ? 'text-zinc-100' : 'text-zinc-400')}>
                {s.title}
              </div>
              <div className="text-[11px] text-zinc-600">{fmtRelative(s.updated_at)}</div>
            </button>
            <IconButton
              icon={Trash}
              label="Delete conversation"
              size={14}
              className="mr-1 h-7 w-7 opacity-0 hover:text-rose-300 group-hover:opacity-100"
              onClick={() => onDelete(s.id)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function Welcome({ onPick, enabled }) {
  const specialists = Object.entries(AGENTS).filter(([k]) => k !== 'supervisor');
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-2 pb-10 pt-6 text-center md:pt-14">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.9, ease: EASE }}
      >
        <AgentOrb size={72} active />
      </motion.div>
      <motion.h1
        initial={{ opacity: 0, y: 16, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.9, delay: 0.1, ease: EASE }}
        className="mt-7 text-3xl font-semibold tracking-[-0.04em] text-zinc-50 md:text-[2.5rem]"
      >
        One question. <span className="text-gradient">Seven agents.</span>
      </motion.h1>
      <p className="mt-3 max-w-md text-[15px] text-zinc-500">
        The orchestrator breaks your request down, routes it to specialists with live HR data, and cites
        policy documents from your knowledge base.
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-1.5">
        {specialists.map(([k, a]) => (
          <span
            key={k}
            className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] ring-1', a.bg, a.text, a.ring)}
          >
            <a.icon size={12} /> {a.name}
          </span>
        ))}
      </div>

      {!enabled && (
        <div className="mt-6 flex items-start gap-2 rounded-2xl bg-amber-400/[0.06] px-4 py-3 text-left text-sm text-amber-200/90 ring-1 ring-amber-400/15">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>
            No AI model is connected. Run <code className="font-mono text-xs">ollama serve</code> with{' '}
            <code className="font-mono text-xs">OLLAMA_MODEL</code> pulled, or set{' '}
            <code className="font-mono text-xs">ANTHROPIC_API_KEY</code> on the backend. Knowledge-base search
            still works without it.
          </span>
        </div>
      )}

      <div className="mt-10 grid w-full gap-2.5 sm:grid-cols-2">
        {SUGGESTED_PROMPTS.map((p, i) => (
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
    </div>
  );
}

export default function Assistant() {
  const [params, setParams] = useSearchParams();
  const status = useAsync(() => aiAPI.status(), []);
  const sessions = useAsync(() => aiAPI.sessions(), []);
  const [showHistory, setShowHistory] = useState(false);
  const scrollRef = useRef(null);
  const consumedQuery = useRef(false);

  const chat = useAgentChat({
    onSessionCreated: (id) => {
      setParams({ session: String(id) }, { replace: true });
    },
  });

  // Open ?session=… on load, or auto-send ?q=… (from the dashboard / copilot).
  useEffect(() => {
    const sid = Number(params.get('session'));
    const q = params.get('q');
    if (sid && sid !== chat.sessionId) {
      chat.loadSession(sid).catch((e) => toast.error(errorMessage(e)));
    } else if (q && !consumedQuery.current) {
      consumedQuery.current = true;
      setParams({}, { replace: true });
      chat.send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh history when a turn finishes.
  useEffect(() => {
    if (!chat.busy && chat.messages.length) sessions.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.busy]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [chat.messages]);

  const selectSession = (id) => {
    setShowHistory(false);
    setParams({ session: String(id) }, { replace: true });
    chat.loadSession(id).catch((e) => toast.error(errorMessage(e)));
  };

  const newChat = () => {
    setShowHistory(false);
    setParams({}, { replace: true });
    chat.reset();
  };

  const deleteSession = async (id) => {
    try {
      await aiAPI.removeSession(id);
      if (id === chat.sessionId) newChat();
      sessions.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const enabled = status.data?.enabled ?? true;

  return (
    <div className="-mb-10 flex h-[calc(100dvh-8.5rem)] gap-4 md:h-[calc(100dvh-10rem)]">
      {/* history rail */}
      <aside className="hidden w-[250px] shrink-0 lg:block">
        <div className="bezel h-full">
          <div className="bezel-core p-3">
            <SessionList
              sessions={sessions.data || []}
              loading={sessions.loading && !sessions.data}
              activeId={chat.sessionId}
              onSelect={selectSession}
              onNew={newChat}
              onDelete={deleteSession}
            />
          </div>
        </div>
      </aside>

      {/* thread */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex items-center gap-2 lg:hidden">
          <button
            onClick={() => setShowHistory((s) => !s)}
            className="flex items-center gap-2 rounded-full bg-slate-900/[0.04] px-3.5 py-2 text-xs text-zinc-300 ring-1 ring-slate-900/[0.07]"
          >
            <ChatsCircle size={15} /> History
          </button>
          <button
            onClick={newChat}
            className="flex items-center gap-2 rounded-full bg-slate-900/[0.04] px-3.5 py-2 text-xs text-zinc-300 ring-1 ring-slate-900/[0.07]"
          >
            <Plus size={14} /> New
          </button>
        </div>
        {showHistory && (
          <div className="bezel mb-3 max-h-72 lg:hidden">
            <div className="bezel-core max-h-[17rem] overflow-y-auto p-3">
              <SessionList
                sessions={sessions.data || []}
                activeId={chat.sessionId}
                onSelect={selectSession}
                onNew={newChat}
                onDelete={deleteSession}
              />
            </div>
          </div>
        )}

        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          {chat.loadingHistory ? (
            <div className="grid h-full place-items-center">
              <Spinner />
            </div>
          ) : chat.messages.length === 0 ? (
            <Welcome onPick={chat.send} enabled={enabled} />
          ) : (
            <div className="mx-auto max-w-3xl space-y-8 px-1 pb-6 pt-2">
              {chat.messages.map((m) => (
                <ChatMessage key={m.id} message={m} />
              ))}
            </div>
          )}
        </div>

        <div className="mx-auto w-full max-w-3xl pt-3">
          <Composer
            onSend={chat.send}
            onStop={chat.stop}
            busy={chat.busy}
            autoFocus
            placeholder={enabled ? 'Ask the HR agents anything…' : 'AI offline — ask about HR policies…'}
          />
          <p className="mt-2 text-center text-[11px] text-zinc-600">
            Agents act with your permissions. Answers can be wrong — verify important decisions.
          </p>
        </div>
      </section>
    </div>
  );
}
