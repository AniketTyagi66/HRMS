import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import {
  BookOpenText,
  CloudArrowUp,
  FilePdf,
  FileText,
  FileMd,
  MagnifyingGlass,
  Trash,
  Scissors,
  Database,
  Target,
  Quotes,
} from '@phosphor-icons/react';
import { errorMessage, knowledgeAPI } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cn, fmtBytes, fmtRelative, titleCase, useAsync } from '../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EASE,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Reveal,
  Select,
  StatusBadge,
} from '../components/ui';

const CATEGORIES = ['policy', 'handbook', 'benefits', 'compliance', 'other'];
const ACCEPT = '.pdf,.txt,.md,.markdown';

function fileIcon(name) {
  if (/\.pdf$/i.test(name)) return FilePdf;
  if (/\.(md|markdown)$/i.test(name)) return FileMd;
  return FileText;
}

const PIPELINE = [
  { icon: CloudArrowUp, label: 'Upload', body: 'PDF, Markdown or text' },
  { icon: Scissors, label: 'Chunk', body: 'Heading-aware, overlapping' },
  { icon: Database, label: 'Index', body: 'BM25 + optional embeddings' },
  { icon: Target, label: 'Retrieve', body: 'Top-k passages per query' },
  { icon: Quotes, label: 'Cite', body: 'Policy Agent answers with sources' },
];

function Highlight({ text, query }) {
  const terms = query
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length > 2);
  if (!terms.length) return text;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) =>
    terms.includes(part.toLowerCase()) ? (
      <mark key={i} className="rounded bg-cyan-300/15 px-0.5 text-cyan-200">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function UploadZone({ onUploaded }) {
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('policy');
  const [progress, setProgress] = useState(null);

  const pick = (f) => {
    if (!f) return;
    if (!/\.(pdf|txt|md|markdown)$/i.test(f.name)) {
      toast.error('Unsupported file type', { description: 'Upload a PDF, Markdown or .txt file.' });
      return;
    }
    setFile(f);
    setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
  };

  const upload = async () => {
    setProgress(0);
    try {
      const doc = await knowledgeAPI.upload(file, { title, category }, setProgress);
      toast.success('Document indexed', { description: `${doc.title} · ${doc.chunk_count} chunks` });
      setFile(null);
      setTitle('');
      onUploaded();
    } catch (err) {
      toast.error(errorMessage(err, 'Upload failed'));
    } finally {
      setProgress(null);
    }
  };

  return (
    <Card coreClassName="p-5 sm:p-6">
      <CardHeader icon={CloudArrowUp} title="Add to knowledge base" subtitle="Indexed instantly for the Policy Agent" />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          pick(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          'flex w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-all duration-500 ease-fluid',
          drag
            ? 'border-cyan-300/60 bg-cyan-300/[0.05]'
            : 'border-slate-900/10 bg-slate-900/[0.015] hover:border-slate-900/20 hover:bg-slate-900/[0.03]',
        )}
      >
        <motion.div animate={{ y: drag ? -4 : 0 }} transition={{ duration: 0.5, ease: EASE }}>
          <CloudArrowUp size={34} weight="light" className="text-zinc-400" />
        </motion.div>
        <div className="mt-3 text-sm text-zinc-200">
          {file ? file.name : 'Drop a document here, or click to browse'}
        </div>
        <div className="mt-1 text-xs text-zinc-500">
          {file ? fmtBytes(file.size) : 'PDF, Markdown or plain text · up to 15 MB'}
        </div>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {file && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE }}
          className="mt-4 grid gap-3 sm:grid-cols-[1fr_160px_auto]"
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" />
          <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {titleCase(c)}
              </option>
            ))}
          </Select>
          <Button variant="primary" onClick={upload} loading={progress !== null}>
            {progress !== null && progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : 'Upload & index'}
          </Button>
        </motion.div>
      )}
    </Card>
  );
}

function Playground() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const [loading, setLoading] = useState(false);
  const [lastQ, setLastQ] = useState('');

  const run = async (e) => {
    e?.preventDefault();
    if (!q.trim()) return;
    setLoading(true);
    try {
      setHits(await knowledgeAPI.search(q.trim(), 5));
      setLastQ(q.trim());
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const top = hits?.[0]?.score || 1;

  return (
    <Card coreClassName="p-5 sm:p-6">
      <CardHeader
        icon={Target}
        title="Retrieval playground"
        subtitle="See exactly which passages the Policy Agent would read"
      />
      <form onSubmit={run} className="flex gap-2">
        <div className="relative flex-1">
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" placeholder="e.g. how many sick days do we get?" />
        </div>
        <Button type="submit" loading={loading}>
          Search
        </Button>
      </form>

      <div className="mt-5 space-y-3">
        {hits && hits.length === 0 && (
          <EmptyState icon={MagnifyingGlass} title="No matching passages" message="Try different wording or upload more documents." />
        )}
        {hits?.map((h, i) => (
          <motion.div
            key={h.chunk_id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: i * 0.05, ease: EASE }}
            className="rounded-2xl bg-slate-900/[0.02] p-4 ring-1 ring-slate-900/[0.05]"
          >
            <div className="mb-2 flex items-center gap-2 text-xs">
              <span className="grid h-5 w-5 place-items-center rounded-md bg-cyan-300/10 text-[10px] font-medium text-cyan-300">
                {i + 1}
              </span>
              <span className="truncate font-medium text-zinc-200">{h.document_title}</span>
              {h.heading && <span className="truncate text-zinc-500">· {h.heading}</span>}
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <div className="h-1 w-16 overflow-hidden rounded-full bg-slate-900/[0.06]">
                  <div className="h-full rounded-full bg-cyan-300/70" style={{ width: `${Math.max(8, (h.score / top) * 100)}%` }} />
                </div>
                <span className="font-mono text-[10px] text-zinc-500">{h.score.toFixed(2)}</span>
              </div>
            </div>
            <p className="line-clamp-4 text-[13px] leading-relaxed text-zinc-400">
              <Highlight text={h.text} query={lastQ} />
            </p>
          </motion.div>
        ))}
      </div>
    </Card>
  );
}

export default function Knowledge() {
  const { isHR } = useAuth();
  const docs = useAsync(() => knowledgeAPI.documents(), []);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await knowledgeAPI.remove(deleting.id);
      toast.success('Document removed from the index');
      setDeleting(null);
      docs.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const list = docs.data || [];
  const totalChunks = list.reduce((n, d) => n + d.chunk_count, 0);

  return (
    <>
      <PageHeader
        eyebrow="Retrieval-augmented generation"
        title="Knowledge base"
        description="Your handbook, policies and benefit guides — chunked, indexed and cited by the Policy Agent whenever someone asks."
        actions={
          <div className="flex gap-2">
            <Badge tone="violet">{list.length} documents</Badge>
            <Badge tone="neutral">{totalChunks} chunks</Badge>
          </div>
        }
      />

      <Reveal>
        <div className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {PIPELINE.map((s, i) => (
            <div key={s.label} className="relative flex items-center gap-3 rounded-2xl bg-slate-900/[0.02] px-4 py-3 ring-1 ring-slate-900/[0.05]">
              <s.icon size={20} weight="light" className="shrink-0 text-cyan-300/80" />
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-zinc-200">
                  <span className="mr-1.5 font-mono text-[10px] text-zinc-600">0{i + 1}</span>
                  {s.label}
                </div>
                <div className="truncate text-[11px] text-zinc-500">{s.body}</div>
              </div>
            </div>
          ))}
        </div>
      </Reveal>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-7">
          {isHR && (
            <Reveal delay={0.05}>
              <UploadZone onUploaded={docs.reload} />
            </Reveal>
          )}
          <Reveal delay={0.1}>
            <Card coreClassName="p-5 sm:p-6">
              <CardHeader icon={BookOpenText} title="Indexed documents" />
              {docs.loading && !docs.data ? (
                <LoadingBlock rows={4} />
              ) : docs.error ? (
                <ErrorState message={errorMessage(docs.error)} onRetry={docs.reload} />
              ) : list.length === 0 ? (
                <EmptyState
                  icon={BookOpenText}
                  title="No documents yet"
                  message={isHR ? 'Upload your employee handbook to get started.' : 'HR hasn’t published any documents yet.'}
                />
              ) : (
                <ul className="divide-y divide-slate-900/[0.04]">
                  {list.map((d) => {
                    const Icon = fileIcon(d.filename);
                    return (
                      <li key={d.id} className="flex items-center gap-3 py-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-900/[0.03] ring-1 ring-slate-900/[0.06]">
                          <Icon size={20} weight="light" className="text-zinc-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-zinc-100">{d.title}</div>
                          <div className="truncate text-xs text-zinc-500">
                            {titleCase(d.category)} · {d.chunk_count} chunks · {fmtBytes(d.size_bytes)} · {fmtRelative(d.created_at)}
                          </div>
                          {d.error && <div className="truncate text-xs text-rose-400">{d.error}</div>}
                        </div>
                        <StatusBadge status={d.status} />
                        {isHR && (
                          <IconButton icon={Trash} label="Delete" className="hover:text-rose-300" onClick={() => setDeleting(d)} />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </Reveal>
        </div>
        <Reveal delay={0.15} className="xl:col-span-5">
          <Playground />
        </Reveal>
      </div>

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Remove document?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-400">
          <span className="text-zinc-100">{deleting?.title}</span> and its {deleting?.chunk_count} chunks will be removed
          from the index. The agents will stop citing it immediately.
        </p>
      </Modal>
    </>
  );
}
