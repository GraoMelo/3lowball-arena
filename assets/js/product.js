// H64–H76 — Drill Bit First product experience (browser-only, local-first).
// Drill Bit (default): submit → analyze → inventory/coverage → checklist → static differential → export.
// Fuse (separate module #fuse): interpreter opponents, Fuse Preview (static plan), OEP import, services.
// Nothing is uploaded or executed; no Worker/Cloudflare API is required by the product.
import { IMPORT_LIMITS, ImportError, IGNORE_REASONS, classifyPath, normalizePath, parseManifest, openZip, parseTarGz, importGithub, parseGithubUrl } from "./importer.mjs";
import * as History from "./history.mjs";
import { analyzeAdvanced, manifestFindings, metricsOf, PARSER_INFO } from "./drillbit-engine.mjs";
import { buildDSM } from "./dsm.mjs";
import { evaluateCompatibility } from "./compatibility.mjs";
import { buildFusePreview } from "./fuse-preview.mjs";
import { VERSION_POLICY } from "./python-versions.mjs";
import { RULES, REGISTRY_VERSION, FILTER_GROUPS } from "./rule-registry.mjs";
import { verifyPacketCrypto } from "./oep-verify.mjs";
import { validatePacket, actionForPacket } from "./viewer-core.js";
import { computeScore } from "./scoring.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nowIso = () => new Date().toISOString();
const fmtBytes = (n) => n == null ? "-" : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1048576).toFixed(2)} MiB`;
const fmtMs = (ms) => ms == null ? "-" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
const pct = (n, total) => total ? ((n / total) * 100).toFixed(1) : "0.0";

const GROUP_ORDER = ["compatibility", "startup", "cpu", "memory", "dependency", "reliability", "maintainability"];
const GROUP_LABELS = { compatibility: "Compatibility", startup: "Startup performance", cpu: "CPU efficiency", memory: "Memory efficiency", dependency: "Dependency modernization", reliability: "Reliability", maintainability: "Maintainability" };

// ---------- state ----------
const run = { state: "IDLE", op: "", message: "", busy: false, abort: null, timer: null, startedAt: 0, elapsedMs: 0, totalAnalyze: 0, counters: { discovered: 0, processed: 0, rules: 0, skipped: 0 }, blockers: 0, filesAnalyzed: 0 };
let selection = null;
let worker = null, workerBroken = false, workerPending = new Map(), workerSeq = 0;
let lastReport = null;          // full result (live) or sanitized record (history) for rendering/Fuse preview
let lastResultFull = null;      // full result only (exports, patches, Fuse recompute)
let lastResultFromHistory = false;
let currentHistoryId = null;
let selectedFindings = new Set();
let checklistFilter = "all";
let oepState = null;
let selectedSeat = "3.15";
let includeExperimental = false;
let allInVersion = null;
let foldedVersions = new Set();   // H81: user-folded seats (orange); declared restrictions fold automatically
let historyArmedClear = false;

function download(filename, text, mime = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ============================================================
// State machine rendering
// ============================================================
function setState(state, op, message) {
  run.state = state;
  if (op !== undefined) run.op = op;
  if (message !== undefined) run.message = message;
  renderRun();
}
function renderRun() {
  const badge = $("run-state"); if (!badge) return;
  badge.textContent = run.state; badge.dataset.state = run.state;
  $("run-op").textContent = run.op || "Ready.";
  $("run-discovered").textContent = String(run.counters.discovered);
  $("run-processed").textContent = String(run.counters.processed);
  $("run-rules").textContent = String(run.counters.rules);
  $("run-skipped").textContent = String(run.counters.skipped);
  $("run-elapsed").textContent = fmtMs(run.busy ? performance.now() - run.startedAt : run.elapsedMs);
  const prog = $("run-progress"), fill = $("run-progress-fill");
  if (prog && fill) {
    const active = ["IMPORTING", "PREPARING", "ANALYZING", "COMPARING", "GENERATING_REPORT"].includes(run.state);
    const determinate = active && run.state === "ANALYZING" && run.totalAnalyze > 0;
    prog.classList.toggle("indeterminate", active && !determinate);
    prog.classList.toggle("done", run.state === "COMPLETE");
    prog.classList.toggle("error", ["ERROR", "BLOCKED", "CANCELLED", "PARTIAL"].includes(run.state));
    if (determinate) {
      fill.style.width = Math.min(100, (run.counters.processed / run.totalAnalyze) * 100) + "%";
      prog.setAttribute("aria-valuemax", String(run.totalAnalyze)); prog.setAttribute("aria-valuenow", String(run.counters.processed));
    } else if (run.state === "COMPLETE" || run.state === "PARTIAL") {
      fill.style.width = "100%"; prog.setAttribute("aria-valuenow", prog.getAttribute("aria-valuemax") || "1");
    } else if (!active && (run.state === "IDLE" || run.state === "SELECTED")) fill.style.width = "0%";
  }
  $("run-cancel").disabled = !run.busy;
  $("run-retry").disabled = run.busy || !selection || !["COMPLETE", "PARTIAL", "BLOCKED", "ERROR", "CANCELLED"].includes(run.state);
  const submit = $("submit-project"); if (submit) submit.disabled = run.busy;
  for (const id of ["pick-files", "pick-folder", "pick-zip", "github-import"]) { const b = $(id); if (b) b.disabled = run.busy; }
  $("run-message").textContent = run.message || "";
}
function startTimer() { stopTimer(); run.timer = setInterval(() => { const el = $("run-elapsed"); if (el) el.textContent = fmtMs(performance.now() - run.startedAt); }, 200); }
function stopTimer() { if (run.timer) { clearInterval(run.timer); run.timer = null; } }

// ============================================================
// Precision Engine (H75) — replaces the old drill illustration
// ============================================================
const PRECISION = {
  idle: { label: "Idle", sub: "Awaiting project submission." },
  inspecting: { label: "Inspecting project capabilities", sub: "Evaluating Python 3.15 modernization rules" },
  analyzing: { label: "Evaluating modernization rules", sub: "Lezer AST · version-specific syntax · API rules" },
  comparing: { label: "Building dependency matrix", sub: "Static compatibility matrix · sparse DSM" },
  generating: { label: "Assembling report", sub: "Checklist · static differential · exports" },
  complete: { label: "Completed", sub: "Static analysis complete — runtime validation pending Fuse" },
  partial: { label: "Completed with warnings", sub: "Partial coverage — review dispositions and warnings" },
  error: { label: "Stopped", sub: "See message above." },
  blocked: { label: "Blocked", sub: "Repository import temporarily unavailable." },
  cancelled: { label: "Cancelled", sub: "Analysis cancelled." },
};
function precisionSet(phase, active = false) {
  const stage = $("precision-stage"); if (!stage) return;
  stage.dataset.phase = phase;
  stage.dataset.active = active ? "true" : "false";
  $("precision-phase").textContent = PRECISION[phase]?.label || phase;
  $("precision-sub").textContent = PRECISION[phase]?.sub || "";
}
function precisionUpdate() {
  const ring = $("precision-progress-ring"); if (!ring) return;
  const C = 2 * Math.PI * 94;
  const total = run.totalAnalyze > 0 ? run.totalAnalyze : 0;
  const processed = Math.min(run.counters.processed, total || run.counters.processed);
  const ratio = total > 0 ? processed / total : 0;
  ring.setAttribute("stroke-dasharray", C.toFixed(1));
  ring.setAttribute("stroke-dashoffset", (C * (1 - ratio)).toFixed(1));
  $("precision-center-num").textContent = String(processed);
  $("precision-center-den").textContent = "/ " + (total || 0);
  $("precision-files").textContent = String(run.filesAnalyzed);
  $("precision-rules").textContent = String(run.counters.rules);
  $("precision-blockers").textContent = String(run.blockers);
}
function precisionAddFinding(f) {
  const list = $("precision-findings-list"); if (!list) return;
  if (list.dataset.started !== "1") { list.innerHTML = ""; list.dataset.started = "1"; }
  const li = document.createElement("li");
  li.innerHTML = `<code>${esc(f.id)}</code> · <span class="risk-pill risk-${f.risk === "HIGH" ? "high" : f.risk === "MEDIUM" ? "med" : "low"}">${esc(f.risk)}</span> ${esc(f.title || f.id)} <span class="muted">${esc(f.path || "")}${f.line ? ":" + esc(f.line) : ""}</span>`;
  list.prepend(li);
  while (list.children.length > 8) list.removeChild(list.lastChild);
}
function resetPrecision() {
  run.blockers = 0; run.filesAnalyzed = 0;
  const list = $("precision-findings-list");
  if (list) { list.dataset.started = "0"; list.innerHTML = '<li class="muted">Submit a project to begin the Drill Bit analysis.</li>'; }
  precisionSet("idle", false); precisionUpdate();
}

// ============================================================
// Collection with exact dispositions (H66)
// ============================================================
function newCollection(sourceLabel) {
  return { sourceLabel, alias: sourceLabel, work: [], metadata: [], inventory: [], warnings: [], partialHit: false, revision: null };
}
function addIgnored(out, path, size, reasonCode, reasonOverride) {
  const reason = reasonOverride || IGNORE_REASONS[reasonCode] || "Ignored";
  out.inventory.push({ path, disposition: "ignored", reasonCode, reason: `${reason}${reasonOverride && reasonOverride !== reason ? " — " + reasonOverride : ""}`.slice(0, 180), size: size || 0, category: "ignored" });
}
function addMetadata(out, path, size, descriptor) {
  out.metadata.push({ path, descriptor, size });
  out.inventory.push({ path, disposition: "metadata_only", reasonCode: null, reason: descriptor.reason || "metadata only", size: size || 0, category: descriptor.category });
}
function addPending(out, path, size, descriptor, text) {
  const inv = { path, disposition: "pending", reasonCode: null, reason: null, size, category: descriptor.category, failureReason: null };
  out.inventory.push(inv);
  out.work.push({ path, descriptor, text, size, inv });
}
function summarizeDispositions(inventory) {
  const d = { total: inventory.length, analyzed: 0, ignored: 0, metadataOnly: 0, failed: 0, pending: 0, ignoredByReason: {}, failedFiles: [] };
  for (const e of inventory) {
    if (e.disposition === "analyzed") d.analyzed++;
    else if (e.disposition === "ignored") {
      d.ignored++;
      const r = d.ignoredByReason[e.reasonCode] || (d.ignoredByReason[e.reasonCode] = { label: IGNORE_REASONS[e.reasonCode] || e.reasonCode, count: 0, bytes: 0 });
      r.count++; r.bytes += e.size || 0;
    } else if (e.disposition === "metadata_only") d.metadataOnly++;
    else if (e.disposition === "failed") { d.failed++; if (d.failedFiles.length < 100) d.failedFiles.push({ path: e.path, failureReason: e.failureReason || "analysis_error" }); }
    else d.pending++;
  }
  return d;
}

function setSelection(sel, label) {
  selection = sel; oepState = null;
  setState("SELECTED", `Ready: ${label}.`, "Ready. Press SUBMIT PROJECT to analyze locally.");
}
function onFilesPicked(fileList) {
  const files = [...fileList].map((f) => ({ path: normalizePath(f.webkitRelativePath || f.name), file: f }));
  if (!files.length) return;
  if (files.length === 1 && /\.(zip|tar\.gz|tgz)$/i.test(files[0].path)) { setSelection({ origin: "zip", archiveFile: files[0].file }, `archive ${files[0].path} queued`); return; }
  const isFolder = files.some((f) => f.path.includes("/"));
  setSelection({ origin: isFolder ? "folder" : "files", files }, `${files.length} file(s) selected`);
}

async function collectFromFileEntries(entries, signal, sourceLabel) {
  const out = newCollection(sourceLabel);
  let total = 0, supported = 0;
  run.counters.discovered = entries.length; run.counters.skipped = 0; renderRun();
  for (const { path, file } of entries) {
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    const d = classifyPath(path); const size = file.size || 0;
    if (d.ignored) { addIgnored(out, d.path, size, d.ignoreReason || "unsupported_format", d.reason); continue; }
    if (d.metadataOnly) { addMetadata(out, d.path, size, d); continue; }
    if (size > IMPORT_LIMITS.fileBytes) { addIgnored(out, d.path, size, "size_limit", `exceeds per-file limit (${fmtBytes(IMPORT_LIMITS.fileBytes)})`); out.partialHit = true; continue; }
    if (total + size > IMPORT_LIMITS.totalBytes) { addIgnored(out, d.path, size, "size_limit", `exceeds total import limit (${fmtBytes(IMPORT_LIMITS.totalBytes)})`); out.partialHit = true; continue; }
    if (supported >= IMPORT_LIMITS.files) { addIgnored(out, d.path, size, "size_limit", `exceeds file count limit (${IMPORT_LIMITS.files})`); out.partialHit = true; continue; }
    let text;
    try { text = await file.text(); }
    catch { out.inventory.push({ path: d.path, disposition: "failed", failureReason: "read_error", reason: "file could not be read", size, category: d.category }); out.warnings.push(`${d.path}: file could not be read`); continue; }
    supported++; total += size; addPending(out, d.path, size, d, text);
  }
  run.counters.skipped = out.inventory.filter((e) => e.disposition === "ignored").length; renderRun();
  return out;
}

async function collectFromArchive(archiveFile, signal) {
  const name = normalizePath(archiveFile.name);
  setState("IMPORTING", `Reading archive ${name}…`);
  if (archiveFile.size > IMPORT_LIMITS.archiveBytes) throw new ImportError("ARCHIVE_TOO_LARGE", `Archive exceeds the ${fmtBytes(IMPORT_LIMITS.archiveBytes)} import limit.`);
  const bytes = new Uint8Array(await archiveFile.arrayBuffer());
  const isTar = /\.(tar\.gz|tgz)$/i.test(name);
  const archive = isTar ? await parseTarGz(bytes) : openZip(bytes);
  const entries = archive.entries.filter((e) => !e.isDir);
  run.counters.discovered = entries.length; renderRun();
  const out = newCollection(name); out.alias = name;
  let total = 0, supported = 0;
  for (let i = 0; i < entries.length; i++) {
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    const e = entries[i]; const d = classifyPath(e.path);
    const declared = isTar ? e.size : e.uncompSize;
    if (d.ignored) { addIgnored(out, d.path, declared || 0, d.ignoreReason || "unsupported_format", d.reason); continue; }
    if (d.metadataOnly) { addMetadata(out, d.path, declared || 0, d); continue; }
    if (declared > IMPORT_LIMITS.fileBytes) { addIgnored(out, d.path, declared, "size_limit", `exceeds per-file limit (${fmtBytes(IMPORT_LIMITS.fileBytes)})`); out.partialHit = true; continue; }
    if (total + declared > IMPORT_LIMITS.totalBytes) { addIgnored(out, d.path, declared, "size_limit", "exceeds total import limit"); out.partialHit = true; continue; }
    if (supported >= IMPORT_LIMITS.files) { addIgnored(out, d.path, declared, "size_limit", `exceeds file count limit (${IMPORT_LIMITS.files})`); out.partialHit = true; continue; }
    setState("IMPORTING", `Reading archive entry ${i + 1}/${entries.length}: ${d.path}`);
    let data;
    try { data = await archive.read(e); } catch (err) { if (err instanceof ImportError) throw err; throw new ImportError("INVALID_ARCHIVE", `Could not read archive entry: ${d.path}`); }
    if (data.byteLength > IMPORT_LIMITS.fileBytes || total + data.byteLength > IMPORT_LIMITS.totalBytes) { addIgnored(out, d.path, data.byteLength, "size_limit", "expanded size exceeds import limits"); out.partialHit = true; continue; }
    supported++; total += data.byteLength;
    addPending(out, d.path, data.byteLength, d, new TextDecoder("utf-8").decode(data));
  }
  run.counters.skipped = out.inventory.filter((e) => e.disposition === "ignored").length; renderRun();
  return out;
}

async function collectFromGithub(url, signal) {
  setState("IMPORTING", "Resolving public GitHub repository…");
  const res = await importGithub(url, { signal, onEvent: (ev) => { if (ev.type === "github") { if (ev.phase === "repo") setState("IMPORTING", "Resolving repository…"); else if (ev.phase === "tree") setState("IMPORTING", "Reading repository tree…"); else if (ev.phase === "file") setState("IMPORTING", `Downloading ${ev.path}…`); } } });
  const label = `github:${res.meta.owner}/${res.meta.repo}@${res.meta.commit.slice(0, 10)}`;
  const out = newCollection(label); out.alias = label;
  out.revision = { url: res.meta.url, owner: res.meta.owner, repo: res.meta.repo, branch: res.meta.ref, commit: res.meta.commit, defaultBranch: res.meta.defaultBranch, kind: "github-public" };
  for (const m of (res.metadata || [])) addMetadata(out, m.path, m.size || 0, m);
  for (const s of (res.skippedList || [])) addIgnored(out, s.path, s.size || 0, s.reasonCode || "unsupported_format", s.reason);
  for (const s of (res.excludedList || [])) addIgnored(out, s.path, s.size || 0, s.reasonCode || "security_exclusion", s.reason);
  for (const f of (res.files || [])) {
    const size = new TextEncoder().encode(f.text).byteLength;
    addPending(out, f.path, size, f.descriptor, f.text);
  }
  run.counters.discovered = out.inventory.length; run.counters.skipped = out.inventory.filter((e) => e.disposition === "ignored").length; renderRun();
  if (res.truncated) out.partialHit = true;
  if (res.meta && res.meta.treeTruncated) { out.partialHit = true; out.warnings.push("GitHub returned a truncated tree (very large repository) — coverage is partial."); }
  if (res.truncated) out.warnings.push("Repository import was bounded by size/file limits — coverage is partial.");
  if ((res.excluded || 0) > 0) out.warnings.push(`${res.excluded} credential/private/generated/irrelevant file(s) ignored by default and never read.`);
  return out;
}

function renderImportSummary(collected) {
  const el = $("import-summary"); if (!el) return;
  const d = summarizeDispositions(collected.inventory);
  el.hidden = false;
  el.innerHTML = `<div class="summary-head"><span class="eyebrow">Import summary</span><span class="small muted">${esc(collected.sourceLabel)}</span></div>
    <div class="isum-row">
      <div class="isum-card"><span class="isum-num">${d.analyzed + d.pending}</span><span class="isum-label">to analyze</span></div>
      <div class="isum-card"><span class="isum-num">${d.ignored}</span><span class="isum-label">ignored (by reason)</span></div>
      <div class="isum-card"><span class="isum-num">${d.metadataOnly}</span><span class="isum-label">metadata only</span></div>
      <div class="isum-card"><span class="isum-num">${d.total}</span><span class="isum-label">files discovered</span></div>
    </div>
    ${d.ignored ? `<p class="small muted">Ignored reasons: ${Object.entries(d.ignoredByReason).map(([k, v]) => `${esc(v.label)} (${v.count})`).join(" · ")}</p>` : ""}
    ${collected.partialHit ? `<p class="small">Import limits applied — analysis coverage will be partial.</p>` : ""}`;
}

// ============================================================
// Worker / fallback
// ============================================================
function getWorker() {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./project-worker.mjs", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => { const p = workerPending.get(data.id); if (p) { workerPending.delete(data.id); p.resolve(data); } };
    worker.onerror = () => failWorker();
    return worker;
  } catch { failWorker(); return null; }
}
function failWorker() {
  workerBroken = true;
  for (const [, p] of workerPending) { try { p.reject(); } catch { /* ignore */ } }
  workerPending.clear();
  try { worker?.terminate(); } catch { /* ignore */ }
  worker = null;
}
async function analyzeFallback(item) { return analyzeAdvanced({ path: item.path, text: item.text, kind: item.descriptor.analyze === "notebook" ? "notebook" : "python" }); }
function analyzeWithWorker(item) {
  return new Promise((resolve) => {
    const done = (res) => resolve(res);
    const fallback = () => { run.workerFallback = true; analyzeFallback(item).then(done, (e) => done({ ok: false, path: item.path, kind: "python", analyzeKind: "python", error: String(e.message || e), findings: [], imports: [], features: [], parse: { ok: false, errors: [] }, lazyAnalysis: null, differential: null })); };
    const w = getWorker();
    if (!w) { fallback(); return; }
    const id = "job" + (++workerSeq);
    const timer = setTimeout(() => { workerPending.delete(id); fallback(); }, 30000);
    workerPending.set(id, {
      resolve: (data) => { clearTimeout(timer); if (data && data.result) resolve(data.result); else fallback(); },
      reject: () => { clearTimeout(timer); fallback(); },
    });
    try { w.postMessage({ id, path: item.path, text: item.text, kind: item.descriptor.analyze }); }
    catch { workerPending.delete(id); clearTimeout(timer); fallback(); }
  });
}
async function analyzeItem(item) {
  const kind = item.descriptor.analyze;
  if (kind === "manifest") {
    const manifest = parseManifest(item.descriptor, item.text);
    const findings = manifestFindings(item.path, manifest);
    findings.forEach((f, i) => { f.path = item.path; if (!f.key) f.key = `${item.path}#${f.id}#${f.line}#${f.column}#${i}`; });
    return { ok: true, path: item.path, kind: "manifest", analyzeKind: "manifest", sourceBytes: item.size, metrics: metricsOf(item.text), parse: { ok: true, errors: [], features: [], parser: PARSER_INFO }, findings, imports: [], features: [], lazyAnalysis: { entries: [], dynamicImports: [], lazyModules: [] }, differential: null, dependencies: manifest.dependencies, requiresPython: manifest.requiresPython, extra: manifest.metadata };
  }
  const res = await analyzeWithWorker(item);
  res.analyzeKind = res.ok && res.kind === "notebook-code-cells" ? "notebook" : "python";
  if (res.ok && item.descriptor.category === "packaging") {
    const manifest = parseManifest(item.descriptor, item.text);
    res.dependencies = manifest.dependencies; res.requiresPython = manifest.requiresPython;
  }
  return res;
}

// ============================================================
// Result building
// ============================================================
function buildResult(collected, fileResults, elapsedMs) {
  const inventory = collected.inventory;
  const dispositions = summarizeDispositions(inventory);
  const findings = fileResults.flatMap((f) => f.findings || []);
  findings.forEach((f, i) => { if (!f.key) f.key = `${f.path || "?"}#${f.id}#${f.line}#${f.column}#${i}`; });
  const rulesMap = new Map();
  for (const f of findings) {
    if (!rulesMap.has(f.id)) rulesMap.set(f.id, { rule: f.id, id: f.id, title: f.title, family: f.family, kind: f.kind, risk: f.risk, group: f.group, impact_area: f.impact_area, spec_url: f.spec_url, detection: f.detection, count: 0 });
    rulesMap.get(f.id).count++;
  }
  const rules = [...rulesMap.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  const candidates = findings.filter((f) => Array.isArray(f.edits) && f.edits.length && f.change_before !== undefined && f.transform_available !== false).map((f) => ({ path: f.path, line: f.change_line || f.line, rule: f.id, before: f.change_before, after: f.change_after, findingKey: f.key }));
  const blocked = findings.filter((f) => f.kind === "blocker");
  const candidateCount = findings.filter((f) => f.kind === "candidate").length;
  const reviewCount = findings.filter((f) => f.kind === "review").length;
  const requiresReviewCount = findings.filter((f) => f.kind === "review" || (f.kind === "candidate" && (f.risk === "MEDIUM" || f.risk === "HIGH"))).length;
  const dependencies = fileResults.flatMap((f) => (f.dependencies || []).map((d) => ({ ...d, path: f.path })));
  const importsMap = new Map();
  for (const f of fileResults) for (const i of (f.imports || [])) { const k = i.module || "(relative)"; importsMap.set(k, (importsMap.get(k) || 0) + 1); }
  const importsSummary = [...importsMap.entries()].map(([module, count]) => ({ module, count })).sort((a, b) => b.count - a.count || a.module.localeCompare(b.module));
  const dsmFiles = fileResults.filter((f) => f.ok !== false && !f.metadataOnly && f.analyzeKind !== "manifest");
  const dsm = dsmFiles.length ? buildDSM(dsmFiles.map((f) => ({ name: f.path, imports: f.imports || [] }))) : null;
  const manifestFiles = fileResults.filter((f) => f.category === "packaging" || f.analyzeKind === "manifest");
  const manifests = manifestFiles.map((f) => ({ path: f.path, requiresPython: f.requiresPython || null }));
  const filesForCompat = fileResults.filter((f) => f.ok !== false && !f.metadataOnly && f.analyzeKind !== "manifest" && Array.isArray(f.features));
  const dynamicImports = fileResults.flatMap((f) => (f.lazyAnalysis && f.lazyAnalysis.dynamicImports || []).map((d) => ({ file: f.path, line: d.line, column: d.column, expression: d.expression || "" })));
  const compatibility = evaluateCompatibility({ files: filesForCompat, manifests, dispositions: { ...dispositions, limitsHit: !!collected.partialHit || !!collected.revision?.treeTruncated }, dynamicImports, folded: [...foldedVersions], experimental: false });
  const lazySummary = {
    entries: fileResults.flatMap((f) => (f.lazyAnalysis && f.lazyAnalysis.entries || []).map((e) => ({ path: f.path, module: e.module, line: e.line, column: e.column, kind: e.kind, usage: e.usage, status: e.status, proposed: e.proposed, note: e.note }))),
    dynamicImports,
    lazyModules: [...new Set(fileResults.flatMap((f) => (f.lazyAnalysis && f.lazyAnalysis.lazyModules) || []))],
    candidateCount: fileResults.reduce((n, f) => n + ((f.lazyAnalysis && f.lazyAnalysis.candidateCount) || 0), 0),
    proposedCount: fileResults.reduce((n, f) => n + ((f.lazyAnalysis && f.lazyAnalysis.proposedCount) || 0), 0),
    proposalPolicy: "up to 2 candidate diffs per production file; test/example/docs/benchmark paths are classified in the table but no checklist diff is proposed by default",
  };
  const differentials = fileResults.filter((f) => f.differential).map((f) => f.differential);
  const partial = collected.partialHit || dispositions.failed > 0 || (dispositions.analyzed === 0 && dispositions.total > 0) || !!collected.revision?.treeTruncated;
  const summary = {
    discovered: dispositions.total, analyzed: dispositions.analyzed, ignored: dispositions.ignored,
    metadataOnly: dispositions.metadataOnly, failed: dispositions.failed, pending: dispositions.pending,
    lines: fileResults.reduce((n, f) => n + (f.lines || 0), 0),
    totalProjectBytes: inventory.reduce((n, e) => n + (e.size || 0), 0),
    analyzedSourceBytes: inventory.filter((e) => e.disposition === "analyzed").reduce((n, e) => n + (e.size || 0), 0),
    durationMs: Math.round(elapsedMs),
    rulesTriggered: rules.length, candidateCount, reviewCount, blockerCount: blocked.length, requiresReviewCount,
    opportunitiesCount: candidateCount + reviewCount,
    limitsHit: !!collected.partialHit,
    ignoredByReason: Object.fromEntries(Object.entries(dispositions.ignoredByReason).map(([k, v]) => [k, { label: v.label, count: v.count, bytes: v.bytes }])),
  };
  const id = (crypto && crypto.randomUUID) ? crypto.randomUUID() : "r-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  return {
    format: "3lowball-arena-report/2", id, timestamp: nowIso(),
    alias: collected.alias || collected.sourceLabel, source: selection ? selection.origin : "local", state: partial ? "PARTIAL" : "COMPLETE",
    revision: collected.revision || null,
    provenance: { source: selection ? selection.origin : "local", revision: collected.revision || null, parser: `${PARSER_INFO.name}@${PARSER_INFO.version}`, preprocessors: "PEP 810 lazy import / PEP 750 t-strings (same-length, validated against CPython 3.15.0 locally)", registry_version: REGISTRY_VERSION, versions_source: VERSION_POLICY.source, versions_fetched_at: VERSION_POLICY.fetched_at },
    summary, dispositions, inventory, files: fileResults, findings, rules, candidates,
    blocked, dependencies, importsSummary, dsm, compatibility, lazySummary, differentials,
    warnings: collected.warnings, evidence_class: "LOCAL_STATIC_PRE_SCREEN", score: null, selected: [],
  };
}

// ============================================================
// Rendering helpers
// ============================================================
const SYMBOL = { CHECK: "CHECK", "!": "!", OUT: "OUT", FOLD: "FOLD", UNTESTED: "UNTESTED", "HEADS UP": "HEADS UP" };
const ACTION_CLASS = { CHECK: "ok", "!": "review", OUT: "out", FOLD: "fold", UNTESTED: "untested", "HEADS UP": "heads", RAISE: "raise", "ALL IN": "allin" };

function fileList(arr) {
  if (!arr || !arr.length) return `<p class="muted small">None.</p>`;
  return `<ul class="result-list mono-list">${arr.slice(0, 200).map((p) => `<li><code>${esc(p)}</code></li>`).join("")}${arr.length > 200 ? `<li class="muted">…and ${arr.length - 200} more (see report)</li>` : ""}</ul>`;
}
function inventorySection(result) {
  const d = result.dispositions || {};
  const total = d.total || 0;
  const inv = result.inventory || [];
  const byDisp = (disp, reasonCode) => inv.filter((e) => e.disposition === disp && (reasonCode === undefined || e.reasonCode === reasonCode));
  const card = (disp, label) => {
    const n = disp === "metadata_only" ? (d.metadataOnly ?? 0) : (d[disp] ?? 0);
    return `<span class="disp-card disp-${disp}"><b>${n}</b><span>${label}</span><em>${pct(n, total)}%</em></span>`;
  };
  const anaPaths = byDisp("analyzed").map((e) => e.path);
  const metaPaths = byDisp("metadata_only").map((e) => e.path);
  const failItems = byDisp("failed");
  const pendPaths = byDisp("pending").map((e) => e.path);
  const reasons = Object.entries(d.ignoredByReason || {});
  const ignoredHtml = reasons.length ? reasons.map(([code, r]) => `<details class="reason-details"><summary><code>${esc(code)}</code> ${esc(r.label)} — <b>${esc(r.count)}</b> file(s) · ${esc(fmtBytes(r.bytes))}</summary>${fileList(inv.filter((e) => e.disposition === "ignored" && e.reasonCode === code).map((e) => e.path))}</details>`).join("") : `<p class="muted small">No ignored files.</p>`;
  const totalTrunc = result.inventory_truncated ? `<p class="note-box">History inventory lists are truncated to 500 entries; counts are exact.</p>` : "";
  return `
  <section class="result-section" aria-labelledby="inv-title">
    <p class="eyebrow">DRILL BIT · PROJECT INVENTORY</p>
    <h3 id="inv-title"><span class="inv-total">${esc(total)} files</span> <span class="muted small">· ${esc(d.analyzed ?? 0)} fully analyzed · ${esc(pct(d.ignored ?? 0, total))}% intentionally ignored</span></h3>
    <div class="inv-bar" aria-hidden="true"><span class="seg-analyzed" id="inv-seg-analyzed"></span><span class="seg-ignored" id="inv-seg-ignored"></span><span class="seg-meta" id="inv-seg-meta"></span><span class="seg-failed" id="inv-seg-failed"></span></div>
    <div class="disp-cards">${card("analyzed", "Analyzed")}${card("ignored", "Ignored")}${card("metadata_only", "Metadata only")}${card("failed", "Failed")}${card("pending", "Pending")}</div>
    <p class="muted small">Percentages are coverage shares of <b>${esc(total)} discovered files</b> (denominator = total inventory; analyzed + ignored + metadata-only + failed + pending = total). Analysis completion is not coverage: intentionally ignored files are not failures.</p>
    ${totalTrunc}
    <details class="disp-details"><summary>Analyzed — ${esc(d.analyzed ?? 0)} file(s) · ${esc(pct(d.analyzed ?? 0, total))}%</summary><p class="muted small">Supported files parsed and evaluated statically.</p>${fileList(anaPaths)}</details>
    <details class="disp-details"><summary>Ignored — ${esc(d.ignored ?? 0)} file(s) · ${esc(pct(d.ignored ?? 0, total))}% · by reason</summary><p class="muted small">Excluded/unsupported files are listed by reason and are never read when excluded for security/environment/cache reasons.</p>${ignoredHtml}</details>
    <details class="disp-details"><summary>Metadata only — ${esc(d.metadataOnly ?? 0)} file(s) · ${esc(pct(d.metadataOnly ?? 0, total))}%</summary><p class="muted small">Compiled extensions recognised as metadata-only artifacts; never loaded or executed.</p>${fileList(metaPaths)}</details>
    <details class="disp-details"><summary>Failed — ${esc(d.failed ?? 0)} file(s) · ${esc(pct(d.failed ?? 0, total))}%</summary><p class="muted small">Files that failed analysis (parse error / read error) — excluded from compatibility evidence and flagged as uncertainty.</p>${failItems.length ? `<ul class="result-list">${failItems.slice(0, 100).map((e) => `<li><code>${esc(e.path)}</code> — ${esc(e.failureReason || "failed")}</li>`).join("")}</ul>` : `<p class="muted small">None.</p>`}</details>
    <details class="disp-details"><summary>Pending — ${esc(d.pending ?? 0)} file(s) · ${esc(pct(d.pending ?? 0, total))}%</summary><p class="muted small">Pending is 0 at completion; during a run it counts files not yet processed.</p>${fileList(pendPaths)}</details>
    <div class="inv-metrics"><span><b>${esc(fmtBytes(result.summary?.totalProjectBytes))}</b> total project size</span><span><b>${esc(fmtBytes(result.summary?.analyzedSourceBytes))}</b> analyzed source size</span><span><b>${esc(fmtMs(result.summary?.durationMs))}</b> analysis duration (measured)</span><span><b>${esc(result.summary?.lines ?? 0)}</b> lines scanned</span></div>
  </section>
  <section class="result-section">
    <div class="opp-cards">
      <div class="result-card"><b>${esc(result.summary?.opportunitiesCount ?? 0)}</b><span>Opportunities</span></div>
      <div class="result-card"><b>${esc(result.summary?.rulesTriggered ?? 0)}</b><span>Applicable rules</span></div>
      <div class="result-card"><b>${esc(result.summary?.requiresReviewCount ?? 0)}</b><span>Requires review</span></div>
      <div class="result-card"><b>${esc(result.summary?.blockerCount ?? 0)}</b><span>Compatibility blockers</span></div>
    </div>
  </section>`;
}

function compatTable(rows, target) {
  if (!rows || !rows.length) return `<p class="muted small">No compatibility evaluation available.</p>`;
  return `<div class="table-scroll"><table class="result-table"><thead><tr><th>Interpreter</th><th>Lifecycle</th><th>Verdict</th><th>Blockers</th><th>Opportunities / review</th></tr></thead><tbody>${rows.filter((r) => !r.experimental).map((r) => `<tr><td><b>${esc(r.version)}</b>${r.target ? ' <span class="badge b-target">TARGET</span>' : ""}</td><td>${esc(r.lifecycle.status_label || r.lifecycle.status)}</td><td><button type="button" class="verdict-btn action-${ACTION_CLASS[r.action] || "untested"}" data-seat-link="${esc(r.version)}">${esc(r.action)}</button></td><td>${esc(r.blockers.length)}</td><td>${esc(r.opportunities.length)} / ${esc(r.reviewItems.length)}</td></tr>`).join("")}</tbody></table></div>`;
}

function checklistSection(result, fromHistory) {
  const findings = result.findings || [];
  const groups = {};
  for (const f of findings) { const g = f.group && GROUP_LABELS[f.group] ? f.group : "maintainability"; (groups[g] = groups[g] || []).push(f); }
  const groupOrder = GROUP_ORDER.filter((g) => groups[g]);
  const filters = FILTER_GROUPS.map((g) => `<button type="button" class="filter-btn" data-filter="${g.id}">${esc(g.label)}</button>`).join("");
  const itemsHtml = groupOrder.map((g) => `<div class="check-group" data-group="${g}"><h4>${esc(GROUP_LABELS[g])}</h4>${groups[g].map((f) => {
    const rule = RULES[f.id] || {};
    const needsReview = f.kind === "review" || f.risk === "MEDIUM" || f.risk === "HIGH";
    const experimental = f.min_required_python === "3.15" || f.transform_min_python === "3.15";
    const filtersList = [f.kind === "candidate" && f.risk === "LOW" ? "safe" : "", needsReview ? "review" : "", f.kind === "blocker" ? "blocker" : "", experimental ? "experimental" : ""].filter(Boolean).join(" ");
    const hasDiff = f.change_before !== undefined && f.transform_available !== false;
    const checked = selectedFindings.has(f.key) ? "checked" : "";
    const validation = Array.isArray(f.validation) ? f.validation.join(", ") : "";
    const unit = f.lazy_options ? `<dt>Options</dt><dd><ul class="result-list">${f.lazy_options.map((o) => `<li><b>${esc(o.title)}</b>${o.min_python ? ` (Python ${esc(o.min_python)}+)` : ""} — ${esc(o.note || "")}</li>`).join("")}</ul></dd>` : "";
    const diffHtml = hasDiff ? `<dt>Candidate diff</dt><dd><pre class="code-block patch-preview">${esc(f.change_before)}</pre><pre class="code-block patch-preview">${esc(f.change_after)}</pre><p class="muted small">Candidate textual suggestion only — not applied automatically; requires validation.</p></dd>` : (f.has_candidate_diff && fromHistory ? `<dt>Candidate diff</dt><dd class="muted small">Candidate diff text is not stored in sanitized history — re-run to regenerate.</dd>` : "");
    const suggested = f.suggested || rule.suggested || "";
    return `<div class="check-item" data-key="${esc(f.key)}" data-filters="${filtersList}">
      <div class="check-row">
        <input type="checkbox" class="check-box" id="chk-${esc(f.key).replace(/[^\w-]/g, "_")}" data-key="${esc(f.key)}" ${checked}>
        <label for="chk-${esc(f.key).replace(/[^\w-]/g, "_")}" class="check-title"><code>${esc(f.id)}</code> ${esc(f.title || rule.title || f.id)}</label>
        <span class="risk-pill risk-${f.risk === "HIGH" ? "high" : f.risk === "MEDIUM" ? "med" : "low"}">${esc(f.risk)}</span>
        <span class="badge kind-${esc(f.kind)}">${esc(f.kind === "candidate" ? "candidate" : f.kind === "review" ? "requires review" : "blocker")}</span>
        <span class="badge">${esc(f.impact_area || rule.impact_area || "")}</span>
        <span class="check-loc muted"><code>${esc(f.path || "")}:${esc(f.line ?? "?")}</code></span>
      </div>
      <details class="check-details"><summary>Details${hasDiff ? " & candidate diff" : ""}</summary>
        <dl class="finding-dl">
          <dt>Rule</dt><dd><code>${esc(f.id)}</code> · ${esc(f.family || rule.family || "")} · detection: ${esc(f.detection || rule.detection || "")}</dd>
          <dt>Official reference</dt><dd>${f.spec_url ? `<a href="${esc(f.spec_url)}" target="_blank" rel="noopener noreferrer">${esc(f.spec || f.spec_url)}</a>` : esc(f.spec || "-")}</dd>
          <dt>Affected location</dt><dd><code>${esc(f.path || "")}:${esc(f.line ?? "?")}:${esc(f.column ?? "?")}</code>${f.symbol ? ` · symbol <code>${esc(f.symbol)}</code>` : ""}</dd>
          ${f.current ? `<dt>Current implementation</dt><dd><code>${esc(f.current)}</code></dd>` : ""}
          <dt>Suggested alternative</dt><dd>${esc(suggested)}${f.detail ? ` <span class="muted">— ${esc(f.detail)}</span>` : ""}</dd>
          <dt>Minimum required Python</dt><dd>${esc(f.min_required_python || "—")}</dd>
          <dt>Expected area of impact</dt><dd>${esc(f.impact_area || rule.impact_area || "")} · Potential impact: ${esc((f.impact_area || rule.impact_area || "maintenance").toLowerCase())}. Confirmed gain: pending Fuse validation.</dd>
          <dt>Risk classification</dt><dd>${esc(f.risk || rule.risk || "")}</dd>
          <dt>Required validation</dt><dd>${esc(validation)}</dd>
          <dt>Limitations</dt><dd>${esc(f.limitations || rule.limitations || "")}</dd>
          ${unit}${diffHtml}
        </dl>
      </details>
    </div>`;
  }).join("")}</div>`).join("");
  return `<section class="result-section" aria-labelledby="checklist-title" id="checklist-section">
    <div class="checklist-head"><div><p class="eyebrow">MODERNIZATION CHECKLIST</p><h3 id="checklist-title">Actionable modernization plan</h3></div><span class="checklist-count" id="checklist-count">0/${findings.length} selected</span></div>
    <div class="checklist-filters" role="group" aria-label="Checklist filters">${filters}</div>
    <p class="muted small" id="checklist-filter-note"></p>
    <div id="checklist-items">${findings.length ? itemsHtml : `<p class="muted">No applicable modernization items were detected for this project.</p>`}</div>
    <p class="muted small">Impact statements are potential areas only — confirmed gains require Fuse runtime validation. Selected items form the downloadable modernization plan.</p>
  </section>`;
}

function lazySection(result) {
  const entries = result.lazySummary?.entries || [];
  const dynamic = result.lazySummary?.dynamicImports || [];
  const list = result.lazySummary?.lazyModules || [];
  if (!entries.length && !dynamic.length) return "";
  const kindLabel = { eager: "Eager import", explicit_lazy: "Explicit lazy import", lazy_modules_listed: "__lazy_modules__ listed", function_deferred: "Inside function/class", optional_import: "Optional/conditional" };
  const usageLabel = { function_only: "Used only in functions", initialization: "Used during initialization", side_effect_or_unused: "Side effect / unused", explicit: "Explicit lazy", compat_listed: "Compat list", deferred: "Deferred", guarded: "Guarded", "star-import": "Wildcard" };
  return `<section class="result-section" aria-labelledby="lazy-title">
    <p class="eyebrow">PEP 810 · LAZY IMPORT INTELLIGENCE</p><h3 id="lazy-title">Lazy imports</h3>
    <p class="muted small">Python 3.15 explicit <code>lazy import</code> syntax defers loading until first use; the compatibility-preserving <code>__lazy_modules__</code> list is ignored by older interpreters (they import eagerly), so the same file runs on 3.11–3.14. Importing a single symbol from a module still executes the whole module when first used. Imports potentially needed for side effects/registration are never auto-transformed.</p>
    <p class="muted small">Single-scope function-only candidates classified: <b>${esc(result.lazySummary?.candidateCount ?? 0)}</b> · checklist diffs proposed: <b>${esc(result.lazySummary?.proposedCount ?? 0)}</b> (policy: ${esc(result.lazySummary?.proposalPolicy || "up to 2 per production file")}).</p>
    ${list.length ? `<p class="small"><strong>__lazy_modules__ declared:</strong> ${list.map((m) => `<code>${esc(m)}</code>`).join(", ")}</p>` : ""}
    <div class="table-scroll"><table class="result-table"><thead><tr><th>File</th><th>Module</th><th>Line</th><th>Classification</th><th>Usage</th><th>Note</th></tr></thead><tbody>
      ${entries.map((e) => `<tr><td><code>${esc(e.path)}</code></td><td><code>${esc(e.module || "")}</code></td><td>${esc(e.line)}</td><td>${esc(kindLabel[e.kind] || e.kind)}</td><td>${esc(usageLabel[e.usage] || e.usage)}</td><td class="muted">${esc(e.status === "candidate" ? (e.proposed === false ? (e.note || "candidate — classified only (not proposed)") : "candidate — review required (diff proposed)") : e.note)}</td></tr>`).join("")}
    </tbody></table></div>
    ${dynamic.length ? `<p class="small"><strong>Unresolved dynamic imports (${dynamic.length}):</strong></p><ul class="result-list">${dynamic.map((d) => `<li><code>${esc(d.file || d.path || "")}:${esc(d.line)}</code> — dynamic import cannot be resolved statically <span class="muted">${esc(d.expression || "")}</span></li>`).join("")}</ul>` : ""}
  </section>`;
}

function differentialSection(result, fromHistory) {
  const diffs = result.differentials || [];
  if (!diffs.length) {
    return `<section class="result-section"><p class="eyebrow">STATIC DIFFERENTIAL ANALYSIS</p><h3>Static differential</h3><p class="muted small">No transformable candidate edits were generated — no differential was computed. (Static differential analysis is not functional regression testing.)</p></section>`;
  }
  return `<section class="result-section" aria-labelledby="diff-title">
    <p class="eyebrow">STATIC DIFFERENTIAL ANALYSIS</p><h3 id="diff-title">Original vs candidate states (static, non-executing)</h3>
    <p class="note-box">Compares original and generated candidate text without executing code: syntax features, import graph, public signatures, rules and static incompatibilities. This is <b>not</b> confirmed functional regression testing.</p>
    ${diffs.map((d) => `<details class="diff-block"><summary><code>${esc(d.file)}</code> — <b>${esc(d.status)}</b> · required syntax ${esc(d.syntax?.original?.required || "-")} → ${esc(d.syntax?.candidate?.required || "-")}</summary>
      <p class="small">${esc(d.label || "")}</p>
      <p class="small muted">SHA-256 original <code>${esc((d.originalHash || "-").slice(0, 16))}…</code> · candidate <code>${esc((d.candidateHash || "-").slice(0, 16))}…</code> · provenance: ${esc((d.provenance?.appliedRules || []).join(", ") || "-")}</p>
      ${d.note ? `<p class="small">${esc(d.note)}</p>` : ""}
      ${d.conflicts && d.conflicts.length ? `<ul class="result-list">${d.conflicts.map((c) => `<li>${esc(c.description || "")}</li>`).join("")}</ul>` : ""}
      ${d.changes && d.changes.length ? `<ul class="result-list">${d.changes.map((c) => `<li><b>${esc(c.area)}</b>: ${esc(c.detail)}</li>`).join("")}</ul>` : ""}
      ${d.compatibilityChanges && d.compatibilityChanges.length ? `<p class="small"><strong>Compatibility changes:</strong> ${d.compatibilityChanges.map((c) => `Python ${esc(c.version)}: ${esc(c.before)} → ${esc(c.after)}`).join(" · ")}</p>` : ""}
    </details>`).join("")}
    ${fromHistory ? "" : `<p class="muted small">Candidate text is never stored in history; re-run the project to regenerate diffs.</p>`}
  </section>`;
}

function legacyReportHtml(record) {
  return `<div class="result-section"><h3>Older history record</h3><p class="muted small">This report was saved by a previous version of the Arena. Re-run the project to generate the current Drill Bit report with disposition inventory, interpreter verdicts, checklist and differential.</p><pre class="code-block">${esc(JSON.stringify({ alias: record.alias, timestamp: record.timestamp, state: record.state || null, summary: record.summary || null, files: (record.files || []).map((f) => f.path) }, null, 2))}</pre></div>`;
}

function buildReportHtml(result, fromHistory) {
  if (fromHistory && result.format !== History.RECORD_FORMAT) return legacyReportHtml(result);
  const provenance = result.provenance || {};
  const compatRows = result.compatibility?.rows || [];
  const dsm = result.dsm;
  const rules = result.rules || [];
  const files = result.files || [];
  const deps = result.dependencies || [];
  const reqPys = [...new Set(files.filter((f) => f.requiresPython).map((f) => String(f.requiresPython)))];
  const warnings = result.warnings || [];
  const blocked = result.blocked || [];
  const tree = (result.inventory || []).slice(0, 300).map((e) => `${e.path}  [${e.disposition}${e.reasonCode ? ":" + e.reasonCode : ""}]`).join("\n") || "(no files)";
  const filesRows = files.map((f) => {
    const fnd = f.findings || [];
    const cand = fnd.filter((x) => Array.isArray(x.edits) && x.edits.length).length;
    return `<tr><td><code>${esc(f.path)}</code></td><td>${esc(f.category)}</td><td>${f.ok === false ? "failed: " + esc(f.failureReason || "error") : f.metadataOnly ? "metadata only" : esc(f.analyzeKind || "analyzed")}</td><td>${f.metadataOnly ? "-" : esc(f.lines ?? "-")}</td><td>${esc(fmtBytes(f.bytes))}</td><td>${esc(fnd.length)}</td><td>${esc(cand)}</td></tr>`;
  }).join("");
  const rulesTable = rules.length ? `<div class="table-scroll"><table class="result-table"><thead><tr><th>Rule</th><th>Risk</th><th>Type</th><th>Count</th><th>Finding</th></tr></thead><tbody>${rules.map((r) => `<tr><td><code>${esc(r.id)}</code></td><td><span class="risk-pill risk-${r.risk === "HIGH" ? "high" : r.risk === "MEDIUM" ? "med" : "low"}">${esc(r.risk)}</span></td><td>${esc(r.kind === "candidate" ? "candidate transform" : r.kind === "blocker" ? "blocker" : "review")}</td><td>${esc(r.count)}</td><td>${esc(r.title)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted small">No modernization rules fired.</p>`;
  const blockedHtml = blocked.length ? `<ul class="result-list">${blocked.slice(0, 80).map((b) => `<li><code>${esc(b.path || "")}:${esc(b.line ?? "?")}</code> · <b>${esc(b.id)}</b> (${esc(b.risk)}) — ${esc(b.title)}${b.current ? ` · <code>${esc(b.current.slice(0, 120))}</code>` : ""}</li>`).join("")}</ul>` : `<p class="muted small">No compatibility blockers detected.</p>`;
  const depsHtml = (reqPys.length ? `<p class="small"><strong>Declared Python requirement:</strong> ${esc(reqPys.join(" · "))}</p>` : "") + (deps.length ? `<ul class="result-list">${deps.slice(0, 80).map((d) => `<li><code>${esc(d.name)}</code>${d.spec && d.spec !== d.name ? ` · ${esc(d.spec)}` : ""} <span class="muted">— ${esc(d.source)}${d.path ? ` (${esc(d.path)})` : ""}</span></li>`).join("")}</ul>${deps.length > 80 ? `<p class="muted small">Showing 80 of ${deps.length} declarations.</p>` : ""}` : `<p class="muted small">No dependency declarations detected in imported manifests.</p>`);
  const imports = result.importsSummary || [];
  const summaryJson = JSON.stringify({ format: result.format, id: result.id, timestamp: result.timestamp, alias: result.alias, state: result.state, revision: result.revision, provenance, summary: result.summary, dispositions: result.dispositions ? { total: result.dispositions.total, analyzed: result.dispositions.analyzed, ignored: result.dispositions.ignored, metadataOnly: result.dispositions.metadataOnly, failed: result.dispositions.failed, pending: result.dispositions.pending, ignoredByReason: result.summary?.ignoredByReason } : null, rules: rules.map((r) => ({ rule: r.id, count: r.count, risk: r.risk, kind: r.kind })), dsm: dsm ? { nodes: dsm.nodes, edgeCount: dsm.edges.length } : null }, null, 2);
  const experimentalChecked = includeExperimental ? "checked" : "";
  return `
    ${inventorySection(result)}
    <section class="result-section" aria-labelledby="interp-title">
      <p class="eyebrow">INTERPRETER COMPATIBILITY · STATIC</p>
      <h3 id="interp-title">Python version verdicts <span class="muted small">· Python ${esc(result.compatibility?.target || "3.15")} is the target · Python 3.16 excluded by default</span></h3>
      ${compatTable(compatRows, result.compatibility?.target)}
      <p class="small"><a class="text-link" href="#fuse">Open Fuse Arena &amp; Preview →</a> to inspect each interpreter's lifecycle, blockers, source locations, next steps and evidence limitations.</p>
      <p class="muted small">CHECK = no detected static incompatibility in the analyzed scope (green) · ! = review required / opportunity / uncertainty (yellow) · OUT = identified static code-level incompatibility (red) · FOLD = declared dependency restriction or user fold (orange) · UNTESTED = insufficient analysis (gray) · HEADS UP = only the target remains eligible with sufficient evidence · RAISE only from OEP evidence. Runtime compatibility is UNTESTED in the browser.</p>
    </section>
    ${checklistSection(result, fromHistory)}
    ${lazySection(result)}
    ${differentialSection(result, fromHistory)}
    <section class="result-section" aria-labelledby="detail-title">
      <h3 id="detail-title">Project details</h3>
      <p class="small"><strong>Project structure (${esc(result.summary?.discovered ?? 0)} files):</strong></p>
      <div class="result-tree">${esc(tree)}</div>
      <h4>Files and modules</h4>
      <div class="table-scroll"><table class="result-table"><thead><tr><th>File</th><th>Category</th><th>Status</th><th>Lines</th><th>Bytes</th><th>Findings</th><th>Candidates</th></tr></thead><tbody>${filesRows}</tbody></table></div>
      <h4>Dependencies &amp; packaging</h4>${depsHtml}
      <h4>Imports detected</h4><p class="small">${imports.length ? imports.slice(0, 24).map((i) => `<code>${esc(i.module)}</code>${i.count > 1 ? ` ×${esc(i.count)}` : ""}`).join(", ") : "None detected."}</p>
      ${dsm ? `<h4>Sparse DSM</h4><p class="small muted">${esc(dsm.nodes.length)} modules · ${esc(dsm.edges.length)} observed import edge(s)${dsm.cyclicModules.length ? ` · cycles: <code>${esc(dsm.cyclicModules.join(", "))}</code>` : " · acyclic"}. Topological order: ${dsm.topologicalOrder ? `<code>${esc(dsm.topologicalOrder.join(" → "))}</code>` : "n/a (cycle)"}. <a class="text-link" href="#fuse">See Fuse Preview →</a></p>` : ""}
      <h4>Applicable modernization rules</h4>${rulesTable}
      <h4>Blocked transformations (compatibility blockers / detections without automatic fix)</h4>${blockedHtml}
      <h4>Warnings</h4>${warnings.length ? `<ul class="result-list">${warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : `<p class="muted small">None.</p>`}
    </section>
    <section class="result-section">
      <p class="note-box"><strong>Evidence classification:</strong> LOCAL STATIC PRE-SCREEN (browser) — parser ${esc(provenance.parser || PARSER_INFO.name + "@" + PARSER_INFO.version)} · rule registry ${esc(provenance.registry_version || REGISTRY_VERSION)}. Not OEP evidence; no competitive Lowball Score is assigned without required evidence. Static findings never establish performance gains — “Potential impact” is an area, “Confirmed gain” is pending Fuse validation.</p>
    </section>
    <details class="tech-details"><summary>Technical details (optional)</summary>
      <p class="muted small">Local pre-screen metadata only — source code and internal logs are not shown by default.</p>
      <pre class="code-block">${esc(summaryJson)}</pre>
      <p class="muted small">Parser: ${esc(PARSER_INFO.name)}@${esc(PARSER_INFO.version)} (${esc(PARSER_INFO.license)}); preprocessors: ${esc(PARSER_INFO.grammar_note)}</p>
    </details>`;
}

function paintInventoryBar(result) {
  const d = result.dispositions; if (!d || !d.total) return;
  const set = (id, n) => { const el = $(id); if (el) el.style.width = ((n / d.total) * 100).toFixed(2) + "%"; };
  set("inv-seg-analyzed", d.analyzed || 0); set("inv-seg-ignored", d.ignored || 0); set("inv-seg-meta", d.metadataOnly || 0); set("inv-seg-failed", d.failed || 0);
}
function updateChecklistCount() {
  const total = (lastReport?.findings || []).length;
  const countEl = $("checklist-count");
  if (countEl) countEl.textContent = `${selectedFindings.size}/${total} selected`;
  const planBtn = $("download-plan"); if (planBtn) planBtn.disabled = selectedFindings.size === 0;
  document.querySelectorAll(".check-box").forEach((cb) => { cb.checked = selectedFindings.has(cb.dataset.key); });
}
function applyChecklistFilter() {
  document.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b.dataset.filter === checklistFilter));
  let shown = 0, total = 0;
  document.querySelectorAll(".check-item").forEach((item) => {
    total++;
    const fs = (item.dataset.filters || "").split(" ").filter(Boolean);
    const vis = checklistFilter === "all" || fs.includes(checklistFilter);
    item.hidden = !vis; if (vis) shown++;
  });
  const note = $("checklist-filter-note");
  if (note) note.textContent = `${shown} of ${total} item(s) shown · filter: ${FILTER_GROUPS.find((f) => f.id === checklistFilter)?.label || checklistFilter}`;
}
function wireChecklistEvents() {
  document.querySelectorAll(".check-box").forEach((cb) => cb.addEventListener("change", async () => {
    if (cb.checked) selectedFindings.add(cb.dataset.key); else selectedFindings.delete(cb.dataset.key);
    updateChecklistCount();
    if (lastResultFromHistory && currentHistoryId) { try { await History.updateSelection(currentHistoryId, [...selectedFindings]); } catch (e) { const st = $("results-status"); if (st) st.textContent = "Could not persist selection: " + e.message; } }
  }));
  document.querySelectorAll(".filter-btn").forEach((b) => b.addEventListener("click", () => { checklistFilter = b.dataset.filter; applyChecklistFilter(); }));
  document.querySelectorAll("[data-seat-link]").forEach((b) => b.addEventListener("click", () => { selectedSeat = b.dataset.seatLink; location.hash = "#fuse"; setTimeout(() => { renderFuse(); try { $("fuse-verdict").scrollIntoView({ block: "start", behavior: "instant" }); } catch { /* ignore */ } }, 120); }));
  applyChecklistFilter(); updateChecklistCount();
}

function renderResults(result, opts = {}) {
  const section = $("results-section"); if (!section) return;
  lastReport = result;
  lastResultFull = opts.fromHistory ? null : result;
  lastResultFromHistory = !!opts.fromHistory;
  currentHistoryId = opts.fromHistory ? result.id : null;
  section.hidden = false;
  $("results-body").innerHTML = buildReportHtml(result, !!opts.fromHistory);
  paintInventoryBar(result);
  selectedFindings = new Set(Array.isArray(result.selected) ? result.selected : []);
  foldedVersions = new Set(Array.isArray(result.uiPrefs?.foldedVersions) ? result.uiPrefs.foldedVersions : []);
  checklistFilter = "all";
  wireChecklistEvents();
  const hasPatches = !opts.fromHistory && (result.candidates || []).length > 0;
  $("download-patches").disabled = !hasPatches;
  $("download-report").disabled = false;
  $("save-history").disabled = !!opts.fromHistory;
  $("save-history").textContent = opts.fromHistory ? "Saved in History" : "Save to History";
  $("results-status").textContent = opts.fromHistory
    ? "Opened from local History (sanitized summary)."
    : result.state === "PARTIAL" ? "Analysis completed with warnings (partial)." : "Analysis completed.";
  $("publish-note").textContent = "Public evidence publishing is not available yet. Your report is ready to download and export locally.";
  $("publish-badge").textContent = "UNAVAILABLE"; $("publish-evidence").disabled = true; $("export-oep").disabled = true;
  renderFuse(); renderFusePreview();
  if (opts.scroll) section.scrollIntoView({ block: "start", behavior: "instant" });
}

// ============================================================
// Exports
// ============================================================
function downloadReport() {
  if (!lastReport) return;
  const payload = { format: "3lowball-arena-report/2", generator: "3lowball Arena — Drill Bit (browser local static pre-screen)", disclaimer: "Static analysis only. Not OEP evidence; no competitive Lowball Score; no confirmed performance gains. Runtime validation pending Fuse.", report: lastReport };
  download("3lowball-analysis-report.json", JSON.stringify(payload, null, 2));
}
function downloadPatches() {
  if (!lastResultFull || lastResultFromHistory) return;
  const patches = lastResultFull.candidates || [];
  if (!patches.length) return;
  let out = "# 3lowball candidate patch suggestions — STATIC ONLY\n# NOT applied automatically; require Core dynamic validation; no performance gain is established.\n\n";
  const byFile = new Map();
  for (const c of patches) { if (!byFile.has(c.path)) byFile.set(c.path, []); byFile.get(c.path).push(c); }
  for (const [path, list] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out += `--- a/${path}\n+++ b/${path}\n`;
    for (const c of list) out += `@@ line ${c.line} (${c.rule}) @@\n- ${String(c.before).replace(/\n+$/, "")}\n+ ${String(c.after).replace(/\n+$/, "")}\n`;
    out += "\n";
  }
  download("3lowball-candidate-patches.patch", out, "text/plain");
}
function downloadPlan() {
  if (!lastReport) return;
  const findings = (lastReport.findings || []).filter((f) => selectedFindings.has(f.key));
  if (!findings.length) return;
  const lines = [];
  lines.push(`# 3lowball modernization plan — ${lastReport.alias || "Project"}`);
  lines.push("");
  lines.push(`Generated: ${nowIso()} · Analysis id: ${lastReport.id} · Registry: ${lastReport.provenance?.registry_version || REGISTRY_VERSION}`);
  lines.push(`Selected items: ${findings.length} of ${(lastReport.findings || []).length}`);
  lines.push("");
  lines.push("> Static modernization plan. Candidate suggestions require review and Core dynamic validation with the full Fuse. No confirmed performance gains are claimed. The original files were not modified.");
  lines.push("");
  for (const g of GROUP_ORDER) {
    const items = findings.filter((f) => (f.group || "maintainability") === g);
    if (!items.length) continue;
    lines.push(`## ${GROUP_LABELS[g]}`);
    for (const f of items) {
      lines.push(`### ${f.id} — ${f.title}`);
      lines.push(`- Location: ${f.path || "?"}:${f.line ?? "?"}`);
      if (f.symbol) lines.push(`- Symbol: ${f.symbol}`);
      lines.push(`- Specification: ${f.spec || ""} ${f.spec_url || ""}`);
      lines.push(`- Risk: ${f.risk} · Impact area: ${f.impact_area || ""} (potential impact; confirmed gain pending Fuse validation)`);
      if (f.suggested) lines.push(`- Suggested alternative: ${f.suggested}`);
      if (f.detail) lines.push(`- Notes: ${f.detail}`);
      lines.push(`- Validation required: ${(f.validation || []).join(", ")}`);
      if (f.min_required_python) lines.push(`- Minimum required Python: ${f.min_required_python}`);
      if (f.lazy_options) for (const o of f.lazy_options) lines.push(`  - Option: ${o.title}${o.min_python ? ` (Python ${o.min_python}+)` : ""} — ${o.note || ""}`);
      if (f.change_before !== undefined && f.has_candidate_diff !== false) { lines.push("- Candidate diff (not applied):"); lines.push("```diff"); lines.push(`- ${String(f.change_before).replace(/\n+$/, "")}`); lines.push(`+ ${String(f.change_after).replace(/\n+$/, "")}`); lines.push("```"); }
      lines.push(`- Limitations: ${f.limitations || ""}`);
      lines.push("");
    }
  }
  download("3lowball-modernization-plan.md", lines.join("\n"), "text/markdown");
}

// ============================================================
// Fuse Arena + Preview (separate module page #fuse)
// ============================================================
const SEAT_STYLE = { "3.11": "#269E65", "3.12": "#347FE0", "3.13": "#E34F59", "3.14": "#D1D5DB", "3.15": "#FFD343", "3.16": "#7A869A" };
function pixelOpponent(color) {
  return `<svg viewBox="0 0 18 16" width="72" height="64" aria-hidden="true" shape-rendering="crispEdges"><rect x="4" y="1" width="10" height="7" fill="${color}"/><rect x="6" y="3" width="2" height="2" fill="#10151E"/><rect x="10" y="3" width="2" height="2" fill="#10151E"/><rect x="7" y="6" width="4" height="1" fill="#10151E"/><rect x="5" y="8" width="8" height="5" fill="#19212D" stroke="${color}" stroke-width="0.5"/><rect x="7" y="10" width="1" height="1" fill="${color}"/><rect x="10" y="10" width="1" height="1" fill="${color}"/><rect x="3" y="9" width="2" height="3" fill="#19212D" stroke="${color}" stroke-width="0.5"/><rect x="13" y="9" width="2" height="3" fill="#19212D" stroke="${color}" stroke-width="0.5"/><rect x="5" y="13" width="8" height="1" fill="${color}"/></svg>`;
}
function defaultRow(version, experimental) {
  const lifecycle = experimental ? VERSION_POLICY.experimental[version] : VERSION_POLICY.versions[version];
  const isExp = !!experimental;
  return { version, target: version === VERSION_POLICY.target, experimental: isExp, lifecycle, status: "UNTESTED", action: "UNTESTED", blockers: [], declaredExcluded: [], declaredSatisfied: [], reviewItems: [], opportunities: [], uncertainty: [isExp ? "Experimental interpreter in development — isolated from stable compatibility results; not evaluated by default." : "Run a Drill Bit analysis to evaluate this interpreter."], scope: { filesAnalyzed: 0, filesDiscovered: 0, coverageComplete: false, dispositions: null }, targetFeatures: version === VERSION_POLICY.target ? (VERSION_POLICY.target_features[version] || []) : [], limitations: [isExp ? "Experimental version excluded from the stable matrix; warnings and behaviour may change before release." : "Not evaluated yet — submit a project in the Drill Bit Arena first."], nextSteps: [isExp ? "Not part of the inaugural stable matrix (3.11–3.15); do not treat experimental results as stable compatibility evidence." : "Run Drill Bit analysis in the Arena."], oep: null };
}
function compatInputsFromReport(report) {
  if (!report) return null;
  const files = (report.files || []).filter((f) => f.ok !== false && !f.metadataOnly && f.analyzeKind !== "manifest" && Array.isArray(f.features)).map((f) => ({ path: f.path, features: f.features, findings: f.findings || [] }));
  const manifests = (report.files || []).filter((f) => f.category === "packaging" || f.analyzeKind === "manifest").map((f) => ({ path: f.path, requiresPython: f.requiresPython || null }));
  const dynamicImports = report.lazySummary?.dynamicImports || [];
  const dispositions = report.dispositions ? { ...report.dispositions, limitsHit: !!report.summary?.limitsHit } : { total: files.length, analyzed: files.length, failed: 0, pending: 0, limitsHit: false };
  return { files, manifests, dispositions, dynamicImports };
}
function getFuseRows() {
  const base = lastReport && lastReport.compatibility && lastReport.compatibility.rows ? lastReport.compatibility.rows : null;
  let rows;
  const inputs = lastReport ? compatInputsFromReport(lastReport) : null;
  if (inputs && (inputs.files.length || inputs.manifests.length)) {
    // Re-evaluate live so declared-restriction FOLD and user folds are reflected without reanalysis.
    const re = evaluateCompatibility({ ...inputs, folded: [...foldedVersions], experimental: false });
    rows = re.rows.length ? re.rows : (base || []);
  } else if (base && base.length) {
    rows = base;
  } else {
    rows = VERSION_POLICY.stable_matrix.map((v) => defaultRow(v, false));
  }
  // Experimental versions stay isolated from stable compatibility results: shown as UNTESTED experimental.
  rows = rows.filter((r) => !r.experimental);
  if (includeExperimental) rows.push(defaultRow("3.16", true));
  // User fold override (orange): applies to any non-OUT seat.
  rows = rows.map((r) => foldedVersions.has(r.version) && r.status !== "OUT"
    ? { ...r, status: "FOLD", action: "FOLD", foldReason: r.foldReason ? r.foldReason + " + user fold" : "user fold" }
    : r);
  return rows.map((r) => ({ ...r, oep: oepState && oepState.valid && String(oepState.packet.python_version || "") === r.version ? oepState : null }));
}
function seatActionLabel(row) {
  if (row.oep && row.oep.action && row.oep.action.action === "RAISE") return "RAISE";
  if (row.status === "FOLD" || foldedVersions.has(row.version)) return "FOLD";
  if (allInVersion === row.version) return "ALL IN";
  return SYMBOL[row.action] || row.action;
}
function renderFuse() {
  const table = $("poker-table"); if (!table) return;
  const rows = getFuseRows();
  if (!rows.some((r) => r.version === selectedSeat) || (rows.find((r) => r.version === selectedSeat) || {}).experimental && !includeExperimental) selectedSeat = "3.15";
  table.innerHTML = rows.map((r) => {
    const action = seatActionLabel(r);
    const pressed = selectedSeat === r.version;
    return `<button type="button" class="seat${pressed ? " selected" : ""}${r.status === "OUT" ? " out" : ""}${r.experimental ? " experimental" : ""}" data-seat="${esc(r.version)}" aria-pressed="${pressed}">
      ${pixelOpponent(SEAT_STYLE[r.version] || "#D1D5DB")}
      <span class="seat-name">${esc(r.version)}</span>
      <span class="seat-sub">${r.target ? "TARGET" : r.experimental ? "EXPERIMENTAL" : esc(r.lifecycle.status_label || "")}</span>
      <span class="badge action-badge action-${ACTION_CLASS[action] || "untested"}" data-seat-action="${esc(r.version)}">${esc(action)}</span>
      ${r.oep && r.oep.action && r.oep.action.action !== "RAISE" ? `<span class="badge oep-badge">OEP: ${esc(r.oep.action.action)}</span>` : ""}
    </button>`;
  }).join("");
  table.querySelectorAll(".seat").forEach((btn) => btn.addEventListener("click", () => { selectedSeat = btn.dataset.seat; renderFuse(); }));
  renderSeatDetail(rows.find((r) => r.version === selectedSeat) || rows[rows.length - 1]);
  if ($("fuse-source-note")) $("fuse-source-note").textContent = lastReport ? `Source: Drill Bit analysis of ${lastReport.alias || "project"} (${lastReport.state || ""}) · ${lastReport.timestamp || ""}` : "Run a Drill Bit analysis to populate the Fuse Preview from your project.";
  if ($("experimental-wrap")) $("experimental-wrap").hidden = false;
}
function renderSeatDetail(row) {
  const panel = $("fuse-verdict"); if (!panel || !row) return;
  const action = seatActionLabel(row);
  const oepTxt = row.oep ? `<p class="small"><strong>OEP evidence:</strong> action <b>${esc(row.oep.action.action)}</b> · ${esc(row.oep.action.note || "")} · Lowball Score ${row.oep.score && row.oep.score.score != null ? esc(row.oep.score.score) + "/100" : esc(row.oep.score ? row.oep.score.status : "UNSCORED")} · integrity ${esc(row.oep.crypto ? row.oep.crypto.computedClass : "-")} (integrity is not independent reproduction).</p>` : "";
  panel.innerHTML = `<p class="eyebrow eyebrow-tight">Python ${esc(row.version)} ${row.target ? "· TARGET" : ""} ${row.experimental ? "· EXPERIMENTAL (isolated from stable matrix)" : ""}</p>
    <div class="fuse-detail-head"><p class="verdict-action" data-action="${esc(action)}">${esc(action)}</p><span class="badge">${esc(row.lifecycle.status_label || row.lifecycle.status)}</span></div>
    <p class="small"><strong>Lifecycle:</strong> ${esc(row.lifecycle.status_label || row.lifecycle.status)} · first release ${esc(row.lifecycle.first_release || "?")} · end of life ${esc(row.lifecycle.eol || "?")} · ${esc(row.lifecycle.pep || "")}. ${esc(row.lifecycle.note || "")}</p>
    <p class="small"><strong>Compatibility verdict:</strong> <b>${esc(row.status)}</b> · runtime validation: UNTESTED in browser (requires full Fuse)</p>
    ${row.foldReason ? `<p class="small v-orange"><strong>Fold reason:</strong> ${esc(row.foldReason)}.</p>` : ""}
    <p class="small"><strong>Analyzed scope:</strong> ${esc(row.scope?.filesAnalyzed ?? 0)} Python-like file(s) analyzed · ${esc(row.scope?.filesDiscovered ?? 0)} file(s) discovered · coverage ${row.scope?.coverageComplete ? "complete within analyzed scope" : "incomplete / not analyzed"}</p>
    <p class="small"><strong>Detected blockers (${row.blockers.length}):</strong></p>
    ${row.blockers.length ? `<ul class="result-list">${row.blockers.slice(0, 12).map((b) => `<li><code>${esc(b.file || "")}:${esc(b.line ?? "?")}</code> · <b>${esc(b.rule)}</b> — ${esc(b.message)} <span class="muted">(${esc(b.method || "")})</span></li>`).join("")}</ul>` : `<p class="muted small">None identified within analyzed scope.</p>`}
    <p class="small"><strong>Applicable modernization rules:</strong> ${esc(row.opportunities.length)} candidate(s), ${esc(row.reviewItems.length)} review item(s)${row.reviewItems.length ? ` — e.g. ${esc(row.reviewItems.slice(0, 4).map((x) => x.rule + " @ " + (x.path || "") + ":" + (x.line ?? "?")).join("; "))}` : ""}. <a class="text-link" href="#arena">Open the Drill Bit checklist →</a></p>
    ${row.declaredSatisfied && row.declaredSatisfied.length ? `<p class="small"><strong>Declared dependency restriction satisfied:</strong> ${row.declaredSatisfied.map((d) => `<code>${esc(d.spec)}</code> (${esc(d.path)})`).join(" · ")}</p>` : ""}
    ${row.declaredExcluded && row.declaredExcluded.length ? `<p class="small"><strong>Declared restriction excludes this interpreter:</strong> ${row.declaredExcluded.map((d) => `<code>${esc(d.spec)}</code> (${esc(d.path)})`).join(" · ")}</p>` : ""}
    ${row.targetFeatures && row.targetFeatures.length ? `<p class="small"><strong>Target-specific features available:</strong></p><ul class="result-list">${row.targetFeatures.map((t) => `<li>${esc(t.label)} ${t.spec_url ? `<a class="text-link" href="${esc(t.spec_url)}" target="_blank" rel="noopener noreferrer">spec</a>` : ""}</li>`).join("")}</ul>` : ""}
    <p class="small"><strong>Recommended next steps:</strong></p><ul class="result-list">${(row.nextSteps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
    ${row.uncertainty && row.uncertainty.length ? `<p class="small"><strong>Uncertainty:</strong> ${esc(row.uncertainty.join("; "))}</p>` : ""}
    ${oepTxt}
    <p class="small"><strong>Evidence limitations:</strong> ${esc((row.limitations || []).join(" "))}</p>
    <p class="small">
      <button type="button" class="btn ghost" id="fold-btn" data-fold="${esc(row.version)}">${foldedVersions.has(row.version) ? "Unfold " + esc(row.version) + " (return to evaluation)" : "Fold " + esc(row.version) + " from consideration (orange)"}</button>
      ${foldedVersions.has(row.version) ? "" : `<button type="button" class="btn ghost" id="allin-btn" data-allin="${esc(row.version)}">${allInVersion === row.version ? "ALL IN strategy selected for " + esc(row.version) + " — click to clear" : "Choose ALL IN deep-migration strategy for " + esc(row.version)}</button>`}
    </p>
    <p class="muted small">FOLD (orange) removes this interpreter from the active evaluation — automatically when only a declared dependency restriction (requires-python) excludes it, or manually by user choice; it is not a code-level incompatibility claim (that is OUT, red). ALL IN is a user-selected deep migration strategy (selects the modernization checklist for a migration plan) — it is not an automatic compatibility claim.</p>`;
  const foldBtn = $("fold-btn");
  if (foldBtn) foldBtn.addEventListener("click", () => {
    if (foldedVersions.has(row.version)) foldedVersions.delete(row.version); else { foldedVersions.add(row.version); if (allInVersion === row.version) allInVersion = null; }
    renderFuse();
  });
  const btn = $("allin-btn");
  if (btn) btn.addEventListener("click", () => {
    if (allInVersion === row.version) allInVersion = null;
    else {
      allInVersion = row.version;
      if (lastReport && Array.isArray(lastReport.findings)) { selectedFindings = new Set(lastReport.findings.map((f) => f.key)); updateChecklistCount(); }
    }
    renderFuse();
  });
}

function renderFusePreview() {
  const body = $("fuse-preview-body"); if (!body) return;
  if (!lastReport || !lastReport.compatibility) {
    body.innerHTML = `<p class="muted">No Drill Bit analysis yet. Submit a project in the <a class="text-link" href="#arena">Arena</a> to build the Fuse Preview (static compatibility matrix, dependency DSM and experimental plan).</p><p class="muted small">You can still import a locally generated OEP evidence packet below.</p>`;
    return;
  }
  const preview = buildFusePreview(lastReport);
  const rows = preview.compatibilityMatrix;
  const dg = preview.dependencyGraph;
  const adjRows = Object.entries(dg.adjacency).sort(([a], [b]) => a.localeCompare(b)).map(([mod, imps]) => `<tr><td><code>${esc(mod)}</code></td><td>${imps.length ? imps.map((i) => `<code>${esc(i)}</code>`).join(", ") : '<span class="muted">—</span>'}</td></tr>`).join("");
  const conflicts = preview.transformationApplicability.conflicts || [];
  body.innerHTML = `
    <p class="note-box">${esc(preview.label)}. Nothing is executed. Structural relationships are observed imports; transitive reachability is inferred. ${esc(preview.performanceModel.statement)}</p>
    <div class="result-section"><h3>Static compatibility matrix</h3>
      <div class="table-scroll"><table class="result-table"><thead><tr><th>Interpreter</th><th>Lifecycle</th><th>Verdict</th><th>Blockers</th><th>Opportunities</th><th>Review</th><th>Declared</th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(r.version)}</b>${r.target ? " · TARGET" : ""}</td><td>${esc(r.lifecycle)}</td><td><span class="badge action-${ACTION_CLASS[r.action] || "untested"}">${esc(r.action)}</span></td><td>${esc(r.blockers)}</td><td>${esc(r.opportunities)}</td><td>${esc(r.reviewItems)}</td><td>${esc(r.declared)}</td></tr>`).join("")}</tbody></table></div></div>
    <div class="result-section"><h3>Sparse module dependency graph &amp; DSM</h3>
      <p class="small muted">${esc(dg.kind)} · ${esc(dg.nodes.length)} module(s) · ${esc(dg.edgeCount)} observed edge(s) · structural density ${esc(dg.density)} (edges / (n × (n−1)); structural only) · cycles: ${dg.cycles.length ? `<code>${esc(dg.cycles.join(", "))}</code>` : "none"} · inferred reachable pairs: ${esc(dg.inferredReachabilityPairs)}. ${esc(dg.inferred_note)}</p>
      <div class="table-scroll"><table class="result-table"><thead><tr><th>Module</th><th>Observed imports (static)</th></tr></thead><tbody>${adjRows || `<tr><td colspan="2" class="muted">No module import relationships among selected files (single-file or flat modules).</td></tr>`}</tbody></table></div></div>
    <div class="result-section"><h3>Transformation applicability &amp; potential conflicts</h3>
      ${preview.transformationApplicability.items.length ? `<div class="table-scroll"><table class="result-table"><thead><tr><th>Rule</th><th>File:line</th><th>Min Python</th><th>Applicable versions</th><th>Candidate diff</th><th>Review</th></tr></thead><tbody>${preview.transformationApplicability.items.slice(0, 60).map((i) => `<tr><td><code>${esc(i.rule)}</code> — ${esc(i.title)}</td><td><code>${esc(i.file)}:${esc(i.line ?? "?")}</code></td><td>${esc(i.min_required_python || "3.11+")}</td><td>${esc(i.applicable_versions.join(", "))}</td><td>${i.transform_candidate ? "yes" : "no"}</td><td>${i.requires_review ? "required" : "safe candidate"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted small">No transform candidates applicable to a matrix version.</p>`}
      ${conflicts.length ? `<p class="small"><strong>Potential conflicts (${conflicts.length}):</strong></p><ul class="result-list">${conflicts.map((c) => `<li><code>${esc(c.file || "")}</code> — ${esc(c.description || c.findingIds?.join(" / ") || "")}</li>`).join("")}</ul>` : `<p class="muted small">No conflicting candidate edits detected.</p>`}</div>
    <div class="result-section"><h3>Experiment requirements (plan)</h3>
      <p class="small"><strong>Required Python environments:</strong> ${preview.experimentRequirements.environments.map((e) => `Python ${esc(e.version)} (${esc(e.lifecycle)}${e.target ? ", target" : ""})`).join(" · ")}</p>
      <p class="small"><strong>Required capabilities:</strong></p><ul class="result-list">${preview.experimentRequirements.capabilities.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      <p class="small"><strong>Suggested validation workloads:</strong></p><ul class="result-list">${preview.experimentRequirements.workloads.length ? preview.experimentRequirements.workloads.map((w) => `<li><b>${esc(w.area)}</b> — ${esc(w.experiment)} Suggested: ${esc(w.suggested.join("; "))}</li>`).join("") : `<li>No runtime experiment areas triggered by static findings; validation is still recommended to confirm static compatibility.</li>`}</ul>
      <p class="small"><strong>Experimental budget plan (planning estimate only):</strong> ${esc(preview.budgetPlan.environments)} environments × ${esc(preview.budgetPlan.validation_areas)} validation area(s) × ${esc(preview.budgetPlan.benchmark_attempts_per_pair)} attempts = ~${esc(preview.budgetPlan.planned_runs)} planned runs. ${esc(preview.budgetPlan.note)}</p></div>
    <div class="result-section"><h3>Performance model</h3><p class="note-box">${esc(preview.performanceModel.statement)} ${esc(preview.performanceModel.note)}</p></div>`;
  const note = $("fuse-source-note"); if (note) note.textContent = `Fuse Preview from Drill Bit analysis of ${lastReport.alias || "project"} (${lastReport.state || ""}) · no runtime execution.`;
  const badge = $("fuse-tier-badge"); if (badge) badge.textContent = "PREVIEW + PROFESSIONAL";
}

// OEP import in Fuse page
function wireOepImport() {
  const inp = $("oep-import"); if (!inp) return;
  inp.addEventListener("change", async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    const status = $("fuse-oep-status");
    try {
      const packet = JSON.parse(await f.text());
      const errors = validatePacket(packet);
      const crypto = await verifyPacketCrypto(packet);
      const score = computeScore(packet);
      const action = actionForPacket(packet, score);
      if (errors.length > 0) {
        oepState = null; status.textContent = `OEP packet rejected: ${errors.slice(0, 2).join("; ")}${errors.length > 2 ? "…" : ""}`; renderFuse(); return;
      }
      oepState = { packet, errors, crypto, score, action, valid: true };
      const pv = String(packet.python_version || "");
      if (VERSION_POLICY.stable_matrix.includes(pv) || (includeExperimental && pv in VERSION_POLICY.experimental)) selectedSeat = pv;
      const scoreTxt = score.score != null ? `${score.score}/100` : `${score.status}`;
      status.textContent = `OEP packet evaluated locally · action ${action.action} · Lowball Score ${scoreTxt} · integrity ${crypto.computedClass} (${crypto.signatureValid === true ? "Ed25519 valid" : "no valid signature verified"}). ` + (action.action === "RAISE" ? "RAISE requires the packet's SPEC-004 evidence — displayed from OEP only." : action.note + ".");
      renderFuse();
    } catch { oepState = null; status.textContent = "OEP packet rejected: not a valid JSON packet."; renderFuse(); }
  });
}

// ============================================================
// Pipeline
// ============================================================
async function runPipeline() {
  if (run.busy) return;
  if (!selection) {
    const gh = ($("github-url") && $("github-url").value || "").trim();
    if (gh) {
      try { const p = parseGithubUrl(gh); setSelection({ origin: "github", url: gh }, `GitHub repository ${p.owner}/${p.repo}`); }
      catch (e) { run.message = e.message || "Enter a public GitHub repository URL."; renderRun(); return; }
    } else { run.message = "Choose files, a folder, a ZIP archive or a GitHub repository first."; renderRun(); return; }
  }
  run.busy = true; run.abort = new AbortController(); const signal = run.abort.signal;
  run.counters = { discovered: 0, processed: 0, rules: 0, skipped: 0 }; run.totalAnalyze = 0;
  run.startedAt = performance.now(); run.elapsedMs = 0; run.workerFallback = false; workerBroken = false;
  if (worker) { try { worker.terminate(); } catch { /* ignore */ } worker = null; }
  workerPending.clear();
  const resultsSection = $("results-section"); if (resultsSection) resultsSection.hidden = true;
  const summaryEl = $("import-summary"); if (summaryEl) summaryEl.hidden = true;
  resetPrecision(); startTimer(); $("save-history").disabled = true;
  const rp = $("run-panel"); if (rp) rp.scrollIntoView({ block: "nearest" });
  try {
    setState("IMPORTING", selection.origin === "github" ? "Resolving public GitHub repository…" : selection.origin === "zip" ? "Reading archive…" : "Collecting project files…");
    precisionSet("inspecting", true);
    const collected = await collectSelection(signal);
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    setState("PREPARING", "Classifying files and preparing analysis…");
    precisionSet("inspecting", true);
    const workItems = collected.work.map((w) => w); // keep original order for display; sort manifest last? keep order
    renderImportSummary(collected);
    const dispositionsPreview = summarizeDispositions(collected.inventory);
    const fileResults = collected.metadata.map((m) => ({ path: m.path, category: m.descriptor.category, ok: true, metadataOnly: true, status: "metadata", bytes: m.size, lines: null, findings: [], imports: [], features: [], analyzeKind: "compiled", differential: null, lazyAnalysis: null }));
    if (workItems.length === 0) {
      if (dispositionsPreview.total === 0) throw new ImportError("EMPTY_PROJECT", "No project files were found. Choose Python files, a project folder, a ZIP archive or a public GitHub repository.");
      collected.warnings.push("No analyzable Python or packaging files were found — see ignored reasons in the inventory.");
    }
    run.totalAnalyze = workItems.length; run.counters.analyzed = 0; renderRun();
    if (workItems.length > 0) { setState("ANALYZING", `Analyzing 0/${workItems.length}…`); precisionSet("analyzing", true); }
    await new Promise((r) => setTimeout(r, 0));
    const ruleIds = new Set();
    for (let i = 0; i < workItems.length; i++) {
      if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      const item = workItems[i];
      setState("ANALYZING", `Analyzing ${i + 1}/${workItems.length}: ${item.path}`);
      await new Promise((r) => setTimeout(r, 0));
      let res;
      try { res = await analyzeItem(item); }
      catch (e) { res = { ok: false, path: item.path, kind: "python", analyzeKind: "python", failureReason: "analysis_error", error: String(e.message || e), findings: [], imports: [], features: [], parse: { ok: false, errors: [] }, lazyAnalysis: null, differential: null }; }
      if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      const fileResult = {
        path: item.path, category: item.descriptor.category, ok: res.ok !== false, metadataOnly: false, status: res.ok !== false ? "analyzed" : "failed",
        analyzeKind: res.analyzeKind || "python", failureReason: res.failureReason || (res.ok === false ? "analysis_error" : null), error: res.ok === false ? (res.error || "") : undefined,
        bytes: item.size, sourceBytes: res.sourceBytes ?? item.size, lines: res.metrics ? res.metrics.lines : (item.text ? item.text.split(/\r?\n/).length : null),
        metrics: res.metrics || null, findings: res.findings || [], imports: res.imports || [], features: res.features || [],
        parse: res.parse ? { ok: res.parse.ok !== false, errors: (res.parse.errors || []).map((e) => ({ line: e.line, column: e.column })), parser: res.parse.parser || PARSER_INFO } : null,
        lazyAnalysis: res.lazyAnalysis || null, differential: res.differential || null, dependencies: res.dependencies || [], requiresPython: res.requiresPython ?? null, extra: res.extra || {},
      };
      fileResults.push(fileResult);
      if (res.ok !== false) {
        item.inv.disposition = "analyzed";
        run.counters.analyzed++; run.filesAnalyzed++;
        for (const f of fileResult.findings) { ruleIds.add(f.id); f.path = item.path; if (!f.key) f.key = `${item.path}#${f.id}#${f.line}#${f.column}#${ruleIds.size}`; precisionAddFinding(f); if (f.kind === "blocker") run.blockers++; }
        if (fileResult.parse && Array.isArray(fileResult.parse.recovery) && fileResult.parse.recovery.includes("match-case-pattern-recovery")) collected.warnings.push(`${item.path}: parser recovery used for match-case pattern (Lezer 1.1.22 grammar gap) — pattern internals are not analyzed in depth.`);
      } else {
        item.inv.disposition = "failed"; item.inv.failureReason = fileResult.failureReason; item.inv.error = fileResult.error || "";
        collected.warnings.push(`${item.path}: ${fileResult.error || fileResult.failureReason}`);
      }
      run.counters.processed++; run.counters.rules = ruleIds.size; run.counters.skipped = collected.inventory.filter((e) => e.disposition === "ignored").length;
      precisionUpdate(); renderRun();
      await new Promise((r) => setTimeout(r, 0));
    }
    if (collected.work.length !== workItems.length) throw new ImportError("INTERNAL", "Work item count mismatch.");
    if (run.workerFallback) collected.warnings.push("Web Worker unavailable — analysis ran on the main thread instead (static pre-flight only, nothing executed).");
    // COMPARING
    setState("COMPARING", "Building dependency matrix and compatibility classification…");
    precisionSet("comparing", true); await new Promise((r) => setTimeout(r, 0));
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    const elapsedMs = performance.now() - run.startedAt;
    const result = buildResult(collected, fileResults, elapsedMs);
    // GENERATING_REPORT
    setState("GENERATING_REPORT", "Assembling report…"); precisionSet("generating", true);
    await new Promise((r) => setTimeout(r, 0));
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    run.elapsedMs = performance.now() - run.startedAt;
    run.busy = false; stopTimer(); run.abort = null;
    allInVersion = null;
    renderResults(result, { fromHistory: false, scroll: true });
    precisionSet(result.state === "PARTIAL" ? "partial" : "complete", false); precisionUpdate();
    setState(result.state, result.state === "PARTIAL" ? "Analysis completed with warnings (partial)." : "Analysis completed.",
      result.state === "PARTIAL" ? "Analysis completed with warnings. Review ignored reasons, failed files and warnings in the report." : "Analysis completed. Inventory, checklist, differential and exports are ready below.");
    $("run-retry").disabled = false;
  } catch (e) {
    const code = e instanceof ImportError ? e.code : "";
    stopTimer(); run.elapsedMs = performance.now() - run.startedAt; run.busy = false; run.abort = null;
    try { worker?.terminate(); } catch { /* ignore */ } worker = null; workerPending.clear();
    if (code === "CANCELLED" || signal.aborted) { setState("CANCELLED", "Analysis cancelled.", "Cancelled. You can retry or choose another project."); precisionSet("cancelled", false); }
    else {
      const messages = {
        RATE_LIMIT: "Repository import temporarily unavailable (GitHub rate limit or access restriction). Try again later or import a ZIP archive instead.",
        NETWORK: "Repository import temporarily unavailable. Check the URL or import a ZIP archive instead.",
        NOT_FOUND: "Repository not found or not public. Only public repositories are supported.",
        BAD_URL: "Enter a public GitHub repository URL like https://github.com/owner/repo.",
        INVALID_ARCHIVE: "The archive is malformed or corrupt and was rejected.",
        UNSAFE_ARCHIVE_PATH: "The archive contains an unsafe path (e.g. ../ or absolute) and was rejected.",
        ARCHIVE_TOO_LARGE: "The archive exceeds the import size limits and was rejected.",
        EMPTY_PROJECT: "No project files were found. Choose Python files, a project folder, a ZIP archive or a public GitHub repository.",
      };
      const state = ["RATE_LIMIT", "NETWORK"].includes(code) ? "BLOCKED" : "ERROR";
      setState(state, state === "BLOCKED" ? "Repository import temporarily unavailable." : "Analysis stopped.", messages[code] || `Something went wrong: ${e.message}`);
      precisionSet(state === "BLOCKED" ? "blocked" : "error", false);
    }
    renderRun();
  } finally {
    for (const [, p] of workerPending) { try { p.reject(); } catch { /* ignore */ } }
    workerPending.clear();
    if (!run.busy) { try { worker?.terminate(); } catch { /* ignore */ } worker = null; }
    renderRun();
  }
}

// ============================================================
// Selection wiring
// ============================================================
async function collectSelection(signal) {
  if (selection.origin === "zip") return collectFromArchive(selection.archiveFile, signal);
  if (selection.origin === "github") return collectFromGithub(selection.url, signal);
  const label = selection.origin === "folder"
    ? `folder:${(selection.files[0]?.path || "project").split("/")[0]}`
    : selection.files.length === 1 ? selection.files[0].path : `${selection.files.length} files`;
  return collectFromFileEntries(selection.files, signal, label);
}

function wireProduct() {
  const root = $("page-arena"); if (!root) return;
  const clickFile = () => $("input-files").click();
  $("pick-files").addEventListener("click", clickFile);
  $("pick-folder").addEventListener("click", () => $("input-folder").click());
  $("pick-zip").addEventListener("click", () => $("input-zip").click());
  $("input-files").addEventListener("change", (e) => { onFilesPicked(e.target.files); e.target.value = ""; });
  $("input-folder").addEventListener("change", (e) => { onFilesPicked(e.target.files); e.target.value = ""; });
  $("input-zip").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) setSelection({ origin: "zip", archiveFile: f }, `archive ${normalizePath(f.name)} queued`); });
  const dz = $("dropzone");
  dz.addEventListener("click", (e) => { if (!e.target.closest("button") && e.detail > 0) clickFile(); });
  ["dragenter", "dragover"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add("dragover"); }));
  ["dragleave", "drop"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove("dragover"); }));
  dz.addEventListener("drop", async (e) => {
    const dt = e.dataTransfer; if (!dt) return;
    const files = [...(dt.files || [])];
    if (!files.length && dt.items) {
      const out = [];
      const readEntry = async (entry, prefix) => {
        if (entry.isFile) { const f = await new Promise((res, rej) => entry.file(res, rej)); out.push({ path: normalizePath(prefix + entry.name), file: f }); }
        else if (entry.isDirectory) { const reader = entry.createReader(); for (;;) { const batch = await new Promise((res, rej) => reader.readEntries(res, rej)); if (!batch.length) break; for (const c of batch) await readEntry(c, prefix + entry.name + "/"); } }
      };
      for (const it of dt.items) { const entry = it.webkitGetAsEntry && it.webkitGetAsEntry(); if (entry) await readEntry(entry, ""); }
      if (out.length) { setSelection({ origin: "folder", files: out }, `${out.length} file(s) dropped`); return; }
    }
    if (!files.length) return;
    if (files.length === 1 && /\.(zip|tar\.gz|tgz)$/i.test(files[0].name)) { setSelection({ origin: "zip", archiveFile: files[0] }, `archive ${normalizePath(files[0].name)} queued`); return; }
    const nonArchive = files.filter((f) => !/\.(zip|tar\.gz|tgz)$/i.test(f.name));
    if (nonArchive.length !== files.length) run.message = "Archive dropped with other files: import archives one at a time; using the non-archive files.";
    onFilesPicked(nonArchive);
  });
  $("github-import").addEventListener("click", () => {
    try { const url = $("github-url").value.trim(); const p = parseGithubUrl(url); $("github-hint").textContent = `Public repository ${p.owner}/${p.repo} ready — press SUBMIT PROJECT to import and analyze locally.`; setSelection({ origin: "github", url }, `GitHub repository ${p.owner}/${p.repo}`); }
    catch (e) { $("github-hint").textContent = e.message || "Enter a public GitHub repository URL."; }
  });
  $("github-url").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("github-import").click(); } });
  $("submit-form").addEventListener("submit", (e) => { e.preventDefault(); runPipeline(); });
  $("run-cancel").addEventListener("click", () => { if (run.abort) run.abort.abort(); });
  $("run-retry").addEventListener("click", () => { runPipeline(); });
  $("download-report").addEventListener("click", downloadReport);
  $("download-patches").addEventListener("click", downloadPatches);
  $("download-plan").addEventListener("click", downloadPlan);
  $("save-history").addEventListener("click", async () => {
    if (!lastResultFull) return;
    try {
      const toSave = { ...lastResultFull, selected: [...selectedFindings], uiPrefs: { foldedVersions: [...foldedVersions], checklistFilter } };
      await History.saveReport(toSave);
      $("save-history").disabled = true; $("save-history").textContent = "Saved in History";
      $("results-status").textContent = "Saved to local History (sanitized summary — no source code or candidate diff text stored).";
      if (window.__3lowballRefreshHistory) await window.__3lowballRefreshHistory();
    } catch (e) { $("results-status").textContent = "Could not save to History: " + e.message; }
  });
  $("new-analysis").addEventListener("click", () => {
    selection = null; oepState = null; lastReport = null; lastResultFull = null; lastResultFromHistory = false; currentHistoryId = null; selectedFindings = new Set(); allInVersion = null; foldedVersions = new Set();
    const sf = $("submit-form"); if (sf) sf.reset();
    $("github-hint").textContent = "Public repositories only · no GitHub account needed.";
    const rs = $("results-section"); if (rs) rs.hidden = true;
    const isum = $("import-summary"); if (isum) isum.hidden = true;
    run.counters = { discovered: 0, processed: 0, rules: 0, skipped: 0 }; run.totalAnalyze = 0; run.elapsedMs = 0;
    resetPrecision(); renderFuse(); renderFusePreview();
    const st = $("fuse-oep-status"); if (st) st.textContent = "No OEP evidence imported. Scores are recomputed locally; competitive scores are never assigned without required evidence.";
    setState("IDLE", "Ready. Choose files, a folder, a ZIP archive or a GitHub URL, then press SUBMIT PROJECT.", "");
    $("dropzone").focus();
  });
  const exp = $("include-experimental");
  if (exp) exp.addEventListener("change", () => { includeExperimental = exp.checked; renderFuse(); });
  renderRun(); resetPrecision(); renderFuse(); renderFusePreview(); wireOepImport();
}

// ============================================================
// History page wiring
// ============================================================
async function wireHistory() {
  const list = $("history-list"); if (!list) return;
  const status = $("history-status");
  const refresh = async () => {
    try {
      const reports = await History.listReports();
      if (!reports.length) list.innerHTML = `<p class="muted" data-history-empty>No saved analyses yet. Run a Drill Bit analysis and press “Save to History”.</p>`;
      else list.innerHTML = reports.map((r) => `<div class="history-item" data-history-id="${esc(r.id)}"><div><h3>${esc(r.alias || "Project")}</h3><p class="meta">${esc(r.timestamp)} · ${esc(r.state)} · ${esc(r.format === History.RECORD_FORMAT ? "v2 report" : "legacy record")} · ${esc((r.findings || []).length)} finding(s) · selected ${esc((r.selected || []).length)} · registry ${esc(r.registry_version || "-")}${r.revision && r.revision.commit ? ` · commit ${esc(String(r.revision.commit).slice(0, 10))}` : ""}</p></div><div class="h-actions"><button type="button" class="btn ghost" data-history-open="${esc(r.id)}">Open</button><button type="button" class="btn ghost danger" data-history-delete="${esc(r.id)}">Delete</button></div></div>`).join("");
      const est = (navigator.storage && navigator.storage.estimate) ? await navigator.storage.estimate().catch(() => null) : null;
      const sEl = $("history-storage");
      if (sEl) sEl.textContent = `Saved reports: ${reports.length} · browser storage (IndexedDB) is not a permanent backup — export your history${est && est.usage != null ? ` · used ~${Math.round(est.usage / 1024)} KB` : ""}.`;
    } catch (e) { list.innerHTML = `<p class="muted">History storage is unavailable in this browser context (${esc(e.message)}).</p>`; }
  };
  list.addEventListener("click", async (ev) => {
    const openBtn = ev.target.closest("[data-history-open]"); const delBtn = ev.target.closest("[data-history-delete]");
    if (openBtn) {
      const rec = await History.getReport(openBtn.dataset.historyOpen); if (!rec) return;
      location.hash = "#arena";
      setTimeout(() => { renderResults(rec, { fromHistory: true }); try { $("results-section").scrollIntoView({ block: "start", behavior: "instant" }); } catch { /* ignore */ } }, 80);
    } else if (delBtn) { await History.deleteReport(delBtn.dataset.historyDelete); status.textContent = "Report deleted from local history."; refresh(); }
  });
  const exportBtn = $("history-export");
  if (exportBtn) exportBtn.addEventListener("click", async () => { try { download("3lowball-history.json", await History.exportHistory()); status.textContent = "History exported."; } catch (e) { status.textContent = "Export failed: " + e.message; } });
  const restoreInput = $("history-restore");
  if (restoreInput) restoreInput.addEventListener("change", async () => { const f = restoreInput.files && restoreInput.files[0]; if (!f) return; try { const n = await History.restoreHistory(await f.text()); status.textContent = `Restored ${n} report(s) from history file.`; refresh(); } catch (e) { status.textContent = "Restore failed: " + e.message; } restoreInput.value = ""; });
  const clearBtn = $("history-clear");
  if (clearBtn) clearBtn.addEventListener("click", async () => {
    if (!historyArmedClear) { historyArmedClear = true; clearBtn.textContent = "Click again to clear all local data"; setTimeout(() => { historyArmedClear = false; clearBtn.textContent = "Clear all local data"; }, 4000); return; }
    historyArmedClear = false; clearBtn.textContent = "Clear all local data";
    try { await History.clearAll(); status.textContent = "All local history data cleared."; refresh(); } catch (e) { status.textContent = "Clear failed: " + e.message; }
  });
  await refresh();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  window.__3lowballRefreshHistory = refresh;
}

document.addEventListener("DOMContentLoaded", () => { wireProduct(); wireHistory(); });
