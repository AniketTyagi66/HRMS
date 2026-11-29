import axios from 'axios';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'nexus.token';

export const tokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(t) {
    try {
      localStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* storage unavailable */
    }
  },
  clear() {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable */
    }
  },
};

const http = axios.create({ baseURL: `${API_BASE_URL}/api`, timeout: 30000 });

http.interceptors.request.use((config) => {
  const t = tokenStore.get();
  if (t) config.headers.Authorization = `Bearer ${t}`;
  return config;
});

http.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error.response?.status === 401 && !error.config?.url?.includes('/auth/login')) {
      tokenStore.clear();
      window.dispatchEvent(new Event('nexus:unauthorized'));
    }
    return Promise.reject(error);
  },
);

/** Human-readable message from an axios error (FastAPI `detail` may be a string or list). */
export function errorMessage(err, fallback = 'Something went wrong') {
  const d = err?.response?.data?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d) && d.length) {
    return d
      .map((e) => `${(e.loc || []).slice(1).join('.') || 'field'}: ${e.msg}`)
      .join(' · ');
  }
  if (err?.code === 'ERR_NETWORK') return 'Cannot reach the server. Is the API running?';
  return err?.message || fallback;
}

const data = (p) => p.then((r) => r.data);

export const authAPI = {
  login: (email, password) => data(http.post('/auth/login', { email, password })),
  me: () => data(http.get('/auth/me')),
  changePassword: (body) => data(http.post('/auth/change-password', body)),
};

export const dashboardAPI = {
  overview: () => data(http.get('/dashboard/overview')),
};

export const departmentAPI = {
  list: () => data(http.get('/departments')),
  create: (body) => data(http.post('/departments', body)),
  update: (id, body) => data(http.put(`/departments/${id}`, body)),
  remove: (id) => data(http.delete(`/departments/${id}`)),
};

export const employeeAPI = {
  list: (params) => data(http.get('/employees', { params })),
  get: (id) => data(http.get(`/employees/${id}`)),
  create: (body) => data(http.post('/employees', body)),
  update: (id, body) => data(http.patch(`/employees/${id}`, body)),
  remove: (id) => data(http.delete(`/employees/${id}`)),
};

export const attendanceAPI = {
  list: (params) => data(http.get('/attendance', { params })),
  mark: (body) => data(http.post('/attendance', body)),
  bulk: (body) => data(http.post('/attendance/bulk', body)),
  clock: (action) => data(http.post('/attendance/clock', { action })),
  today: () => data(http.get('/attendance/today')),
  summary: (params) => data(http.get('/attendance/summary', { params })),
};

export const leaveAPI = {
  types: () => data(http.get('/leaves/types')),
  list: (params) => data(http.get('/leaves', { params })),
  apply: (body) => data(http.post('/leaves', body)),
  review: (id, body) => data(http.post(`/leaves/${id}/review`, body)),
  cancel: (id) => data(http.post(`/leaves/${id}/cancel`)),
  balance: (params) => data(http.get('/leaves/balance', { params })),
};

export const holidayAPI = {
  list: (params) => data(http.get('/holidays', { params })),
  create: (body) => data(http.post('/holidays', body)),
  remove: (id) => data(http.delete(`/holidays/${id}`)),
};

export const payrollAPI = {
  runs: () => data(http.get('/payroll/runs')),
  run: (period) => data(http.post('/payroll/runs', { period })),
  payslips: (runId) => data(http.get(`/payroll/runs/${runId}/payslips`)),
  markPaid: (runId) => data(http.post(`/payroll/runs/${runId}/mark-paid`)),
  myPayslips: () => data(http.get('/payroll/my-payslips')),
};

export const recruitmentAPI = {
  jobs: (params) => data(http.get('/recruitment/jobs', { params })),
  createJob: (body) => data(http.post('/recruitment/jobs', body)),
  updateJob: (id, body) => data(http.patch(`/recruitment/jobs/${id}`, body)),
  candidates: (params) => data(http.get('/recruitment/candidates', { params })),
  createCandidate: (body) => data(http.post('/recruitment/candidates', body)),
  updateCandidate: (id, body) => data(http.patch(`/recruitment/candidates/${id}`, body)),
};

export const performanceAPI = {
  list: (params) => data(http.get('/performance/reviews', { params })),
  create: (body) => data(http.post('/performance/reviews', body)),
};

export const announcementAPI = {
  list: () => data(http.get('/announcements')),
  create: (body) => data(http.post('/announcements', body)),
  remove: (id) => data(http.delete(`/announcements/${id}`)),
};

export const knowledgeAPI = {
  documents: () => data(http.get('/knowledge/documents')),
  upload: (file, { title, category }, onProgress) => {
    const fd = new FormData();
    fd.append('file', file);
    if (title) fd.append('title', title);
    if (category) fd.append('category', category);
    return data(
      http.post('/knowledge/documents', fd, {
        timeout: 120000,
        onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
      }),
    );
  },
  remove: (id) => data(http.delete(`/knowledge/documents/${id}`)),
  search: (q, k = 6) => data(http.get('/knowledge/search', { params: { q, k } })),
};

export const aiAPI = {
  status: () => data(http.get('/ai/status')),
  sessions: () => data(http.get('/ai/sessions')),
  messages: (id) => data(http.get(`/ai/sessions/${id}/messages`)),
  removeSession: (id) => data(http.delete(`/ai/sessions/${id}`)),
};

/** MCP Playground: the backend acts as an MCP client and launches app.mcp_server as you. */
export const mcpAPI = {
  tools: () => data(http.get('/mcp/tools', { timeout: 90000 })),
  call: (name, args) => data(http.post('/mcp/call', { name, arguments: args }, { timeout: 90000 })),
  batch: (calls, stopOnError) =>
    data(http.post('/mcp/batch', { calls, stop_on_error: stopOnError }, { timeout: 150000 })),
};

/** Meetings: schedule a meeting + email employees. The backend does each step over MCP. */
export const meetingsAPI = {
  status: () => data(http.get('/meetings/status')),
  plan: (body) => data(http.post('/meetings/plan', body, { timeout: 90000 })),
  send: (body) => data(http.post('/meetings/send', body, { timeout: 120000 })),
  sent: (limit = 20) => data(http.get('/meetings/sent', { params: { limit }, timeout: 90000 })),
};

/**
 * MCP agent: an LLM discovers and calls tools over MCP. Streamed as SSE events:
 *   status {provider, model} · tools {offered, hidden} · mcp {direction, method, payload, ms}
 *   turn_start {turn, wrap_up} · tool_call {id, round, tool, input}
 *   tool_result {id, tool, ok, ms, text} · text {delta} · error {message}
 *   done {rounds, tool_calls, duration_ms}
 */
export function streamMcpAgent({ message, onEvent, signal }) {
  return streamSSE('/api/mcp/agent', { message }, onEvent, signal);
}

/**
 * Stream a multi-agent chat turn over Server-Sent Events.
 *
 * Event types emitted by the backend (each `data:` line is JSON with a `type`):
 *   session      {session_id}
 *   agent_start  {agent, task}
 *   tool_call    {agent, tool, input}
 *   tool_result  {agent, tool, ok, summary}
 *   agent_end    {agent}
 *   sources      {sources: [{document_id, document_title, heading, snippet, score}]}
 *   text         {delta}
 *   error        {message}
 *   done         {message_id}
 */
export function streamChat({ message, sessionId, onEvent, signal }) {
  return streamSSE('/api/ai/chat', { message, session_id: sessionId ?? null }, onEvent, signal);
}

/**
 * Quick Chat: a plain general-knowledge conversation with the LLM (no HR agents).
 * Stateless on the server; pass the recent `messages` [{role, content}] each turn.
 * Events: text {delta} · web_sources {sources: [{url, title}]} · error {message} · done
 */
export function streamQuickChat({ messages, onEvent, signal }) {
  return streamSSE('/api/ai/quick', { messages }, onEvent, signal);
}

async function streamSSE(path, payload, onEvent, signal) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(tokenStore.get() ? { Authorization: `Bearer ${tokenStore.get()}` } : {}),
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let detail = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      detail = typeof j.detail === 'string' ? j.detail : detail;
    } catch {
      /* non-JSON body */
    }
    if (res.status === 401) window.dispatchEvent(new Event('nexus:unauthorized'));
    throw new Error(detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = raw.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      try {
        onEvent(JSON.parse(line.slice(5).trim()));
      } catch {
        /* ignore malformed frame */
      }
    }
  }
}
