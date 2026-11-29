/**
 * Shared chart tokens. The categorical order below was validated with the
 * dataviz palette validator against the white card surface #ffffff (light mode) (lightness band,
 * chroma floor, CVD separation, normal-vision floor, contrast all PASS).
 * Assign in this fixed order; never cycle or generate extra hues.
 */
export const SERIES = ['#0284c7', '#059669', '#f43f5e', '#0891b2', '#d97706', '#2563eb'];

/** Status colours are reserved for state, not for "series N". Always pair with a label. */
export const STATUS = {
  good: '#059669',
  warning: '#d97706',
  critical: '#e11d48',
  neutral: '#94a3b8',
};

export const AXIS = { fontSize: 11, fill: '#64748b' };
export const GRID = 'rgba(15,23,42,0.07)';

export function ChartTooltip({ active, payload, label, formatter }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl bg-ink-850 px-3 py-2 text-xs shadow-[0_20px_40px_-20px_rgba(15,23,42,0.35)] ring-1 ring-slate-900/[0.08]">
      {label != null && <div className="mb-1.5 font-medium text-zinc-300">{label}</div>}
      <div className="space-y-1">
        {payload.map((p) => (
          <div key={p.dataKey ?? p.name} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-sm" style={{ background: p.color || p.payload?.fill }} />
            <span className="text-zinc-500">{p.name}</span>
            <span className="ml-auto pl-4 font-medium tabular-nums text-zinc-100">
              {formatter ? formatter(p.value) : p.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Legend({ items }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-1.5 text-xs text-zinc-400">
          <span className="h-2 w-2 rounded-sm" style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
