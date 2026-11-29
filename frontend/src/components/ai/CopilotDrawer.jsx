import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowsOutSimple, Plus, X } from '@phosphor-icons/react';
import { useAgentChat } from './useAgentChat';
import { AgentOrb, ChatMessage, Composer } from './ChatParts';
import { SUGGESTED_PROMPTS } from '../../lib/agents';
import { EASE, IconButton } from '../ui';

/** Slide-over copilot available from every page (⌘K). */
export default function CopilotDrawer({ open, onClose }) {
  const navigate = useNavigate();
  const chat = useAgentChat();
  const scrollRef = useRef(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-40"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
        >
          <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-sm" onClick={onClose} />
          <motion.aside
            className="absolute inset-y-0 right-0 flex w-full flex-col p-2 sm:inset-y-3 sm:right-3 sm:w-[460px] sm:p-0"
            initial={{ x: 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 60, opacity: 0 }}
            transition={{ duration: 0.55, ease: EASE }}
          >
            <div className="bezel flex h-full flex-col">
              <div className="bezel-core flex h-full flex-col overflow-hidden bg-ink-900">
                <div className="flex items-center gap-3 border-b border-slate-900/[0.05] px-4 py-3">
                  <AgentOrb size={30} active={chat.busy} />
                  <div className="flex-1">
                    <div className="text-sm font-medium text-zinc-100">Nexus Copilot</div>
                    <div className="text-[11px] text-zinc-500">7 agents · policy knowledge base</div>
                  </div>
                  <IconButton icon={Plus} label="New chat" onClick={chat.reset} />
                  <IconButton
                    icon={ArrowsOutSimple}
                    label="Open full assistant"
                    onClick={() => {
                      onClose();
                      navigate(chat.sessionId ? `/assistant?session=${chat.sessionId}` : '/assistant');
                    }}
                  />
                  <IconButton icon={X} label="Close" onClick={onClose} />
                </div>

                <div ref={scrollRef} className="flex-1 space-y-6 overflow-y-auto px-4 py-5">
                  {chat.messages.length === 0 ? (
                    <div className="pt-6">
                      <p className="mb-1 text-lg font-medium tracking-tight text-zinc-100">
                        How can the agents help?
                      </p>
                      <p className="mb-6 text-sm text-zinc-500">
                        Questions are routed to specialist agents and answered from live HR data or your
                        policy documents.
                      </p>
                      <div className="space-y-2">
                        {SUGGESTED_PROMPTS.slice(0, 4).map((p) => (
                          <button
                            key={p}
                            onClick={() => chat.send(p)}
                            className="w-full rounded-2xl bg-slate-900/[0.025] px-4 py-3 text-left text-sm text-zinc-300 ring-1 ring-slate-900/[0.06] transition-all duration-500 ease-fluid hover:-translate-y-px hover:bg-slate-900/[0.05]"
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    chat.messages.map((m) => <ChatMessage key={m.id} message={m} compact />)
                  )}
                </div>

                <div className="p-3">
                  <Composer onSend={chat.send} onStop={chat.stop} busy={chat.busy} autoFocus compact />
                </div>
              </div>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
