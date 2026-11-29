import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, EnvelopeSimple, LockSimple } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { useAuth } from '../lib/auth';
import { errorMessage } from '../lib/api';
import { AGENTS } from '../lib/agents';
import { Button, EASE } from '../components/ui';
import { cn } from '../lib/utils';

const DEMO = [
  { role: 'Admin', email: 'admin@nexus.io' },
  { role: 'HR', email: 'hr@nexus.io' },
  { role: 'Manager', email: 'manager@nexus.io' },
  { role: 'Employee', email: 'employee@nexus.io' },
];
const DEMO_PASSWORD = 'Demo@1234';

/** Orbiting agent constellation — the hero visual for the AI-native positioning. */
function AgentConstellation() {
  const specialists = Object.entries(AGENTS).filter(([k]) => k !== 'supervisor');
  const Core = AGENTS.supervisor.icon;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[420px]">
      {[1, 0.72, 0.44].map((s, i) => (
        <div
          key={i}
          className="absolute inset-0 m-auto rounded-full ring-1 ring-slate-900/[0.05]"
          style={{ width: `${s * 100}%`, height: `${s * 100}%` }}
        />
      ))}
      <motion.div
        className="absolute inset-0"
        animate={{ rotate: 360 }}
        transition={{ duration: 80, repeat: Infinity, ease: 'linear' }}
      >
        {specialists.map(([key, a], i) => {
          const angle = (i / specialists.length) * Math.PI * 2;
          const r = 36;
          const Icon = a.icon;
          return (
            <motion.div
              key={key}
              className="absolute"
              style={{ left: `${50 + r * Math.cos(angle)}%`, top: `${50 + r * Math.sin(angle)}%` }}
              animate={{ rotate: -360 }}
              transition={{ duration: 80, repeat: Infinity, ease: 'linear' }}
            >
              <div
                className={cn(
                  '-translate-x-1/2 -translate-y-1/2 rounded-2xl bg-ink-900/90 p-2.5 ring-1',
                  a.ring,
                  a.glow,
                )}
              >
                <Icon size={22} weight="light" className={a.text} />
              </div>
            </motion.div>
          );
        })}
      </motion.div>
      <div className="absolute inset-0 m-auto h-24 w-24">
        <div className="absolute inset-0 animate-[spin_6s_linear_infinite] rounded-full bg-[conic-gradient(from_0deg,#38bdf8,#22d3ee,#2dd4bf,#38bdf8)] opacity-70 blur-xl" />
        <div className="absolute inset-[3px] grid place-items-center rounded-full bg-ink-900 ring-1 ring-slate-900/10">
          <Core size={34} weight="light" className="text-zinc-100" />
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email, password);
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      toast.error(errorMessage(err, 'Sign in failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grain relative min-h-[100dvh] overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 top-[-10%] h-[620px] w-[620px] animate-orb-drift rounded-full bg-accent-violet/[0.13] blur-[140px]" />
        <div
          className="absolute bottom-[-20%] right-[-10%] h-[560px] w-[560px] animate-orb-drift rounded-full bg-accent-emerald/[0.09] blur-[140px]"
          style={{ animationDelay: '-9s' }}
        />
      </div>

      <div className="relative z-10 mx-auto grid min-h-[100dvh] max-w-[1280px] items-center gap-12 px-4 py-12 sm:px-8 lg:grid-cols-[1.15fr_1fr] lg:gap-20">
        <motion.div
          initial={{ opacity: 0, y: 24, filter: 'blur(8px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 1, ease: EASE }}
          className="hidden lg:block"
        >
          <span className="eyebrow mb-6">
            <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent-emerald" />
            Multi-agent · RAG · Live HR data
          </span>
          <h1 className="text-[3.6rem] font-semibold leading-[0.98] tracking-[-0.045em] text-zinc-50">
            HR that <span className="text-gradient">thinks</span>
            <br />
            with you.
          </h1>
          <p className="mt-6 max-w-md text-[15px] leading-relaxed text-zinc-400">
            Seven specialist agents coordinate over your people, attendance, leave, payroll and hiring
            data — and answer policy questions straight from your own handbook, with citations.
          </p>
          <div className="mt-10 max-w-[380px]">
            <AgentConstellation />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 32 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.15, ease: EASE }}
          className="mx-auto w-full max-w-[440px]"
        >
          <div className="bezel">
            <div className="bezel-core p-7 sm:p-9">
              <div className="mb-8">
                <div className="mb-6 flex items-center gap-2.5 lg:hidden">
                  <div className="h-2 w-2 rounded-full bg-accent-emerald" />
                  <span className="text-sm font-semibold tracking-tight text-zinc-100">Nexus HRMS</span>
                </div>
                <h2 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-50">Welcome back</h2>
                <p className="mt-1.5 text-sm text-zinc-500">Sign in to your workspace.</p>
              </div>

              <form onSubmit={submit} className="space-y-4">
                <label className="block">
                  <span className="label">Work email</span>
                  <div className="relative">
                    <EnvelopeSimple
                      size={16}
                      weight="light"
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
                    />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="field pl-10"
                      placeholder="you@company.com"
                    />
                  </div>
                </label>
                <label className="block">
                  <span className="label">Password</span>
                  <div className="relative">
                    <LockSimple
                      size={16}
                      weight="light"
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
                    />
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="field pl-10"
                      placeholder="••••••••"
                    />
                  </div>
                </label>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={loading}
                  trailing={ArrowRight}
                  className="mt-2 w-full"
                >
                  Sign in
                </Button>
              </form>

              <div className="mt-8 border-t border-slate-900/[0.05] pt-6">
                <div className="mb-3 text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-600">
                  Demo workspaces
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {DEMO.map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      onClick={() => {
                        setEmail(d.email);
                        setPassword(DEMO_PASSWORD);
                      }}
                      className="rounded-xl bg-slate-900/[0.025] px-3 py-2.5 text-left ring-1 ring-slate-900/[0.06] transition-all duration-500 ease-fluid hover:-translate-y-px hover:bg-slate-900/[0.05]"
                    >
                      <div className="text-[13px] font-medium text-zinc-200">{d.role}</div>
                      <div className="truncate text-[11px] text-zinc-500">{d.email}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
