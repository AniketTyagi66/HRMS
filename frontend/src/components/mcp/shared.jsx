import { cn } from '../../lib/utils';

/* Helpers shared by the MCP Playground modes (single tool, batch, agent). */

/** Flatten Pydantic's `anyOf: [X, {type: null}]` into X, remembering that null is allowed. */
function fieldSpec(name, prop, required) {
  let base = prop;
  if (Array.isArray(prop.anyOf)) {
    base = prop.anyOf.find((p) => p.type !== 'null') || {};
  }
  return {
    name,
    type: base.enum ? 'enum' : base.type || 'string',
    options: base.enum || [],
    description: prop.description || base.description,
    pattern: base.pattern,
    min: base.minimum,
    max: base.maximum,
    default: prop.default ?? base.default,
    required: required.includes(name),
  };
}

export function specsFor(tool) {
  const schema = tool?.inputSchema || {};
  const required = schema.required || [];
  return Object.entries(schema.properties || {}).map(([k, v]) => fieldSpec(k, v, required));
}

export function initialValues(specs) {
  return Object.fromEntries(
    specs.map((s) => [s.name, s.type === 'boolean' ? Boolean(s.default) : s.default != null ? String(s.default) : '']),
  );
}

/** Turn form strings back into typed MCP arguments; blank optional fields are left out. */
export function buildArgs(specs, values) {
  const args = {};
  for (const s of specs) {
    const v = values[s.name];
    if (s.type === 'boolean') {
      args[s.name] = Boolean(v);
      continue;
    }
    if (v === '' || v == null) continue;
    args[s.name] = s.type === 'integer' || s.type === 'number' ? Number(v) : v;
  }
  return args;
}

/** Starter arguments for a tool: required fields as placeholders, optional ones left out. */
export function starterArgs(tool) {
  const args = {};
  for (const s of specsFor(tool)) {
    if (!s.required) continue;
    args[s.name] = s.type === 'integer' || s.type === 'number' ? 0 : s.type === 'enum' ? s.options[0] : '';
  }
  return args;
}

export const pretty = (v) => JSON.stringify(v, null, 2);

export const isWriteTool = (tool) => Boolean(tool?.annotations?.destructiveHint);

export function JsonBlock({ value, className }) {
  return (
    <pre
      className={cn(
        'max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900/[0.035] p-4 font-mono text-[12px] leading-relaxed text-zinc-200 ring-1 ring-slate-900/[0.06]',
        className,
      )}
    >
      {typeof value === 'string' ? value : pretty(value)}
    </pre>
  );
}

/** Pretty-print a tool's text result when it is JSON. */
export function resultValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
