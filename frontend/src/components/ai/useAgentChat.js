import { useCallback, useEffect, useRef, useState } from 'react';
import { aiAPI, streamChat } from '../../lib/api';

/**
 * Drives one conversation with the multi-agent backend.
 *
 * Each assistant message carries:
 *   content  - streamed final answer (markdown)
 *   trace    - ordered steps: {kind:'agent'|'tool', agent, task?, tool?, input?, summary?, ok?, status}
 *   sources  - RAG citations
 *   status   - 'streaming' | 'done' | 'error'
 */
export function useAgentChat({ sessionId: initialSession = null, onSessionCreated } = {}) {
  const [sessionId, setSessionId] = useState(initialSession);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const abortRef = useRef(null);
  const createdRef = useRef(onSessionCreated);
  createdRef.current = onSessionCreated;

  const loadSession = useCallback(async (id) => {
    abortRef.current?.abort();
    setSessionId(id);
    if (!id) {
      setMessages([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const rows = await aiAPI.messages(id);
      setMessages(
        rows.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          trace: m.meta?.trace || [],
          sources: m.meta?.sources || [],
          status: 'done',
        })),
      );
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchLast = (fn) =>
    setMessages((prev) => {
      const next = prev.slice();
      next[next.length - 1] = fn(next[next.length - 1]);
      return next;
    });

  const send = useCallback(
    async (text) => {
      const message = text.trim();
      if (!message || busy) return;
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', content: message, status: 'done' },
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: '',
          trace: [],
          sources: [],
          status: 'streaming',
        },
      ]);

      const onEvent = (ev) => {
        switch (ev.type) {
          case 'session':
            setSessionId(ev.session_id);
            createdRef.current?.(ev.session_id);
            break;
          case 'agent_start':
            patchLast((m) => ({
              ...m,
              trace: [...m.trace, { kind: 'agent', agent: ev.agent, task: ev.task, status: 'running' }],
            }));
            break;
          case 'agent_end':
            patchLast((m) => ({
              ...m,
              trace: m.trace.map((s) =>
                s.kind === 'agent' && s.agent === ev.agent && s.status === 'running'
                  ? { ...s, status: 'done' }
                  : s,
              ),
            }));
            break;
          case 'tool_call':
            patchLast((m) => ({
              ...m,
              trace: [
                ...m.trace,
                { kind: 'tool', agent: ev.agent, tool: ev.tool, input: ev.input, status: 'running' },
              ],
            }));
            break;
          case 'tool_result':
            patchLast((m) => {
              const trace = m.trace.slice();
              for (let i = trace.length - 1; i >= 0; i -= 1) {
                const s = trace[i];
                if (s.kind === 'tool' && s.tool === ev.tool && s.status === 'running') {
                  trace[i] = { ...s, status: ev.ok ? 'done' : 'error', summary: ev.summary, ok: ev.ok };
                  break;
                }
              }
              return { ...m, trace };
            });
            break;
          case 'sources':
            patchLast((m) => ({ ...m, sources: ev.sources || [] }));
            break;
          case 'text':
            patchLast((m) => ({ ...m, content: m.content + ev.delta }));
            break;
          case 'error':
            patchLast((m) => ({ ...m, status: 'error', error: ev.message }));
            break;
          case 'done':
            patchLast((m) => ({
              ...m,
              id: ev.message_id ?? m.id,
              status: m.status === 'error' ? 'error' : 'done',
              trace: m.trace.map((s) => (s.status === 'running' ? { ...s, status: 'done' } : s)),
            }));
            break;
          default:
            break;
        }
      };

      try {
        await streamChat({ message, sessionId, onEvent, signal: controller.signal });
      } catch (err) {
        if (err.name !== 'AbortError') {
          patchLast((m) => ({ ...m, status: 'error', error: err.message }));
        }
      } finally {
        patchLast((m) => (m.status === 'streaming' ? { ...m, status: 'done' } : m));
        setBusy(false);
      }
    },
    [busy, sessionId],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setSessionId(null);
    setMessages([]);
  }, []);

  return { sessionId, messages, busy, loadingHistory, send, stop, reset, loadSession };
}
