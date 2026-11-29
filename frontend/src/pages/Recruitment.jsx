import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Briefcase,
  CaretDown,
  CaretLeft,
  CaretRight,
  EnvelopeSimple,
  Handshake,
  LockSimple,
  MapPin,
  PencilSimple,
  Phone,
  Plus,
  Prohibit,
  Star,
  UserPlus,
  UsersThree,
} from '@phosphor-icons/react';
import { departmentAPI, errorMessage, recruitmentAPI } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cn, fmtRelative, titleCase, useAsync } from '../lib/utils';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EASE,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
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

const PIPELINE = ['applied', 'screening', 'interview', 'offer', 'hired'];
const ALL_STAGES = [...PIPELINE, 'rejected'];
const STAGE_DOT = {
  applied: 'bg-zinc-400',
  screening: 'bg-accent-indigo',
  interview: 'bg-accent-cyan',
  offer: 'bg-accent-violet',
  hired: 'bg-accent-emerald',
  rejected: 'bg-accent-rose',
};
const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern'];

/* ------------------------------------------------------------------ stars */
function Stars({ value, onChange, size = 13 }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value || 0;
  return (
    <div className="flex items-center gap-0.5" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= shown;
        const Tag = onChange ? 'button' : 'span';
        return (
          <Tag
            key={n}
            {...(onChange
              ? {
                  type: 'button',
                  'aria-label': `Rate ${n} of 5`,
                  onMouseEnter: () => setHover(n),
                  onClick: (e) => {
                    e.stopPropagation();
                    onChange(n);
                  },
                }
              : {})}
            className={cn(
              'transition-all duration-300 ease-fluid',
              onChange && 'hover:scale-110 active:scale-95',
              on ? 'text-amber-300' : 'text-zinc-700',
            )}
          >
            <Star size={size} weight={on ? 'fill' : 'light'} />
          </Tag>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ forms */
const EMPTY_JOB = {
  title: '',
  department_id: '',
  location: '',
  employment_type: 'full_time',
  description: '',
  openings: 1,
  status: 'open',
};

function JobForm({ initial, departments, onSubmit, onCancel, saving, isNew }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    onSubmit({
      title: form.title.trim(),
      department_id: form.department_id ? Number(form.department_id) : null,
      location: form.location || null,
      employment_type: form.employment_type,
      description: form.description || null,
      openings: Number(form.openings) || 1,
      status: form.status,
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Role title" className="sm:col-span-2">
        <Input required minLength={2} value={form.title} onChange={set('title')} placeholder="e.g. Senior Backend Engineer" />
      </Field>
      <Field label="Department">
        <Select value={form.department_id ?? ''} onChange={set('department_id')}>
          <option value="">Unassigned</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Location">
        <Input value={form.location || ''} onChange={set('location')} placeholder="e.g. Bengaluru · Hybrid" />
      </Field>
      <Field label="Employment type">
        <Select value={form.employment_type} onChange={set('employment_type')}>
          {EMPLOYMENT_TYPES.map((v) => (
            <option key={v} value={v}>
              {titleCase(v)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Openings">
        <Input type="number" min="1" max="100" required value={form.openings} onChange={set('openings')} />
      </Field>
      <Field label="Status" className="sm:col-span-2">
        <Select value={form.status} onChange={set('status')}>
          {['open', 'on_hold', 'closed'].map((v) => (
            <option key={v} value={v}>
              {titleCase(v)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Description" className="sm:col-span-2">
        <Textarea
          value={form.description || ''}
          onChange={set('description')}
          placeholder="What the role owns, must-have skills, team context…"
        />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {isNew ? 'Post opening' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

function CandidateForm({ jobs, defaultJobId, onSubmit, onCancel, saving }) {
  const [form, setForm] = useState({
    job_id: defaultJobId ? String(defaultJobId) : String(jobs[0]?.id ?? ''),
    full_name: '',
    email: '',
    phone: '',
    stage: 'applied',
    rating: 0,
    years_experience: '',
    notes: '',
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    onSubmit({
      job_id: Number(form.job_id),
      full_name: form.full_name.trim(),
      email: form.email.trim(),
      phone: form.phone || null,
      stage: form.stage,
      rating: form.rating || null,
      years_experience: form.years_experience === '' ? null : Number(form.years_experience),
      notes: form.notes || null,
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Applying for" className="sm:col-span-2">
        <Select required value={form.job_id} onChange={set('job_id')}>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
              {j.status !== 'open' ? ` (${titleCase(j.status)})` : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Full name" className="sm:col-span-2">
        <Input required minLength={2} value={form.full_name} onChange={set('full_name')} />
      </Field>
      <Field label="Email">
        <Input type="email" required value={form.email} onChange={set('email')} />
      </Field>
      <Field label="Phone">
        <Input value={form.phone} onChange={set('phone')} />
      </Field>
      <Field label="Years of experience">
        <Input type="number" min="0" max="60" step="0.5" value={form.years_experience} onChange={set('years_experience')} />
      </Field>
      <Field label="Stage">
        <Select value={form.stage} onChange={set('stage')}>
          {ALL_STAGES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <span className="label">Initial rating</span>
        <div className="flex items-center gap-3">
          <Stars size={20} value={form.rating} onChange={(n) => setForm((f) => ({ ...f, rating: f.rating === n ? 0 : n }))} />
          <span className="text-xs text-zinc-600">{form.rating ? `${form.rating}/5` : 'Not rated'}</span>
        </div>
      </div>
      <Field label="Notes" className="sm:col-span-2">
        <Textarea value={form.notes} onChange={set('notes')} placeholder="Source, referral, first impressions…" />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Add candidate
        </Button>
      </div>
    </form>
  );
}

function CandidateDetail({ candidate, onSubmit, onCancel, saving }) {
  const [stage, setStage] = useState(candidate.stage);
  const [rating, setRating] = useState(candidate.rating || 0);
  const [notes, setNotes] = useState(candidate.notes || '');

  const submit = (e) => {
    e.preventDefault();
    const body = { stage, notes: notes || null };
    if (rating) body.rating = rating;
    onSubmit(body);
  };

  return (
    <form onSubmit={submit}>
      <div className="mb-5 flex items-center gap-4">
        <Avatar name={candidate.full_name} size={52} />
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold tracking-tight text-zinc-50">{candidate.full_name}</div>
          <div className="truncate text-sm text-zinc-500">{candidate.job_title || 'Candidate'}</div>
          <div className="mt-2">
            <StatusBadge status={candidate.stage} />
          </div>
        </div>
      </div>
      <div className="mb-6 flex flex-wrap gap-2 text-xs text-zinc-400">
        <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-3 py-1.5">
          <EnvelopeSimple size={13} weight="light" /> {candidate.email}
        </span>
        {candidate.phone && (
          <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-3 py-1.5">
            <Phone size={13} weight="light" /> {candidate.phone}
          </span>
        )}
        {candidate.years_experience != null && (
          <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-3 py-1.5">
            <Briefcase size={13} weight="light" /> {candidate.years_experience} yrs experience
          </span>
        )}
        <span className="rounded-full bg-slate-900/[0.04] px-3 py-1.5">Applied {fmtRelative(candidate.created_at)}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stage">
          <Select value={stage} onChange={(e) => setStage(e.target.value)}>
            {ALL_STAGES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
        </Field>
        <div>
          <span className="label">Rating</span>
          <div className="flex h-[42px] items-center gap-3">
            <Stars size={20} value={rating} onChange={setRating} />
            <span className="text-xs text-zinc-600">{rating ? `${rating}/5` : 'Not rated'}</span>
          </div>
        </div>
        <Field label="Notes" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Interview feedback, next steps…" />
        </Field>
      </div>
      <div className="flex justify-end gap-2.5 pt-5">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Close
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ kanban */
function CandidateCard({ c, showJob, busy, onMove, onRate, onOpen }) {
  const idx = PIPELINE.indexOf(c.stage);
  const prev = idx > 0 ? PIPELINE[idx - 1] : null;
  const next = idx >= 0 && idx < PIPELINE.length - 1 ? PIPELINE[idx + 1] : null;

  return (
    <motion.div
      layout
      layoutId={`cand-${c.id}`}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: busy ? 0.55 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.5, ease: EASE }}
      onClick={() => onOpen(c)}
      className="group cursor-pointer rounded-2xl bg-ink-850/80 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ring-1 ring-slate-900/[0.06] transition-colors duration-500 ease-fluid hover:ring-slate-900/[0.12]"
    >
      <div className="flex items-start gap-3">
        <Avatar name={c.full_name} size={34} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-zinc-100">{c.full_name}</div>
          <div className="truncate text-[11px] text-zinc-500">
            {showJob && c.job_title ? c.job_title : c.email}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <Stars value={c.rating} onChange={(n) => onRate(c, n)} />
        <span className="text-[11px] tabular-nums text-zinc-500">
          {c.years_experience != null ? `${c.years_experience} yrs` : '—'}
        </span>
      </div>
      <div
        className="mt-3 flex items-center justify-between border-t border-slate-900/[0.05] pt-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <IconButton
          icon={CaretLeft}
          size={14}
          label={prev ? `Move to ${titleCase(prev)}` : 'First stage'}
          disabled={!prev || busy}
          onClick={() => prev && onMove(c, prev)}
          className="h-7 w-7 disabled:opacity-25"
        />
        <IconButton
          icon={Prohibit}
          size={14}
          label="Reject"
          disabled={busy || c.stage === 'hired'}
          onClick={() => onMove(c, 'rejected')}
          className="h-7 w-7 hover:text-rose-300 disabled:opacity-25"
        />
        <IconButton
          icon={CaretRight}
          size={14}
          label={next ? `Move to ${titleCase(next)}` : 'Final stage'}
          disabled={!next || busy}
          onClick={() => next && onMove(c, next)}
          className="h-7 w-7 disabled:opacity-25"
        />
      </div>
    </motion.div>
  );
}

function KanbanSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden">
      {PIPELINE.map((s) => (
        <div key={s} className="w-[260px] shrink-0 space-y-2.5 xl:w-auto xl:min-w-0 xl:flex-1">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-[118px] rounded-2xl" />
          <Skeleton className="h-[118px] rounded-2xl" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function Recruitment() {
  const { isHR } = useAuth();
  const [jobId, setJobId] = useState(null); // null = all
  const [jobStatus, setJobStatus] = useState('');
  const [editingJob, setEditingJob] = useState(null); // null | 'new' | job
  const [addingCandidate, setAddingCandidate] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [showRejected, setShowRejected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const depts = useAsync(() => (isHR ? departmentAPI.list() : Promise.resolve([])), [isHR]);
  const jobs = useAsync(
    () => (isHR ? recruitmentAPI.jobs({ status: jobStatus || undefined }) : Promise.resolve([])),
    [isHR, jobStatus],
  );
  const candidates = useAsync(
    () => (isHR ? recruitmentAPI.candidates({ job_id: jobId || undefined }) : Promise.resolve([])),
    [isHR, jobId],
  );

  const jobList = jobs.data || [];
  const cands = candidates.data || [];
  const selectedJob = jobList.find((j) => j.id === jobId) || null;

  const byStage = useMemo(() => {
    const m = Object.fromEntries(ALL_STAGES.map((s) => [s, []]));
    for (const c of cands) (m[c.stage] || m.applied).push(c);
    return m;
  }, [cands]);

  const openRoles = jobList.filter((j) => j.status === 'open');
  const totalOpenings = openRoles.reduce((s, j) => s + Number(j.openings || 0), 0);

  if (!isHR) {
    return (
      <>
        <PageHeader eyebrow="Talent" title="Recruitment" />
        <Reveal delay={0.05}>
          <Card>
            <EmptyState
              icon={LockSimple}
              title="Recruitment is HR-only"
              message="Job openings and candidate pipelines are visible to HR and admins. Ask your HR partner if you need to refer someone."
            />
          </Card>
        </Reveal>
      </>
    );
  }

  const reloadAll = () => {
    jobs.reload();
    candidates.reload();
  };

  const saveJob = async (body) => {
    setSaving(true);
    try {
      if (editingJob === 'new') {
        const created = await recruitmentAPI.createJob(body);
        toast.success(`${created.title} posted`, { description: `${created.openings} opening(s)` });
        setJobId(created.id);
      } else {
        await recruitmentAPI.updateJob(editingJob.id, body);
        toast.success('Opening updated');
      }
      setEditingJob(null);
      reloadAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const addCandidate = async (body) => {
    setSaving(true);
    try {
      const c = await recruitmentAPI.createCandidate(body);
      toast.success(`${c.full_name} added to the pipeline`, { description: c.job_title || undefined });
      setAddingCandidate(false);
      reloadAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const patchCandidate = async (c, body, message) => {
    setBusyId(c.id);
    candidates.setData((list) => (list || []).map((x) => (x.id === c.id ? { ...x, ...body } : x)));
    try {
      await recruitmentAPI.updateCandidate(c.id, body);
      toast.success(message);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
      candidates.reload();
    }
  };

  const move = (c, stage) =>
    patchCandidate(
      c,
      { stage },
      stage === 'rejected' ? `${c.full_name} rejected` : `${c.full_name} moved to ${titleCase(stage)}`,
    );
  const rate = (c, rating) => patchCandidate(c, { rating }, `Rated ${c.full_name} ${rating}/5`);

  const saveDetail = async (body) => {
    setSaving(true);
    try {
      await recruitmentAPI.updateCandidate(viewing.id, body);
      toast.success(`${viewing.full_name} updated`);
      setViewing(null);
      reloadAll();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Talent"
        title="Recruitment"
        description="Every opening and every candidate, moving through one pipeline from first application to signed offer."
        actions={
          <>
            <Button icon={Briefcase} onClick={() => setEditingJob('new')}>
              New opening
            </Button>
            <Button
              variant="primary"
              icon={UserPlus}
              disabled={jobList.length === 0}
              onClick={() => setAddingCandidate(true)}
            >
              Add candidate
            </Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatTile label="Open roles" value={openRoles.length} sub={`${totalOpenings} seats to fill`} icon={Briefcase} accent="text-accent-violet" />
        <StatTile label="In pipeline" value={cands.filter((c) => PIPELINE.slice(0, 4).includes(c.stage)).length} sub={selectedJob ? selectedJob.title : 'Across all roles'} icon={UsersThree} accent="text-accent-indigo" delay={0.04} />
        <StatTile label="Interviewing" value={byStage.interview.length} sub={`${byStage.offer.length} at offer stage`} icon={Handshake} accent="text-accent-cyan" delay={0.08} />
        <StatTile label="Hired" value={byStage.hired.length} sub={`${byStage.rejected.length} rejected`} icon={UserPlus} accent="text-accent-emerald" delay={0.12} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* jobs */}
        <Reveal delay={0.05}>
          <Card coreClassName="p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2 px-1">
              <h3 className="text-[15px] font-medium tracking-tight text-zinc-100">Openings</h3>
              <Select value={jobStatus} onChange={(e) => setJobStatus(e.target.value)} className="h-8 w-32 py-1 text-xs">
                <option value="">Any status</option>
                <option value="open">Open</option>
                <option value="on_hold">On hold</option>
                <option value="closed">Closed</option>
              </Select>
            </div>

            {jobs.loading && !jobs.data ? (
              <div className="space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-[68px] rounded-2xl" />
                ))}
              </div>
            ) : jobs.error ? (
              <ErrorState message={errorMessage(jobs.error)} onRetry={jobs.reload} />
            ) : (
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 xl:mx-0 xl:flex-col xl:overflow-visible xl:px-0 xl:pb-0">
                <button
                  type="button"
                  onClick={() => setJobId(null)}
                  className={cn(
                    'flex w-[220px] shrink-0 items-center justify-between rounded-2xl px-3.5 py-3 text-left ring-1 transition-all duration-500 ease-fluid xl:w-auto',
                    jobId == null
                      ? 'bg-slate-900/[0.06] ring-slate-900/[0.12]'
                      : 'bg-transparent ring-slate-900/[0.04] hover:bg-slate-900/[0.03]',
                  )}
                >
                  <span className="text-sm font-medium text-zinc-100">All openings</span>
                  <span className="text-xs tabular-nums text-zinc-500">{jobList.length}</span>
                </button>
                {jobList.length === 0 ? (
                  <div className="w-full px-2 py-6 text-center text-sm text-zinc-500">
                    No openings{jobStatus ? ' with this status' : ' yet'}.
                  </div>
                ) : (
                  jobList.map((j) => {
                    const active = j.id === jobId;
                    return (
                      <div
                        key={j.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setJobId(j.id)}
                        onKeyDown={(e) => e.key === 'Enter' && setJobId(j.id)}
                        className={cn(
                          'group relative w-[240px] shrink-0 cursor-pointer rounded-2xl px-3.5 py-3 ring-1 transition-all duration-500 ease-fluid xl:w-auto',
                          active ? 'bg-slate-900/[0.06] ring-slate-900/[0.12]' : 'ring-slate-900/[0.04] hover:bg-slate-900/[0.03]',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-zinc-100">{j.title}</div>
                            <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-zinc-500">
                              {j.department_name || 'No department'}
                              {j.location && (
                                <>
                                  <span className="text-zinc-700">·</span>
                                  <MapPin size={11} weight="light" />
                                  <span className="truncate">{j.location}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <IconButton
                            icon={PencilSimple}
                            size={14}
                            label="Edit opening"
                            className="-mr-1.5 -mt-1 h-7 w-7 opacity-60 group-hover:opacity-100"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingJob(j);
                            }}
                          />
                        </div>
                        <div className="mt-2.5 flex items-center justify-between">
                          <StatusBadge status={j.status} />
                          <span className="text-[11px] tabular-nums text-zinc-500">
                            {j.candidate_count} cand. · {j.openings} seat{j.openings === 1 ? '' : 's'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </Card>
        </Reveal>

        {/* pipeline */}
        <Reveal delay={0.1} className="min-w-0">
          <Card coreClassName="p-3 sm:p-4">
            <div className="mb-4 flex flex-col gap-1 px-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="truncate text-[15px] font-medium tracking-tight text-zinc-100">
                  {selectedJob ? selectedJob.title : 'All pipelines'}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {selectedJob
                    ? `${titleCase(selectedJob.employment_type)} · ${selectedJob.openings} opening${selectedJob.openings === 1 ? '' : 's'}`
                    : `${cands.length} candidates across ${jobList.length} roles`}
                </p>
              </div>
              {selectedJob && (
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => setAddingCandidate(true)}>
                  Add to this role
                </Button>
              )}
            </div>

            {candidates.loading && !candidates.data ? (
              <KanbanSkeleton />
            ) : candidates.error ? (
              <ErrorState message={errorMessage(candidates.error)} onRetry={candidates.reload} />
            ) : cands.length === 0 ? (
              <EmptyState
                icon={UsersThree}
                title="No candidates yet"
                message={
                  jobList.length === 0
                    ? 'Post an opening first, then add candidates to its pipeline.'
                    : 'Add a candidate to start this pipeline.'
                }
                action={
                  jobList.length > 0 && (
                    <Button size="sm" icon={UserPlus} onClick={() => setAddingCandidate(true)}>
                      Add candidate
                    </Button>
                  )
                }
              />
            ) : (
              <>
                <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
                  {PIPELINE.map((stage) => (
                    <div
                      key={stage}
                      className="flex w-[260px] shrink-0 snap-start flex-col rounded-[1.25rem] bg-slate-900/[0.015] p-2 ring-1 ring-slate-900/[0.04] xl:w-auto xl:min-w-[190px] xl:flex-1"
                    >
                      <div className="mb-2 flex items-center justify-between px-1.5 pt-1">
                        <span className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400">
                          <span className={cn('h-1.5 w-1.5 rounded-full', STAGE_DOT[stage])} />
                          {titleCase(stage)}
                        </span>
                        <span className="rounded-full bg-slate-900/[0.04] px-2 py-0.5 text-[11px] tabular-nums text-zinc-500">
                          {byStage[stage].length}
                        </span>
                      </div>
                      <div className="flex min-h-[120px] flex-col gap-2">
                        <AnimatePresence initial={false}>
                          {byStage[stage].map((c) => (
                            <CandidateCard
                              key={c.id}
                              c={c}
                              showJob={jobId == null}
                              busy={busyId === c.id}
                              onMove={move}
                              onRate={rate}
                              onOpen={setViewing}
                            />
                          ))}
                        </AnimatePresence>
                        {byStage[stage].length === 0 && (
                          <div className="grid flex-1 place-items-center rounded-2xl border border-dashed border-slate-900/[0.06] px-3 py-6 text-center text-[11px] text-zinc-600">
                            Nobody here
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* rejected */}
                <div className="mt-3 rounded-2xl bg-slate-900/[0.015] ring-1 ring-slate-900/[0.04]">
                  <button
                    type="button"
                    onClick={() => setShowRejected((v) => !v)}
                    disabled={byStage.rejected.length === 0}
                    className="flex w-full items-center justify-between px-4 py-3 text-left disabled:cursor-default"
                  >
                    <span className="flex items-center gap-2 text-xs text-zinc-400">
                      <span className={cn('h-1.5 w-1.5 rounded-full', STAGE_DOT.rejected)} />
                      Rejected
                      <Badge tone="rose">{byStage.rejected.length}</Badge>
                    </span>
                    {byStage.rejected.length > 0 && (
                      <CaretDown
                        size={14}
                        weight="light"
                        className={cn(
                          'text-zinc-500 transition-transform duration-500 ease-fluid',
                          showRejected && 'rotate-180',
                        )}
                      />
                    )}
                  </button>
                  <AnimatePresence initial={false}>
                    {showRejected && byStage.rejected.length > 0 && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.5, ease: EASE }}
                        className="overflow-hidden"
                      >
                        <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2 lg:grid-cols-3">
                          {byStage.rejected.map((c) => (
                            <div
                              key={c.id}
                              className="flex items-center gap-3 rounded-xl bg-slate-900/[0.02] px-3 py-2.5 ring-1 ring-slate-900/[0.04]"
                            >
                              <Avatar name={c.full_name} size={28} className="opacity-60" />
                              <button type="button" onClick={() => setViewing(c)} className="min-w-0 flex-1 text-left">
                                <div className="truncate text-sm text-zinc-300">{c.full_name}</div>
                                <div className="truncate text-[11px] text-zinc-600">{c.job_title || c.email}</div>
                              </button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyId === c.id}
                                onClick={() => move(c, 'applied')}
                              >
                                Restore
                              </Button>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </>
            )}
          </Card>
        </Reveal>
      </div>

      <Modal
        open={!!editingJob}
        onClose={() => setEditingJob(null)}
        title={editingJob === 'new' ? 'New job opening' : 'Edit opening'}
        size="lg"
      >
        {editingJob && (
          <JobForm
            key={editingJob === 'new' ? 'new' : editingJob.id}
            isNew={editingJob === 'new'}
            initial={
              editingJob === 'new'
                ? EMPTY_JOB
                : {
                    ...EMPTY_JOB,
                    ...editingJob,
                    department_id: editingJob.department_id ?? '',
                    location: editingJob.location ?? '',
                    description: editingJob.description ?? '',
                  }
            }
            departments={depts.data || []}
            onSubmit={saveJob}
            onCancel={() => setEditingJob(null)}
            saving={saving}
          />
        )}
      </Modal>

      <Modal open={addingCandidate} onClose={() => setAddingCandidate(false)} title="Add candidate" size="lg">
        {addingCandidate && (
          <CandidateForm
            jobs={jobList}
            defaultJobId={jobId}
            onSubmit={addCandidate}
            onCancel={() => setAddingCandidate(false)}
            saving={saving}
          />
        )}
      </Modal>

      <Modal open={!!viewing} onClose={() => setViewing(null)} title="Candidate">
        {viewing && (
          <CandidateDetail
            key={viewing.id}
            candidate={viewing}
            onSubmit={saveDetail}
            onCancel={() => setViewing(null)}
            saving={saving}
          />
        )}
      </Modal>
    </>
  );
}
