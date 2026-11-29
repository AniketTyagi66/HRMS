import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  MagnifyingGlass,
  Plus,
  UsersThree,
  PencilSimple,
  Trash,
  EnvelopeSimple,
  Phone,
  MapPin,
} from '@phosphor-icons/react';
import { departmentAPI, employeeAPI, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtMoney, titleCase, todayISO, useAsync, useDebounced } from '../lib/utils';
import {
  Avatar,
  Button,
  Card,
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
  StatusBadge,
} from '../components/ui';

const PAGE_SIZE = 12;

const EMPTY_FORM = {
  full_name: '',
  email: '',
  phone: '',
  department_id: '',
  designation: '',
  employment_type: 'full_time',
  status: 'active',
  date_of_joining: todayISO(),
  manager_id: '',
  annual_salary: '',
  location: '',
  role: 'employee',
};

function EmployeeForm({ initial, departments, onSubmit, onCancel, saving, isNew }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    const body = {
      ...form,
      department_id: form.department_id ? Number(form.department_id) : null,
      manager_id: form.manager_id ? Number(form.manager_id) : null,
      annual_salary: form.annual_salary === '' ? 0 : Number(form.annual_salary),
      phone: form.phone || null,
      location: form.location || null,
      designation: form.designation || 'Associate',
    };
    if (!isNew) delete body.role;
    onSubmit(body);
  };

  return (
    <form id="employee-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Full name" className="sm:col-span-2">
        <Input required minLength={2} value={form.full_name} onChange={set('full_name')} />
      </Field>
      <Field label="Work email">
        <Input type="email" required value={form.email} onChange={set('email')} />
      </Field>
      <Field label="Phone">
        <Input value={form.phone || ''} onChange={set('phone')} />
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
      <Field label="Designation">
        <Input value={form.designation} onChange={set('designation')} placeholder="e.g. Senior Engineer" />
      </Field>
      <Field label="Employment type">
        <Select value={form.employment_type} onChange={set('employment_type')}>
          {['full_time', 'part_time', 'contract', 'intern'].map((v) => (
            <option key={v} value={v}>
              {titleCase(v)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Status">
        <Select value={form.status} onChange={set('status')}>
          {['active', 'on_leave', 'terminated'].map((v) => (
            <option key={v} value={v}>
              {titleCase(v)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Date of joining">
        <Input type="date" required value={form.date_of_joining} onChange={set('date_of_joining')} />
      </Field>
      <Field label="Annual salary (₹)">
        <Input type="number" min="0" step="1000" value={form.annual_salary} onChange={set('annual_salary')} />
      </Field>
      <Field label="Location">
        <Input value={form.location || ''} onChange={set('location')} />
      </Field>
      {isNew && (
        <Field label="Login role" hint="A login is created with a temporary password.">
          <Select value={form.role} onChange={set('role')}>
            {['employee', 'manager', 'hr', 'admin'].map((v) => (
              <option key={v} value={v}>
                {titleCase(v)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {isNew ? 'Add employee' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}

function EmployeeDetail({ emp, canSeeSalary }) {
  const rows = [
    ['Employee ID', emp.employee_code],
    ['Department', emp.department_name || '—'],
    ['Designation', emp.designation],
    ['Manager', emp.manager_name || '—'],
    ['Employment', titleCase(emp.employment_type)],
    ['Joined', fmtDate(emp.date_of_joining)],
    ...(canSeeSalary && emp.annual_salary != null ? [['Annual salary', fmtMoney(emp.annual_salary)]] : []),
  ];
  return (
    <div>
      <div className="mb-6 flex items-center gap-4">
        <Avatar name={emp.full_name} size={56} />
        <div>
          <div className="text-lg font-semibold tracking-tight text-zinc-50">{emp.full_name}</div>
          <div className="text-sm text-zinc-500">{emp.designation}</div>
          <div className="mt-2">
            <StatusBadge status={emp.status} />
          </div>
        </div>
      </div>
      <div className="mb-6 flex flex-wrap gap-2 text-xs text-zinc-400">
        <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-3 py-1.5">
          <EnvelopeSimple size={13} /> {emp.email}
        </span>
        {emp.phone && (
          <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-3 py-1.5">
            <Phone size={13} /> {emp.phone}
          </span>
        )}
        {emp.location && (
          <span className="flex items-center gap-1.5 rounded-full bg-slate-900/[0.04] px-3 py-1.5">
            <MapPin size={13} /> {emp.location}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[11px] uppercase tracking-[0.14em] text-zinc-600">{k}</dt>
            <dd className="mt-1 text-sm text-zinc-200">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function People() {
  const { isHR } = useAuth();
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search);

  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | employee
  const [deleting, setDeleting] = useState(null);
  const [saving, setSaving] = useState(false);

  const depts = useAsync(() => departmentAPI.list(), []);
  const list = useAsync(
    () =>
      employeeAPI.list({
        search: q || undefined,
        department_id: departmentId || undefined,
        status: status || undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    [q, departmentId, status, page],
  );

  useEffect(() => setPage(1), [q, departmentId, status]);

  const save = async (body) => {
    setSaving(true);
    try {
      if (editing === 'new') {
        const created = await employeeAPI.create(body);
        toast.success(`${created.full_name} added`, {
          description: `Employee ID ${created.employee_code}`,
        });
      } else {
        await employeeAPI.update(editing.id, body);
        toast.success('Employee updated');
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
      await employeeAPI.remove(deleting.id);
      toast.success(`${deleting.full_name} removed`);
      setDeleting(null);
      list.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const items = list.data?.items || [];

  return (
    <>
      <PageHeader
        eyebrow="Workforce"
        title="People"
        description="Everyone in the organisation — searchable, filterable and one click from their full profile."
        actions={
          isHR && (
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              Add employee
            </Button>
          )
        }
      />

      <Reveal delay={0.05}>
        <Card coreClassName="p-3 sm:p-4">
          <div className="mb-3 flex flex-col gap-2.5 md:flex-row">
            <div className="relative flex-1">
              <MagnifyingGlass
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email or employee ID"
                className="pl-10"
              />
            </div>
            <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="md:w-52">
              <option value="">All departments</option>
              {(depts.data || []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="md:w-40">
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="on_leave">On leave</option>
              <option value="terminated">Terminated</option>
            </Select>
          </div>

          {list.loading && !list.data ? (
            <LoadingBlock rows={8} />
          ) : list.error ? (
            <ErrorState message={errorMessage(list.error)} onRetry={list.reload} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={UsersThree}
              title="No one matches"
              message="Try a different search or clear the filters."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>ID</th>
                    <th>Department</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Joined</th>
                    {isHR && <th className="text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((e) => (
                    <tr key={e.id} className="cursor-pointer" onClick={() => setViewing(e)}>
                      <td>
                        <PersonCell name={e.full_name} sub={e.designation} />
                      </td>
                      <td className="font-mono text-xs text-zinc-400">{e.employee_code}</td>
                      <td>{e.department_name || '—'}</td>
                      <td className="text-zinc-400">{titleCase(e.employment_type)}</td>
                      <td>
                        <StatusBadge status={e.status} />
                      </td>
                      <td className="text-zinc-400">{fmtDate(e.date_of_joining)}</td>
                      {isHR && (
                        <td className="text-right" onClick={(ev) => ev.stopPropagation()}>
                          <div className="inline-flex gap-1">
                            <IconButton icon={PencilSimple} label="Edit" onClick={() => setEditing(e)} />
                            <IconButton
                              icon={Trash}
                              label="Delete"
                              className="hover:text-rose-300"
                              onClick={() => setDeleting(e)}
                            />
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {list.data && (
            <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onChange={setPage} />
          )}
        </Card>
      </Reveal>

      <Modal open={!!viewing} onClose={() => setViewing(null)} title="Profile">
        {viewing && <EmployeeDetail emp={viewing} canSeeSalary={isHR} />}
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add employee' : 'Edit employee'}
        size="lg"
      >
        {editing && (
          <EmployeeForm
            key={editing === 'new' ? 'new' : editing.id}
            isNew={editing === 'new'}
            initial={
              editing === 'new'
                ? EMPTY_FORM
                : {
                    ...EMPTY_FORM,
                    ...editing,
                    department_id: editing.department_id ?? '',
                    manager_id: editing.manager_id ?? '',
                    annual_salary: editing.annual_salary ?? '',
                  }
            }
            departments={depts.data || []}
            onSubmit={save}
            onCancel={() => setEditing(null)}
            saving={saving}
          />
        )}
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Remove employee?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={confirmDelete}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-400">
          This permanently deletes <span className="text-zinc-100">{deleting?.full_name}</span> along with their
          attendance, leave and payslip history.
        </p>
      </Modal>
    </>
  );
}
