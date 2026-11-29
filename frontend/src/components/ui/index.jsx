import { forwardRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, CircleNotch, Warning, X, Tray } from '@phosphor-icons/react';
import { cn, hueFor, initials, titleCase } from '../../lib/utils';

export const EASE = [0.32, 0.72, 0, 1];

/* ------------------------------------------------------------------ motion */
export function Reveal({ children, delay = 0, className, as = 'div' }) {
  const M = motion[as];
  return (
    <M
      initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: 0.8, delay, ease: EASE }}
      className={className}
    >
      {children}
    </M>
  );
}

/* ------------------------------------------------------------------ surfaces */
/** Double-bezel card: outer tray + machined inner core. */
export function Card({ children, className, coreClassName, glow, ...rest }) {
  return (
    <div className={cn('bezel relative', className)} {...rest}>
      {glow && (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute -inset-px -z-10 rounded-[1.75rem] opacity-60 blur-2xl',
            glow,
          )}
        />
      )}
      <div className={cn('bezel-core relative', coreClassName ?? 'p-5 sm:p-6')}>{children}</div>
    </div>
  );
}

export function CardHeader({ title, subtitle, icon: Icon, action, className }) {
  return (
    <div className={cn('mb-5 flex items-start justify-between gap-4', className)}>
      <div className="flex min-w-0 items-center gap-3">
        {Icon && (
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-500/30 to-cyan-400/15 ring-1 ring-sky-300/20">
            <Icon size={18} weight="light" className="text-sky-700" />
          </div>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-medium tracking-tight text-zinc-100">{title}</h3>
          {subtitle && <p className="mt-0.5 truncate text-xs text-zinc-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <Reveal className="mb-8 flex flex-col gap-5 md:mb-10 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        {eyebrow && <span className="eyebrow mb-4">{eyebrow}</span>}
        <h1 className="text-gradient-soft pb-1 text-3xl font-semibold tracking-[-0.03em] md:text-[2.6rem] md:leading-[1.08]">
          {title}
        </h1>
        {description && <p className="mt-3 text-[15px] leading-relaxed text-zinc-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </Reveal>
  );
}

/* ------------------------------------------------------------------ buttons */
const BTN_VARIANTS = {
  primary:
    'bg-gradient-to-r from-sky-500 via-cyan-500 to-teal-500 text-white shadow-[0_10px_34px_-12px_rgba(14,165,233,0.8)] hover:brightness-110',
  accent:
    'bg-aurora-animated animate-gradient-pan text-white shadow-[0_10px_40px_-12px_rgba(14,165,233,0.85)] hover:brightness-110',
  secondary: 'bg-slate-900/[0.06] text-zinc-100 ring-1 ring-sky-200/15 hover:bg-sky-400/[0.12] hover:ring-sky-300/30',
  ghost: 'text-zinc-400 hover:text-zinc-100 hover:bg-slate-900/[0.04]',
  danger: 'bg-rose-500/10 text-rose-300 ring-1 ring-rose-400/20 hover:bg-rose-500/20',
  success: 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-400/20 hover:bg-emerald-500/20',
};
const BTN_SIZES = {
  sm: 'h-8 px-3.5 text-xs gap-1.5',
  md: 'h-10 px-5 text-sm gap-2',
  lg: 'h-12 px-6 text-[15px] gap-2.5',
};

export const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, trailing, loading, className, children, ...rest },
  ref,
) {
  const TrailingIcon = trailing === true ? ArrowUpRight : trailing;
  return (
    <button
      ref={ref}
      className={cn(
        'group relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-full font-medium transition-all duration-500 ease-fluid active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
        BTN_VARIANTS[variant],
        BTN_SIZES[size],
        TrailingIcon && 'pr-1.5',
        className,
      )}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading ? (
        <CircleNotch size={16} className="animate-spin" />
      ) : (
        Icon && <Icon size={size === 'sm' ? 14 : 17} weight="regular" />
      )}
      {children}
      {TrailingIcon && (
        <span
          className={cn(
            'ml-1 grid place-items-center rounded-full transition-transform duration-500 ease-fluid group-hover:-translate-y-px group-hover:translate-x-0.5 group-hover:scale-105',
            size === 'sm' ? 'h-5 w-5' : 'h-7 w-7',
            variant === 'primary' || variant === 'accent' ? 'bg-slate-900/20' : 'bg-slate-900/[0.08]',
          )}
        >
          <TrailingIcon size={size === 'sm' ? 11 : 14} weight="bold" />
        </span>
      )}
    </button>
  );
});

export function IconButton({ icon: Icon, label, className, size = 18, ...rest }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cn(
        'grid h-9 w-9 place-items-center rounded-full text-zinc-400 transition-all duration-300 ease-fluid hover:bg-slate-900/[0.06] hover:text-zinc-100 active:scale-95',
        className,
      )}
      {...rest}
    >
      <Icon size={size} weight="light" />
    </button>
  );
}

/* ------------------------------------------------------------------ form */
export function Field({ label, error, hint, children, className }) {
  return (
    <label className={cn('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? (
        <span className="mt-1.5 block text-xs text-rose-400">{error}</span>
      ) : (
        hint && <span className="mt-1.5 block text-xs text-zinc-600">{hint}</span>
      )}
    </label>
  );
}

export const Input = forwardRef(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn('field', className)} {...rest} />;
});

export const Select = forwardRef(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cn('field', className)} {...rest}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn('field min-h-[96px] resize-y', className)} {...rest} />;
});

/* ------------------------------------------------------------------ badges & avatars */
const TONES = {
  neutral: 'bg-slate-900/[0.05] text-zinc-300 ring-slate-900/[0.08]',
  violet: 'bg-accent-violet/10 text-accent-violet ring-accent-violet/20',
  emerald: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/20',
  amber: 'bg-amber-400/10 text-amber-300 ring-amber-400/20',
  rose: 'bg-rose-400/10 text-rose-300 ring-rose-400/20',
  cyan: 'bg-cyan-400/10 text-cyan-300 ring-cyan-400/20',
  indigo: 'bg-indigo-400/10 text-indigo-300 ring-indigo-400/20',
};

const STATUS_TONE = {
  active: 'emerald',
  present: 'emerald',
  approved: 'emerald',
  hired: 'emerald',
  open: 'emerald',
  paid: 'emerald',
  indexed: 'emerald',
  wfh: 'cyan',
  interview: 'cyan',
  processed: 'violet',
  offer: 'violet',
  screening: 'indigo',
  applied: 'neutral',
  half_day: 'amber',
  pending: 'amber',
  on_leave: 'amber',
  on_hold: 'amber',
  important: 'amber',
  absent: 'rose',
  rejected: 'rose',
  terminated: 'rose',
  failed: 'rose',
  closed: 'neutral',
  cancelled: 'neutral',
};

export function Badge({ tone = 'neutral', children, dot, className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1',
        TONES[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  return (
    <Badge tone={STATUS_TONE[status] || 'neutral'} dot>
      {titleCase(status)}
    </Badge>
  );
}

export function Avatar({ name, size = 36, className }) {
  const h = hueFor(name);
  return (
    <div
      className={cn('grid shrink-0 place-items-center rounded-full font-medium text-slate-900/90', className)}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: `linear-gradient(135deg, hsl(${h} 55% 42%), hsl(${(h + 50) % 360} 60% 28%))`,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)',
      }}
    >
      {initials(name)}
    </div>
  );
}

export function PersonCell({ name, sub }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar name={name} size={32} />
      <div className="min-w-0">
        <div className="truncate font-medium text-zinc-100">{name}</div>
        {sub && <div className="truncate text-xs text-zinc-500">{sub}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ stats */
export function StatTile({ label, value, sub, icon: Icon, accent = 'text-zinc-300', delay = 0 }) {
  return (
    <Reveal delay={delay}>
      <Card coreClassName="relative overflow-hidden p-5">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-cyan-500/20 blur-2xl" />
        <div className="relative flex items-start justify-between">
          <span className="text-xs font-medium text-zinc-400">{label}</span>
          {Icon && (
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-sky-500/35 to-cyan-400/15 ring-1 ring-sky-300/20">
              <Icon size={18} weight="light" className={accent} />
            </span>
          )}
        </div>
        <div className="text-gradient-soft relative mt-4 pb-0.5 text-[2rem] font-semibold leading-none tracking-[-0.04em] tabular-nums">
          {value}
        </div>
        {sub && <div className="relative mt-2 text-xs text-zinc-400">{sub}</div>}
      </Card>
    </Reveal>
  );
}

/* ------------------------------------------------------------------ states */
export function Spinner({ className }) {
  return <CircleNotch size={22} className={cn('animate-spin text-zinc-500', className)} />;
}

export function Skeleton({ className }) {
  return (
    <div className={cn('relative overflow-hidden rounded-xl bg-slate-900/[0.04]', className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-slate-900/[0.05] to-transparent" />
    </div>
  );
}

export function LoadingBlock({ rows = 5 }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-11" />
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = Tray, title, message, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-slate-900/[0.03] ring-1 ring-slate-900/[0.06]">
        <Icon size={26} weight="light" className="text-zinc-500" />
      </div>
      <h3 className="text-[15px] font-medium text-zinc-200">{title}</h3>
      {message && <p className="mt-1.5 max-w-sm text-sm text-zinc-500">{message}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/10 ring-1 ring-rose-400/20">
        <Warning size={26} weight="light" className="text-rose-300" />
      </div>
      <h3 className="text-[15px] font-medium text-zinc-200">Couldn’t load this</h3>
      <p className="mt-1.5 max-w-sm text-sm text-zinc-500">{message}</p>
      {onRetry && (
        <Button className="mt-5" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ modal */
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }[size];

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-40 flex items-end justify-center p-0 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
        >
          <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-md" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cn('bezel relative w-full', width)}
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.55, ease: EASE }}
          >
            <div className="bezel-core flex max-h-[88dvh] flex-col bg-ink-850">
              <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight text-zinc-50">{title}</h2>
                  {description && <p className="mt-1 text-sm text-zinc-500">{description}</p>}
                </div>
                <IconButton icon={X} label="Close" onClick={onClose} className="-mr-2 -mt-1" />
              </div>
              <div className="overflow-y-auto px-6 py-4">{children}</div>
              {footer && (
                <div className="flex justify-end gap-2.5 border-t border-slate-900/[0.05] px-6 py-4">
                  {footer}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ------------------------------------------------------------------ tabs & pager */
export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div
      className={cn(
        'inline-flex rounded-full bg-ink-950/40 p-1 ring-1 ring-sky-200/10',
        className,
      )}
      role="tablist"
    >
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              'relative rounded-full px-4 py-1.5 text-xs font-medium transition-colors duration-300 ease-fluid',
              active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200',
            )}
          >
            {active && (
              <motion.span
                layoutId={`tab-${tabs.map((x) => x.value).join('')}`}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-sky-500 to-cyan-500 shadow-[0_6px_20px_-8px_rgba(14,165,233,0.8)]"
                transition={{ duration: 0.5, ease: EASE }}
              />
            )}
            <span className="relative">
              {t.label}
              {t.count != null && <span className="ml-1.5 opacity-60">{t.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-1 pt-4 text-xs text-zinc-500">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          Previous
        </Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
