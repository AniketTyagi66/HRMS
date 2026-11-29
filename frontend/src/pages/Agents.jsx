import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ChatCircleText,
  Graph,
  GitFork,
  Wrench,
  PencilSimpleLine,
  Eye,
  ShieldCheck,
  Sparkle,
} from '@phosphor-icons/react';
import { aiAPI, errorMessage } from '../lib/api';
import { AGENTS, agentMeta } from '../lib/agents';
import { cn, useAsync } from '../lib/utils';
import { Badge, Button, Card, EASE, ErrorState, PageHeader, Reveal, Skeleton } from '../components/ui';

/** SVG hub-and-spoke diagram: orchestrator in the middle, specialists on a ring. */
function NetworkDiagram({ keys }) {
  const W = 640;
  const H = 400;
  const cx = W / 2;
  const cy = H / 2;
  const rx = 245;
  const ry = 145;
  const nodes = keys.map((k, i) => {
    const a = (i / keys.length) * Math.PI * 2 - Math.PI / 2;
    return { key: k, x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
  const Core = AGENTS.supervisor.icon;

  return (
    <div className="relative mx-auto w-full max-w-[720px]">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Agent network diagram">
        <defs>
          <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0ea5e9" stopOpacity="0.55" />
            <stop offset="1" stopColor="#14b8a6" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(15,23,42,0.05)" />
        {nodes.map((n, i) => (
          <g key={n.key}>
            <line x1={cx} y1={cy} x2={n.x} y2={n.y} stroke="url(#edge)" strokeWidth="1" />
            <circle r="2.5" fill="#0ea5e9">
              <animateMotion
                dur={`${2.8 + (i % 3) * 0.6}s`}
                repeatCount="indefinite"
                path={`M${cx},${cy} L${n.x},${n.y}`}
                keyPoints="0;1"
                keyTimes="0;1"
                calcMode="spline"
                keySplines="0.32 0.72 0 1"
              />
              <animate attributeName="opacity" values="0;1;0" dur={`${2.8 + (i % 3) * 0.6}s`} repeatCount="indefinite" />
            </circle>
          </g>
        ))}
      </svg>

      {/* HTML nodes overlaid for crisp icons + text */}
      <div className="absolute inset-0">
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 text-center"
          style={{ left: '50%', top: '50%' }}
        >
          <div className="relative mx-auto h-20 w-20">
            <div className="absolute inset-0 animate-[spin_7s_linear_infinite] rounded-full bg-[conic-gradient(from_0deg,#38bdf8,#22d3ee,#2dd4bf,#38bdf8)] opacity-60 blur-lg" />
            <div className="absolute inset-[3px] grid place-items-center rounded-full bg-ink-900 ring-1 ring-slate-900/10">
              <Core size={30} weight="light" className="text-zinc-100" />
            </div>
          </div>
          <div className="mt-2 text-xs font-medium text-zinc-200">Orchestrator</div>
        </div>
        {nodes.map((n, i) => {
          const m = agentMeta(n.key);
          return (
            <motion.div
              key={n.key}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7, delay: 0.1 + i * 0.07, ease: EASE }}
              className="absolute -translate-x-1/2 -translate-y-1/2 text-center"
              style={{ left: `${(n.x / W) * 100}%`, top: `${(n.y / H) * 100}%` }}
            >
              <div className={cn('mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-900 ring-1', m.ring, m.glow)}>
                <m.icon size={22} weight="light" className={m.text} />
              </div>
              <div className="mt-1.5 hidden whitespace-nowrap text-[11px] text-zinc-400 sm:block">{m.name}</div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

const FLOW = [
  { icon: ChatCircleText, title: 'You ask', body: 'A question or an action, in plain language.' },
  { icon: GitFork, title: 'Orchestrator plans', body: 'Splits the request and delegates sub-tasks to specialists.' },
  { icon: Wrench, title: 'Specialists act', body: 'Each calls its own tools on live HR data or the knowledge base.' },
  { icon: Sparkle, title: 'Answer is composed', body: 'Findings are merged into one answer, with document citations.' },
];

export default function Agents() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(() => aiAPI.status(), []);

  const specialistKeys = (data?.agents || [])
    .map((a) => a.key)
    .filter((k) => k !== 'supervisor');
  const keys = specialistKeys.length ? specialistKeys : Object.keys(AGENTS).filter((k) => k !== 'supervisor');

  return (
    <>
      <PageHeader
        eyebrow="Multi-agent system"
        title="Agent network"
        description="An orchestrator coordinates six specialist agents. Each one owns a domain, has its own tools, and only sees the data your role allows."
        actions={
          <Button variant="accent" trailing onClick={() => navigate('/assistant')}>
            Talk to the agents
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Reveal className="lg:col-span-8">
          <Card coreClassName="relative overflow-hidden p-4 sm:p-8">
            <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-violet/10 blur-[100px]" />
            <NetworkDiagram keys={keys} />
          </Card>
        </Reveal>

        <Reveal delay={0.08} className="lg:col-span-4">
          <Card className="h-full" coreClassName="flex h-full flex-col p-6">
            <div className="mb-5 flex items-center gap-2 text-[15px] font-medium text-zinc-100">
              <Graph size={18} weight="light" /> Runtime
            </div>
            {loading && !data ? (
              <div className="space-y-3">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            ) : error ? (
              <ErrorState message={errorMessage(error)} onRetry={reload} />
            ) : (
              <dl className="space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-500">Status</dt>
                  <dd>
                    {data.enabled ? (
                      <Badge tone="emerald" dot>
                        Online
                      </Badge>
                    ) : (
                      <Badge tone="amber" dot>
                        No model
                      </Badge>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-zinc-500">Model</dt>
                  <dd className="truncate font-mono text-xs text-zinc-300">
                    {data.provider === 'ollama' ? `${data.model} · Ollama (local)` : data.model}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-500">Retrieval</dt>
                  <dd className="truncate text-right text-zinc-300">
                    {data.retrieval === 'hybrid'
                      ? `Hybrid · BM25 + ${data.embedding_model || 'vectors'}`
                      : 'BM25 keyword'}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-500">Agents</dt>
                  <dd className="tabular-nums text-zinc-300">{data.agents.length}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-500">Tools</dt>
                  <dd className="tabular-nums text-zinc-300">
                    {data.agents.reduce((n, a) => n + a.tools.length, 0)}
                  </dd>
                </div>
              </dl>
            )}
            <div className="mt-auto flex items-start gap-2.5 rounded-2xl bg-slate-900/[0.02] p-3.5 text-xs leading-relaxed text-zinc-500 ring-1 ring-slate-900/[0.05]">
              <ShieldCheck size={16} weight="light" className="mt-px shrink-0 text-accent-emerald" />
              Tools run with the signed-in user’s role. Employees only reach their own records; write actions
              like approving leave require a manager or HR role.
            </div>
          </Card>
        </Reveal>
      </div>

      <Reveal delay={0.12} className="mt-12">
        <h2 className="mb-5 text-xl font-semibold tracking-tight text-zinc-100">How a request flows</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          {FLOW.map((s, i) => (
            <div key={s.title} className="relative">
              <Card coreClassName="p-5">
                <div className="mb-4 flex items-center justify-between">
                  <s.icon size={22} weight="light" className="text-zinc-300" />
                  <span className="font-mono text-[11px] text-zinc-600">0{i + 1}</span>
                </div>
                <div className="text-sm font-medium text-zinc-100">{s.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">{s.body}</p>
              </Card>
              {i < FLOW.length - 1 && (
                <ArrowRight
                  size={14}
                  className="absolute -right-2.5 top-1/2 z-10 hidden -translate-y-1/2 text-zinc-600 md:block"
                />
              )}
            </div>
          ))}
        </div>
      </Reveal>

      <Reveal delay={0.16} className="mt-12">
        <h2 className="mb-5 text-xl font-semibold tracking-tight text-zinc-100">Specialists and their tools</h2>
        {loading && !data ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-56" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(data?.agents || [])
              .filter((a) => a.key !== 'supervisor')
              .map((a, i) => {
                const m = agentMeta(a.key);
                return (
                  <motion.div
                    key={a.key}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.7, delay: 0.2 + i * 0.05, ease: EASE }}
                  >
                    <Card className="h-full" coreClassName="h-full p-5">
                      <div className="mb-4 flex items-center gap-3">
                        <div className={cn('grid h-10 w-10 place-items-center rounded-xl ring-1', m.bg, m.ring)}>
                          <m.icon size={20} weight="light" className={m.text} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-zinc-100">{m.name}</div>
                          <div className="truncate text-xs text-zinc-500">{a.description || m.role}</div>
                        </div>
                      </div>
                      <ul className="space-y-1.5">
                        {a.tools.map((t) => (
                          <li key={t.name} className="flex items-start gap-2 rounded-xl bg-slate-900/[0.02] px-3 py-2 ring-1 ring-slate-900/[0.04]">
                            {t.write ? (
                              <PencilSimpleLine size={13} className="mt-0.5 shrink-0 text-amber-300" />
                            ) : (
                              <Eye size={13} className="mt-0.5 shrink-0 text-zinc-500" />
                            )}
                            <div className="min-w-0">
                              <code className="font-mono text-[11.5px] text-zinc-300">{t.name}</code>
                              <p className="line-clamp-2 text-[11px] text-zinc-500">{t.description}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  </motion.div>
                );
              })}
          </div>
        )}
      </Reveal>
    </>
  );
}
