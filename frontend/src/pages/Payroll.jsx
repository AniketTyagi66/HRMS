import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  CalendarBlank,
  CheckCircle,
  Coins,
  Lightning,
  Receipt,
  UsersThree,
  Wallet,
} from '@phosphor-icons/react';
import { errorMessage, payrollAPI } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AXIS, ChartTooltip, GRID, Legend, SERIES } from '../lib/chart';
import { cn, fmtCompactMoney, fmtDate, fmtMoney, useAsync } from '../lib/utils';
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  EASE,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  PersonCell,
  Reveal,
  Skeleton,
  StatTile,
  StatusBadge,
  Tabs,
} from '../components/ui';

/* ------------------------------------------------------------------ helpers */
const num = (v) => Number(v || 0);

/** 'YYYY-MM' -> 'Nov 2026' (or 'November 2026' with long=true). */
function fmtPeriod(p, long = false) {
  if (!p || !/^\d{4}-\d{2}$/.test(p)) return p || '—';
  const [y, m] = p.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: long ? 'long' : 'short',
    year: 'numeric',
  });
}

function currentPeriod() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ payslip modal body */
function PayslipLine({ label, value, muted }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <span className={muted ? 'text-zinc-500' : 'text-zinc-400'}>{label}</span>
      <span className="font-mono tabular-nums text-zinc-200">{fmtMoney(value)}</span>
    </div>
  );
}

function PayslipView({ slip }) {
  const earnings = [
    ['Basic salary', slip.basic],
    ['House rent allowance', slip.hra],
    ['Other allowances', slip.allowances],
  ];
  const deductions = [
    ['Provident fund', slip.provident_fund],
    ['Income tax (TDS)', slip.tax],
    ['Loss of pay', slip.lop_deduction],
  ];
  const totalDeductions = deductions.reduce((s, [, v]) => s + num(v), 0);
  const lopDays = Math.max(0, num(slip.working_days) - num(slip.paid_days));

  return (
    <div className="space-y-5">
      {/* identity */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Avatar name={slip.employee_name || 'You'} size={48} />
          <div className="min-w-0">
            <div className="truncate text-base font-semibold tracking-tight text-zinc-50">
              {slip.employee_name || 'Employee'}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
              {slip.employee_code && <span className="font-mono">{slip.employee_code}</span>}
              {slip.employee_code && slip.department_name && <span className="text-zinc-700">/</span>}
              {slip.department_name && <span>{slip.department_name}</span>}
            </div>
          </div>
        </div>
        <span className="eyebrow self-start sm:self-center">
          <CalendarBlank size={12} weight="light" /> {fmtPeriod(slip.period, true)}
        </span>
      </div>

      {/* attendance strip */}
      <div className="grid grid-cols-3 gap-2">
        {[
          ['Working days', slip.working_days],
          ['Paid days', num(slip.paid_days)],
          ['LOP days', lopDays],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-slate-900/[0.025] px-4 py-3 ring-1 ring-slate-900/[0.06]">
            <div className="text-[10px] uppercase tracking-[0.14em] text-zinc-600">{k}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums tracking-tight text-zinc-100">{v}</div>
          </div>
        ))}
      </div>

      {/* earnings vs deductions */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl bg-slate-900/[0.02] p-4 ring-1 ring-slate-900/[0.06]">
          <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-emerald" /> Earnings
          </div>
          <div className="divide-y divide-slate-900/[0.04]">
            {earnings.map(([k, v]) => (
              <PayslipLine key={k} label={k} value={v} />
            ))}
          </div>
          <div className="mt-2 flex items-baseline justify-between rounded-xl bg-slate-900/[0.03] px-3 py-2.5 text-sm">
            <span className="font-medium text-zinc-300">Gross earnings</span>
            <span className="font-mono font-medium tabular-nums text-zinc-50">{fmtMoney(slip.gross)}</span>
          </div>
        </div>
        <div className="rounded-2xl bg-slate-900/[0.02] p-4 ring-1 ring-slate-900/[0.06]">
          <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-rose-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-rose" /> Deductions
          </div>
          <div className="divide-y divide-slate-900/[0.04]">
            {deductions.map(([k, v]) => (
              <PayslipLine key={k} label={k} value={v} muted={num(v) === 0} />
            ))}
          </div>
          <div className="mt-2 flex items-baseline justify-between rounded-xl bg-slate-900/[0.03] px-3 py-2.5 text-sm">
            <span className="font-medium text-zinc-300">Total deductions</span>
            <span className="font-mono font-medium tabular-nums text-zinc-50">{fmtMoney(totalDeductions)}</span>
          </div>
        </div>
      </div>

      {/* net pay */}
      <div className="relative overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-accent-violet/[0.12] via-accent-indigo/[0.06] to-transparent p-5 ring-1 ring-accent-violet/20">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-accent-violet/20 blur-3xl"
        />
        <div className="relative flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-400">Net pay</div>
            <div className="mt-2 text-4xl font-semibold tracking-[-0.04em] text-zinc-50 tabular-nums md:text-5xl">
              {fmtMoney(slip.net)}
            </div>
          </div>
          <div className="text-xs text-zinc-500">
            {fmtMoney(slip.gross)} gross − {fmtMoney(totalDeductions)} deductions
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ runs (HR) */
function RunsChart({ runs }) {
  const data = useMemo(
    () =>
      [...runs]
        .sort((a, b) => a.period.localeCompare(b.period))
        .slice(-12)
        .map((r) => ({ period: fmtPeriod(r.period), net: num(r.total_net), gross: num(r.total_gross) })),
    [runs],
  );
  return (
    <div className="h-[240px]">
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="payroll-net" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.35} />
              <stop offset="100%" stopColor={SERIES[0]} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="payroll-gross" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES[1]} stopOpacity={0.14} />
              <stop offset="100%" stopColor={SERIES[1]} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="period"
            tick={AXIS}
            axisLine={false}
            tickLine={false}
            dy={6}
          />
          <YAxis
            tick={AXIS}
            axisLine={false}
            tickLine={false}
            width={56}
            tickFormatter={fmtCompactMoney}
          />
          <Tooltip content={<ChartTooltip formatter={fmtMoney} />} cursor={{ stroke: 'rgba(15,23,42,0.1)' }} />
          <Area
            type="monotone"
            dataKey="gross"
            name="Gross"
            stroke={SERIES[1]}
            strokeWidth={1.5}
            fill="url(#payroll-gross)"
          />
          <Area
            type="monotone"
            dataKey="net"
            name="Net"
            stroke={SERIES[0]}
            strokeWidth={2}
            fill="url(#payroll-net)"
            activeDot={{ r: 4, fill: SERIES[0], stroke: '#0a0a0f', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function RunDetail({ run, onBack, onMarkPaid, marking, onOpenSlip }) {
  const slips = useAsync(() => payrollAPI.payslips(run.id), [run.id]);
  const rows = slips.data || [];
  const totals = useMemo(
    () =>
      rows.reduce(
        (t, s) => ({
          gross: t.gross + num(s.gross),
          pf: t.pf + num(s.provident_fund),
          tax: t.tax + num(s.tax),
          lop: t.lop + num(s.lop_deduction),
          net: t.net + num(s.net),
        }),
        { gross: 0, pf: 0, tax: 0, lop: 0, net: 0 },
      ),
    [rows],
  );

  return (
    <Card coreClassName="p-3 sm:p-4">
      <div className="mb-4 flex flex-col gap-3 px-1 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>
            All runs
          </Button>
          <div className="h-5 w-px bg-slate-900/[0.08]" />
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-[15px] font-medium tracking-tight text-zinc-100">{fmtPeriod(run.period, true)}</h3>
              <StatusBadge status={run.status} />
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              {run.employee_count} payslips · processed {fmtDate(run.created_at)}
              {run.paid_at && ` · paid ${fmtDate(run.paid_at)}`}
            </p>
          </div>
        </div>
        {run.status !== 'paid' && (
          <Button variant="success" size="sm" icon={CheckCircle} loading={marking} onClick={onMarkPaid}>
            Mark as paid
          </Button>
        )}
      </div>

      {slips.loading && !slips.data ? (
        <LoadingBlock rows={6} />
      ) : slips.error ? (
        <ErrorState message={errorMessage(slips.error)} onRetry={slips.reload} />
      ) : rows.length === 0 ? (
        <EmptyState icon={Receipt} title="No payslips in this run" message="No active employees were found for the period." />
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Department</th>
                <th className="text-right">Paid days</th>
                <th className="text-right">Gross</th>
                <th className="text-right">PF</th>
                <th className="text-right">Tax</th>
                <th className="text-right">LOP</th>
                <th className="text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="cursor-pointer" onClick={() => onOpenSlip(s)}>
                  <td>
                    <PersonCell name={s.employee_name || `#${s.employee_id}`} sub={s.employee_code} />
                  </td>
                  <td className="text-zinc-400">{s.department_name || '—'}</td>
                  <td className="text-right tabular-nums text-zinc-400">
                    {num(s.paid_days)}
                    <span className="text-zinc-600">/{s.working_days}</span>
                  </td>
                  <td className="text-right font-mono tabular-nums">{fmtMoney(s.gross)}</td>
                  <td className="text-right font-mono tabular-nums text-zinc-500">{fmtMoney(s.provident_fund)}</td>
                  <td className="text-right font-mono tabular-nums text-zinc-500">{fmtMoney(s.tax)}</td>
                  <td
                    className={cn(
                      'text-right font-mono tabular-nums',
                      num(s.lop_deduction) > 0 ? 'text-rose-300/80' : 'text-zinc-600',
                    )}
                  >
                    {fmtMoney(s.lop_deduction)}
                  </td>
                  <td className="text-right font-mono font-medium tabular-nums text-zinc-50">{fmtMoney(s.net)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-900/[0.025] text-sm">
                <td className="rounded-l-xl px-4 py-3.5 font-medium text-zinc-200" colSpan={3}>
                  Total · {rows.length} employees
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums text-zinc-200">
                  {fmtMoney(totals.gross)}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums text-zinc-400">
                  {fmtMoney(totals.pf)}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums text-zinc-400">
                  {fmtMoney(totals.tax)}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums text-zinc-400">
                  {fmtMoney(totals.lop)}
                </td>
                <td className="whitespace-nowrap rounded-r-xl px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-zinc-50">
                  {fmtMoney(totals.net)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}

function RunsPanel({ runs, onOpenSlip }) {
  const [selectedId, setSelectedId] = useState(null);
  const [marking, setMarking] = useState(false);
  const list = runs.data || [];
  const selected = list.find((r) => r.id === selectedId) || null;

  const sorted = useMemo(() => [...list].sort((a, b) => b.period.localeCompare(a.period)), [list]);
  const latest = sorted[0];
  const ytdYear = String(new Date().getFullYear());
  const ytdNet = list.filter((r) => r.period.startsWith(ytdYear)).reduce((s, r) => s + num(r.total_net), 0);
  const unpaid = list.filter((r) => r.status !== 'paid').length;

  const markPaid = async () => {
    if (!selected) return;
    setMarking(true);
    try {
      await payrollAPI.markPaid(selected.id);
      toast.success(`${fmtPeriod(selected.period, true)} marked as paid`);
      runs.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setMarking(false);
    }
  };

  if (runs.loading && !runs.data) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[124px] rounded-[1.75rem]" />
          ))}
        </div>
        <Skeleton className="h-[320px] rounded-[1.75rem]" />
      </div>
    );
  }
  if (runs.error) {
    return (
      <Card>
        <ErrorState message={errorMessage(runs.error)} onRetry={runs.reload} />
      </Card>
    );
  }
  if (list.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={Wallet}
          title="No payroll runs yet"
          message="Run payroll for a month to generate payslips for every active employee."
        />
      </Card>
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {selected ? (
        <motion.div
          key={`run-${selected.id}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.45, ease: EASE }}
        >
          <RunDetail
            run={selected}
            onBack={() => setSelectedId(null)}
            onMarkPaid={markPaid}
            marking={marking}
            onOpenSlip={onOpenSlip}
          />
        </motion.div>
      ) : (
        <motion.div
          key="runs"
          className="space-y-4"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.45, ease: EASE }}
        >
          <div className="grid gap-4 md:grid-cols-3">
            <StatTile
              label="Latest net payout"
              value={fmtCompactMoney(latest?.total_net)}
              sub={latest ? `${fmtPeriod(latest.period, true)} · ${latest.employee_count} employees` : undefined}
              icon={Coins}
              accent="text-accent-violet"
            />
            <StatTile
              label={`Net paid in ${ytdYear}`}
              value={fmtCompactMoney(ytdNet)}
              sub={`${list.filter((r) => r.period.startsWith(ytdYear)).length} runs this year`}
              icon={Wallet}
              accent="text-accent-emerald"
              delay={0.05}
            />
            <StatTile
              label="Awaiting payment"
              value={unpaid}
              sub={unpaid ? 'Processed runs not yet marked paid' : 'Every run is settled'}
              icon={UsersThree}
              accent="text-accent-amber"
              delay={0.1}
            />
          </div>

          <Reveal delay={0.1}>
            <Card>
              <CardHeader
                title="Payroll trend"
                subtitle="Net vs gross payout, last 12 runs"
                icon={Coins}
                action={
                  <Legend
                    items={[
                      { label: 'Net', color: SERIES[0] },
                      { label: 'Gross', color: SERIES[1] },
                    ]}
                  />
                }
              />
              <RunsChart runs={list} />
            </Card>
          </Reveal>

          <Reveal delay={0.15}>
            <Card coreClassName="p-3 sm:p-4">
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Status</th>
                      <th className="text-right">Employees</th>
                      <th className="text-right">Gross</th>
                      <th className="text-right">Net</th>
                      <th>Processed</th>
                      <th>Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((r) => (
                      <tr key={r.id} className="cursor-pointer" onClick={() => setSelectedId(r.id)}>
                        <td>
                          <div className="flex items-center gap-3">
                            <div className="grid h-8 w-8 place-items-center rounded-xl bg-slate-900/[0.04] ring-1 ring-slate-900/[0.06]">
                              <CalendarBlank size={15} weight="light" className="text-zinc-400" />
                            </div>
                            <div>
                              <div className="font-medium text-zinc-100">{fmtPeriod(r.period, true)}</div>
                              <div className="font-mono text-[11px] text-zinc-600">{r.period}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="text-right tabular-nums text-zinc-400">{r.employee_count}</td>
                        <td className="text-right font-mono tabular-nums text-zinc-400">{fmtMoney(r.total_gross)}</td>
                        <td className="text-right font-mono font-medium tabular-nums text-zinc-50">
                          {fmtMoney(r.total_net)}
                        </td>
                        <td className="text-zinc-400">{fmtDate(r.created_at)}</td>
                        <td className="text-zinc-400">{r.paid_at ? fmtDate(r.paid_at) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </Reveal>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ my payslips */
function MyPayslips({ hasEmployee, onOpenSlip }) {
  const mine = useAsync(() => (hasEmployee ? payrollAPI.myPayslips() : Promise.resolve([])), [hasEmployee]);
  const rows = useMemo(
    () => [...(mine.data || [])].sort((a, b) => (b.period || '').localeCompare(a.period || '')),
    [mine.data],
  );

  if (!hasEmployee) {
    return (
      <Card>
        <EmptyState
          icon={Receipt}
          title="No employee record linked"
          message="Your login isn’t attached to an employee profile, so there are no payslips to show."
        />
      </Card>
    );
  }

  return (
    <Card coreClassName="p-3 sm:p-4">
      {mine.loading && !mine.data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[132px] rounded-2xl" />
          ))}
        </div>
      ) : mine.error ? (
        <ErrorState message={errorMessage(mine.error)} onRetry={mine.reload} />
      ) : rows.length === 0 ? (
        <EmptyState icon={Receipt} title="No payslips yet" message="Payslips appear here once HR runs payroll for a month." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s, i) => (
            <motion.button
              key={s.id}
              type="button"
              onClick={() => onOpenSlip(s)}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: Math.min(i, 8) * 0.04, ease: EASE }}
              className="group rounded-2xl bg-slate-900/[0.02] p-4 text-left ring-1 ring-slate-900/[0.06] transition-all duration-500 ease-fluid hover:-translate-y-0.5 hover:bg-slate-900/[0.04] hover:ring-slate-900/[0.1]"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-200">{fmtPeriod(s.period, true)}</span>
                <Receipt
                  size={18}
                  weight="light"
                  className="text-zinc-600 transition-colors duration-500 ease-fluid group-hover:text-accent-violet"
                />
              </div>
              <div className="mt-4 text-[11px] uppercase tracking-[0.14em] text-zinc-600">Net pay</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] text-zinc-50">
                {fmtMoney(s.net)}
              </div>
              <div className="mt-2 flex items-center gap-3 text-xs text-zinc-500">
                <span>Gross {fmtMoney(s.gross)}</span>
                <span className="text-zinc-700">·</span>
                <span>
                  {num(s.paid_days)}/{s.working_days} days
                </span>
              </div>
            </motion.button>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */
export default function Payroll() {
  const { isHR, user } = useAuth();
  const hasEmployee = Boolean(user?.employee_id);
  const [tab, setTab] = useState(isHR ? 'runs' : 'mine');
  const [slip, setSlip] = useState(null);
  const [runOpen, setRunOpen] = useState(false);
  const [period, setPeriod] = useState(currentPeriod());
  const [running, setRunning] = useState(false);

  const runs = useAsync(() => (isHR ? payrollAPI.runs() : Promise.resolve([])), [isHR]);

  const runPayroll = async (e) => {
    e.preventDefault();
    setRunning(true);
    try {
      const run = await payrollAPI.run(period);
      toast.success(`Payroll processed for ${fmtPeriod(run.period, true)}`, {
        description: `${run.employee_count} payslips · ${fmtMoney(run.total_net)} net`,
      });
      setRunOpen(false);
      setTab('runs');
      runs.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const activeTab = isHR ? tab : 'mine';

  return (
    <>
      <PageHeader
        eyebrow="Compensation"
        title="Payroll"
        description={
          isHR
            ? 'Process monthly payroll, review every payslip and settle runs — attendance and leave are already factored in.'
            : 'Your monthly payslips, with a clear breakdown of earnings and deductions.'
        }
        actions={
          isHR && (
            <Button variant="primary" icon={Lightning} onClick={() => setRunOpen(true)}>
              Run payroll
            </Button>
          )
        }
      />

      {isHR && (
        <Reveal delay={0.03} className="mb-5">
          <Tabs
            tabs={[
              { value: 'runs', label: 'Payroll runs', count: runs.data?.length },
              { value: 'mine', label: 'My payslips' },
            ]}
            value={activeTab}
            onChange={setTab}
          />
        </Reveal>
      )}

      <Reveal delay={0.05}>
        {activeTab === 'runs' ? (
          <RunsPanel runs={runs} onOpenSlip={setSlip} />
        ) : (
          <MyPayslips hasEmployee={hasEmployee} onOpenSlip={setSlip} />
        )}
      </Reveal>

      <Modal open={!!slip} onClose={() => setSlip(null)} title="Payslip" size="lg">
        {slip && <PayslipView slip={slip} />}
      </Modal>

      <Modal
        open={runOpen}
        onClose={() => setRunOpen(false)}
        title="Run payroll"
        description="Computes payslips for every active employee, using attendance and approved leave for the month."
        size="sm"
      >
        <form onSubmit={runPayroll} className="space-y-4">
          <Field label="Pay period" hint="Each month can only be processed once.">
            <Input type="month" required value={period} onChange={(e) => setPeriod(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="ghost" onClick={() => setRunOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={running} disabled={!period}>
              Process {period ? fmtPeriod(period) : ''}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
