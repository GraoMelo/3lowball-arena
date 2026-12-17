// H50–H61 product experience: SUBMIT → ANALYZE → VISUALIZE → EXPORT.
// Deterministic submission state machine driven by real engine events; local-first,
// nothing is uploaded, no imported content is ever executed or installed.
import { IMPORT_LIMITS, ImportError, classifyPath, normalizePath, parseManifest, openZip, parseTarGz, importGithub, parseGithubUrl } from "./importer.mjs";
import * as History from "./history.mjs";
import { analyzeSource } from "./static-rules.mjs";
import { buildDSM } from "./dsm.mjs";
import { computeScore } from "./scoring.js";
import { validatePacket, actionForPacket } from "./viewer-core.js";
import { verifyPacketCrypto } from "./oep-verify.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nowIso = () => new Date().toISOString();
const fmtBytes = (n) => n == null ? "-" : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1048576).toFixed(2)} MiB`;
const fmtMs = (ms) => (ms / 1000).toFixed(1) + "s";

// ---------- state ----------
const run = {
  state: "IDLE", op: "", message: "", busy: false, abort: null, timer: null,
  startedAt: 0, elapsedMs: 0, totalAnalyze: 0,
  counters: { discovered: 0, processed: 0, rules: 0, skipped: 0 },
  workerFallback: false,
};
let selection = null;           // {origin, files?/archiveFile?/url?}
let worker = null;
let workerBroken = false;
let lastResult = null;          // full analysis result (not persisted raw)
let lastResultFromHistory = false;
let oepState = null;            // imported OEP evaluation
let historyArmedClear = false;
const workerPending = new Map();
let workerSeq = 0;

// ---------- small DOM helpers ----------
function download(filename, text, mime = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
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
  badge.textContent = run.state;
  badge.dataset.state = run.state;
  $("run-op").textContent = run.op || "Ready.";
  $("run-discovered").textContent = String(run.counters.discovered);
  $("run-processed").textContent = String(run.counters.processed);
  $("run-rules").textContent = String(run.counters.rules);
  $("run-skipped").textContent = String(run.counters.skipped);
  const elapsed = run.busy ? performance.now() - run.startedAt : run.elapsedMs;
  $("run-elapsed").textContent = fmtMs(elapsed);
  const prog = $("run-progress"), fill = $("run-progress-fill");
  if (prog && fill) {
    const active = ["IMPORTING", "PREPARING", "ANALYZING", "COMPARING", "GENERATING_REPORT"].includes(run.state);
    prog.classList.toggle("indeterminate", active && !(run.state === "ANALYZING" && run.totalAnalyze > 0));
    prog.classList.toggle("done", run.state === "COMPLETE");
    prog.classList.toggle("error", ["ERROR", "BLOCKED", "CANCELLED", "PARTIAL"].includes(run.state));
    if (active && run.state === "ANALYZING" && run.totalAnalyze > 0) {
      const pct = Math.min(100, (run.counters.processed / run.totalAnalyze) * 100);
      fill.style.width = pct + "%";
      prog.setAttribute("aria-valuemax", String(run.totalAnalyze));
      prog.setAttribute("aria-valuenow", String(run.counters.processed));
    } else if (run.state === "COMPLETE" || run.state === "PARTIAL") {
      fill.style.width = "100%";
      prog.setAttribute("aria-valuenow", prog.getAttribute("aria-valuemax") || "1");
    } else if (!active) {
      fill.style.width = run.state === "IDLE" || run.state === "SELECTED" ? "0%" : fill.style.width;
    }
  }
  $("run-cancel").disabled = !run.busy;
  $("run-retry").disabled = run.busy || !selection || !["COMPLETE", "PARTIAL", "BLOCKED", "ERROR", "CANCELLED"].includes(run.state);
  const submit = $("submit-project");
  if (submit) submit.disabled = run.busy;
  for (const id of ["pick-files", "pick-folder", "pick-zip", "github-import"]) { const b = $(id); if (b) b.disabled = run.busy; }
  $("run-message").textContent = run.message || "";
}
function startTimer() {
  stopTimer();
  run.timer = setInterval(() => { const el = $("run-elapsed"); if (el) el.textContent = fmtMs(performance.now() - run.startedAt); }, 200);
}
function stopTimer() { if (run.timer) { clearInterval(run.timer); run.timer = null; } }

// ============================================================
// Selection handling
// ============================================================
function setSelection(sel, label) {
  selection = sel;
  oepState = null; // reset OEP evaluation for a new project
  setState("SELECTED", `Ready: ${label}.`, "Ready. Press SUBMIT PROJECT to analyze locally.");
}
function onFilesPicked(fileList) {
  const files = [...fileList].map((f) => ({ path: normalizePath(f.webkitRelativePath || f.name), file: f }));
  if (!files.length) return;
  if (files.length === 1 && /\.(zip|tar\.gz|tgz)$/i.test(files[0].path)) {
    setSelection({ origin: "zip", archiveFile: files[0].file }, `archive ${files[0].path} queued`);
    return;
  }
  setSelection({ origin: files.some((f) => f.path.includes("/")) ? "folder" : "files", files }, `${files.length} file(s) selected`);
}

async function collectFromFileEntries(entries, signal, originLabel) {
  const out = { work: [], metadata: [], skipped: [], excluded: [], warnings: [], partialHit: false, sourceLabel: originLabel };
  let total = 0, supportedCount = 0;
  run.counters.discovered = entries.length;
  renderRun();
  for (const { path, file } of entries) {
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    const d = classifyPath(path);
    if (d.excluded) { out.excluded.push({ path: d.path, reason: d.reason }); continue; }
    if (!d.supported) { out.skipped.push({ path: d.path, reason: d.reason }); continue; }
    if (d.metadataOnly) { out.metadata.push({ path: d.path, descriptor: d, size: file.size }); continue; }
    if (file.size > IMPORT_LIMITS.fileBytes) { out.skipped.push({ path: d.path, reason: `exceeds per-file limit (${fmtBytes(IMPORT_LIMITS.fileBytes)})` }); out.partialHit = true; continue; }
    if (total + file.size > IMPORT_LIMITS.totalBytes) { out.skipped.push({ path: d.path, reason: `exceeds total import limit (${fmtBytes(IMPORT_LIMITS.totalBytes)})` }); out.partialHit = true; continue; }
    if (supportedCount >= IMPORT_LIMITS.files) { out.skipped.push({ path: d.path, reason: `exceeds file count limit (${IMPORT_LIMITS.files})` }); out.partialHit = true; continue; }
    supportedCount++;
    total += file.size;
    let text;
    try { text = await file.text(); } catch { out.skipped.push({ path: d.path, reason: "file could not be read" }); out.partialHit = true; continue; }
    out.work.push({ path: d.path, descriptor: d, text, size: file.size });
  }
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
  const out = { work: [], metadata: [], skipped: [], excluded: [], warnings: [], partialHit: false, sourceLabel: `archive:${name}` };
  let total = 0, supportedCount = 0;
  for (let i = 0; i < entries.length; i++) {
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    const e = entries[i];
    const d = classifyPath(e.path);
    if (d.excluded) { out.excluded.push({ path: d.path, reason: d.reason }); continue; }
    if (!d.supported) { out.skipped.push({ path: d.path, reason: d.reason }); continue; }
    if (d.metadataOnly) { out.metadata.push({ path: d.path, descriptor: d, size: e.size ?? e.uncompSize ?? 0 }); continue; }
    const declared = isTar ? e.size : e.uncompSize;
    if (declared > IMPORT_LIMITS.fileBytes) { out.skipped.push({ path: d.path, reason: `exceeds per-file limit (${fmtBytes(IMPORT_LIMITS.fileBytes)})` }); out.partialHit = true; continue; }
    if (total + declared > IMPORT_LIMITS.totalBytes) { out.skipped.push({ path: d.path, reason: "exceeds total import limit" }); out.partialHit = true; continue; }
    if (supportedCount >= IMPORT_LIMITS.files) { out.skipped.push({ path: d.path, reason: `exceeds file count limit (${IMPORT_LIMITS.files})` }); out.partialHit = true; continue; }
    setState("IMPORTING", `Reading archive entry ${i + 1}/${entries.length}: ${d.path}`);
    let data;
    try { data = await archive.read(e); }
    catch (err) { if (err instanceof ImportError) throw err; throw new ImportError("INVALID_ARCHIVE", `Could not read archive entry: ${d.path}`); }
    if (data.byteLength > IMPORT_LIMITS.fileBytes || total + data.byteLength > IMPORT_LIMITS.totalBytes) {
      out.skipped.push({ path: d.path, reason: "expanded size exceeds import limits" }); out.partialHit = true; continue;
    }
    supportedCount++; total += data.byteLength;
    out.work.push({ path: d.path, descriptor: d, text: new TextDecoder("utf-8").decode(data), size: data.byteLength });
  }
  return out;
}

async function collectFromGithub(url, signal) {
  setState("IMPORTING", "Resolving public GitHub repository…");
  const res = await importGithub(url, {
    signal,
    onEvent: (ev) => {
      if (ev.type === "github") {
        if (ev.phase === "repo") setState("IMPORTING", "Resolving repository…");
        else if (ev.phase === "tree") setState("IMPORTING", "Reading repository tree…");
        else if (ev.phase === "file") { run.counters.discovered = Math.max(run.counters.discovered, 1); setState("IMPORTING", `Downloading ${ev.path}…`); }
      }
    },
  });
  const out = { work: [], metadata: [], skipped: res.skippedList || [], excluded: res.excludedList || [], warnings: [], partialHit: !!res.truncated, sourceLabel: `github:${res.meta.owner}/${res.meta.repo}@${res.meta.commit.slice(0, 10)}` };
  run.counters.discovered = res.files.length + out.skipped.length + out.excluded.length + (res.metadata ? res.metadata.length : 0);
  for (const m of (res.metadata || [])) out.metadata.push({ path: m.path, descriptor: m, size: m.size || 0 });
  for (const f of res.files) out.work.push({ path: f.path, descriptor: f.descriptor, text: f.text, size: new TextEncoder().encode(f.text).byteLength });
  if (res.truncated) out.warnings.push("Repository import was bounded by size/file limits — coverage is partial.");
  if (res.meta && res.meta.treeTruncated) out.warnings.push("GitHub returned a truncated tree (very large repository) — coverage is partial.");
  if (res.excluded && res.excluded > 0) out.warnings.push(`${res.excluded} credential/private/generated file(s) excluded by default and never read.`);
  return out;
}

// ============================================================
// Analysis engine (Web Worker + main-thread fallback)
// ============================================================
function localMetrics(text) {
  const bytes = new TextEncoder().encode(text).byteLength;
  const lines = text ? text.replace(/\r\n?/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") lines.pop();
  let blank = 0, commentLike = 0, leadingTab = 0, maxLineLength = 0;
  for (const l of lines) { const t = l.trim(); if (!t) blank++; else if (t.startsWith("#")) commentLike++; if (/^ *\t/.test(l)) leadingTab++; maxLineLength = Math.max(maxLineLength, l.length); }
  return { bytes, lines: lines.length, blank, commentLike, leadingTab, maxLineLength };
}
function analyzeFallback(kind, text) {
  let source = text, extra = {};
  if (kind === "notebook") {
    let nb; try { nb = JSON.parse(text); } catch { return { ok: false, error: "Invalid notebook JSON" }; }
    const cells = Array.isArray(nb.cells) ? nb.cells : [];
    const code = cells.filter((c) => c && c.cell_type === "code");
    source = code.map((c, i) => `# --- notebook cell ${i + 1} ---\n${Array.isArray(c.source) ? c.source.join("") : String(c.source ?? "")}\n`).join("\n");
    extra = { notebookCells: cells.length, codeCells: code.length, kernel: nb.metadata?.kernelspec?.name || null, language: nb.metadata?.language_info?.name || null };
  }
  try { return { ok: true, metrics: localMetrics(source), analysis: analyzeSource(source), extra }; }
  catch (e) { return { ok: false, error: String(e.message || e) }; }
}
function getWorker() {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./project-worker.mjs", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const p = workerPending.get(data.id);
      if (p) { workerPending.delete(data.id); p.resolve(data); }
    };
    worker.onerror = () => failWorker();
    return worker;
  } catch { failWorker(); return null; }
}
function failWorker() {
  workerBroken = true;
  for (const [, p] of workerPending) p.reject(new Error("worker failed"));
  workerPending.clear();
  try { worker?.terminate(); } catch { /* ignore */ }
  worker = null;
}
function analyzeWithWorker(item, kind) {
  return new Promise((resolve) => {
    const fallback = () => { run.workerFallback = true; resolve(analyzeFallback(kind, item.text)); };
    const w = getWorker();
    if (!w) { fallback(); return; }
    const id = "job" + (++workerSeq);
    const timer = setTimeout(() => { workerPending.delete(id); fallback(); }, 20000);
    workerPending.set(id, {
      resolve: (data) => { clearTimeout(timer); resolve(data); },
      reject: () => { clearTimeout(timer); fallback(); },
    });
    try { w.postMessage({ id, kind, text: item.text }); }
    catch { workerPending.delete(id); clearTimeout(timer); fallback(); }
  });
}

// ============================================================
// Forge (H56)
// ============================================================
const FORGE_STATES = { idle: "Idle", inspecting: "Inspecting", aligning: "Aligning", drilling: "Drilling", heating: "Heating", cooling: "Cooling", jammed: "Jammed", broken: "Broken", "precision-pass": "Precision Pass" };
const forge = { tier: "manual", effort: 0, state: "idle", candidates: 0, blocked: 0, heat: 0 };
function renderForge() {
  const stage = $("forge-stage"); if (!stage) return;
  stage.dataset.state = forge.state; stage.dataset.tool = forge.tier;
  document.querySelectorAll("#forge-section .tool-chip").forEach((c) => c.classList.toggle("active", c.dataset.tool === forge.tier));
  $("forge-state-label").textContent = FORGE_STATES[forge.state] || forge.state;
  $("forge-state-label").dataset.state = forge.state;
  $("forge-heat-fill").style.width = Math.min(100, forge.heat) + "%";
  const shaft = $("forge-shaft-fill");
  if (shaft) {
    const pct = run.totalAnalyze > 0 ? Math.min(1, run.counters.processed / run.totalAnalyze) : (run.state === "COMPLETE" || run.state === "PARTIAL" ? 1 : 0);
    const h = Math.round(46 * pct);
    shaft.setAttribute("y", String(108 - h));
    shaft.setAttribute("height", String(h));
  }
  const note = $("forge-tier-note");
  if (note && forge.effort > 0) note.textContent = `Effort points: ${forge.effort} — tool tier ${forge.tier.charAt(0).toUpperCase() + forge.tier.slice(1)} selected. Manual ≤3 · Portable 4–9 · Industrial 10–20 · Infernal >20.`;
  document.querySelectorAll("#forge-section .tool-chip").forEach((c) => {
    if (c.dataset.tool === forge.tier) c.setAttribute("aria-current", "true"); else c.removeAttribute("aria-current");
  });
}
function setForge(state) { if (forge.state === state) return; forge.state = state; renderForge(); }
function forgeAddFinding(f) {
  if (FORGE_TIP && forgeFindings.length > 24) return;
  const list = $("forge-findings-list"); if (!list) return;
  if (forgeFindings.length === 0) list.innerHTML = "";
  forgeFindings.push(f);
  const li = document.createElement("li");
  li.innerHTML = `<code>${esc(f.rule)}</code> · <span class="risk-pill risk-${f.risk === "HIGH" ? "high" : f.risk === "MEDIUM" ? "med" : "low"}">${esc(f.risk)}</span> ${esc(f.title || "")}${f.line ? ` <span class="muted">(line ${esc(f.line)})</span>` : ""}`;
  list.prepend(li);
  while (list.children.length > 8) list.removeChild(list.lastChild);
}
const FORGE_TIP = true;
const forgeFindings = [];
function resetForge() {
  forgeFindings.length = 0;
  Object.assign(forge, { tier: "manual", effort: 0, state: "idle", candidates: 0, blocked: 0, heat: 0 });
  const list = $("forge-findings-list"); if (list) list.innerHTML = '<li class="muted">Submit a project to start the forge.</li>';
  const note = $("forge-tier-note"); if (note) note.textContent = "Tool tier is chosen automatically from transformation effort: Manual ≤3 · Portable 4–9 · Industrial 10–20 · Infernal >20 effort points.";
  renderForge();
}
function computeForgeTier(findings) {
  const weight = { LOW: 1, MEDIUM: 2, HIGH: 3 };
  const effort = findings.reduce((n, f) => n + (weight[f.risk] || 1), 0);
  const tier = effort <= 3 ? "manual" : effort <= 9 ? "portable" : effort <= 20 ? "industrial" : "infernal";
  return { effort, tier };
}

// ============================================================
// Fuse Arena (H57)
// ============================================================
const OPPONENTS = [
  { id: "3.13", label: "CPython 3.13", color: "#347FE0", sub: "supported · seat", face: "#347FE0" },
  { id: "3.14", label: "CPython 3.14", color: "#E34F59", sub: "supported · seat", face: "#E34F59" },
  { id: "3.15", label: "CPython 3.15", color: "#FFD343", sub: "supported · target", face: "#FFD343" },
  { id: "3.16", label: "CPython 3.16", color: "#D1D5DB", sub: "preview · opt-in", face: "#D1D5DB" },
];
const STREETS = ["clubs", "diamonds", "hearts", "spades"];
let selectedSeat = "3.15", currentStreet = "clubs";
function pixelOpponent(color, label) {
  return `<svg viewBox="0 0 18 16" width="76" height="68" aria-hidden="true" shape-rendering="crispEdges">
    <rect x="4" y="1" width="10" height="7" fill="${color}"/>
    <rect x="6" y="3" width="2" height="2" fill="#10151E"/><rect x="10" y="3" width="2" height="2" fill="#10151E"/>
    <rect x="7" y="6" width="4" height="1" fill="#10151E"/>
    <rect x="5" y="8" width="8" height="5" fill="#19212D" stroke="${color}" stroke-width="0.5"/>
    <rect x="7" y="10" width="1" height="1" fill="${color}"/><rect x="10" y="10" width="1" height="1" fill="${color}"/>
    <rect x="3" y="9" width="2" height="3" fill="#19212D" stroke="${color}" stroke-width="0.5"/>
    <rect x="13" y="9" width="2" height="3" fill="#19212D" stroke="${color}" stroke-width="0.5"/>
    <rect x="5" y="13" width="8" height="1" fill="${color}"/>
  </svg>`;
}
function seatVerdict(version, street) {
  const blockers = lastResult ? (lastResult.blocked || []) : [];
  const hasPy2 = blockers.some((b) => String(b.rule).startsWith("BROWSER-PY2-"));
  const oep = oepState && oepState.valid && String(oepState.packet.python_version || "") === version ? oepState : null;
  if (version === "3.13" || version === "3.14") {
    return { action: "FOLD", classification: "Untested", reason: "Not installed on the release host in documented v0.7.0-rc.1 evidence: UNTESTED/BLOCKED — never relabelled incompatible." };
  }
  if (version === "3.16") {
    return { action: "FOLD", classification: "Untested", reason: "Preview / opt-in interpreter: not qualified and not selected by default." };
  }
  // 3.15
  if (oep && street === "spades") {
    const cls = oep.action.action === "RAISE" ? "Validated compatibility (OEP evidence)"
      : oep.action.action === "OUT" ? "Incompatible"
      : oep.action.action === "CHECK" ? "Static compatibility candidate" : "Evidence evaluated";
    const scoreTxt = oep.score && oep.score.score != null ? `Lowball Score ${oep.score.score}/100` : `Score status ${oep.score ? oep.score.status : "UNSCORED"}`;
    return { action: oep.action.action, classification: cls, reason: `${oep.action.note} · ${scoreTxt} · evidence integrity ${oep.crypto ? oep.crypto.computedClass : "-"} (integrity is not independent reproduction).` };
  }
  if (hasPy2) return { action: "OUT", classification: "Incompatible (static candidate)", reason: "Blocking Python 2-era syntax detected by the static pre-screen — modernize before runtime compatibility; runtime was not executed." };
  if (street === "clubs") return { action: "CHECK", classification: "Static compatibility candidate", reason: "Pre-flop discovery: no blocking static pattern found for CPython 3 targets. Nothing is executed in the browser." };
  if (street === "diamonds") return { action: "CHECK", classification: "Validated compatibility (documented)", reason: "Diamonds baseline: documented v0.7.0-rc.1 release-host runs used CPython 3.15 — not re-run in this browser." };
  if (street === "hearts") return { action: "HEADS UP", classification: "Validated compatibility (documented)", reason: "Hearts: CPython 3.15 is the sole qualified survivor in documented release-host evidence; the browser cannot run experiments." };
  return { action: "CHECK", classification: "Validated compatibility (documented)", reason: "River confirmation needs evidence: import a locally generated OEP packet (below) to evaluate an action and the recomputed score." };
}
function renderFuse() {
  const table = $("poker-table"); if (!table) return;
  table.innerHTML = OPPONENTS.map((o) => {
    const v = seatVerdict(o.id, currentStreet);
    const pressed = selectedSeat === o.id;
    return `<button type="button" class="seat${pressed ? " selected" : ""}${v.action === "OUT" || v.action === "FOLD" ? " out" : ""}" data-seat="${esc(o.id)}" aria-pressed="${pressed}">
      ${pixelOpponent(o.color)}<span class="seat-name">${esc(o.label)}</span><span class="seat-sub">${esc(o.sub)}</span>
      <span class="badge" data-seat-action="${esc(o.id)}">${esc(v.action)}</span></button>`;
  }).join("");
  table.querySelectorAll(".seat").forEach((btn) => btn.addEventListener("click", () => { selectedSeat = btn.dataset.seat; renderFuse(); }));
  document.querySelectorAll(".street-btn").forEach((b) => { const on = b.dataset.street === currentStreet; b.setAttribute("aria-selected", String(on)); b.classList.toggle("active", on); });
  const o = OPPONENTS.find((x) => x.id === selectedSeat) || OPPONENTS[2];
  const v = seatVerdict(o.id, currentStreet);
  const panel = $("fuse-verdict");
  if (panel) {
    panel.innerHTML = `<p class="eyebrow eyebrow-tight">${esc(o.label)} · ${esc(currentStreet)}</p>
      <p class="verdict-action" data-action="${esc(v.action)}">${esc(v.action)}</p>
      <ul class="verdict-actions" aria-label="Action model">${["CHECK", "OUT", "RAISE", "HEADS UP", "FOLD", "DROP IT", "ALL IN"].map((a) => `<li class="${a === v.action ? "current" : ""}">${esc(a)}</li>`).join("")}</ul>
      <p class="small"><strong>Classification:</strong> ${esc(v.classification)}</p>
      <p class="muted small">${esc(v.reason)}</p>`;
  }
}
function wireFuse() {
  document.querySelectorAll(".street-btn").forEach((b) => b.addEventListener("click", () => { currentStreet = b.dataset.street; renderFuse(); }));
  const inp = $("oep-import");
  if (inp) inp.addEventListener("change", async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    const status = $("fuse-oep-status");
    try {
      const text = await f.text();
      const packet = JSON.parse(text);
      const errors = validatePacket(packet);
      const crypto = await verifyPacketCrypto(packet);
      const score = computeScore(packet);
      const action = actionForPacket(packet, score);
      if (errors.length > 0) {
        oepState = null;
        status.textContent = `OEP packet rejected: ${errors.slice(0, 2).join("; ")}${errors.length > 2 ? "…" : ""}`;
        renderFuse();
        return;
      }
      oepState = { packet, errors, crypto, score, action, valid: true };
      if (OPPONENTS.some((o) => o.id === String(packet.python_version || ""))) selectedSeat = String(packet.python_version);
      currentStreet = "spades";
      const scoreTxt = score.score != null ? `${score.score}/100` : `${score.status}`;
      status.textContent = `OEP packet evaluated · action ${action.action} · Lowball Score ${scoreTxt} · integrity ${crypto.computedClass} (${crypto.signatureValid === true ? "Ed25519 valid" : "no valid signature verified"}). ` + (action.action === "RAISE" ? "RAISE is backed by the packet's SPEC-004 evidence." : action.note + ".");
      renderFuse();
    } catch (e) { oepState = null; status.textContent = "OEP packet rejected: not a valid JSON packet."; renderFuse(); }
  });
}

// ============================================================
// Results rendering (H58)
// ============================================================
const RULE_TITLES = {
  "BROWSER-PY2-PRINT": "Python 2 print statement", "BROWSER-PY2-PRINT-REDIRECT": "print >> redirection", "BROWSER-PY2-EXCEPT": "except X, name syntax",
  "BROWSER-PY2-RAISE": "raise X, msg syntax", "BROWSER-PY2-NE": "'<>' operator", "BROWSER-PY2-BACKTICK": "Backtick repr syntax",
  "BROWSER-PY2-HASKEY": "dict.has_key()", "BROWSER-STAR-IMPORT": "Wildcard import", "BROWSER-MUTABLE-DEFAULT": "Mutable default argument",
  "UTF001": "open() without encoding", "BROWSER-COMPAT-XRANGE": "Legacy xrange", "BROWSER-COMPAT-UNICODE": "Legacy unicode()",
  "BROWSER-COMPAT-BASESTRING": "Legacy basestring", "BROWSER-COMPAT-LONG": "Legacy long()", "BROWSER-COMPAT-ITERITEMS": "Legacy .iteritems()",
  "BROWSER-COMPAT-ITERKEYS": "Legacy .iterkeys()", "BROWSER-COMPAT-ITERVALUES": "Legacy .itervalues()",
};
function findingTitle(f) { return f.title || RULE_TITLES[f.rule] || f.rule; }
function rulesTable(rules) {
  if (!rules || !rules.length) return `<p class="muted small">No modernization rules fired.</p>`;
  return `<div class="table-scroll"><table class="result-table"><thead><tr><th>Rule</th><th>Risk</th><th>Type</th><th>Count</th><th>Finding</th></tr></thead><tbody>${rules.map((r) => `<tr><td><code>${esc(r.rule)}</code></td><td><span class="risk-pill risk-${r.risk === "HIGH" ? "high" : r.risk === "MEDIUM" ? "med" : "low"}">${esc(r.risk)}</span></td><td>${r.kind === "candidate" ? "candidate transform" : "detection only (blocked transform)"}</td><td>${esc(r.count)}</td><td>${esc(findingTitle(r))}</td></tr>`).join("")}</tbody></table></div>`;
}
function buildReportHtml(result, fromHistory) {
  const s = result.summary || {};
  const files = result.files || [];
  const candidates = result.candidates || [];
  const blocked = result.blocked || [];
  const skipped = result.skipped || [];
  const excluded = result.excluded || [];
  const warnings = result.warnings || [];
  const deps = result.dependencies || [];
  const rules = result.rules || [];
  const tree = files.map((f) => `${f.path}  [${f.category}${f.ok === false ? ", error" : ""}${f.status === "metadata" ? ", metadata only" : ""}]`).join("\n") || "(no supported files)";
  const filesRows = files.map((f) => {
    const fnd = f.findings || f.rules || [];
    return `<tr><td><code>${esc(f.path)}</code></td><td>${esc(f.category)}</td><td>${f.ok === false ? "error: " + esc(f.error || "failed") : f.metadataOnly ? "metadata only" : f.findings ? "analyzed" : (f.status || "analyzed")}</td><td>${f.metadataOnly ? "-" : esc(f.lines ?? "-")}</td><td>${esc(fmtBytes(f.bytes))}</td><td>${esc(fnd.length)}</td><td>${f.metadataOnly ? "-" : esc((f.candidateEdits || []).length || (f.candidates || 0))}</td></tr>`;
  }).join("");
  const candHtml = fromHistory
    ? `<p class="muted small">Sanitized history summary: candidate patch text is not stored. Re-run the project to regenerate patch candidates.</p>`
    : (candidates.length ? `<div class="table-scroll"><table class="result-table"><thead><tr><th>File</th><th>Line</th><th>Before</th><th>After (candidate)</th><th>Rule</th></tr></thead><tbody>${candidates.slice(0, 60).map((c) => `<tr><td><code>${esc(c.path)}</code></td><td>${esc(c.line)}</td><td><pre class="code-block patch-preview">${esc(c.before)}</pre></td><td><pre class="code-block patch-preview">${esc(c.after)}</pre></td><td><code>${esc(c.rule)}</code></td></tr>`).join("")}</tbody></table></div>${candidates.length > 60 ? `<p class="muted small">Showing 60 of ${candidates.length} candidate edits — download patch candidates for all.</p>` : ""}` : `<p class="muted small">No textual candidate transformations were generated.</p>`);
  const blockedHtml = blocked.length ? `<ul class="result-list">${blocked.slice(0, 60).map((b) => `<li><code>${esc(b.path)}:${esc(b.line)}</code> · <strong>${esc(b.rule)}</strong> (${esc(b.risk)}) — ${esc(findingTitle(b))}${b.excerpt ? ` · <code>${esc(b.excerpt)}</code>` : ""}</li>`).join("")}</ul>${blocked.length > 60 ? `<p class="muted small">Showing 60 of ${blocked.length}; see the exported report for all.</p>` : ""}` : `<p class="muted small">No blocked transformations detected.</p>`;
  const list = (arr, fmt) => arr.length ? `<ul class="result-list">${arr.map(fmt).join("")}</ul>` : `<p class="muted small">None.</p>`;
  const oppHtml = OPPONENTS.map((o) => { const v = seatVerdict(o.id, "clubs"); const base = o.id === "3.15" ? "validated (documented release evidence)" : o.id === "3.16" ? "untested (preview)" : "untested (release host)"; return `<tr><td>${esc(o.label)}</td><td>${esc(o.id === "3.15" ? (v.classification || base) : base)}</td><td>${esc(o.id === "3.15" ? v.action : "OUT / not seated")}</td></tr>`; }).join("");
  const reqPys = [...new Set(files.filter((f) => f.requiresPython).map((f) => String(f.requiresPython)))];
  const depHtml = (reqPys.length ? `<p class="small"><strong>Declared Python requirement:</strong> ${esc(reqPys.join(" · "))}</p>` : "") + (deps.length ? `<ul class="result-list">${deps.slice(0, 80).map((d) => `<li><code>${esc(d.name)}</code>${d.spec && d.spec !== d.name ? ` · ${esc(d.spec)}` : ""} <span class="muted">— ${esc(d.source)}${d.path ? ` (${esc(d.path)})` : ""}</span></li>`).join("")}</ul>${deps.length > 80 ? `<p class="muted small">Showing 80 of ${deps.length} declarations.</p>` : ""}` : `<p class="muted small">No dependency declarations detected in imported manifests.</p>`);
  const imports = result.importsSummary || [];
  const caps = [];
  const ruleSet = new Set(rules.map((r) => r.rule));
  if ([...ruleSet].some((r) => r.startsWith("BROWSER-PY2-"))) caps.push("Python 2-era syntax present");
  if (ruleSet.has("BROWSER-COMPAT-XRANGE") || ruleSet.has("BROWSER-COMPAT-UNICODE") || ruleSet.has("BROWSER-COMPAT-BASESTRING") || ruleSet.has("BROWSER-COMPAT-LONG") || ruleSet.has("BROWSER-COMPAT-ITERITEMS") || ruleSet.has("BROWSER-COMPAT-ITERKEYS") || ruleSet.has("BROWSER-COMPAT-ITERVALUES")) caps.push("Legacy builtins / mapping methods");
  if (ruleSet.has("BROWSER-MUTABLE-DEFAULT")) caps.push("Mutable default arguments");
  if (ruleSet.has("BROWSER-STAR-IMPORT")) caps.push("Wildcard imports");
  if (ruleSet.has("UTF001")) caps.push("Text open() without explicit encoding");
  if (files.some((f) => f.extra && f.extra.codeCells != null)) caps.push("Jupyter notebook code cells");
  if (files.some((f) => f.category === "stub")) caps.push("Type stubs (.pyi)");
  if (files.some((f) => f.category === "cython")) caps.push("Cython sources (approximate lexical pre-screen)");
  if (files.some((f) => f.category === "packaging")) caps.push("Packaging / dependency manifests");
  const opportunities = candidates.length
    ? `<ul class="result-list">${rules.filter((r) => r.kind === "candidate").map((r) => `<li><code>${esc(r.rule)}</code> × ${esc(r.count)} — ${esc(findingTitle(r))} <span class="muted">(estimated opportunity; not a confirmed performance improvement)</span></li>`).join("")}</ul><p class="note-box">Estimated opportunities only. Confirmed improvements require runtime validation in the Core (Fuse) and follow the SPEC-004 evidence rules.</p>`
    : `<p class="muted small">No optimization opportunities were identified by the static pre-screen.</p>`;
  const summaryJson = JSON.stringify({ format: "3lowball-arena-report/1", id: result.id, timestamp: result.timestamp, alias: result.alias, state: result.state, source: result.source, evidence_class: "LOCAL_STATIC_PRE_SCREEN", score: null, summary: s, rules: rules.map((r) => ({ rule: r.rule, count: r.count, risk: r.risk, kind: r.kind })), files: files.map((f) => ({ path: f.path, category: f.category, ok: f.ok, bytes: f.bytes, lines: f.lines })), dsm: result.dsm ? { nodes: result.dsm.nodes, edges: result.dsm.edges } : null }, null, 2);
  return `
    <div class="result-section">
      <div class="result-grid">
        <div class="result-card"><b>${esc(s.discovered ?? files.length)}</b><span>files discovered</span></div>
        <div class="result-card"><b>${esc(s.analyzed ?? 0)}</b><span>files analyzed</span></div>
        <div class="result-card"><b>${esc(s.metadataOnly ?? 0)}</b><span>metadata-only</span></div>
        <div class="result-card"><b>${esc(s.skipped ?? skipped.length)}</b><span>skipped (unsupported/limits)</span></div>
        <div class="result-card"><b>${esc(s.excludedCount ?? excluded.length)}</b><span>excluded by default</span></div>
        <div class="result-card"><b>${esc(s.lines ?? 0)}</b><span>lines scanned</span></div>
        <div class="result-card"><b>${esc(s.rulesTriggered ?? rules.length)}</b><span>rules triggered</span></div>
        <div class="result-card"><b>${esc(s.candidates ?? candidates.length)}</b><span>candidate transforms</span></div>
        <div class="result-card"><b>${esc(s.blocked ?? blocked.length)}</b><span>blocked transforms</span></div>
      </div>
      <p class="small"><strong>Project:</strong> ${esc(result.alias || "Project")} · <strong>State:</strong> ${esc(result.state)} · <strong>Evidence classification:</strong> LOCAL STATIC PRE-SCREEN (browser) — not OEP evidence, no competitive Lowball Score is assigned without required evidence.</p>
      ${fromHistory ? `<p class="note-box">Opening a saved sanitized history summary. Source excerpts and patch candidates are not stored in history.</p>` : ""}
    </div>
    <div class="result-section">
      <h3>Project overview</h3>
      <div class="result-tree">${esc(tree)}</div>
      <h3>Files and modules analyzed</h3>
      ${files.length ? `<div class="table-scroll"><table class="result-table"><thead><tr><th>File</th><th>Category</th><th>Status</th><th>Lines</th><th>Bytes</th><th>Findings</th><th>Candidates</th></tr></thead><tbody>${filesRows}</tbody></table></div>` : `<p class="muted small">No supported files were analyzed.</p>`}
    </div>
    <div class="result-section">
      <h3>Python capabilities &amp; compatibility requirements</h3>
      <p class="small">Detected in static pre-screen:</p>
      ${caps.length ? `<ul class="result-list">${caps.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : `<p class="muted small">No notable compatibility markers detected.</p>`}
      <p class="small">Imports found: ${imports.length ? imports.slice(0, 20).map((i) => `<code>${esc(i.module)}</code>${i.count > 1 ? ` ×${esc(i.count)}` : ""}`).join(", ") : "none detected"}.</p>
      <div class="table-scroll"><table class="result-table"><thead><tr><th>Interpreter</th><th>Compatibility classification</th><th>Fuse action (Clubs)</th></tr></thead><tbody>${oppHtml}</tbody></table></div>
      <p class="muted small">Static compatibility candidate ≠ runtime compatibility ≠ validated compatibility. Runtime was not executed in this browser; UNTESTED interpreters are never relabelled incompatible.</p>
    </div>
    <div class="result-section">
      <h3>Dependency declarations</h3>
      ${depHtml}
    </div>
    <div class="result-section">
      <h3>Applicable modernization rules</h3>
      ${rulesTable(rules)}
    </div>
    <div class="result-section">
      <h3>Transformation candidates</h3>
      ${candHtml}
    </div>
    <div class="result-section">
      <h3>Blocked transformations</h3>
      ${blockedHtml}
    </div>
    <div class="result-section">
      <h3>Skipped files, excluded files and warnings</h3>
      <p class="small"><strong>Skipped (unsupported or limits):</strong></p>
      ${list(skipped, (k) => `<li><code>${esc(k.path)}</code> — ${esc(k.reason)}</li>`)}
      <p class="small"><strong>Excluded by default (credentials/private/venvs/caches — never read):</strong></p>
      ${list(excluded, (k) => `<li><code>${esc(k.path)}</code> — ${esc(k.reason)}</li>`)}
      <p class="small"><strong>Warnings:</strong></p>
      ${list(warnings, (w) => `<li>${esc(w)}</li>`)}
    </div>
    <div class="result-section">
      <h3>Optimization opportunities</h3>
      ${opportunities}
    </div>
    <details class="tech-details"><summary>Technical details (optional)</summary>
      <p class="muted small">Local pre-screen metadata only — no source code or internal logs are shown by default.</p>
      <pre class="code-block">${esc(summaryJson)}</pre>
      ${result.dsm ? `<p class="muted small">DSM: ${esc(result.dsm.nodes.length)} modules · ${esc(result.dsm.edges.length)} edges${result.dsm.cyclicModules.length ? ` · cycles: ${esc(result.dsm.cyclicModules.join(", "))}` : " · acyclic"}.</p>` : ""}
    </details>`;
}

function renderResults(result, opts = {}) {
  const section = $("results-section"); if (!section) return;
  lastResult = opts.fromHistory ? null : result;
  lastResultFromHistory = !!opts.fromHistory;
  section.hidden = false;
  $("results-body").innerHTML = buildReportHtml(result, !!opts.fromHistory);
  if (opts.scroll) section.scrollIntoView({ block: "start", behavior: "instant" });
  const hasPatches = !opts.fromHistory && (result.candidates || []).length > 0;
  $("download-patches").disabled = !hasPatches;
  $("save-history").disabled = !!opts.fromHistory;
  $("save-history").textContent = opts.fromHistory ? "Saved in History" : "Save to History";
  $("results-status").textContent = opts.fromHistory
    ? "Opened from local History (sanitized summary)."
    : result.state === "PARTIAL" ? "Analysis completed with warnings (partial)." : "Analysis completed.";
  $("publish-note").textContent = "Public evidence publishing is not available yet. Your report is ready to download and export locally.";
  $("publish-badge").textContent = "UNAVAILABLE";
  $("publish-evidence").disabled = true;
  $("export-oep").disabled = true;
  renderFuse();
  if (!opts.fromHistory) { forge.tier = result.forge ? result.forge.tier : forge.tier; forge.effort = result.forge ? result.forge.effort : forge.effort; renderForge(); }
}

// ============================================================
// Pipeline
// ============================================================
async function collectSelection(signal) {
  if (selection.origin === "zip") return collectFromArchive(selection.archiveFile, signal);
  if (selection.origin === "github") return collectFromGithub(selection.url, signal);
  return collectFromFileEntries(selection.files, signal, selection.origin === "folder" ? "local folder" : "local files");
}

function renderImportSummary(collected) {
  const el = $("import-summary"); if (!el) return;
  const supported = collected.work.length + collected.metadata.length;
  el.hidden = false;
  el.innerHTML = `<p class="eyebrow eyebrow-tight2">Import summary</p>
    <p class="small mb0"><strong>${esc(collected.sourceLabel)}</strong> — ${esc(collected.work.length)} analyzable · ${esc(collected.metadata.length)} metadata-only · ${esc(collected.skipped.length)} skipped · ${esc(collected.excluded.length)} excluded${collected.partialHit ? " · limits applied (partial)" : ""}</p>
    <div class="import-summary-grid">
      <div class="isum-card"><span class="isum-num">${esc(collected.work.length + collected.metadata.length)}</span><span class="isum-label">supported</span></div>
      <div class="isum-card"><span class="isum-num">${esc(collected.excluded.length)}</span><span class="isum-label">excluded (never read)</span></div>
      <div class="isum-card"><span class="isum-num">${esc(collected.skipped.length)}</span><span class="isum-label">skipped</span></div>
      <div class="isum-card"><span class="isum-num">${esc(supported)}</span><span class="isum-label">in project scope</span></div>
    </div>
    <div class="import-lists">${collected.skipped.length ? `<p><strong>Skipped (not analyzed):</strong></p><ul>${collected.skipped.slice(0, 12).map((s) => `<li><code>${esc(s.path)}</code> — ${esc(s.reason)}</li>`).join("")}${collected.skipped.length > 12 ? `<li>…and ${collected.skipped.length - 12} more</li>` : ""}</ul>` : ""}${collected.excluded.length ? `<p><strong>Excluded by default (never read):</strong> ${collected.excluded.slice(0, 8).map((s) => `<code>${esc(s.path)}</code>`).join(", ")}${collected.excluded.length > 8 ? ` …and ${collected.excluded.length - 8} more` : ""}</p>` : ""}</div>`;
}

function buildResult(collected, fileResults, signal, elapsedMs) {
  const findingsAll = fileResults.flatMap((f) => (f.findings || []).map((x) => ({ ...x, path: f.path })));
  const rulesMap = new Map();
  for (const f of findingsAll) {
    const k = f.rule;
    if (!rulesMap.has(k)) rulesMap.set(k, { rule: k, risk: f.risk, kind: f.kind, title: findingTitle(f), count: 0 });
    rulesMap.get(k).count++;
  }
  const rules = [...rulesMap.values()].sort((a, b) => b.count - a.count || a.rule.localeCompare(b.rule));
  const candidates = [];
  for (const f of fileResults) for (const c of (f.candidateEdits || [])) candidates.push({ path: f.path, line: c.line, before: c.before, after: c.after, rule: c.rule || (f.findings || []).find((x) => x.kind === "candidate")?.rule || "CANDIDATE" });
  const blocked = findingsAll.filter((f) => f.kind !== "candidate").map((f) => ({ path: f.path, line: f.line, rule: f.rule, title: f.title, risk: f.risk, excerpt: f.excerpt || "" }));
  const deps = [];
  for (const f of fileResults) for (const d of (f.dependencies || [])) deps.push({ ...d, path: f.path });
  const importsMap = new Map();
  for (const f of fileResults) for (const i of (f.imports || [])) importsMap.set(i.module, (importsMap.get(i.module) || 0) + 1);
  const importsSummary = [...importsMap.entries()].map(([module, count]) => ({ module, count })).sort((a, b) => b.count - a.count || a.module.localeCompare(b.module));
  const dsmFiles = fileResults.filter((f) => Array.isArray(f.imports) && f.imports.length >= 0 && f.category !== "manifest" && f.category !== "config" && f.category !== "packaging" && f.ok !== false);
  const dsm = dsmFiles.length ? buildDSM(dsmFiles.map((f) => ({ name: f.path, imports: f.imports }))) : null;
  const errors = fileResults.filter((f) => f.ok === false).length;
  const analyzed = fileResults.filter((f) => f.ok !== false && !f.metadataOnly && (f.findings || []).length >= 0).length;
  const partial = collected.partialHit || errors > 0 || (collected.work.length === 0 && (collected.metadata.length + collected.skipped.length + collected.excluded.length) > 0);
  const summary = {
    discovered: run.counters.discovered,
    analyzed, metadataOnly: collected.metadata.length,
    skipped: collected.skipped.length, excludedCount: collected.excluded.length,
    lines: fileResults.reduce((n, f) => n + (f.lines || 0), 0),
    rulesTriggered: rules.length, candidates: candidates.length, blocked: blocked.length, errors,
    limitsHit: !!collected.partialHit, elapsedMs: Math.round(elapsedMs),
  };
  const forgeInfo = computeForgeTier(findingsAll);
  const state = partial ? "PARTIAL" : "COMPLETE";
  return {
    format: "3lowball-arena-report/1",
    id: (crypto && crypto.randomUUID) ? crypto.randomUUID() : "r-" + Date.now() + "-" + Math.random().toString(16).slice(2),
    timestamp: nowIso(),
    alias: collected.sourceLabel,
    source: selection ? selection.origin : "unknown",
    state,
    summary,
    files: fileResults,
    dsm,
    rules,
    candidates,
    blocked,
    skipped: collected.skipped,
    excluded: collected.excluded.slice(0, 200),
    warnings: collected.warnings.slice(),
    dependencies: deps,
    importsSummary,
    forge: { tier: forgeInfo.tier, effort: forgeInfo.effort, finalState: errors > 0 ? "broken" : blocked.length > 0 ? "jammed" : "precision-pass" },
    evidence_class: "LOCAL_STATIC_PRE_SCREEN",
    score: null,
  };
}

async function runPipeline() {
  if (run.busy) return;
  // If a GitHub URL is present and no explicit selection, use it.
  if (!selection) {
    const gh = ($("github-url") && $("github-url").value || "").trim();
    if (gh) {
      try { const p = parseGithubUrl(gh); setSelection({ origin: "github", url: gh }, `GitHub repository ${p.owner}/${p.repo}`); }
      catch (e) { run.message = e.message || "Enter a public GitHub repository URL."; renderRun(); return; }
    } else {
      run.message = "Choose files, a folder, a ZIP archive or a GitHub repository first.";
      renderRun();
      return;
    }
  }
  run.busy = true; run.abort = new AbortController();
  const signal = run.abort.signal;
  run.counters = { discovered: 0, processed: 0, rules: 0, skipped: 0 };
  run.totalAnalyze = 0;
  run.startedAt = performance.now(); run.elapsedMs = 0;
  run.workerFallback = false; workerBroken = false;
  if (worker) { try { worker.terminate(); } catch { /* ignore */ } worker = null; }
  const resultsSection = $("results-section"); if (resultsSection) resultsSection.hidden = true;
  const summaryEl = $("import-summary"); if (summaryEl) summaryEl.hidden = true;
  resetForge(); startTimer();
  $("save-history").disabled = true;
  const rp = $("run-panel"); if (rp) rp.scrollIntoView({ block: "nearest" });
  try {
    // 1) IMPORTING
    setState("IMPORTING", selection.origin === "github" ? "Resolving public GitHub repository…" : selection.origin === "zip" ? "Reading archive…" : "Collecting project files…");
    setForge("inspecting");
    const collected = await collectSelection(signal);
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    // 2) PREPARING
    setState("PREPARING", "Classifying files and preparing analysis…");
    setForge("aligning");
    const workItems = collected.work.slice().sort((a, b) => (a.descriptor.category === "manifest" ? 1 : 0) - (b.descriptor.category === "manifest" ? 1 : 0) || a.path.localeCompare(b.path));
    run.counters.skipped = collected.skipped.length;
    renderImportSummary(collected);
    await new Promise((r) => setTimeout(r, 0));

    const fileResults = [];
    for (const m of collected.metadata) fileResults.push({ path: m.path, category: m.descriptor.category, ok: true, metadataOnly: true, status: "metadata", bytes: m.size, lines: null, findings: [], imports: [], candidateEdits: [], dependencies: [] });

    if (workItems.length === 0) {
      if (collected.skipped.length + collected.excluded.length === 0 && collected.metadata.length === 0) {
        throw new ImportError("EMPTY_PROJECT", "No project files were found. Choose Python files, a project folder, a ZIP archive or a public GitHub repository.");
      }
      collected.warnings.push("No analyzable Python or packaging files were found — see skipped and excluded files.");
    }

    // 3) ANALYZING
    run.totalAnalyze = workItems.length; renderRun();
    if (workItems.length > 0) setState("ANALYZING", `Analyzing 0/${workItems.length}…`);
    for (let i = 0; i < workItems.length; i++) {
      if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      const item = workItems[i];
      const before = run.counters.processed;
      if (i === 0) setForge("aligning"); else setForge(forge.state === "cooling" ? "drilling" : "drilling");
      setState("ANALYZING", `Analyzing ${i + 1}/${workItems.length}: ${item.path}`);
      await new Promise((r) => setTimeout(r, 0));
      let fileResult = { path: item.path, category: item.descriptor.category, ok: true, bytes: item.size, lines: null, findings: [], imports: [], candidateEdits: [], dependencies: [] };
      if (item.descriptor.analyze === "manifest") {
        const manifest = parseManifest(item.descriptor, item.text);
        fileResult.lines = item.text.split(/\r?\n/).length;
        fileResult.dependencies = manifest.dependencies;
        fileResult.requiresPython = manifest.requiresPython;
        fileResult.extra = manifest.metadata;
        fileResult.analyzeKind = "manifest";
        if (item.descriptor.ext === ".json" && /\.json$/i.test(item.path) && item.path.toLowerCase().endsWith("package.json")) {
          // invalid JSON is tolerated as metadata; nothing fatal
        }
      } else {
        const kind = item.descriptor.analyze === "notebook" ? "notebook" : "python";
        let res;
        try { res = await analyzeWithWorker(item, kind); } catch { res = analyzeFallback(kind, item.text); }
        if (!res || res.ok !== true) {
          fileResult.ok = false; fileResult.error = (res && res.error) || "analysis failed";
          fileResult.analyzeKind = kind;
          collected.warnings.push(`${item.path}: ${fileResult.error}`);
          setForge("broken");
        } else {
          fileResult.lines = res.metrics.lines; fileResult.bytes = item.size;
          fileResult.findings = res.analysis.findings || [];
          fileResult.imports = res.analysis.imports || [];
          fileResult.candidateEdits = (res.analysis.candidateEdits || []).map((e) => ({ ...e, path: item.path, rule: (res.analysis.findings.find((f) => f.kind === "candidate" && f.line === e.line) || {}).rule || "CANDIDATE" }));
          fileResult.extra = res.extra || {};
          fileResult.analyzeKind = kind;
          // live forge events
          for (const f of fileResult.findings) {
            forgeAddFinding(f);
            if (f.kind === "candidate") { forge.candidates++; setForge("heating"); }
            else { forge.blocked++; setForge("jammed"); }
          }
        }
      }
      if (fileResult.analyzeKind === "manifest" && fileResult.dependencies) { /* dependency counts don't add rule findings */ }
      fileResults.push(fileResult);
      run.counters.processed++;
      if (run.counters.processed - before === 1) run.counters.rules = new Set(fileResults.flatMap((f) => (f.findings || []).map((x) => x.rule))).size;
      forge.heat = Math.min(100, forge.candidates * 18 + forge.blocked * 10);
      renderRun(); renderForge();
      if (i + 1 < workItems.length) setForge("cooling");
      await new Promise((r) => setTimeout(r, 0));
      if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    }
    if (collected.work.length !== workItems.length) throw new ImportError("INTERNAL", "Work item count mismatch.");
    if (run.workerFallback) collected.warnings.push("Web Worker unavailable — analysis ran on the main thread instead (static pre-screen only, nothing executed).");

    // 4) COMPARING
    setState("COMPARING", "Building dependency matrix and compatibility classification…");
    setForge("cooling");
    renderRun();
    await new Promise((r) => setTimeout(r, 0));
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    const elapsedMs = performance.now() - run.startedAt;
    const result = buildResult(collected, fileResults, signal, elapsedMs);
    forge.tier = result.forge.tier; forge.effort = result.forge.effort;
    // 5) GENERATING_REPORT
    setState("GENERATING_REPORT", "Assembling report…");
    await new Promise((r) => setTimeout(r, 0));
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    renderResults(result, { fromHistory: false, scroll: true });
    forge.state = result.forge.finalState; renderForge();
    run.elapsedMs = performance.now() - run.startedAt;
    run.busy = false; stopTimer(); run.abort = null;
    setState(result.state, result.state === "PARTIAL" ? "Analysis completed with warnings (partial)." : "Analysis completed.",
      result.state === "PARTIAL" ? "Analysis completed with warnings. Review skipped files and warnings in the report." : "Analysis completed. Report, candidates and exports are ready below.");
    $("run-retry").disabled = false;
  } catch (e) {
    const code = e instanceof ImportError ? e.code : "";
    stopTimer(); run.elapsedMs = performance.now() - run.startedAt; run.busy = false; run.abort = null;
    try { worker?.terminate(); } catch { /* ignore */ } worker = null; workerPending.clear();
    if (code === "CANCELLED" || signal.aborted) {
      setState("CANCELLED", "Analysis cancelled.", "Cancelled. You can retry or choose another project.");
      setForge("idle");
    } else {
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
      setForge("broken");
    }
    renderRun();
  } finally {
    for (const [, p] of workerPending) { try { p.reject(); } catch { /* ignore */ } }
    workerPending.clear();
    if (signal.aborted || !run.busy) { try { worker?.terminate(); } catch { /* ignore */ } worker = null; }
    renderRun();
  }
}

// ============================================================
// Exports, history UI, bindings
// ============================================================
function downloadReport() {
  if (!lastResult && !lastResultFromHistory) return;
  const record = lastResult || lastHistoryRecord;
  const payload = { format: "3lowball-arena-report/1", generator: "3lowball Arena (browser local pre-screen)", disclaimer: "Static pre-screen only. Not OEP evidence; no competitive Lowball Score. Nothing here is a confirmed performance improvement.", report: record };
  download("3lowball-analysis-report.json", JSON.stringify(payload, null, 2));
}
let lastHistoryRecord = null;
function downloadPatches() {
  if (!lastResult || lastResultFromHistory) return;
  const patches = lastResult.candidates || [];
  if (!patches.length) return;
  const byFile = new Map();
  for (const c of patches) { if (!byFile.has(c.path)) byFile.set(c.path, []); byFile.get(c.path).push(c); }
  let out = "# 3lowball candidate patch suggestions — STATIC ONLY\n# These textual suggestions are NOT applied automatically and require Core dynamic validation.\n# They do not establish a performance gain.\n\n";
  for (const [path, list] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out += `--- a/${path}\n+++ b/${path}\n`;
    for (const c of list) out += `@@ line ${c.line} @@\n- ${c.before}\n+ ${c.after}\n`;
    out += "\n";
  }
  download("3lowball-candidate-patches.patch", out, "text/plain");
}

async function wireHistory() {
  const list = $("history-list"); if (!list) return;
  const status = $("history-status");
  const refresh = async () => {
    try {
      const reports = await History.listReports();
      if (!reports.length) { list.innerHTML = `<p class="muted" data-history-empty>No saved analyses yet. Run an analysis and press “Save to History”.</p>`; }
      else {
        list.innerHTML = reports.map((r) => `<div class="history-item" data-history-id="${esc(r.id)}">
          <div><h3>${esc(r.alias || "Project")}</h3>
          <p class="meta">${esc(r.timestamp)} · ${esc(r.state)} · ${esc((r.files || []).length)} file(s) · ${esc((r.rules || []).length)} rule(s) · ${esc(r.candidates ? r.candidates.count : 0)} candidate(s) · sanitized summary</p></div>
          <div class="h-actions">
            <button type="button" class="btn ghost" data-history-open="${esc(r.id)}">Open</button>
            <button type="button" class="btn ghost danger" data-history-delete="${esc(r.id)}">Delete</button>
          </div></div>`).join("");
      }
      const est = (navigator.storage && navigator.storage.estimate) ? await navigator.storage.estimate().catch(() => null) : null;
      const storageEl = $("history-storage");
      if (storageEl) storageEl.textContent = `Saved reports: ${reports.length} · browser storage (IndexedDB) is not a permanent backup${est && est.usage != null ? ` · used ~${Math.round(est.usage / 1024)} KB` : ""}.`;
    } catch (e) {
      list.innerHTML = `<p class="muted">History storage is unavailable in this browser context (${esc(e.message)}).</p>`;
    }
  };
  list.addEventListener("click", async (ev) => {
    const openBtn = ev.target.closest("[data-history-open]");
    const delBtn = ev.target.closest("[data-history-delete]");
    if (openBtn) {
      const rec = await History.getReport(openBtn.dataset.historyOpen);
      if (!rec) return;
      lastHistoryRecord = rec;
      location.hash = "#arena";
      setTimeout(() => {
        renderResults(rec, { fromHistory: true });
        $("results-section").scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    } else if (delBtn) {
      await History.deleteReport(delBtn.dataset.historyDelete);
      status.textContent = "Report deleted from local history.";
      refresh();
    }
  });
  const exportBtn = $("history-export");
  if (exportBtn) exportBtn.addEventListener("click", async () => {
    try { const text = await History.exportHistory(); download("3lowball-history.json", text); status.textContent = "History exported."; }
    catch (e) { status.textContent = "Export failed: " + e.message; }
  });
  const restoreInput = $("history-restore");
  if (restoreInput) restoreInput.addEventListener("change", async () => {
    const f = restoreInput.files && restoreInput.files[0]; if (!f) return;
    try { const n = await History.restoreHistory(await f.text()); status.textContent = `Restored ${n} report(s) from history file.`; refresh(); }
    catch (e) { status.textContent = "Restore failed: " + e.message; }
    restoreInput.value = "";
  });
  const clearBtn = $("history-clear");
  if (clearBtn) clearBtn.addEventListener("click", async () => {
    if (!historyArmedClear) {
      historyArmedClear = true; clearBtn.textContent = "Click again to clear all local data";
      setTimeout(() => { historyArmedClear = false; clearBtn.textContent = "Clear all local data"; }, 4000);
      return;
    }
    historyArmedClear = false; clearBtn.textContent = "Clear all local data";
    try { await History.clearAll(); status.textContent = "All local history data cleared."; refresh(); }
    catch (e) { status.textContent = "Clear failed: " + e.message; }
  });
  await refresh();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  window.__3lowballRefreshHistory = refresh;
}

function wireProduct() {
  const root = $("page-arena"); if (!root) return;
  // pickers
  const clickFile = () => $("input-files").click();
  $("pick-files").addEventListener("click", clickFile);
  $("pick-folder").addEventListener("click", () => $("input-folder").click());
  $("pick-zip").addEventListener("click", () => $("input-zip").click());
  $("input-files").addEventListener("change", (e) => { onFilesPicked(e.target.files); e.target.value = ""; });
  $("input-folder").addEventListener("change", (e) => { onFilesPicked(e.target.files); e.target.value = ""; });
  $("input-zip").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = "";
    if (f) setSelection({ origin: "zip", archiveFile: f }, `archive ${normalizePath(f.name)} queued`);
  });
  // dropzone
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
        else if (entry.isDirectory) {
          const reader = entry.createReader();
          for (;;) { const batch = await new Promise((res, rej) => reader.readEntries(res, rej)); if (!batch.length) break; for (const c of batch) await readEntry(c, prefix + entry.name + "/"); }
        }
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
  // GitHub
  $("github-import").addEventListener("click", () => {
    try {
      const url = $("github-url").value.trim();
      const p = parseGithubUrl(url);
      $("github-hint").textContent = `Public repository ${p.owner}/${p.repo} ready — press SUBMIT PROJECT to import and analyze locally.`;
      setSelection({ origin: "github", url }, `GitHub repository ${p.owner}/${p.repo}`);
    } catch (e) { $("github-hint").textContent = e.message || "Enter a public GitHub repository URL."; }
  });
  $("github-url").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("github-import").click(); } });
  // Submit
  $("submit-form").addEventListener("submit", (e) => { e.preventDefault(); runPipeline(); });
  $("run-cancel").addEventListener("click", () => { if (run.abort) run.abort.abort(); });
  $("run-retry").addEventListener("click", () => { runPipeline(); });
  // results actions
  $("download-report").addEventListener("click", downloadReport);
  $("download-patches").addEventListener("click", downloadPatches);
  $("save-history").addEventListener("click", async () => {
    if (!lastResult) return;
    try {
      await History.saveReport(lastResult);
      $("save-history").disabled = true; $("save-history").textContent = "Saved in History";
      $("results-status").textContent = "Saved to local History (sanitized summary — no source code stored).";
      if (window.__3lowballRefreshHistory) await window.__3lowballRefreshHistory();
    } catch (e) { $("results-status").textContent = "Could not save to History: " + e.message; }
  });
  $("new-analysis").addEventListener("click", () => {
    selection = null; oepState = null; lastResult = null; lastHistoryRecord = null;
    const sf = $("submit-form"); if (sf) sf.reset();
    $("github-hint").textContent = "Public repositories only · no GitHub account needed.";
    const resultsSection = $("results-section"); if (resultsSection) resultsSection.hidden = true;
    const summaryEl = $("import-summary"); if (summaryEl) summaryEl.hidden = true;
    run.counters = { discovered: 0, processed: 0, rules: 0, skipped: 0 }; run.totalAnalyze = 0; run.elapsedMs = 0;
    resetForge(); renderFuse();
    $("fuse-oep-status").textContent = "No OEP evidence imported. Scores are recomputed locally; competitive scores are never assigned without required evidence.";
    setState("IDLE", "Ready. Choose files, a folder, a ZIP archive or a GitHub URL, then press SUBMIT PROJECT.", "");
    $("dropzone").focus();
  });
  renderRun(); resetForge(); renderFuse();
}

document.addEventListener("DOMContentLoaded", () => {
  wireProduct();
  wireFuse();
  wireHistory();
});
