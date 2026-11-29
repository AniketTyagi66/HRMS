import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Buildings, Crown, PencilSimple, Plus, Trash, UsersThree } from '@phosphor-icons/react';
import { departmentAPI, employeeAPI, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cn, useAsync } from '../lib/utils';
import {
  Avatar,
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
  Select,
  Skeleton,
  StatTile,
  Textarea,
} from '../components/ui';

const EMPTY_FORM = { name: '', description: '', head_id: '' };

function DepartmentForm({ initial, employees, onSubmit, onCancel, saving, isNew }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    onSubmit({
      name: form.name.trim(),
      description: form.description?.trim() || null,
      head_id: form.head_id ? Number(form.head_id) : null,
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="Name">
        <Input required minLength={2} maxLength={100} value={form.name} onChange={set('name')} placeholder="e.g. Engineering" />
      </Field>
      <Field label="Department head" hint="Optional — any active employee.">
        <Select value={form.head_id ?? ''} onChange={set('head_id')}>
          <option value="">No head assigned</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.full_name} · {e.designation}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Description">
        <Textarea
          value={form.description || ''}
          onChange={set('description')}
          placeholder="What this team owns and how it works."
        />
      </Field>
      <div className="flex justify-end gap-2.5 pt-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {isNew ? 'Create department' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

function DepartmentCard({ dept, share, featured, canEdit, onEdit, onDelete }) {
  return (
    <Card className="group h-full" coreClassName={cn('flex h-full flex-col p-5 sm:p-6', featured && 'sm:p-7')}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-900/[0.04] ring-1 ring-slate-900/[0.06]">
          <Buildings size={20} weight="light" className="text-zinc-300" />
        </div>
        {canEdit && (
          <div className="flex gap-1 opacity-100 transition-opacity duration-500 ease-fluid md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
            <IconButton icon={PencilSimple} label={`Edit ${dept.name}`} onClick={() => onEdit(dept)} />
            <IconButton
              icon={Trash}
              label={`Delete ${dept.name}`}
              className="hover:text-rose-300"
              onClick={() => onDelete(dept)}
            />
          </div>
        )}
      </div>

      <h3
        className={cn(
          'mt-5 font-semibold tracking-[-0.02em] text-zinc-50',
          featured ? 'text-2xl md:text-[1.75rem]' : 'text-lg',
        )}
      >
        {dept.name}
      </h3>
      <p className={cn('mt-2 text-sm leading-relaxed text-zinc-500', featured ? 'line-clamp-4 max-w-xl' : 'line-clamp-3')}>
        {dept.description || 'No description yet.'}
      </p>

      <div className="mt-auto pt-6">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-zinc-600">Headcount</div>
            <div
              className={cn(
                'mt-1 font-semibold leading-none tracking-[-0.04em] text-zinc-50 tabular-nums',
                featured ? 'text-5xl' : 'text-3xl',
              )}
            >
              {dept.employee_count}
            </div>
          </div>
          <span className="text-xs tabular-nums text-zinc-500">{Math.round(share * 100)}% of org</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-slate-900/[0.05]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-accent-violet to-accent-indigo transition-[width] duration-700 ease-fluid"
            style={{ width: `${Math.max(share * 100, dept.employee_count ? 2 : 0)}%` }}
          />
        </div>

        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-slate-900/[0.02] p-3 ring-1 ring-slate-900/[0.05]">
          {dept.head_name ? (
            <>
              <Avatar name={dept.head_name} size={30} />
              <div className="min-w-0">
                <div className="truncate text-sm text-zinc-200">{dept.head_name}</div>
                <div className="flex items-center gap-1 text-[11px] text-zinc-500">
                  <Crown size={11} weight="light" /> Department head
                </div>
              </div>
            </>
          ) : (
            <span className="px-1 text-xs text-zinc-500">No head assigned</span>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function Departments() {
  const { isHR } = useAuth();
  const [editing, setEditing] = useState(null); // null | 'new' | department
  const [deleting, setDeleting] = useState(null);
  const [saving, setSaving] = useState(false);

  const list = useAsync(() => departmentAPI.list(), []);
  const people = useAsync(
    () => (isHR ? employeeAPI.list({ page_size: 200, status: 'active' }) : Promise.resolve({ items: [] })),
    [isHR],
  );

  const depts = useMemo(
    () => [...(list.data || [])].sort((a, b) => b.employee_count - a.employee_count || a.name.localeCompare(b.name)),
    [list.data],
  );
  const total = depts.reduce((s, d) => s + (d.employee_count || 0), 0);
  const headed = depts.filter((d) => d.head_id).length;

  const save = async (body) => {
    setSaving(true);
    try {
      if (editing === 'new') {
        const created = await departmentAPI.create(body);
        toast.success(`${created.name} created`);
      } else {
        await departmentAPI.update(editing.id, body);
        toast.success('Department updated');
      }
      setEditing(null);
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
      await departmentAPI.remove(deleting.id);
      toast.success(`${deleting.name} deleted`);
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
        eyebrow="Organisation"
        title="Departments"
        description="How the company is structured — every team, who leads it and how many people it carries."
        actions={
          isHR && (
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              Add department
            </Button>
          )
        }
      />

      {list.data && depts.length > 0 && (
        <div className="mb-6 grid gap-4 md:grid-cols-3">
          <StatTile label="Departments" value={depts.length} icon={Buildings} delay={0.04} />
          <StatTile label="People assigned" value={total} icon={UsersThree} accent="text-accent-violet" delay={0.08} />
          <StatTile
            label="With a head"
            value={`${headed}/${depts.length}`}
            sub={headed < depts.length ? `${depts.length - headed} still need a lead` : 'Every team has a lead'}
            icon={Crown}
            accent="text-accent-amber"
            delay={0.12}
          />
        </div>
      )}

      {list.loading && !list.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className={cn('h-64 rounded-[1.75rem]', i === 0 && 'md:col-span-2')} />
          ))}
        </div>
      ) : list.error ? (
        <Card>
          <ErrorState message={errorMessage(list.error)} onRetry={list.reload} />
        </Card>
      ) : depts.length === 0 ? (
        <Card>
          <EmptyState
            icon={Buildings}
            title="No departments yet"
            message="Create your first department to start organising people into teams."
            action={
              isHR && (
                <Button variant="primary" size="sm" icon={Plus} onClick={() => setEditing('new')}>
                  Add department
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {depts.map((d, i) => (
            <Reveal key={d.id} delay={0.06 + Math.min(i, 8) * 0.04} className={cn(i === 0 && depts.length > 2 && 'md:col-span-2')}>
              <DepartmentCard
                dept={d}
                share={total ? d.employee_count / total : 0}
                featured={i === 0 && depts.length > 2}
                canEdit={isHR}
                onEdit={setEditing}
                onDelete={setDeleting}
              />
            </Reveal>
          ))}
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add department' : 'Edit department'}
      >
        {editing && (
          <DepartmentForm
            key={editing === 'new' ? 'new' : editing.id}
            isNew={editing === 'new'}
            initial={
              editing === 'new'
                ? EMPTY_FORM
                : { name: editing.name, description: editing.description || '', head_id: editing.head_id ?? '' }
            }
            employees={people.data?.items || []}
            onSubmit={save}
            onCancel={() => setEditing(null)}
            saving={saving}
          />
        )}
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete department?"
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
          This deletes <span className="text-zinc-100">{deleting?.name}</span>.
          {deleting?.employee_count > 0 && (
            <>
              {' '}
              Its {deleting.employee_count} {deleting.employee_count === 1 ? 'member' : 'members'} will be left
              unassigned.
            </>
          )}
        </p>
      </Modal>
    </>
  );
}
