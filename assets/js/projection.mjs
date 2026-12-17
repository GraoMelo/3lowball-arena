// H87 — Optimization Projection engine. Conditional estimates ONLY: numeric projections require
// explicit user-supplied assumptions (component share × assumed cost reduction) or user-supplied
// measurements. Static analysis alone never establishes a numeric improvement for an arbitrary
// project, and no default gains are provided. Incompatible metrics are never combined.
export const METRICS = Object.freeze([
  { id: "startup", label: "Startup latency" },
  { id: "import_overhead", label: "Import overhead" },
  { id: "cpu", label: "CPU execution" },
  { id: "memory_allocation", label: "Memory allocation" },
  { id: "peak_memory", label: "Peak memory" },
]);

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export function fmtPct(x) { return (Math.round(x * 10) / 10).toFixed(1) + "%"; }

/** Amdahl-style single component: projected total reduction = share × assumed cost reduction. */
export function computeScenario({ share, reduction }) {
  const s = clamp(Number(share) / 100, 0, 1);
  const r = clamp(Number(reduction) / 100, 0, 1);
  return { share: s, reduction: r, projected: s * r, ceiling: s };
}

/** Multiple transformations with UNRESOLVED overlap: bounded range, never a simple sum. */
export function computeBounds(items) {
  const effects = items.map((i) => clamp(i.share, 0, 1) * clamp(i.reduction, 0, 1));
  const additive = Math.min(1, effects.reduce((a, b) => a + b, 0));
  const sequential = 1 - effects.reduce((acc, e) => acc * (1 - e), 1);
  return { additive, sequential, overlapUnresolved: true };
}

/** User-supplied before/after measurement (labelled as user-supplied, not verified). */
export function computeMeasured({ before, after }) {
  const b = Number(before), a = Number(after);
  if (!(b > 0) || !(a >= 0)) return null;
  return { before: b, after: a, measured: (b - a) / b };
}

export function lazyDeferredNote(ruleIds) {
  return (ruleIds || []).includes("LAZY001")
    ? "Lazy imports defer cost to first use (startup/import metrics only): the work is generally not eliminated, so a startup improvement does not automatically improve total CPU execution time."
    : null;
}
