import { useEffect, useState } from 'react';
import {
  ArrowClockwise,
  ArrowSquareOut,
  CalendarPlus,
  CheckCircle,
  ClockCountdown,
  EnvelopeSimple,
  Info,
  PaperPlaneTilt,
  UsersFour,
  Warning,
  XCircle,
} from '@phosphor-icons/react';
import { departmentAPI, errorMessage, meetingsAPI } from '../lib/api';
import { cn, useAsync } from '../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Modal,
  PageHeader,
  Reveal,
  Select,
  Skeleton,
  Textarea,
} from '../components/ui';
import TraceCard from '../components/mcp/TraceCard';

/* ------------------------------------------------------------------ helpers */

/** Next working day (Mon–Fri) as YYYY-MM-DD, used as the default meeting date. */
function nextWorkday() {
  const d = new Date();
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const DURATIONS = [15, 30, 45, 60, 90, 120];

/** The backend files for this feature are added by hand; a 404 means they are not in yet. */
const notInstalled = (err) => err?.response?.status === 404;

function Alert({ tone = 'rose', icon: Icon = Warning, children }) {
  const tones = {
    rose: 'bg-rose-500/10 text-rose-300 ring-rose-400/20',
    amber: 'bg-amber-400/10 text-amber-300 ring-amber-400/25',
    emerald: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/20',
    sky: 'bg-sky-500/10 text-sky-700 ring-sky-400/20',
  };
  return (
    <div className={cn('flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm ring-1', tones[tone])}>
      <Icon size={17} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ status banner */

function StatusBanner({ status, error, loading }) {
  if (loading) return <Skeleton className="h-14" />;
  if (notInstalled(error)) {
    return (
      <Alert tone="amber" icon={Info}>
        <p className="font-medium">The meetings backend isn't installed yet.</p>
        <p className="mt-1 text-xs opacity-90">
          Add the backend files from the guide (google_workspace.py, meeting_tools.py, routes/meetings.py and the
          small edits), then restart the backend and refresh this page.
        </p>
      </Alert>
    );
  }
  if (error) return <Alert>{errorMessage(error)}</Alert>;
  if (status.mode === 'mock') {
    return (
      <Alert tone="sky" icon={Info}>
        <span className="font-medium">Test mode (mock).</span> Invites and emails are saved to the outbox only; nothing
        is sent. Set <code className="font-mono">GOOGLE_MODE=google</code> in backend/.env to send for real.
      </Alert>
    );
  }
  if (!status.connected) {
    return (
      <Alert>
        <span className="font-medium">Google mode, but not connected.</span> {status.problem}
      </Alert>
    );
  }
  return (
    <Alert tone="emerald" icon={CheckCircle}>
      <span className="font-medium">Connected to Google.</span> Calendar invites and emails are really sent
      {status.redirect_all_to ? (
        <>
          , but every message is redirected to <span className="font-mono">{status.redirect_all_to}</span> (test switch on).
        </>
      ) : (
        ' to employees.'
      )}
    </Alert>
  );
}

/* ------------------------------------------------------------------ step 1: details */

function DetailsForm({ departments, onPlanned, onTrace, disabled }) {
  const [f, setF] = useState({
    title: 'Team sync',
    date: nextWorkday(),
    start_time: '10:30',
    duration_minutes: 30,
    department: '',
    employees: '',
    location: '',
    agenda: '',
    skip_on_leave: true,
  });
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  async function plan(e) {
    e.preventDefault();
    setPlanning(true);
    setError(null);
    try {
      const body = {
        title: f.title.trim(),
        date: f.date,
        start_time: f.start_time,
        duration_minutes: Number(f.duration_minutes),
        department: f.department || null,
        employees: f.employees.split(',').map((s) => s.trim()).filter(Boolean),
        agenda: f.agenda.trim() || null,
        skip_on_leave: f.skip_on_leave,
      };
      const r = await meetingsAPI.plan(body);
      onTrace(r.trace);
      if (r.is_error) setError(r.text.replace(/^Error:\s*/, ''));
      else onPlanned({ ...r.json, location: f.location.trim() || null, agenda: body.agenda });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPlanning(false);
    }
  }

  return (
    <Card>
      <CardHeader
        icon={CalendarPlus}
        title="1 · Meeting details"
        subtitle="Planning is safe: it calls the read-only plan_meeting tool over MCP"
      />
      <form onSubmit={plan} className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" className="sm:col-span-2">
          <Input value={f.title} onChange={set('title')} required minLength={2} maxLength={200} />
        </Field>
        <Field label="Date">
          <Input type="date" value={f.date} onChange={set('date')} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start time">
            <Input type="time" value={f.start_time} onChange={set('start_time')} required />
          </Field>
          <Field label="Duration">
            <Select value={f.duration_minutes} onChange={set('duration_minutes')}>
              {DURATIONS.map((m) => (
                <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Invite a department">
          <Select value={f.department} onChange={set('department')}>
            <option value="">— none —</option>
            {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Also invite" hint="Comma-separated: names, emails or employee codes">
          <Input value={f.employees} onChange={set('employees')} placeholder="e.g. Zoya Khan, EMP-012" />
        </Field>
        <Field label="Location" hint="Room or video-call link (optional)" className="sm:col-span-2">
          <Input value={f.location} onChange={set('location')} placeholder="e.g. Room 4 or https://meet.google.com/…" />
        </Field>
        <Field label="Agenda" className="sm:col-span-2">
          <Textarea value={f.agenda} onChange={set('agenda')} placeholder={'1. Updates\n2. Blockers\n3. Next steps'} />
        </Field>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-zinc-300 sm:col-span-2">
          <input type="checkbox" checked={f.skip_on_leave} onChange={set('skip_on_leave')} className="h-4 w-4 accent-sky-500" />
          Leave out people who are on approved leave that day
        </label>
        {error && <div className="sm:col-span-2"><Alert>{error}</Alert></div>}
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" icon={UsersFour} loading={planning} disabled={disabled}>
            Plan meeting
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ step 2: review & send */

function ReviewCard({ plan, mode, ccAllowlist, onSent, onTrace }) {
  const [picked, setPicked] = useState(() => new Set(plan.attendees.map((a) => a.email)));
  const [subject, setSubject] = useState(plan.email_draft.subject);
  const [body, setBody] = useState(plan.email_draft.body);
  const [sendInvites, setSendInvites] = useState(true);
  const [sendEmail, setSendEmail] = useState(true);
  const [addMeet, setAddMeet] = useState(true);
  const [cc, setCc] = useState('');
  const ccList = [...new Set(cc.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  const toggle = (email) =>
    setPicked((s) => {
      const n = new Set(s);
      n.has(email) ? n.delete(email) : n.add(email);
      return n;
    });

  async function send() {
    setSending(true);
    setResult(null);
    try {
      const r = await meetingsAPI.send({
        title: plan.title,
        start: plan.start,
        end: plan.end,
        attendees: [...picked],
        cc: ccList,
        location: plan.location,
        description: plan.agenda ? `Agenda:\n${plan.agenda}` : null,
        send_invites: sendInvites,
        add_meet: addMeet,
        send_email: sendEmail,
        email_subject: subject,
        email_body: body,
      });
      setResult(r);
      onTrace(r.trace);
      onSent();
    } catch (err) {
      setResult({ localError: errorMessage(err) });
    } finally {
      setSending(false);
      setConfirm(false);
    }
  }

  const done = result && !result.localError && !result.event?.is_error;

  return (
    <Card glow="bg-gradient-to-r from-sky-400/15 via-cyan-300/15 to-teal-300/15">
      <CardHeader
        icon={EnvelopeSimple}
        title="2 · Review and send"
        subtitle={plan.when}
        action={<Badge tone={mode === 'google' ? 'emerald' : 'cyan'} dot>{mode === 'google' ? 'Google' : 'mock mode'}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-500">
              Invite ({picked.size}/{plan.attendees.length})
            </span>
            <button
              type="button"
              className="text-xs text-sky-700 hover:underline"
              onClick={() =>
                setPicked(picked.size === plan.attendees.length ? new Set() : new Set(plan.attendees.map((a) => a.email)))
              }
            >
              {picked.size === plan.attendees.length ? 'Select none' : 'Select all'}
            </button>
          </div>
          <ul className="max-h-[340px] space-y-1 overflow-y-auto pr-1">
            {plan.attendees.map((a) => (
              <li key={a.email}>
                <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-slate-900/[0.03]">
                  <input
                    type="checkbox"
                    checked={picked.has(a.email)}
                    onChange={() => toggle(a.email)}
                    className="h-4 w-4 accent-sky-500"
                    disabled={!!done}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-zinc-100">{a.name}</span>
                    <span className="block truncate text-xs text-zinc-500">{a.email} · {a.designation}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {plan.excluded.length > 0 && (
            <div className="mt-4">
              <span className="text-xs font-medium uppercase tracking-[0.14em] text-zinc-500">Left out</span>
              <ul className="mt-2 space-y-1.5">
                {plan.excluded.map((x) => (
                  <li key={x.name} className="flex items-start gap-2 rounded-xl bg-amber-400/10 px-3 py-2 text-xs ring-1 ring-amber-400/20">
                    <ClockCountdown size={14} className="mt-0.5 shrink-0 text-amber-500" />
                    <span>
                      <span className="font-medium text-zinc-100">{x.name}</span>
                      <span className="text-zinc-400"> · {x.reason}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <Field label="Email subject">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!!done} />
          </Field>
          <Field label="Email body">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-[220px]" disabled={!!done} />
          </Field>
          <Field
            label="CC (optional)"
            hint={
              ccAllowlist.length
                ? 'Employees, or outside addresses allowed in EMAIL_CC_ALLOWLIST. CC also gets the calendar invite.'
                : 'Employees only. To CC an outside address, add it to EMAIL_CC_ALLOWLIST in backend/.env.'
            }
          >
            <Input
              value={cc}
              onChange={(e) => setCc(e.target.value)}
              placeholder="name@company.com, other@gmail.com"
              disabled={!!done}
            />
          </Field>
          {ccAllowlist.length > 0 && !done && (
            <div className="-mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">Allowed outside:</span>
              {ccAllowlist.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setCc((v) => (ccList.includes(a) ? v : [v.trim(), a].filter(Boolean).join(', ')))}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 font-mono text-[11px] ring-1',
                    ccList.includes(a)
                      ? 'bg-sky-500/15 text-sky-700 ring-sky-400/30'
                      : 'bg-slate-900/[0.04] text-zinc-400 ring-slate-900/[0.08] hover:text-sky-700',
                  )}
                >
                  {ccList.includes(a) ? '✓ ' : '+ '}{a}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-zinc-300">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={sendInvites} onChange={(e) => setSendInvites(e.target.checked)} className="h-4 w-4 accent-sky-500" disabled={!!done} />
              Calendar sends invites
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={addMeet} onChange={(e) => setAddMeet(e.target.checked)} className="h-4 w-4 accent-sky-500" disabled={!!done} />
              Add Google Meet link
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="h-4 w-4 accent-sky-500" disabled={!!done} />
              Also send the email above
            </label>
          </div>
        </div>
      </div>

      {!done && (
        <div className="mt-6 flex items-center gap-3 border-t border-slate-900/[0.06] pt-5">
          <p className="text-xs text-zinc-500">
            Runs <span className="font-mono">create_calendar_event</span>
            {sendEmail && <> then <span className="font-mono">send_email</span></>} over one MCP connection.
          </p>
          <Button
            variant="primary"
            icon={PaperPlaneTilt}
            className="ml-auto"
            disabled={!picked.size || (sendEmail && (!subject.trim() || !body.trim()))}
            onClick={() => setConfirm(true)}
          >
            Schedule & send
          </Button>
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-3 border-t border-slate-900/[0.06] pt-5">
          {result.localError ? (
            <Alert>{result.localError}</Alert>
          ) : (
            <>
              <StepResult label="Calendar event" tool="create_calendar_event" r={result.event} />
              {result.email && <StepResult label="Email" tool="send_email" r={result.email} />}
              {!result.email && result.event?.is_error && sendEmail && (
                <p className="text-xs text-zinc-500">The email was not sent because the event failed.</p>
              )}
            </>
          )}
        </div>
      )}

      <Modal
        open={confirm}
        onClose={() => !sending && setConfirm(false)}
        title="Schedule and send?"
        description={
          mode === 'google'
            ? 'This creates a real Google Calendar event and sends real email. It cannot be undone.'
            : 'Mock mode: this is only written to the outbox. Nothing is really sent.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)} disabled={sending}>Cancel</Button>
            <Button variant="primary" icon={PaperPlaneTilt} loading={sending} onClick={send}>
              Yes, send to {picked.size}
            </Button>
          </>
        }
      >
        <ul className="space-y-1.5 text-sm text-zinc-300">
          <li>• <span className="font-medium text-zinc-100">{plan.title}</span>, {plan.when}</li>
          <li>• {sendInvites ? 'Calendar invites' : 'Calendar event (no invites)'} for {picked.size} people</li>
          {addMeet && <li>• With a Google Meet video-call link{mode !== 'google' ? ' (real link only in google mode)' : ''}</li>}
          {sendEmail && <li>• Email “{subject}” to {picked.size} people</li>}
          {ccList.length > 0 && <li>• CC: <span className="font-mono text-xs">{ccList.join(', ')}</span></li>}
        </ul>
      </Modal>
    </Card>
  );
}

function StepResult({ label, tool, r }) {
  const ok = r && !r.is_error;
  const rec = r?.json?.event || r?.json?.email;
  return (
    <div className={cn('flex items-start gap-3 rounded-xl px-4 py-3 ring-1',
      ok ? 'bg-emerald-400/10 ring-emerald-400/20' : 'bg-rose-500/10 ring-rose-400/20')}
    >
      {ok ? <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-emerald-500" />
        : <XCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-rose-500" />}
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-medium text-zinc-100">
          {label} <span className="font-mono text-xs font-normal text-zinc-500">· {tool} · {r?.call_ms} ms</span>
        </div>
        <div className="mt-0.5 text-zinc-400">{ok ? r.json.summary : r?.text}</div>
        {rec?.cc?.length > 0 && (
          <div className="mt-1 text-xs text-zinc-400">CC: {rec.cc.join(', ')}</div>
        )}
        {rec?.intended_to && (
          <div className="mt-1 text-xs text-amber-600">Test redirect on: went to {rec.to.join(', ')}</div>
        )}
        {rec?.meet_link && (
          <a href={rec.meet_link} target="_blank" rel="noreferrer" className="mr-4 mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline">
            Join Google Meet <ArrowSquareOut size={12} />
          </a>
        )}
        {rec?.link && (
          <a href={rec.link} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-sky-700 hover:underline">
            Open in Google Calendar <ArrowSquareOut size={12} />
          </a>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ history */

function SentHistory({ refreshKey, disabled }) {
  const { data, loading, error, reload } = useAsync(
    () => (disabled ? Promise.resolve(null) : meetingsAPI.sent(15)),
    [refreshKey, disabled],
  );
  if (disabled) return null;
  const items = data?.json?.items || [];
  return (
    <Card>
      <CardHeader
        icon={ClockCountdown}
        title="Sent history"
        subtitle="Read through the list_sent_messages MCP tool"
        action={<Button size="sm" icon={ArrowClockwise} loading={loading} onClick={reload}>Refresh</Button>}
      />
      {error && <Alert>{errorMessage(error)}</Alert>}
      {!error && loading && !data && <Skeleton className="h-24" />}
      {!loading && !items.length && !error && (
        <p className="rounded-xl bg-slate-900/[0.03] px-4 py-6 text-center text-sm text-zinc-500">Nothing sent yet.</p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-slate-900/[0.06]">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-3 py-3">
              <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg',
                it.kind === 'event' ? 'bg-sky-500/10 text-sky-700' : 'bg-teal-500/10 text-teal-700')}
              >
                {it.kind === 'event' ? <CalendarPlus size={16} /> : <EnvelopeSimple size={16} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-zinc-100">{it.title || it.subject}</div>
                <div className="truncate text-xs text-zinc-500">
                  {it.kind === 'event' ? 'Event' : 'Email'} · {it.to.length} recipient{it.to.length === 1 ? '' : 's'}
                  {it.cc?.length ? ` + CC ${it.cc.join(', ')}` : ''} · by {it.sent_by}
                </div>
              </div>
              <Badge tone={it.mode === 'google' ? 'emerald' : 'neutral'}>{it.mode}</Badge>
              <span className="hidden w-36 text-right text-xs tabular-nums text-zinc-500 sm:block">
                {new Date(it.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */

export default function Meetings() {
  const status = useAsync(() => meetingsAPI.status(), []);
  const depts = useAsync(() => departmentAPI.list(), []);
  const [plan, setPlan] = useState(null);
  const [planKey, setPlanKey] = useState(0);
  const [trace, setTrace] = useState([]);
  const [sentKey, setSentKey] = useState(0);
  const missing = notInstalled(status.error);
  const googleBroken = status.data?.mode === 'google' && !status.data?.connected;

  useEffect(() => {
    if (plan) document.getElementById('review')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [plan]);

  return (
    <>
      <PageHeader
        eyebrow="Calendar + Gmail via MCP"
        title="Schedule a meeting"
        description="Pick a team and a time. The HRMS plans it with your HR data (who's on leave), then creates the calendar invite and emails everyone, each step as an MCP tool call."
      />
      <div className="space-y-6">
        <Reveal>
          <StatusBanner status={status.data} error={status.error} loading={status.loading} />
        </Reveal>
        <Reveal delay={0.05}>
          <DetailsForm
            departments={depts.data || []}
            disabled={missing || status.loading}
            onTrace={setTrace}
            onPlanned={(p) => {
              setPlan(p);
              setPlanKey((k) => k + 1);
            }}
          />
        </Reveal>
        {plan && (
          <div id="review" className="scroll-mt-6">
            <ReviewCard
              key={planKey}
              plan={plan}
              mode={status.data?.mode}
              ccAllowlist={status.data?.cc_allowlist || []}
              onTrace={setTrace}
              onSent={() => setSentKey((k) => k + 1)}
            />
          </div>
        )}
        {googleBroken && plan && (
          <Alert tone="amber">Google isn't connected, so sending will fail. Fix the problem shown at the top first.</Alert>
        )}
        <TraceCard trace={trace} subtitle="MCP messages of the last step (plan or send)" />
        <SentHistory refreshKey={sentKey} disabled={missing || !!status.error} />
      </div>
    </>
  );
}
