// H76 — browser-local history persistence (IndexedDB). Store schema v2: preserves project alias,
// repository revision, analysis summaries, disposition statistics, sanitized modernization findings,
// selected checklist items, compatibility results, rule registry version and generated reports.
// Never persists raw source code, source excerpts, candidate diff text or lazy-import source lines.
import { sanitizeAdvisoryData } from "./advisories.mjs";
const DB_NAME = "3lowball-arena-history";
const STORE = "reports";
const MAX_ENTRIES = 100;
export const HISTORY_FORMAT = "3lowball-arena-history/2";
export const RECORD_FORMAT = "3lowball-arena-history-report/2";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is not available in this browser.")); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error("Could not open local history storage."));
  });
}
function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    try { result = fn(store); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    t.onerror = () => reject(t.error || new Error("History storage error"));
    t.onabort = () => reject(t.error || new Error("History storage aborted"));
  });
}

export function sanitizeFinding(f) {
  const out = {
    key: f.key, id: f.id, rule: f.rule || f.id, path: f.path, title: f.title, family: f.family, spec: f.spec, spec_url: f.spec_url,
    kind: f.kind, risk: f.risk, group: f.group, impact_area: f.impact_area, detection: f.detection,
    min_required_python: f.min_required_python || null, transform_min_python: f.transform_min_python || null,
    validation: f.validation || [], limitations: f.limitations || "", line: f.line, column: f.column,
    symbol: f.symbol || null, suggested: f.suggested || "", detail: f.detail || "",
    has_candidate_diff: !!(f.edits && f.edits.length) && f.transform_available !== false,
    transform_available: f.transform_available !== false,
    removed_in: f.removed_in || null, module: f.module || null,
  };
  if (f.lazy_options) out.lazy_options = f.lazy_options.map((o) => ({ strategy: o.strategy, title: o.title, min_python: o.min_python, note: o.note }));
  if (f.lazy_usage) out.lazy_usage = f.lazy_usage;
  return out;
}
export function sanitizeDifferential(d) {
  if (!d) return null;
  return {
    status: d.status, file: d.file, label: d.label, originalHash: d.originalHash || null, candidateHash: d.candidateHash || null,
    conflicts: d.conflicts || [], note: d.note || "", errors: d.errors || [],
    syntax: d.syntax || null, summary: d.summary ? { original: d.summary.original ? { nodeCount: d.summary.original.nodeCount, functions: d.summary.original.functions, classes: d.summary.original.classes, imports: d.summary.original.imports } : null, candidate: d.summary.candidate ? { nodeCount: d.summary.candidate.nodeCount, functions: d.summary.candidate.functions, classes: d.summary.candidate.classes, imports: d.summary.candidate.imports } : null } : null,
    compatibilityBefore: d.compatibilityBefore || null, compatibilityAfter: d.compatibilityAfter || null,
    compatibilityChanges: d.compatibilityChanges || [], findingsBefore: d.findingsBefore || {}, findingsAfter: d.findingsAfter || {},
    changes: d.changes || [], provenance: d.provenance || null,
  };
}

/** Remove source-derived text before persisting (no excerpts, statements, candidate diffs, lazy source lines). */
export function sanitizeForHistory(report) {
  const files = (report.files || []).map((f) => ({
    path: f.path, category: f.category, ok: f.ok, metadataOnly: !!f.metadataOnly, status: f.status || null,
    bytes: f.bytes ?? null, lines: f.lines ?? null, analyzeKind: f.analyzeKind || null, failureReason: f.failureReason || null,
    findings: (f.findings || []).map(sanitizeFinding),
    imports: (f.imports || []).map((i) => ({ module: i.module, level: i.level, line: i.line })),
    features: (f.features || []).map((x) => ({ id: x.id, label: x.label, minVersion: x.minVersion, line: x.line, column: x.column })),
    dependencies: f.dependencies || [], requiresPython: f.requiresPython ?? null,
    lazyAnalysis: f.lazyAnalysis ? {
      entries: (f.lazyAnalysis.entries || []).map((e) => ({ module: e.module, line: e.line, column: e.column, kind: e.kind, usage: e.usage, status: e.status, proposed: e.proposed, note: e.note })),
      dynamicImports: (f.lazyAnalysis.dynamicImports || []).map((d) => ({ line: d.line, column: d.column })),
      lazyModules: f.lazyAnalysis.lazyModules || [],
    } : undefined,
    differential: sanitizeDifferential(f.differential),
  }));
  return {
    format: RECORD_FORMAT,
    id: report.id, timestamp: report.timestamp, alias: report.alias || "", source: report.source || "local",
    state: report.state || "COMPLETE", revision: report.revision || null, provenance: report.provenance || null,
    summary: report.summary || {}, dispositions: report.dispositions || null,
    inventory: (report.inventory || []).slice(0, 500).map((e) => ({ path: e.path, disposition: e.disposition, reasonCode: e.reasonCode || null, reason: e.reason || null, size: e.size ?? null, category: e.category || null })),
    inventory_truncated: (report.inventory || []).length > 500,
    files, findings: (report.findings || []).map(sanitizeFinding),
    dsm: report.dsm ? { nodes: report.dsm.nodes, edges: report.dsm.edges, cyclicModules: report.dsm.cyclicModules, topologicalOrder: report.dsm.topologicalOrder, reachability: report.dsm.reachability } : null,
    rules: report.rules || [], dependencies: report.dependencies || [], importsSummary: report.importsSummary || [],
    compatibility: report.compatibility || null, lazySummary: report.lazySummary || null,
    differential: report.differential || null,
    candidates: { count: (report.candidates || []).length, files: [...new Set((report.candidates || []).map((c) => c.path))] },
    blocked: (report.blocked || []).length, warnings: report.warnings || [], registry_version: report.provenance && report.provenance.registry_version || null,
    selected: Array.isArray(report.selected) ? report.selected : [],
    uiPrefs: { foldedVersions: Array.isArray(report.uiPrefs?.foldedVersions) ? report.uiPrefs.foldedVersions : [], checklistFilter: report.uiPrefs?.checklistFilter || "all" },
    projectionScenarios: Array.isArray(report.projectionScenarios) ? report.projectionScenarios.map((s) => ({ id: s.id, metricId: s.metricId, metricLabel: s.metricLabel, tier: s.tier, share: s.share, reduction: s.reduction, display: s.display, formula: s.formula, ceilingDisplay: s.ceilingDisplay || null, rules: s.rules || [], lazyNote: s.lazyNote || null, createdAt: s.createdAt || null })) : [],
    advisories: sanitizeAdvisoryData(report.advisories || null),
    evidence_class: report.evidence_class || "LOCAL_STATIC_PRE_SCREEN",
    sanitized: true,
    note: "Sanitized summary: source code, excerpts, candidate diff text and raw import statements are not stored in history.",
  };
}

export async function saveReport(report) {
  const db = await openDb();
  const record = sanitizeForHistory(report);
  await tx(db, "readwrite", (store) => {
    store.put(record);
    store.getAll().onsuccess = (ev) => {
      const all = ev.target.result || [];
      if (all.length > MAX_ENTRIES) {
        all.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
        for (const old of all.slice(0, all.length - MAX_ENTRIES)) store.delete(old.id);
      }
    };
  });
  db.close();
  return record;
}
export async function listReports() {
  const db = await openDb();
  const all = await tx(db, "readonly", (store) => ({ __req: store.getAll() }));
  db.close();
  return (all || []).sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
export async function getReport(id) {
  const db = await openDb();
  const rec = await tx(db, "readonly", (store) => ({ __req: store.get(id) }));
  db.close();
  return rec || null;
}
export async function deleteReport(id) {
  const db = await openDb();
  await tx(db, "readwrite", (store) => { store.delete(id); });
  db.close();
}
export async function clearAll() {
  const db = await openDb();
  await tx(db, "readwrite", (store) => { store.clear(); });
  db.close();
}
export async function exportHistory() {
  const reports = await listReports();
  const counts = {}; for (const r of reports) counts[r.format || "legacy"] = (counts[r.format || "legacy"] || 0) + 1;
  return JSON.stringify({ format: HISTORY_FORMAT, exported_at: new Date().toISOString(), counts, reports }, null, 2);
}
export async function restoreHistory(jsonText) {
  let data;
  try { data = JSON.parse(jsonText); } catch { throw new Error("Invalid history file (not JSON)."); }
  const allowed = [HISTORY_FORMAT, "3lowball-arena-history/1"];
  if (!data || !allowed.includes(data.format) || !Array.isArray(data.reports)) throw new Error("Unrecognized history file format.");
  let restored = 0;
  const db = await openDb();
  for (const rep of data.reports) {
    if (!rep || typeof rep.id !== "string" || !rep.id || typeof rep.timestamp !== "string") continue;
    if (rep.sanitized !== true) continue; // only accept sanitized history records
    await tx(db, "readwrite", (store) => { store.put(rep); });
    restored++;
  }
  db.close();
  return restored;
}
export async function updateSelection(id, selected) {
  const db = await openDb();
  const rec = await getReport(id);
  if (!rec) { db.close(); return null; }
  rec.selected = Array.isArray(selected) ? selected : [];
  await tx(db, "readwrite", (store) => { store.put(rec); });
  db.close();
  return rec;
}
