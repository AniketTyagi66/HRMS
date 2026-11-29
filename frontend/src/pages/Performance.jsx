import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  ChartBar,
  ClipboardText,
  PencilLine,
  Star,
  Target,
  ThumbsUp,
  TrendUp,
  Trophy,
} from '@phosphor-icons/react';
import { employeeAPI, errorMessage, performanceAPI } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AXIS, ChartTooltip, GRID, SERIES } from '../lib/chart';
import { cn, fmtDate, useAsync } from '../lib/utils';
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
  Modal,
  PageHeader,
  Reveal,
  Select,
  Skeleton,
  StatTile,
  StatusBadge,
  Textarea,
} from '../components/ui';

const RATING_LABEL = {
  1: 'Needs improvement',
  2: 'Below expectations',
  3: 'Meets expectations',
  4: 'Exceeds expectations',
  5: 'Outstanding',
};

function defaultPeriod() {
  const d = new Date();
  return `${d.getFullYear()}-H${d.getMonth() < 6 ? 1 : 2}`;
}

/* ------------------------------------------------------------------ stars */
function Stars({ value, onChange, size = 14 }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <div className="flex items-center gap-0.5" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= shown;
        const icon = <Star size={size} weight={on ? 'fill' : 'light'} />;
        const cls = cn('transition-all duration-300 ease-fluid', on ? 'text-amber-300' : 'text-zinc-700');
        return onChange ? (
          <button
            key={n}
            type="button"
            aria-label={`${n} — ${RATING_LABEL[n]}`}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(n)}
            className={cn(cls, 'p-0.5 hover:scale-110 active:scale-95')}
          >
            {icon}
          </button>
        ) : (
          <span key={n} className={cls}>
            {icon}
          </span>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ review card */
function ReviewSection({ icon: Icon, label, text, tone }) {
  return (
    <div>
      <div className={cn('mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.14em]', tone)}>
        <Icon size={13} weight="light" /> {label}
      </div>
      <p className={cn('whitespace-pre-line text-sm leading-relaxed', text ? 'text-zinc-300' : 'italic text-zinc-600')}>
        {text || 'Not recorded'}
      </p>
    </div>
  );
}

function ReviewCard({ r, index }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: Math.min(index, 8) * 0.05, ease: EASE }}
    >
      <Card className="h-full">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={r.employee_name || `#${r.employee_id}`} size={40} />
            <div className="min-w-0">
              <div className="truncate font-medium text-zinc-100">{r.employee_name || `Employee #${r.employee_id}`}</div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
                <span className="font-mono">{r.period}</span>
                <span className="text-zinc-700">·</span>
                <span>{fmtDate(r.created_at)}</span>
              </div>
            </div>
          </div>
          {r.status && <StatusBadge status={r.status} />}
        </div>

        <div className="mb-5 flex items-center justify-between rounded-2xl bg-slate-900/[0.025] px-4 py-3 ring-1 ring-slate-900/[0.05]">
          <div>
            <Stars value={r.rating} size={16} />
            <div className="mt-1 text-xs text-zinc-500">{RATING_LABEL[r.rating] || '—'}</div>
          </div>
          <div className="text-3xl font-semibold tabular-nums tracking-[-0.04em] text-zinc-50">
            {r.rating}
            <span className="text-base font-normal text-zinc-600">/5</span>
          </div>
        </div>

        <div className="space-y-4">
          <ReviewSection icon={Target} label="Goals" text={r.goals} tone="text-accent-violet/80" />
          <ReviewSection icon={ThumbsUp} label="Strengths" text={r.strengths} tone="text-emerald-300/80" />
          <ReviewSection icon={TrendUp} label="Areas to improve" text={r.improvements} tone="text-amber-300/80" />
        </div>
      </Card>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ form */
function ReviewForm({ employees, loadingEmployees, onSubmit, onCancel, saving }) {
  const [form, setForm] = useState({
    employee_id: '',
    period: defaultPeriod(),
    rating: 0,
    goals: '',
    strengths: '',
    improvements: '',
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    if (!form.rating) {
      toast.error('Pick a rating from 1 to 5');
      return;
    }
    onSubmit({
      employee_id: Number(form.employee_id),
      period: form.period.trim(),
      rating: form.rating,
      goals: form.goals || null,
      strengths: form.strengths || null,
      improvements: form.improvements || null,
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Employee">
        <Select required value={form.employee_id} onChange={set('employee_id')} disabled={loadingEmployees}>
          <option value="">{loadingEmployees ? 'Loading…' : 'Select an employee'}</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.full_name}
              {e.designation ? ` — ${e.designation}` : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Review period" hint="e.g. 2026-H2 or 2026-Q4">
        <Input required minLength={4} maxLength={20} value={form.period} onChange={set('period')} />
      </Field>
      <div className="sm:col-span-2">
        <span className="label">Overall rating</span>
        <div className="flex items-center gap-3 rounded-xl bg-slate-900/[0.03] px-3.5 py-2.5 ring-1 ring-slate-900/[0.08]">
          <Stars size={22} value={form.rating} onChange={(n) => setForm((f) => ({ ...f, rating: n }))} />
          <span className={cn('text-sm', form.rating ? 'text-zinc-200' : 'text-zinc-600')}>
            {form.rating ? RATING_LABEL[form.rating] : 'Select 1–5'}
          </span>
        </div>
      </div>
      <Field label="Goals" className="sm:col-span-2">
        <Textarea value={form.goals} onChange={set('goals')} placeholder="Objectives for this period and how they landed" />
      </Field>
      <Field label="Strengths">
        <Textarea value={form.strengths} onChange={set('strengths')} placeholder="What went especially well" />
      </Field>
      <Field label="Areas to improve">
        <Textarea value={form.improvements} onChange={set('improvements')} placeholder="Where to grow next" />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Submit review
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ page */
export default function Performance() {
  const { isManager } = useAuth();
  const [employeeId, setEmployeeId] = useState('');
  const [writing, setWriting] = useState(false);
  const [saving, setSaving] = useState(false);

  const employees = useAsync(
    () => (isManager ? employeeAPI.list({ page_size: 200, status: 'active' }) : Promise.resolve({ items: [] })),
    [isManager],
  );
  const reviews = useAsync(
    () => performanceAPI.list({ employee_id: (isManager && employeeId) || undefined }),
    [isManager, employeeId],
  );

  const items = useMemo(
    () => [...(reviews.data || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
    [reviews.data],
  );
  const empList = employees.data?.items || [];

  const stats = useMemo(() => {
    const count = items.length;
    const avg = count ? items.reduce((s, r) => s + Number(r.rating || 0), 0) / count : 0;
    const dist = [1, 2, 3, 4, 5].map((n) => ({
      rating: `${n}★`,
      count: items.filter((r) => Number(r.rating) === n).length,
    }));
    const byEmp = new Map();
    for (const r of items) {
      const e = byEmp.get(r.employee_id) || { name: r.employee_name || `#${r.employee_id}`, sum: 0, n: 0 };
      e.sum += Number(r.rating || 0);
      e.n += 1;
      byEmp.set(r.employee_id, e);
    }
    let top = null;
    for (const e of byEmp.values()) {
      const a = e.sum / e.n;
      if (!top || a > top.avg || (a === top.avg && e.n > top.n)) top = { ...e, avg: a };
    }
    return { count, avg, dist, top, people: byEmp.size };
  }, [items]);

  const submit = async (body) => {
    setSaving(true);
    try {
      const created = await performanceAPI.create(body);
      toast.success(`Review saved for ${created.employee_name || 'employee'}`, {
        description: `${created.period} · ${created.rating}/5`,
      });
      setWriting(false);
      reviews.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const loading = reviews.loading && !reviews.data;

  return (
    <>
      <PageHeader
        eyebrow="Growth"
        title="Performance"
        description={
          isManager
            ? 'Review cycles, ratings and written feedback for your people — at a glance and in detail.'
            : 'Your performance reviews, ratings and the feedback that came with them.'
        }
        actions={
          isManager && (
            <Button variant="primary" icon={PencilLine} onClick={() => setWriting(true)}>
              Write review
            </Button>
          )
        }
      />

      <div className="mb-5 grid gap-4 md:grid-cols-3">
        <StatTile
          label="Reviews"
          value={loading ? '—' : stats.count}
          sub={loading ? undefined : `${stats.people} ${stats.people === 1 ? 'person' : 'people'} reviewed`}
          icon={ClipboardText}
          accent="text-accent-violet"
        />
        <StatTile
          label="Average rating"
          value={loading ? '—' : stats.count ? stats.avg.toFixed(2) : '—'}
          sub={stats.count ? RATING_LABEL[Math.round(stats.avg)] : 'No ratings yet'}
          icon={Star}
          accent="text-accent-amber"
          delay={0.05}
        />
        <StatTile
          label="Top performer"
          value={
            loading ? (
              '—'
            ) : stats.top ? (
              <span className="block truncate text-2xl tracking-[-0.03em]">{stats.top.name}</span>
            ) : (
              '—'
            )
          }
          sub={stats.top ? `${stats.top.avg.toFixed(1)} avg across ${stats.top.n} review${stats.top.n === 1 ? '' : 's'}` : undefined}
          icon={Trophy}
          accent="text-accent-emerald"
          delay={0.1}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Reveal delay={0.1}>
          <Card className="lg:sticky lg:top-6">
            <CardHeader title="Rating distribution" subtitle="Number of reviews at each rating" icon={ChartBar} />
            {loading ? (
              <Skeleton className="h-[220px]" />
            ) : reviews.error ? (
              <ErrorState message={errorMessage(reviews.error)} onRetry={reviews.reload} />
            ) : (
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={stats.dist} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={GRID} />
                    <XAxis dataKey="rating" tick={AXIS} axisLine={false} tickLine={false} dy={6} />
                    <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(15,23,42,0.03)' }} />
                    <Bar dataKey="count" name="Reviews" fill={SERIES[0]} radius={[6, 6, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </Reveal>

        <div className="min-w-0">
          {isManager && (
            <Reveal delay={0.12} className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs text-zinc-500">
                {loading ? 'Loading reviews…' : `${items.length} review${items.length === 1 ? '' : 's'}`}
              </span>
              <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="sm:w-64">
                <option value="">Everyone</option>
                {empList.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name}
                  </option>
                ))}
              </Select>
            </Reveal>
          )}

          {loading ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[320px] rounded-[1.75rem]" />
              ))}
            </div>
          ) : reviews.error ? (
            <Card>
              <ErrorState message={errorMessage(reviews.error)} onRetry={reviews.reload} />
            </Card>
          ) : items.length === 0 ? (
            <Card>
              <EmptyState
                icon={ClipboardText}
                title="No reviews yet"
                message={
                  isManager
                    ? employeeId
                      ? 'This person hasn’t been reviewed yet.'
                      : 'Write the first review to start building a performance history.'
                    : 'Your reviews will appear here once your manager submits them.'
                }
                action={
                  isManager && (
                    <Button size="sm" icon={PencilLine} onClick={() => setWriting(true)}>
                      Write review
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {items.map((r, i) => (
                <ReviewCard key={r.id} r={r} index={i} />
              ))}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={writing}
        onClose={() => setWriting(false)}
        title="Write review"
        description="Ratings and feedback are visible to the employee once submitted."
        size="lg"
      >
        {writing && (
          <>
            {employees.error && (
              <div className="mb-4 rounded-xl bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 ring-1 ring-rose-400/20">
                Couldn’t load employees: {errorMessage(employees.error)}{' '}
                <button type="button" className="underline underline-offset-2" onClick={employees.reload}>
                  Retry
                </button>
              </div>
            )}
            <ReviewForm
              employees={empList}
              loadingEmployees={employees.loading && !employees.data}
              onSubmit={submit}
              onCancel={() => setWriting(false)}
              saving={saving}
            />
          </>
        )}
      </Modal>
    </>
  );
}
