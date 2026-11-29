import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Megaphone, PushPin, Plus, Sparkle, Trash, WarningCircle } from '@phosphor-icons/react';
import { announcementAPI, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cn, fmtDate, fmtRelative, useAsync } from '../lib/utils';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Reveal,
  Skeleton,
  Tabs,
  Textarea,
} from '../components/ui';

const EMPTY_FORM = { title: '', body: '', priority: 'normal', pinned: false };
const LONG_BODY = 420;

const authorName = (email) =>
  email
    ? email
        .split('@')[0]
        .split(/[._-]+/)
        .filter(Boolean)
        .map((p) => p[0].toUpperCase() + p.slice(1))
        .join(' ')
    : 'HR team';

function Toggle({ checked, onChange, label, hint, icon: Icon }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left ring-1 transition-all duration-500 ease-fluid',
        checked ? 'bg-slate-900/[0.05] ring-slate-900/[0.12]' : 'bg-slate-900/[0.02] ring-slate-900/[0.06] hover:bg-slate-900/[0.04]',
      )}
    >
      <Icon size={18} weight={checked ? 'regular' : 'light'} className={checked ? 'text-zinc-100' : 'text-zinc-500'} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-zinc-200">{label}</span>
        <span className="block text-xs text-zinc-500">{hint}</span>
      </span>
      <span
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors duration-500 ease-fluid',
          checked ? 'bg-gradient-to-r from-sky-500 to-cyan-500' : 'bg-slate-900/[0.08]',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-4 w-4 rounded-full transition-all duration-500 ease-fluid',
            checked ? 'left-[18px] bg-white' : 'left-0.5 bg-zinc-400',
          )}
        />
      </span>
    </button>
  );
}

function ComposeForm({ onSubmit, onCancel, saving }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ ...form, title: form.title.trim(), body: form.body.trim() });
      }}
      className="grid gap-4"
    >
      <Field label="Headline">
        <Input required minLength={2} maxLength={200} value={form.title} onChange={set('title')} placeholder="What’s happening?" />
      </Field>
      <Field label="Message">
        <Textarea required rows={7} value={form.body} onChange={set('body')} placeholder="Write it the way you’d say it." />
      </Field>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Toggle
          icon={WarningCircle}
          label="Mark as important"
          hint="Highlighted for everyone"
          checked={form.priority === 'important'}
          onChange={(v) => setForm((f) => ({ ...f, priority: v ? 'important' : 'normal' }))}
        />
        <Toggle
          icon={PushPin}
          label="Pin to top"
          hint="Stays above newer posts"
          checked={form.pinned}
          onChange={(v) => setForm((f) => ({ ...f, pinned: v }))}
        />
      </div>
      <div className="flex justify-end gap-2.5 pt-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          Publish
        </Button>
      </div>
    </form>
  );
}

function Post({ a, lead, canDelete, onDelete }) {
  const [open, setOpen] = useState(false);
  const important = a.priority === 'important';
  const long = a.body.length > LONG_BODY;
  const body = !long || open ? a.body : `${a.body.slice(0, LONG_BODY).trimEnd()}…`;

  return (
    <Card
      className="group"
      glow={important ? 'bg-amber-400/10' : undefined}
      coreClassName={cn(
        'relative overflow-hidden p-6 sm:p-8',
        important && 'bg-gradient-to-br from-amber-400/[0.06] via-ink-900/90 to-ink-900/90',
      )}
    >
      {important && (
        <div aria-hidden className="absolute inset-y-6 left-0 w-px bg-gradient-to-b from-transparent via-amber-300/60 to-transparent" />
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {a.pinned && (
            <Badge tone="violet">
              <PushPin size={11} weight="regular" /> Pinned
            </Badge>
          )}
          {important && (
            <Badge tone="amber">
              <WarningCircle size={11} weight="regular" /> Important
            </Badge>
          )}
          <span className="text-xs text-zinc-500" title={fmtDate(a.created_at)}>
            {fmtRelative(a.created_at)}
          </span>
        </div>
        {canDelete && (
          <IconButton
            icon={Trash}
            label="Delete announcement"
            className="-mr-2 -mt-1 opacity-100 transition-opacity duration-500 ease-fluid hover:text-rose-300 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
            onClick={() => onDelete(a)}
          />
        )}
      </div>

      <h2
        className={cn(
          'mt-4 font-semibold tracking-[-0.03em] text-zinc-50',
          lead ? 'text-2xl md:text-[2rem] md:leading-[1.1]' : 'text-xl',
        )}
      >
        {a.title}
      </h2>
      <p
        className={cn(
          'mt-3 whitespace-pre-line leading-relaxed text-zinc-400',
          lead ? 'max-w-3xl text-[15px]' : 'max-w-2xl text-sm',
        )}
      >
        {body}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="mt-2 text-xs font-medium text-zinc-300 transition-colors duration-300 ease-fluid hover:text-zinc-50"
        >
          {open ? 'Show less' : 'Read more'}
        </button>
      )}

      <div className="mt-6 flex items-center gap-2.5 border-t border-slate-900/[0.05] pt-4">
        <Avatar name={a.author_name || authorName(a.author_email)} size={26} />
        <div className="min-w-0 text-xs">
          <span className="text-zinc-300">{a.author_name || authorName(a.author_email)}</span>
          {a.author_email && <span className="text-zinc-600"> · {a.author_email}</span>}
        </div>
      </div>
    </Card>
  );
}

export default function Announcements() {
  const { isHR } = useAuth();
  const [filter, setFilter] = useState('all');
  const [composing, setComposing] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [saving, setSaving] = useState(false);

  const list = useAsync(() => announcementAPI.list(), []);

  const all = useMemo(
    () =>
      [...(list.data || [])].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || new Date(b.created_at) - new Date(a.created_at),
      ),
    [list.data],
  );
  const shown = all.filter((a) =>
    filter === 'pinned' ? a.pinned : filter === 'important' ? a.priority === 'important' : true,
  );

  const publish = async (body) => {
    setSaving(true);
    try {
      await announcementAPI.create(body);
      toast.success('Announcement published');
      setComposing(false);
      list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    setSaving(true);
    try {
      await announcementAPI.remove(deleting.id);
      toast.success('Announcement deleted');
      setDeleting(null);
      list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Company"
        title="Announcements"
        description="News, policy changes and moments worth knowing about — pinned and important posts stay on top."
        actions={
          isHR && (
            <Button variant="primary" icon={Plus} onClick={() => setComposing(true)}>
              New announcement
            </Button>
          )
        }
      />

      <div className="mx-auto max-w-4xl">
        <Reveal delay={0.04} className="mb-6">
          <Tabs
            tabs={[
              { value: 'all', label: 'All', count: list.data ? all.length : undefined },
              { value: 'pinned', label: 'Pinned', count: list.data ? all.filter((a) => a.pinned).length : undefined },
              {
                value: 'important',
                label: 'Important',
                count: list.data ? all.filter((a) => a.priority === 'important').length : undefined,
              },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </Reveal>

        {list.loading && !list.data ? (
          <div className="space-y-4">
            <Skeleton className="h-64 rounded-[1.75rem]" />
            <Skeleton className="h-48 rounded-[1.75rem]" />
            <Skeleton className="h-48 rounded-[1.75rem]" />
          </div>
        ) : list.error ? (
          <Card>
            <ErrorState message={errorMessage(list.error)} onRetry={list.reload} />
          </Card>
        ) : shown.length === 0 ? (
          <Card>
            <EmptyState
              icon={filter === 'all' ? Megaphone : Sparkle}
              title={filter === 'all' ? 'No announcements yet' : `Nothing ${filter} right now`}
              message={
                filter === 'all'
                  ? 'When HR shares news it will appear here.'
                  : 'Switch back to all posts to see everything.'
              }
              action={
                isHR &&
                filter === 'all' && (
                  <Button size="sm" variant="primary" icon={Plus} onClick={() => setComposing(true)}>
                    Write the first one
                  </Button>
                )
              }
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {shown.map((a, i) => (
              <Reveal key={a.id} delay={0.06 + Math.min(i, 6) * 0.05}>
                <Post a={a} lead={i === 0} canDelete={isHR} onDelete={setDeleting} />
              </Reveal>
            ))}
          </div>
        )}
      </div>

      <Modal open={composing} onClose={() => setComposing(false)} title="New announcement" description="Visible to everyone in the organisation." size="lg">
        {composing && <ComposeForm saving={saving} onSubmit={publish} onCancel={() => setComposing(false)} />}
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete announcement?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={confirmDelete}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-400">
          <span className="text-zinc-100">{deleting?.title}</span> will be removed for everyone.
        </p>
      </Modal>
    </>
  );
}
