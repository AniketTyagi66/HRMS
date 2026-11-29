import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AirplaneTilt,
  CalendarBlank,
  CalendarStar,
  Check,
  Checks,
  Plus,
  Trash,
  X,
  XCircle,
} from '@phosphor-icons/react';
import { employeeAPI, errorMessage, holidayAPI, leaveAPI } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cn, fmtDate, fmtRelative, todayISO, useAsync } from '../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Pagination,
  PersonCell,
  Reveal,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  Textarea,
} from '../components/ui';

const PAGE_SIZE = 10;
const TONE_HEX = {
  violet: '#0284c7',
  indigo: '#2563eb',
  emerald: '#059669',
  cyan: '#0891b2',
  amber: '#d97706',
  rose: '#e11d48',
  neutral: '#94a3b8',
};
const toneOf = (c) => (TONE_HEX[c] ? c : 'neutral');
const fmtDays = (d) => {
  const n = Number(d || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

/** Inclusive calendar-day span — an estimate only; the server computes the real working-day count. */
const spanDays = (a, b) => {
  if (!a || !b || b < a) return 0;
  return Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000) + 1;
};

const fmtRange = (a, b) =>
  a === b ? fmtDate(a) : `${fmtDate(a, { day: 'numeric', month: 'short' })} – ${fmtDate(b)}`;

/* ------------------------------------------------------------------ balances */
function Ring({ value, max, color, size = 76 }) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <svg width={size} height={size} className="-rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(15,23,42,0.06)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct)}
        style={{ transition: 'stroke-dashoffset 700ms cubic-bezier(0.32,0.72,0,1)' }}
      />
    </svg>
  );
}

function BalanceCard({ b, delay }) {
  const hex = TONE_HEX[toneOf(b.color)];
  return (
    <Reveal delay={delay}>
      <Card coreClassName="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-zinc-200">{b.leave_type}</div>
            <div className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-600">{b.code}</div>
          </div>
          <div className="relative shrink-0">
            <Ring value={b.used} max={b.quota} color={hex} />
            <div className="absolute inset-0 grid place-items-center text-[11px] tabular-nums text-zinc-400">
              {b.quota > 0 ? `${Math.round((b.used / b.quota) * 100)}%` : '—'}
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="text-[2rem] font-semibold leading-none tracking-[-0.04em] text-zinc-50 tabular-nums">
            {fmtDays(b.available)}
          </span>
          <span className="text-xs text-zinc-500">days available</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-500">
          <span>
            Used <span className="tabular-nums text-zinc-300">{fmtDays(b.used)}</span> of{' '}
            <span className="tabular-nums text-zinc-300">{fmtDays(b.quota)}</span>
          </span>
          {b.pending > 0 && (
            <span className="text-amber-300/90">
              <span className="tabular-nums">{fmtDays(b.pending)}</span> pending
            </span>
          )}
        </div>
      </Card>
    </Reveal>
  );
}

/* ------------------------------------------------------------------ apply form */
function ApplyForm({ types, balances, employees, canPickEmployee, onSubmit, onCancel, saving }) {
  const [form, setForm] = useState({
    leave_type_id: types[0]?.id ? String(types[0].id) : '',
    start_date: todayISO(),
    end_date: todayISO(),
    reason: '',
    employee_id: '',
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const span = spanDays(form.start_date, form.end_date);
  const bal = balances.find((b) => String(b.leave_type_id) === form.leave_type_id);
  const over = !form.employee_id && bal && span > bal.available;

  const submit = (e) => {
    e.preventDefault();
    const body = {
      leave_type_id: Number(form.leave_type_id),
      start_date: form.start_date,
      end_date: form.end_date,
      reason: form.reason.trim() || null,
    };
    if (form.employee_id) body.employee_id = Number(form.employee_id);
    onSubmit(body);
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {canPickEmployee && (
        <Field label="On behalf of" className="sm:col-span-2">
          <Select value={form.employee_id} onChange={set('employee_id')}>
            <option value="">Myself</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name} · {e.employee_code}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Leave type" className="sm:col-span-2">
        <Select required value={form.leave_type_id} onChange={set('leave_type_id')}>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.is_paid ? '' : ' (unpaid)'}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="From">
        <Input
          type="date"
          required
          value={form.start_date}
          onChange={(e) => {
            const v = e.target.value;
            setForm((f) => ({ ...f, start_date: v, end_date: f.end_date < v ? v : f.end_date }));
          }}
        />
      </Field>
      <Field label="To">
        <Input type="date" required min={form.start_date} value={form.end_date} onChange={set('end_date')} />
      </Field>
      <div className="flex items-center justify-between rounded-2xl bg-slate-900/[0.02] px-4 py-3 text-xs ring-1 ring-slate-900/[0.06] sm:col-span-2">
        <span className="text-zinc-400">
          <span className="tabular-nums text-zinc-100">{span}</span> calendar {span === 1 ? 'day' : 'days'}
          <span className="text-zinc-600"> · the final count is calculated on submit</span>
        </span>
        {bal && !form.employee_id && (
          <span className={cn('tabular-nums', over ? 'text-amber-300' : 'text-zinc-500')}>
            {fmtDays(bal.available)} available
          </span>
        )}
      </div>
      <Field label="Reason" className="sm:col-span-2">
        <Textarea maxLength={1000} value={form.reason} onChange={set('reason')} placeholder="A short note for your approver" />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving} disabled={!form.leave_type_id}>
          Submit request
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ holidays */
function HolidayList({ holidays, compact, canEdit, onDelete }) {
  const today = todayISO();
  return (
    <ul className="divide-y divide-slate-900/[0.04]">
      {holidays.map((h) => {
        const past = h.date < today;
        const d = new Date(`${h.date}T00:00:00`);
        return (
          <li key={h.id} className={cn('flex items-center gap-4 py-3', past && 'opacity-45')}>
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-slate-900/[0.03] text-center ring-1 ring-slate-900/[0.06]">
              <div>
                <div className="text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                  {d.toLocaleDateString('en-IN', { month: 'short' })}
                </div>
                <div className="text-base font-semibold leading-none tabular-nums text-zinc-100">{d.getDate()}</div>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm text-zinc-100">{h.name}</div>
              <div className="truncate text-xs text-zinc-500">
                {d.toLocaleDateString('en-IN', { weekday: 'long' })}
                {!compact && h.description ? ` · ${h.description}` : ''}
              </div>
            </div>
            {h.date === today && <Badge tone="emerald">Today</Badge>}
            {canEdit && (
              <IconButton icon={Trash} label={`Remove ${h.name}`} className="hover:text-rose-300" onClick={() => onDelete(h)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function HolidayForm({ onSubmit, onCancel, saving }) {
  const [form, setForm] = useState({ name: '', date: todayISO(), description: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ name: form.name.trim(), date: form.date, description: form.description.trim() || null });
      }}
      className="grid gap-4"
    >
      <Field label="Name">
        <Input required minLength={2} maxLength={100} value={form.name} onChange={set('name')} placeholder="e.g. Diwali" />
      </Field>
      <Field label="Date">
        <Input type="date" required value={form.date} onChange={set('date')} />
      </Field>
      <Field label="Description">
        <Input value={form.description} onChange={set('description')} placeholder="Optional" />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Add holiday
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ tabs */
function MyLeave({ refreshKey, onApply, onCancelRequest, upcoming, holidaysState }) {
  const [page, setPage] = useState(1);
  const balance = useAsync(() => leaveAPI.balance(), [refreshKey]);
  const mine = useAsync(() => leaveAPI.list({ mine: true, page, page_size: PAGE_SIZE }), [page, refreshKey]);
  const items = mine.data?.items || [];
  const balances = balance.data || [];

  return (
    <div className="space-y-6">
      {balance.loading && !balance.data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-[1.75rem]" />
          ))}
        </div>
      ) : balance.error ? (
        <Card>
          <ErrorState message={errorMessage(balance.error)} onRetry={balance.reload} />
        </Card>
      ) : balances.length === 0 ? (
        <Card>
          <EmptyState icon={AirplaneTilt} title="No leave balances" message="No leave types have been configured yet." />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {balances.map((b, i) => (
            <BalanceCard key={b.leave_type_id} b={b} delay={0.04 + i * 0.04} />
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Reveal delay={0.1}>
          <Card coreClassName="p-3 sm:p-4">
            <CardHeader
              className="px-2 pt-2"
              icon={CalendarBlank}
              title="My requests"
              subtitle="Everything you’ve applied for, newest first."
              action={
                <Button size="sm" variant="primary" icon={Plus} onClick={onApply}>
                  Apply
                </Button>
              }
            />
            {mine.loading && !mine.data ? (
              <LoadingBlock rows={5} />
            ) : mine.error ? (
              <ErrorState message={errorMessage(mine.error)} onRetry={mine.reload} />
            ) : items.length === 0 ? (
              <EmptyState
                icon={AirplaneTilt}
                title="No requests yet"
                message="When you apply for leave it shows up here with its approval status."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Dates</th>
                      <th className="text-right">Days</th>
                      <th>Status</th>
                      <th>Note</th>
                      <th className="text-right" />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((r) => (
                      <tr key={r.id}>
                        <td className="text-zinc-100">{r.leave_type_name}</td>
                        <td className="text-zinc-400">{fmtRange(r.start_date, r.end_date)}</td>
                        <td className="text-right tabular-nums">{fmtDays(r.days)}</td>
                        <td>
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="max-w-[14rem] truncate text-zinc-500">{r.review_note || r.reason || '—'}</td>
                        <td className="text-right">
                          {r.status === 'pending' && (
                            <IconButton
                              icon={XCircle}
                              label="Cancel request"
                              className="hover:text-rose-300"
                              onClick={() => onCancelRequest(r)}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {mine.data && <Pagination page={page} pageSize={PAGE_SIZE} total={mine.data.total} onChange={setPage} />}
          </Card>
        </Reveal>

        <Reveal delay={0.14}>
          <Card>
            <CardHeader icon={CalendarStar} title="Coming up" subtitle="Next company holidays" className="mb-2" />
            {holidaysState.loading && !holidaysState.data ? (
              <LoadingBlock rows={3} />
            ) : holidaysState.error ? (
              <ErrorState message={errorMessage(holidaysState.error)} onRetry={holidaysState.reload} />
            ) : upcoming.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">No more holidays this year.</p>
            ) : (
              <HolidayList holidays={upcoming.slice(0, 4)} compact />
            )}
          </Card>
        </Reveal>
      </div>
    </div>
  );
}

function Approvals({ refreshKey, onReview }) {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const list = useAsync(
    () => leaveAPI.list({ status: status || undefined, page, page_size: PAGE_SIZE }),
    [status, page, refreshKey],
  );
  useEffect(() => setPage(1), [status]);
  const items = list.data?.items || [];

  return (
    <Card coreClassName="p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-2.5 px-1 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-sm text-zinc-400">
          {list.data ? (
            <>
              <span className="tabular-nums text-zinc-100">{list.data.total}</span>{' '}
              {status ? `${status} ${list.data.total === 1 ? 'request' : 'requests'}` : 'requests in total'}
            </>
          ) : (
            ' '
          )}
        </span>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="sm:w-44">
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="cancelled">Cancelled</option>
          <option value="">All</option>
        </Select>
      </div>

      {list.loading && !list.data ? (
        <LoadingBlock rows={5} />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={list.reload} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Checks}
          title={status === 'pending' ? 'Inbox zero' : 'Nothing here'}
          message={status === 'pending' ? 'No leave requests are waiting on you.' : 'No requests match this filter.'}
        />
      ) : (
        <ul className="space-y-2">
          {items.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-4 rounded-2xl bg-slate-900/[0.015] p-4 ring-1 ring-slate-900/[0.05] transition-colors duration-500 ease-fluid hover:bg-slate-900/[0.03] md:flex-row md:items-center"
            >
              <div className="md:w-56">
                <PersonCell name={r.employee_name || `#${r.employee_id}`} sub={`Requested ${fmtRelative(r.created_at)}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-200">
                  {r.leave_type_name}
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-400">{fmtRange(r.start_date, r.end_date)}</span>
                  <Badge>{fmtDays(r.days)}d</Badge>
                </div>
                {(r.reason || r.review_note) && (
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-500">
                    {r.reason}
                    {r.review_note && <span className="text-zinc-400"> — Reviewer: {r.review_note}</span>}
                  </p>
                )}
              </div>
              {r.status === 'pending' ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="success" icon={Check} onClick={() => onReview(r, 'approved')}>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger" icon={X} onClick={() => onReview(r, 'rejected')}>
                    Reject
                  </Button>
                </div>
              ) : (
                <StatusBadge status={r.status} />
              )}
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onChange={setPage} />}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */
export default function Leave() {
  const { user, isHR, isManager } = useAuth();
  const hasEmployee = Boolean(user?.employee_id);
  const [tab, setTab] = useState(hasEmployee ? 'mine' : isManager ? 'approvals' : 'holidays');
  const [year, setYear] = useState(new Date().getFullYear());
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((k) => k + 1);

  const [applying, setApplying] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [reviewing, setReviewing] = useState(null); // {req, status}
  const [reviewNote, setReviewNote] = useState('');
  const [addingHoliday, setAddingHoliday] = useState(false);
  const [deletingHoliday, setDeletingHoliday] = useState(null);
  const [saving, setSaving] = useState(false);

  const types = useAsync(() => leaveAPI.types(), []);
  const myBalance = useAsync(() => (hasEmployee ? leaveAPI.balance() : Promise.resolve([])), [hasEmployee, refreshKey]);
  const holidays = useAsync(() => holidayAPI.list({ year }), [year, refreshKey]);
  const people = useAsync(
    () => (isHR && applying ? employeeAPI.list({ page_size: 200, status: 'active' }) : Promise.resolve(null)),
    [isHR, applying],
  );

  const sortedHolidays = useMemo(
    () => [...(holidays.data || [])].sort((a, b) => a.date.localeCompare(b.date)),
    [holidays.data],
  );
  const upcoming = sortedHolidays.filter((h) => h.date >= todayISO());

  const run = async (fn, success, after) => {
    setSaving(true);
    try {
      const res = await fn();
      toast.success(typeof success === 'function' ? success(res) : success);
      after?.();
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const tabs = [
    ...(hasEmployee ? [{ value: 'mine', label: 'My leave' }] : []),
    ...(isManager ? [{ value: 'approvals', label: 'Approvals' }] : []),
    { value: 'holidays', label: 'Holidays', count: upcoming.length || undefined },
  ];

  const canApply = hasEmployee || isHR;

  return (
    <>
      <PageHeader
        eyebrow="Time off"
        title="Leave"
        description="Balances, requests and approvals in one place — plus the company holiday calendar."
        actions={
          canApply && (
            <Button variant="primary" icon={Plus} onClick={() => setApplying(true)}>
              Apply for leave
            </Button>
          )
        }
      />

      <Reveal delay={0.04} className="mb-6">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
      </Reveal>

      {tab === 'mine' && hasEmployee && (
        <MyLeave
          refreshKey={refreshKey}
          onApply={() => setApplying(true)}
          onCancelRequest={setCancelling}
          upcoming={upcoming}
          holidaysState={holidays}
        />
      )}

      {tab === 'approvals' && isManager && (
        <Reveal delay={0.06}>
          <Approvals
            refreshKey={refreshKey}
            onReview={(req, status) => {
              setReviewNote('');
              setReviewing({ req, status });
            }}
          />
        </Reveal>
      )}

      {tab === 'holidays' && (
        <Reveal delay={0.06}>
          <Card>
            <CardHeader
              icon={CalendarStar}
              title={`Holidays ${year}`}
              subtitle={`${sortedHolidays.length} on the calendar · ${upcoming.length} still ahead`}
              action={
                <div className="flex items-center gap-2">
                  <Select value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28 py-2 text-xs">
                    {[-1, 0, 1].map((o) => {
                      const y = new Date().getFullYear() + o;
                      return (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      );
                    })}
                  </Select>
                  {isHR && (
                    <Button size="sm" icon={Plus} onClick={() => setAddingHoliday(true)}>
                      Add
                    </Button>
                  )}
                </div>
              }
            />
            {holidays.loading && !holidays.data ? (
              <LoadingBlock rows={6} />
            ) : holidays.error ? (
              <ErrorState message={errorMessage(holidays.error)} onRetry={holidays.reload} />
            ) : sortedHolidays.length === 0 ? (
              <EmptyState icon={CalendarStar} title="No holidays listed" message={`Nothing has been added for ${year} yet.`} />
            ) : (
              <HolidayList holidays={sortedHolidays} canEdit={isHR} onDelete={setDeletingHoliday} />
            )}
          </Card>
        </Reveal>
      )}

      {/* apply */}
      <Modal open={applying} onClose={() => setApplying(false)} title="Apply for leave" size="md">
        {applying &&
          (types.loading && !types.data ? (
            <LoadingBlock rows={4} />
          ) : types.error ? (
            <ErrorState message={errorMessage(types.error)} onRetry={types.reload} />
          ) : (types.data || []).length === 0 ? (
            <EmptyState icon={AirplaneTilt} title="No leave types" message="HR needs to configure leave types first." />
          ) : (
            <ApplyForm
              types={types.data}
              balances={myBalance.data || []}
              employees={(people.data?.items || []).filter((e) => e.id !== user?.employee_id)}
              canPickEmployee={isHR}
              saving={saving}
              onCancel={() => setApplying(false)}
              onSubmit={(body) =>
                run(
                  () => leaveAPI.apply(body),
                  (r) => `Leave requested · ${fmtDays(r.days)} ${Number(r.days) === 1 ? 'day' : 'days'}`,
                  () => setApplying(false),
                )
              }
            />
          ))}
      </Modal>

      {/* cancel */}
      <Modal
        open={!!cancelling}
        onClose={() => setCancelling(null)}
        title="Cancel this request?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelling(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              loading={saving}
              onClick={() => run(() => leaveAPI.cancel(cancelling.id), 'Request cancelled', () => setCancelling(null))}
            >
              Cancel request
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-400">
          Your <span className="text-zinc-100">{cancelling?.leave_type_name}</span> request for{' '}
          {cancelling && fmtRange(cancelling.start_date, cancelling.end_date)} will be withdrawn.
        </p>
      </Modal>

      {/* review */}
      <Modal
        open={!!reviewing}
        onClose={() => setReviewing(null)}
        title={reviewing?.status === 'approved' ? 'Approve leave' : 'Reject leave'}
        description={
          reviewing &&
          `${reviewing.req.employee_name} · ${reviewing.req.leave_type_name} · ${fmtRange(
            reviewing.req.start_date,
            reviewing.req.end_date,
          )} (${fmtDays(reviewing.req.days)}d)`
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewing(null)}>
              Cancel
            </Button>
            <Button
              variant={reviewing?.status === 'approved' ? 'success' : 'danger'}
              icon={reviewing?.status === 'approved' ? Check : X}
              loading={saving}
              onClick={() =>
                run(
                  () =>
                    leaveAPI.review(reviewing.req.id, {
                      status: reviewing.status,
                      note: reviewNote.trim() || null,
                    }),
                  `Request ${reviewing.status}`,
                  () => setReviewing(null),
                )
              }
            >
              {reviewing?.status === 'approved' ? 'Approve' : 'Reject'}
            </Button>
          </>
        }
      >
        {reviewing?.req.reason && (
          <blockquote className="mb-4 rounded-2xl bg-slate-900/[0.02] px-4 py-3 text-sm text-zinc-300 ring-1 ring-slate-900/[0.06]">
            “{reviewing.req.reason}”
          </blockquote>
        )}
        <Field label="Note to employee" hint="Optional, visible on their request.">
          <Input maxLength={255} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
        </Field>
      </Modal>

      {/* holidays */}
      <Modal open={addingHoliday} onClose={() => setAddingHoliday(false)} title="Add holiday" size="sm">
        {addingHoliday && (
          <HolidayForm
            saving={saving}
            onCancel={() => setAddingHoliday(false)}
            onSubmit={(body) =>
              run(() => holidayAPI.create(body), `${body.name} added`, () => setAddingHoliday(false))
            }
          />
        )}
      </Modal>

      <Modal
        open={!!deletingHoliday}
        onClose={() => setDeletingHoliday(null)}
        title="Remove holiday?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeletingHoliday(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={saving}
              onClick={() =>
                run(
                  () => holidayAPI.remove(deletingHoliday.id),
                  `${deletingHoliday.name} removed`,
                  () => setDeletingHoliday(null),
                )
              }
            >
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-400">
          <span className="text-zinc-100">{deletingHoliday?.name}</span> on {fmtDate(deletingHoliday?.date)} will be
          removed from the calendar.
        </p>
      </Modal>
    </>
  );
}
