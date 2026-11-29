import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CalendarCheck,
  ChartBar,
  CheckCircle,
  ClockCountdown,
  PencilSimple,
  Plus,
  SignIn,
  SignOut,
  Timer,
  UsersThree,
} from '@phosphor-icons/react';
import { attendanceAPI, employeeAPI, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { STATUS } from '../lib/chart';
import { cn, fmtDate, fmtTime, titleCase, todayISO, useAsync } from '../lib/utils';
import {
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
} from '../components/ui';

const PAGE_SIZE = 15;
const STATUSES = ['present', 'wfh', 'half_day', 'on_leave', 'absent'];

const monthStartISO = () => `${todayISO().slice(0, 8)}01`;
const nowTime = () => new Date().toTimeString().slice(0, 5);

/** Rate → status token. The colour is always rendered next to the numeric label. */
const rateColor = (r) => (r >= 90 ? STATUS.good : r >= 75 ? STATUS.warning : STATUS.critical);

const fmtHours = (h) => (h == null ? '—' : `${Number(h).toFixed(1)}h`);

/* ------------------------------------------------------------------ clock card */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function elapsedSince(checkIn, now) {
  if (!checkIn) return null;
  const [h, m, s = 0] = checkIn.split(':').map(Number);
  const start = new Date(now);
  start.setHours(h, m, s, 0);
  const secs = Math.max(0, Math.floor((now - start) / 1000));
  const hh = String(Math.floor(secs / 3600)).padStart(2, '0');
  const mm = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function ClockCard({ onChange }) {
  const now = useNow();
  const today = useAsync(() => attendanceAPI.today(), []);
  const [busy, setBusy] = useState(false);
  const rec = today.data?.record;

  const state = !rec?.check_in ? 'out' : !rec.check_out ? 'in' : 'done';

  const clock = async (action) => {
    setBusy(true);
    try {
      const r = await attendanceAPI.clock(action);
      toast.success(action === 'in' ? 'Clocked in' : 'Clocked out', {
        description:
          action === 'in' ? `Started at ${fmtTime(r.check_in)}` : `${fmtHours(r.hours)} logged today`,
      });
      today.reload();
      onChange?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const time = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const secs = String(now.getSeconds()).padStart(2, '0');

  return (
    <Card
      className="overflow-hidden"
      coreClassName="relative overflow-hidden p-6 sm:p-8"
      glow={state === 'in' ? 'bg-emerald-500/20' : 'bg-accent-violet/15'}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent-violet/10 blur-3xl"
      />
      <div className="relative grid gap-8 md:grid-cols-[1.2fr_1fr] md:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                state === 'in' ? 'animate-pulse-dot bg-emerald-400' : 'bg-zinc-600',
              )}
            />
            {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <div className="mt-3 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-6xl font-light tracking-[-0.06em] text-zinc-50 md:text-7xl">{time}</span>
            <span className="text-2xl font-light text-zinc-600">{secs}</span>
          </div>
          <p className="mt-3 text-sm text-zinc-400">
            {today.loading && !today.data
              ? 'Checking today’s record…'
              : today.error
                ? errorMessage(today.error)
                : state === 'out'
                  ? rec?.status && rec.status !== 'present'
                    ? `Marked ${titleCase(rec.status).toLowerCase()} today. You can still clock in.`
                    : 'You haven’t clocked in yet today.'
                  : state === 'in'
                    ? `On the clock since ${fmtTime(rec.check_in)}.`
                    : `Done for the day — ${fmtHours(rec.hours)} logged.`}
          </p>
        </div>

        <div className="rounded-[1.25rem] bg-slate-900/[0.02] p-4 ring-1 ring-slate-900/[0.06] sm:p-5">
          <dl className="grid grid-cols-3 gap-3">
            {[
              ['In', fmtTime(rec?.check_in)],
              ['Out', fmtTime(rec?.check_out)],
              [state === 'in' ? 'Elapsed' : 'Hours', state === 'in' ? elapsedSince(rec.check_in, now) : fmtHours(rec?.hours)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[11px] uppercase tracking-[0.14em] text-zinc-600">{k}</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-zinc-100">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5">
            {today.error ? (
              <Button className="w-full" onClick={today.reload}>
                Try again
              </Button>
            ) : state === 'out' ? (
              <Button
                variant="accent"
                size="lg"
                className="w-full"
                icon={SignIn}
                loading={busy || (today.loading && !today.data)}
                onClick={() => clock('in')}
              >
                Clock in
              </Button>
            ) : state === 'in' ? (
              <Button variant="primary" size="lg" className="w-full" icon={SignOut} loading={busy} onClick={() => clock('out')}>
                Clock out
              </Button>
            ) : (
              <div className="flex h-12 items-center justify-center gap-2 rounded-full bg-emerald-400/10 text-sm text-emerald-300 ring-1 ring-emerald-400/20">
                <CheckCircle size={18} weight="regular" /> Shift complete
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ single mark form */
function MarkForm({ initial, employees, lockEmployee, onSubmit, onCancel, saving }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const timed = form.status === 'present' || form.status === 'wfh' || form.status === 'half_day';

  const submit = (e) => {
    e.preventDefault();
    onSubmit({
      employee_id: Number(form.employee_id),
      date: form.date,
      status: form.status,
      check_in: timed && form.check_in ? form.check_in : null,
      check_out: timed && form.check_out ? form.check_out : null,
      notes: form.notes?.trim() || null,
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Employee" className="sm:col-span-2">
        <Select required disabled={lockEmployee} value={form.employee_id} onChange={set('employee_id')}>
          <option value="">Select an employee</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.full_name} · {e.employee_code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Date">
        <Input type="date" required max={todayISO()} value={form.date} onChange={set('date')} />
      </Field>
      <Field label="Status">
        <Select value={form.status} onChange={set('status')}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </Field>
      {timed && (
        <>
          <Field label="Check in">
            <Input type="time" value={form.check_in || ''} onChange={set('check_in')} />
          </Field>
          <Field label="Check out">
            <Input type="time" value={form.check_out || ''} onChange={set('check_out')} />
          </Field>
        </>
      )}
      <Field label="Notes" className="sm:col-span-2">
        <Input maxLength={255} value={form.notes || ''} onChange={set('notes')} placeholder="Optional" />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Save record
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ bulk day modal */
function BulkDay({ employees, onDone, onCancel }) {
  const [date, setDate] = useState(todayISO());
  const [rows, setRows] = useState({}); // employee_id -> {status, check_in, check_out, notes}
  const [saving, setSaving] = useState(false);

  const existing = useAsync(() => attendanceAPI.list({ date, page: 1, page_size: 200 }), [date]);

  useEffect(() => {
    if (!existing.data) return;
    const byEmp = Object.fromEntries((existing.data.items || []).map((r) => [r.employee_id, r]));
    setRows(
      Object.fromEntries(
        employees.map((e) => {
          const r = byEmp[e.id];
          return [
            e.id,
            r
              ? { status: r.status, check_in: r.check_in, check_out: r.check_out, notes: r.notes, existed: true }
              : { status: 'present', existed: false },
          ];
        }),
      ),
    );
  }, [existing.data, employees]);

  const setAll = (status) =>
    setRows((rs) => Object.fromEntries(Object.entries(rs).map(([k, v]) => [k, { ...v, status }])));

  const counts = useMemo(() => {
    const c = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    Object.values(rows).forEach((r) => {
      c[r.status] = (c[r.status] || 0) + 1;
    });
    return c;
  }, [rows]);

  const submit = async () => {
    setSaving(true);
    try {
      const records = employees
        .filter((e) => rows[e.id])
        .map((e) => {
          const r = rows[e.id];
          return {
            employee_id: e.id,
            date,
            status: r.status,
            check_in: r.check_in || null,
            check_out: r.check_out || null,
            notes: r.notes || null,
          };
        });
      const res = await attendanceAPI.bulk({ date, records });
      toast.success(`Attendance saved for ${fmtDate(date)}`, {
        description: `${res.created} created · ${res.updated} updated`,
      });
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Date" className="sm:w-48">
          <Input type="date" max={todayISO()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="Set everyone to" className="sm:w-48">
          <Select value="" onChange={(e) => e.target.value && setAll(e.target.value)}>
            <option value="">Choose…</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {STATUSES.map((s) => (
          <span key={s} className="rounded-full bg-slate-900/[0.04] px-2.5 py-1 text-[11px] text-zinc-400 ring-1 ring-slate-900/[0.06]">
            {titleCase(s)} <span className="ml-1 tabular-nums text-zinc-100">{counts[s]}</span>
          </span>
        ))}
      </div>

      {existing.loading && !existing.data ? (
        <LoadingBlock rows={6} />
      ) : existing.error ? (
        <ErrorState message={errorMessage(existing.error)} onRetry={existing.reload} />
      ) : employees.length === 0 ? (
        <EmptyState icon={UsersThree} title="No active employees" message="Add people before marking attendance." />
      ) : (
        <ul className="divide-y divide-slate-900/[0.04] rounded-2xl ring-1 ring-slate-900/[0.06]">
          {employees.map((e) => {
            const r = rows[e.id] || { status: 'present' };
            return (
              <li key={e.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <PersonCell name={e.full_name} sub={r.existed ? `${e.employee_code} · already marked` : e.employee_code} />
                <Select
                  aria-label={`Status for ${e.full_name}`}
                  value={r.status}
                  onChange={(ev) => setRows((rs) => ({ ...rs, [e.id]: { ...r, status: ev.target.value } }))}
                  className="py-2 text-xs sm:w-40"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {titleCase(s)}
                    </option>
                  ))}
                </Select>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-5 flex justify-end gap-2.5">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="primary"
          loading={saving}
          disabled={!existing.data || employees.length === 0}
          onClick={submit}
        >
          Save {employees.length} records
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ records */
function Records({ isManager, employees, refreshKey, onEdit }) {
  const [start, setStart] = useState(monthStartISO());
  const [end, setEnd] = useState(todayISO());
  const [status, setStatus] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [page, setPage] = useState(1);

  const list = useAsync(
    () =>
      attendanceAPI.list({
        start: start || undefined,
        end: end || undefined,
        status: status || undefined,
        employee_id: employeeId || undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    [start, end, status, employeeId, page, refreshKey],
  );
  useEffect(() => setPage(1), [start, end, status, employeeId]);

  const items = list.data?.items || [];

  return (
    <Card coreClassName="p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-2.5 md:flex-row">
        {isManager && (
          <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="md:flex-1">
            <option value="">Everyone</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name}
              </option>
            ))}
          </Select>
        )}
        <Input type="date" aria-label="From" value={start} onChange={(e) => setStart(e.target.value)} className="md:w-44" />
        <Input type="date" aria-label="To" value={end} onChange={(e) => setEnd(e.target.value)} className="md:w-44" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="md:w-40">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </div>

      {list.loading && !list.data ? (
        <LoadingBlock rows={8} />
      ) : list.error ? (
        <ErrorState message={errorMessage(list.error)} onRetry={list.reload} />
      ) : items.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No records in this range" message="Widen the dates or clear the filters." />
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                {isManager && <th>Employee</th>}
                <th>Date</th>
                <th>Status</th>
                <th>In</th>
                <th>Out</th>
                <th>Hours</th>
                <th>Notes</th>
                {isManager && <th className="text-right">Edit</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  {isManager && (
                    <td>
                      <PersonCell name={r.employee_name || `#${r.employee_id}`} sub={r.employee_code} />
                    </td>
                  )}
                  <td className="text-zinc-300">{fmtDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="font-mono text-xs text-zinc-400">{fmtTime(r.check_in)}</td>
                  <td className="font-mono text-xs text-zinc-400">{fmtTime(r.check_out)}</td>
                  <td className="tabular-nums text-zinc-300">{fmtHours(r.hours)}</td>
                  <td className="max-w-[16rem] truncate text-zinc-500">{r.notes || '—'}</td>
                  {isManager && (
                    <td className="text-right">
                      <IconButton icon={PencilSimple} label="Edit record" onClick={() => onEdit(r)} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onChange={setPage} />}
    </Card>
  );
}

/* ------------------------------------------------------------------ summary */
function Summary({ refreshKey }) {
  const [start, setStart] = useState(monthStartISO());
  const [end, setEnd] = useState(todayISO());
  const sum = useAsync(() => attendanceAPI.summary({ start, end }), [start, end, refreshKey]);

  const rows = useMemo(() => [...(sum.data || [])].sort((a, b) => a.rate - b.rate), [sum.data]);
  const avg = rows.length ? rows.reduce((s, r) => s + Number(r.rate || 0), 0) / rows.length : 0;

  return (
    <Card coreClassName="p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-2.5 px-1 md:flex-row md:items-center md:justify-between">
        <div className="text-sm text-zinc-400">
          {rows.length > 0 && (
            <>
              Average rate{' '}
              <span className="font-medium tabular-nums text-zinc-100">{avg.toFixed(1)}%</span>
              <span className="text-zinc-600"> · lowest first</span>
            </>
          )}
        </div>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Input type="date" aria-label="From" value={start} onChange={(e) => setStart(e.target.value)} className="sm:w-44" />
          <Input type="date" aria-label="To" value={end} onChange={(e) => setEnd(e.target.value)} className="sm:w-44" />
        </div>
      </div>

      {sum.loading && !sum.data ? (
        <LoadingBlock rows={8} />
      ) : sum.error ? (
        <ErrorState message={errorMessage(sum.error)} onRetry={sum.reload} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ChartBar} title="Nothing to summarise" message="No attendance was recorded in this range." />
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Department</th>
                <th className="text-right">Present</th>
                <th className="text-right">WFH</th>
                <th className="text-right">Half day</th>
                <th className="text-right">Leave</th>
                <th className="text-right">Absent</th>
                <th className="min-w-[180px]">Rate</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const rate = Number(r.rate || 0);
                return (
                  <tr key={r.employee_id}>
                    <td>
                      <PersonCell name={r.employee_name} sub={r.employee_code} />
                    </td>
                    <td className="text-zinc-400">{r.department_name || '—'}</td>
                    <td className="text-right tabular-nums">{r.present}</td>
                    <td className="text-right tabular-nums">{r.wfh}</td>
                    <td className="text-right tabular-nums">{r.half_day}</td>
                    <td className="text-right tabular-nums">{r.on_leave}</td>
                    <td className={cn('text-right tabular-nums', r.absent > 0 ? 'text-rose-300' : 'text-zinc-500')}>
                      {r.absent}
                    </td>
                    <td>
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-900/[0.05]">
                          <div
                            className="h-full rounded-full transition-[width] duration-700 ease-fluid"
                            style={{ width: `${Math.min(100, rate)}%`, background: rateColor(rate) }}
                          />
                        </div>
                        <span className="w-12 text-right text-xs tabular-nums text-zinc-200">{rate.toFixed(0)}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */
export default function Attendance() {
  const { user, isManager } = useAuth();
  const [tab, setTab] = useState('records');
  const [refreshKey, setRefreshKey] = useState(0);
  const [marking, setMarking] = useState(null); // null | 'new' | record
  const [bulkOpen, setBulkOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const refresh = () => setRefreshKey((k) => k + 1);

  const people = useAsync(
    () => (isManager ? employeeAPI.list({ page_size: 200, status: 'active' }) : Promise.resolve({ items: [] })),
    [isManager],
  );
  const employees = people.data?.items || [];

  const saveMark = async (body) => {
    setSaving(true);
    try {
      await attendanceAPI.mark(body);
      toast.success('Attendance saved', { description: `${titleCase(body.status)} on ${fmtDate(body.date)}` });
      setMarking(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Time"
        title="Attendance"
        description={
          isManager
            ? 'Clock in, mark the team’s day in one pass and spot attendance patterns before they become problems.'
            : 'Clock in and out, and review your own attendance history.'
        }
        actions={
          isManager && (
            <>
              <Button icon={PencilSimple} onClick={() => setMarking('new')}>
                Mark one
              </Button>
              <Button variant="primary" icon={Plus} onClick={() => setBulkOpen(true)}>
                Mark a day
              </Button>
            </>
          )
        }
      />

      {user?.employee_id && (
        <Reveal delay={0.05} className="mb-6">
          <ClockCard onChange={refresh} />
        </Reveal>
      )}

      {isManager && (
        <Reveal delay={0.08} className="mb-4 flex items-center justify-between gap-3">
          <Tabs
            tabs={[
              { value: 'records', label: 'Records' },
              { value: 'summary', label: 'Summary' },
            ]}
            value={tab}
            onChange={setTab}
          />
          <span className="hidden items-center gap-1.5 text-xs text-zinc-500 sm:flex">
            <ClockCountdown size={14} weight="light" /> {tab === 'summary' ? 'Rates for the selected range' : 'Every recorded day'}
          </span>
        </Reveal>
      )}

      <Reveal delay={0.1}>
        {isManager && tab === 'summary' ? (
          <Summary refreshKey={refreshKey} />
        ) : (
          <>
            {!isManager && (
              <CardHeader
                className="mb-4 px-1"
                icon={Timer}
                title="My history"
                subtitle="Your attendance records, newest first."
              />
            )}
            <Records isManager={isManager} employees={employees} refreshKey={refreshKey} onEdit={setMarking} />
          </>
        )}
      </Reveal>

      <Modal
        open={!!marking}
        onClose={() => setMarking(null)}
        title={marking === 'new' ? 'Mark attendance' : 'Edit attendance'}
        description="Saving overwrites any existing record for that person and date."
      >
        {marking &&
          (people.loading && !people.data ? (
            <Skeleton className="h-64" />
          ) : (
            <MarkForm
              key={marking === 'new' ? 'new' : marking.id}
              lockEmployee={marking !== 'new'}
              employees={
                marking !== 'new' && !employees.some((e) => e.id === marking.employee_id)
                  ? [
                      ...employees,
                      { id: marking.employee_id, full_name: marking.employee_name, employee_code: marking.employee_code },
                    ]
                  : employees
              }
              initial={
                marking === 'new'
                  ? { employee_id: '', date: todayISO(), status: 'present', check_in: '09:30', check_out: nowTime(), notes: '' }
                  : {
                      employee_id: String(marking.employee_id),
                      date: marking.date,
                      status: marking.status,
                      check_in: marking.check_in?.slice(0, 5) || '',
                      check_out: marking.check_out?.slice(0, 5) || '',
                      notes: marking.notes || '',
                    }
              }
              onSubmit={saveMark}
              onCancel={() => setMarking(null)}
              saving={saving}
            />
          ))}
      </Modal>

      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Mark attendance for a day"
        description="Everyone defaults to present. Existing records for the date are pre-filled."
        size="lg"
      >
        {bulkOpen &&
          (people.loading && !people.data ? (
            <LoadingBlock rows={6} />
          ) : people.error ? (
            <ErrorState message={errorMessage(people.error)} onRetry={people.reload} />
          ) : (
            <BulkDay
              employees={employees}
              onCancel={() => setBulkOpen(false)}
              onDone={() => {
                setBulkOpen(false);
                refresh();
              }}
            />
          ))}
      </Modal>
    </>
  );
}
