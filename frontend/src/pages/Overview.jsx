import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  UsersThree,
  CalendarCheck,
  AirplaneTilt,
  Briefcase,
  Sparkle,
  Confetti,
  Megaphone,
  BookOpenText,
  Lightning,
} from '@phosphor-icons/react';
import { dashboardAPI, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AGENTS, SUGGESTED_PROMPTS } from '../lib/agents';
import { AXIS, ChartTooltip, GRID, Legend, SERIES, STATUS } from '../lib/chart';
import { cn, fmtDate, fmtRelative, titleCase, useAsync } from '../lib/utils';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  PersonCell,
  Reveal,
  Skeleton,
  StatTile,
  StatusBadge,
} from '../components/ui';
import { AgentOrb } from '../components/ai/ChatParts';

const SURFACE = '#ffffff';

const TREND_SERIES = [
  { key: 'present', label: 'Present', color: STATUS.good },
  { key: 'wfh', label: 'Remote', color: SERIES[3] },
  { key: 'on_leave', label: 'On leave', color: STATUS.warning },
  { key: 'absent', label: 'Absent', color: STATUS.critical },
];

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function AIHero({ data }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const ask = (q) => navigate(`/assistant?q=${encodeURIComponent(q)}`);
  const firstName = (user?.full_name || '').split(' ')[0];

  return (
    <Card className="h-full" coreClassName="relative h-full overflow-hidden p-6 sm:p-8">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent-violet/20 blur-[90px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 right-24 h-64 w-64 rounded-full bg-accent-emerald/10 blur-[90px]" />
      <div className="relative">
        <span className="eyebrow mb-5">
          <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent-emerald" />
          {data.ai_enabled
            ? `Agents online${data.ai_provider === 'ollama' ? ` · ${data.model} (local)` : ''}`
            : 'AI offline — connect a model'}
        </span>
        <h1 className="max-w-xl text-[2rem] font-semibold leading-[1.05] tracking-[-0.04em] text-zinc-50 sm:text-[2.6rem]">
          {greeting()}
          {firstName ? `, ${firstName}` : ''}.
          <br />
          <span className="text-zinc-500">What should the agents look into?</span>
        </h1>

        <button
          onClick={() => navigate('/assistant')}
          className="group mt-7 flex w-full max-w-xl items-center gap-3 rounded-full bg-slate-900/[0.04] py-2 pl-5 pr-2 text-left ring-1 ring-slate-900/[0.08] transition-all duration-500 ease-fluid hover:bg-slate-900/[0.07] hover:ring-slate-900/[0.14]"
        >
          <Sparkle size={18} weight="light" className="text-accent-violet" />
          <span className="flex-1 truncate text-sm text-zinc-500">
            Ask about people, attendance, leave, payroll or policy…
          </span>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-aurora text-white transition-transform duration-500 ease-fluid group-hover:-translate-y-px group-hover:translate-x-0.5">
            <ArrowUpRight size={15} weight="bold" />
          </span>
        </button>

        <div className="mt-4 flex max-w-2xl flex-wrap gap-2">
          {SUGGESTED_PROMPTS.slice(0, 3).map((p) => (
            <button
              key={p}
              onClick={() => ask(p)}
              className="rounded-full bg-slate-900/[0.025] px-3.5 py-1.5 text-xs text-zinc-400 ring-1 ring-slate-900/[0.06] transition-all duration-500 ease-fluid hover:-translate-y-px hover:text-zinc-100"
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    </Card>
  );
}

function AgentStatus({ data }) {
  const navigate = useNavigate();
  const specialists = Object.entries(AGENTS).filter(([k]) => k !== 'supervisor');
  return (
    <Card className="h-full" coreClassName="flex h-full flex-col p-6">
      <div className="mb-5 flex items-center gap-3">
        <AgentOrb size={38} active={data.ai_enabled} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium text-zinc-100">Agent network</div>
          <div className="truncate font-mono text-[11px] text-zinc-500">{data.model}</div>
        </div>
        <button
          onClick={() => navigate('/agents')}
          aria-label="Open agent network"
          className="grid h-8 w-8 place-items-center rounded-full bg-slate-900/[0.05] text-zinc-400 transition-all duration-500 ease-fluid hover:-translate-y-px hover:text-zinc-100"
        >
          <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {specialists.map(([key, a]) => (
          <div
            key={key}
            title={a.name}
            className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900/[0.02] py-3 ring-1 ring-slate-900/[0.05]"
          >
            <a.icon size={20} weight="light" className={a.text} />
            <span className="text-[10px] text-zinc-500">{a.name.split(' ')[0]}</span>
          </div>
        ))}
      </div>
      <div className="mt-auto grid grid-cols-2 gap-3 pt-5 text-xs">
        <div className="rounded-2xl bg-slate-900/[0.02] p-3 ring-1 ring-slate-900/[0.05]">
          <div className="flex items-center gap-1.5 text-zinc-500">
            <BookOpenText size={13} /> Documents
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-100">{data.documents_indexed}</div>
        </div>
        <div className="rounded-2xl bg-slate-900/[0.02] p-3 ring-1 ring-slate-900/[0.05]">
          <div className="flex items-center gap-1.5 text-zinc-500">
            <Lightning size={13} /> Chunks indexed
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-100">{data.chunks_indexed}</div>
        </div>
      </div>
    </Card>
  );
}

function AttendanceTrend({ rows }) {
  const data = rows.map((r) => ({ ...r, label: fmtDate(r.date, { day: 'numeric', month: 'short' }) }));
  return (
    <Card className="h-full" coreClassName="h-full p-5 sm:p-6">
      <CardHeader
        icon={CalendarCheck}
        title="Attendance, last 14 working days"
        subtitle="Headcount by status per day"
        action={<Legend items={TREND_SERIES.map((s) => ({ label: s.label, color: s.color }))} />}
        className="flex-col sm:flex-row"
      />
      {data.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No attendance yet" message="Mark attendance to see trends." />
      ) : (
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, left: -24, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'rgba(15,23,42,0.03)' }} content={<ChartTooltip />} />
              {TREND_SERIES.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  stackId="a"
                  fill={s.color}
                  stroke={SURFACE}
                  strokeWidth={2}
                  radius={i === TREND_SERIES.length - 1 ? [4, 4, 0, 0] : 0}
                  maxBarSize={28}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

function HorizontalBars({ title, subtitle, icon, rows, labelKey, valueKey, empty }) {
  return (
    <Card className="h-full" coreClassName="h-full p-5 sm:p-6">
      <CardHeader icon={icon} title={title} subtitle={subtitle} />
      {rows.length === 0 ? (
        <EmptyState icon={icon} title={empty} />
      ) : (
        <div style={{ height: Math.max(160, rows.length * 38) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 32, left: 0, bottom: 0 }} barCategoryGap="28%">
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis
                type="category"
                dataKey={labelKey}
                tick={{ ...AXIS, fill: '#475569' }}
                axisLine={false}
                tickLine={false}
                width={96}
              />
              <Tooltip cursor={{ fill: 'rgba(15,23,42,0.03)' }} content={<ChartTooltip />} />
              <Bar dataKey={valueKey} name="Count" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={18}>
                <LabelList dataKey={valueKey} position="right" style={{ fontSize: 11, fill: '#334155' }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

function PendingLeaves({ rows }) {
  const navigate = useNavigate();
  return (
    <Card className="h-full" coreClassName="h-full p-5 sm:p-6">
      <CardHeader
        icon={AirplaneTilt}
        title="Recent leave requests"
        action={
          <button onClick={() => navigate('/leave')} className="text-xs text-zinc-500 transition-colors duration-300 ease-fluid hover:text-zinc-200">
            View all
          </button>
        }
      />
      {rows.length === 0 ? (
        <EmptyState icon={AirplaneTilt} title="No requests" />
      ) : (
        <ul className="space-y-3.5 text-sm">
          {rows.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3">
              <PersonCell
                name={l.employee_name}
                sub={`${l.leave_type_name} · ${fmtDate(l.start_date, { day: 'numeric', month: 'short' })}–${fmtDate(l.end_date, { day: 'numeric', month: 'short' })}`}
              />
              <StatusBadge status={l.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Upcoming({ holidays, announcements }) {
  return (
    <Card className="h-full" coreClassName="h-full p-5 sm:p-6">
      <CardHeader icon={Confetti} title="Coming up" />
      <ul className="space-y-3">
        {holidays.slice(0, 3).map((h) => {
          const d = new Date(`${h.date}T00:00:00`);
          return (
            <li key={h.date} className="flex items-center gap-3">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-slate-900/[0.03] text-center ring-1 ring-slate-900/[0.06]">
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                    {d.toLocaleDateString('en', { month: 'short' })}
                  </div>
                  <div className="text-sm font-semibold leading-none text-zinc-100">{d.getDate()}</div>
                </div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm text-zinc-200">{h.name}</div>
                <div className="text-xs text-zinc-500">{d.toLocaleDateString('en', { weekday: 'long' })}</div>
              </div>
            </li>
          );
        })}
        {holidays.length === 0 && <li className="text-sm text-zinc-500">No upcoming holidays.</li>}
      </ul>
      {announcements.length > 0 && (
        <>
          <div className="my-4 h-px bg-slate-900/[0.05]" />
          <ul className="space-y-2.5">
            {announcements.slice(0, 2).map((a) => (
              <li key={a.id} className="flex items-start gap-2.5">
                <Megaphone size={15} weight="light" className="mt-0.5 shrink-0 text-zinc-500" />
                <div className="min-w-0">
                  <div className="truncate text-sm text-zinc-200">{a.title}</div>
                  <div className="text-xs text-zinc-500">{fmtRelative(a.created_at)}</div>
                </div>
                {a.priority === 'important' && <Badge tone="amber">Important</Badge>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
      <Skeleton className="h-[320px] md:col-span-8" />
      <Skeleton className="h-[320px] md:col-span-4" />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-[130px] md:col-span-3" />
      ))}
      <Skeleton className="h-[340px] md:col-span-8" />
      <Skeleton className="h-[340px] md:col-span-4" />
    </div>
  );
}

export default function Overview() {
  const { data, loading, error, reload } = useAsync(() => dashboardAPI.overview(), []);

  if (loading && !data) return <OverviewSkeleton />;
  if (error) return <ErrorState message={errorMessage(error)} onRetry={reload} />;

  const tiles = [
    {
      label: 'Headcount',
      value: data.headcount,
      sub: `${data.active} active`,
      icon: UsersThree,
      accent: 'text-accent-indigo',
    },
    {
      label: 'Present today',
      value: data.present_today,
      sub: `${data.attendance_rate_30d}% attendance (30d)`,
      icon: CalendarCheck,
      accent: 'text-accent-emerald',
    },
    {
      label: 'Pending leave',
      value: data.pending_leaves,
      sub: `${data.on_leave_today} on leave today`,
      icon: AirplaneTilt,
      accent: 'text-accent-cyan',
    },
    {
      label: 'Open roles',
      value: data.open_positions,
      sub: `${data.candidates_in_pipeline} in pipeline`,
      icon: Briefcase,
      accent: 'text-accent-rose',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
      <Reveal className="md:col-span-8">
        <AIHero data={data} />
      </Reveal>
      <Reveal delay={0.08} className="md:col-span-4">
        <AgentStatus data={data} />
      </Reveal>

      {tiles.map((t, i) => (
        <div key={t.label} className="md:col-span-6 xl:col-span-3">
          <StatTile {...t} delay={0.12 + i * 0.05} />
        </div>
      ))}

      <Reveal delay={0.2} className="md:col-span-12 xl:col-span-8">
        <AttendanceTrend rows={data.attendance_trend} />
      </Reveal>
      <Reveal delay={0.25} className="md:col-span-6 xl:col-span-4">
        <HorizontalBars
          title="Headcount by department"
          icon={UsersThree}
          rows={data.department_breakdown}
          labelKey="name"
          valueKey="count"
          empty="No departments yet"
        />
      </Reveal>

      <Reveal delay={0.3} className="md:col-span-6 xl:col-span-4">
        <HorizontalBars
          title="Hiring funnel"
          subtitle="Candidates in open roles, by stage"
          icon={Briefcase}
          rows={data.hiring_funnel.map((f) => ({ ...f, stage: titleCase(f.stage) }))}
          labelKey="stage"
          valueKey="count"
          empty="No candidates yet"
        />
      </Reveal>
      <Reveal delay={0.35} className={cn('md:col-span-6 xl:col-span-4')}>
        <PendingLeaves rows={data.recent_leaves} />
      </Reveal>
      <Reveal delay={0.4} className="md:col-span-6 xl:col-span-4">
        <Upcoming holidays={data.upcoming_holidays} announcements={data.announcements} />
      </Reveal>
    </div>
  );
}
