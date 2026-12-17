// H73/H74 — Fuse Preview: static, browser-compatible experimental planning derived from the
// Drill Bit result. No execution, no fitted performance model, no numeric performance claims.
import { VERSION_POLICY } from "./python-versions.mjs";
import { RULES } from "./rule-registry.mjs";

const AREA_PLAN = {
  "Startup latency": { experiment: "Measure import/startup time before and after the candidate transformation.", workloads: ["Import-time measurement (module import timing)", "Application startup trace"] },
  "CPU efficiency": { experiment: "Benchmark the affected function/workload on each interpreter with raw samples.", workloads: ["Representative CPU workload (serial benchmark, pyperf-style sampling)", "Project test suite"] },
  "Memory efficiency": { experiment: "Measure peak memory with tracemalloc around the affected operation.", workloads: ["Peak memory measurement (tracemalloc)"] },
  "Compatibility": { experiment: "Run the project functional test suite on each interpreter of the matrix.", workloads: ["pytest/unittest suite per interpreter", "Package metadata / dependency install check"] },
  "Dependency modernization": { experiment: "Verify dependency resolution and packaging metadata on each interpreter.", workloads: ["Build/install metadata check (separate environment)", "Import smoke test per interpreter"] },
  "Reliability": { experiment: "Run unit and property-based tests covering the changed behavior.", workloads: ["pytest/unittest suite", "Hypothesis property tests (Fuse full)"] },
  "Maintainability": { experiment: "Static review/lint; no runtime benchmark required for this item.", workloads: ["Static review (no measurement)"] },
};

export function buildFusePreview(result) {
  const compat = result.compatibility;
  const analyzed = (result.files || []).filter((f) => f.ok !== false && !f.metadataOnly && Array.isArray(f.findings));
  const findings = analyzed.flatMap((f) => f.findings.map((x) => ({ ...x, path: f.path })));
  const dsm = result.dsm;
  const versions = VERSION_POLICY.stable_matrix;

  // 1. Static compatibility matrix rows
  const compatibilityMatrix = compat ? compat.rows.filter((r) => !r.experimental).map((r) => ({
    version: r.version, target: r.target, status: r.status, action: r.action,
    blockers: r.blockers.length, opportunities: r.opportunities.length, reviewItems: r.reviewItems.length,
    declared: r.declaredSatisfied.map((d) => d.spec).join(", ") || "none", lifecycle: r.lifecycle.status_label,
  })) : [];

  // 2. Sparse module dependency graph (observed structural relationships only)
  const adjacency = {};
  for (const f of analyzed) {
    const mod = String(f.path).replace(/\\/g, "/").split("/").pop().replace(/\.[^.]+$/, "");
    adjacency[mod] = (f.imports || []).map((i) => i.module).filter(Boolean);
  }
  for (const k of Object.keys(adjacency)) adjacency[k] = [...new Set(adjacency[k])].sort();
  const nodes = Object.keys(adjacency).sort();
  const observedEdges = dsm ? dsm.edges.map((e) => ({ from: e.from, to: e.to, kind: "observed-import" })) : [];
  let inferredPairs = 0;
  if (dsm && Array.isArray(dsm.reachability)) for (const r of dsm.reachability) inferredPairs += Math.max(0, (r.reaches || 0) - ((dsm.outDegree && dsm.outDegree[nodes.indexOf(r.module)]) || 0));
  const n = nodes.length;
  const structuralDensity = n > 1 && dsm ? Number((observedEdges.length / (n * (n - 1))).toFixed(4)) : 0;

  // 3. Transformation applicability + conflicts
  const findable = findings.filter((f) => f.kind === "candidate" || f.kind === "review" || (RULES[f.id] && RULES[f.id].transform));
  const applicability = [];
  for (const f of findings) {
    const rule = RULES[f.id] || {};
    if (!rule.transform && !(f.edits && f.edits.length)) continue;
    const minReq = f.transform_min_python || rule.transform_min_python || null;
    applicability.push({
      key: f.key, rule: f.id, title: f.title, file: f.path, line: f.line, impact_area: f.impact_area || rule.impact_area,
      min_required_python: minReq,
      applicable_versions: versions.filter((v) => !minReq || v >= minReq),
      transform_candidate: Array.isArray(f.edits) && f.edits.length > 0,
      requires_review: f.kind === "review" || f.risk === "MEDIUM" || f.risk === "HIGH",
    });
  }
  // conflicts (from differentials + overlapping edits)
  const conflicts = [];
  for (const f of analyzed) if (f.differential && Array.isArray(f.differential.conflicts)) for (const c of f.differential.conflicts) conflicts.push({ ...c, file: f.path });
  const editable = findings.filter((f) => Array.isArray(f.edits) && f.edits.length);
  for (let i = 0; i < editable.length; i++) for (let j = i + 1; j < editable.length; j++) {
    if (editable[i].path !== editable[j].path) continue;
    const a = editable[i].edits, b = editable[j].edits;
    const overlap = a.some((x) => b.some((y) => (x.start < y.end && y.start < x.end) || (x.start === y.start && x.end === y.end)));
    if (overlap) {
      const already = conflicts.some((c) => c.findingIds && c.findingIds.includes(editable[i].id) && c.findingIds.includes(editable[j].id));
      if (!already) conflicts.push({ file: editable[i].path, findingIds: [editable[i].id, editable[j].id], description: `Overlapping candidate edits at lines ${editable[i].line}/${editable[j].line}` });
    }
  }

  // 4. Experiment requirements + plan derived from actual findings (never measured performance)
  const areas = [...new Set(findings.map((f) => f.impact_area || (RULES[f.id] && RULES[f.id].impact_area) || "Maintainability"))];
  const workloads = areas.map((area) => ({ area, experiment: (AREA_PLAN[area] || AREA_PLAN["Maintainability"]).experiment, suggested: (AREA_PLAN[area] || AREA_PLAN["Maintainability"]).workloads }));
  const environments = versions.map((v) => ({ version: v, target: v === VERSION_POLICY.target, lifecycle: VERSION_POLICY.versions[v].status_label }));
  const capabilities = [
    "CPython environments for the stable matrix (3.11–3.15)",
    "Functional test runner (pytest/unittest)",
    "Property-based testing (Hypothesis — Fuse full)",
    "Serial benchmark runner with raw samples and noise guard (pyperf-style)",
    "Memory profiling (tracemalloc)",
    "CPU profiling (cProfile / sampling profiler)",
  ];
  const runtimeFindingCount = findings.filter((f) => f.impact_area !== "Maintainability").length;
  const budgetPlan = {
    planning_estimate: true,
    note: "Planning estimate derived from matrix size and finding areas — NOT a measurement and NOT a performance prediction.",
    environments: environments.length,
    validation_areas: areas.length,
    benchmark_attempts_per_pair: 3,
    planned_runs: environments.length * Math.max(1, areas.filter((a) => a !== "Maintainability").length) * 3,
    basis: "versions × non-maintainability validation areas × 3 attempts (planning estimate)",
  };

  return {
    label: "FUSE PREVIEW — static planning only; nothing is executed in the browser",
    compatibilityMatrix,
    dependencyGraph: {
      kind: "observed structural import relationships (static)",
      nodes, adjacency, edgeCount: observedEdges.length, edges: observedEdges,
      cycles: dsm ? dsm.cyclicModules : [], topologicalOrder: dsm ? dsm.topologicalOrder : null,
      density: structuralDensity, density_note: "edges / (n × (n−1)) over observed imports; structural only",
      inferredReachabilityPairs: inferredPairs,
      inferred_note: "Transitive reachability (DSM/transitive closure) is INFERRED from observed imports, not measured interaction.",
    },
    dsm: dsm ? { nodes: dsm.nodes, edgeCount: observedEdges.length, cycles: dsm.cyclicModules, topologicalOrder: dsm.topologicalOrder } : null,
    transformationApplicability: {
      items: applicability,
      conflicts,
      conflicts_note: "Conflicts are candidates affecting overlapping source ranges or reporting the same file location; resolve before generating a combined patch.",
    },
    experimentRequirements: {
      environments, capabilities, workloads,
      required_validation: [...new Set(findings.flatMap((f) => (RULES[f.id] && RULES[f.id].validation) || []))],
      runtime_experiment_items: runtimeFindingCount,
    },
    budgetPlan,
    performanceModel: {
      available: false,
      statement: "Performance model not available — runtime evidence required.",
      note: "No regression model is fitted without actual measurements. Static findings never produce numeric performance gains.",
    },
  };
}
