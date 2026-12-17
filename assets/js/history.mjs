// H59 — browser-local history persistence (IndexedDB). Stores sanitized analysis summaries only:
// never raw source code, never candidate edits/excerpts.
const DB_NAME = "3lowball-arena-history";
const STORE = "reports";
const MAX_ENTRIES = 100;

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

/** Remove any source-derived text from a report before persisting (no excerpts, no candidate edits). */
export function sanitizeForHistory(report) {
  const files = (report.files || []).map((f) => ({
    path: f.path, category: f.category, ok: f.ok, bytes: f.bytes ?? null, lines: f.lines ?? null,
    rules: (f.findings || []).map((x) => ({ rule: x.rule, risk: x.risk, kind: x.kind })), // counts/flags only, no excerpts
    imports: (f.imports || []).map((i) => i.module),
    dependencies: f.dependencies || [],
  }));
  return {
    format: "3lowball-arena-history-report/1",
    id: report.id,
    timestamp: report.timestamp,
    alias: report.alias || "",
    source: report.source || "local",
    state: report.state || "COMPLETE",
    summary: report.summary || {},
    files,
    dsm: report.dsm ? { nodes: report.dsm.nodes, edges: report.dsm.edges, cyclicModules: report.dsm.cyclicModules, topologicalOrder: report.dsm.topologicalOrder } : null,
    rules: report.rules || [],
    candidates: { count: report.candidates ? report.candidates.length : 0, files: [...new Set((report.candidates || []).map((c) => c.path))] },
    dependencies: report.dependencies || [],
    warnings_count: (report.warnings || []).length,
    skipped: report.skipped || [],
    evidence_class: report.evidence_class || "LOCAL_STATIC_PRE_SCREEN",
    sanitized: true,
    note: "Sanitized summary: source code, excerpts and candidate patches are not stored in history.",
  };
}

export async function saveReport(report) {
  const db = await openDb();
  const record = sanitizeForHistory(report);
  await tx(db, "readwrite", (store) => {
    store.put(record);
    // enforce cap: delete oldest beyond MAX_ENTRIES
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
  return JSON.stringify({ format: "3lowball-arena-history/1", exported_at: new Date().toISOString(), reports }, null, 2);
}
export async function restoreHistory(jsonText) {
  let data;
  try { data = JSON.parse(jsonText); } catch { throw new Error("Invalid history file (not JSON)."); }
  if (!data || data.format !== "3lowball-arena-history/1" || !Array.isArray(data.reports)) throw new Error("Unrecognized history file format.");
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
