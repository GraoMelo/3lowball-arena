// Arena view #analysis: browser static pre-screen (local files, Web Worker, no network).
// Taxonomy: Browser lexical inventory ≠ Core Drill Bit (AST engine) ≠ Fuse experiments
// ≠ OEP validation ≠ confirmed SPEC-004 performance score.
import { LIMITS } from "./diagnostic-engine.mjs";
import { buildDSM } from "./dsm.mjs";
import { WorkerPool } from "./worker-pool.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let active = false;
let abortCtrl = null;
let currentResult = null;

function status(t) { $("analysis-status").textContent = t; }

function htmlFindings(findings) {
  if (!findings.length) return `<p class="muted">No static findings.</p>`;
  const rows = findings.map((f) => {
    const riskClass = f.risk === "HIGH" ? "risk-high" : f.risk === "MEDIUM" ? "risk-med" : "risk-low";
    return `<tr><td>${esc(f.line)}</td><td>${esc(f.rule)}</td><td><span class="badge ${riskClass}">${esc(f.risk)}</span></td><td>${esc(f.title)}</td><td>${esc(f.excerpt)}</td><td>${esc(f.suggestion || "")}</td></tr>`;
  }).join("");
  return `<table><thead><tr><th>Line</th><th>Rule</th><th>Risk</th><th>Finding</th><th>Excerpt</th><th>Suggestion</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function htmlImports(imports) {
  if (!imports.length) return `<p class="muted">No top-level imports detected.</p>`;
  const rows = imports.map((i) => `<tr><td>${esc(i.module)}</td><td>${i.level}</td><td>${esc(i.line)}</td></tr>`).join("");
  return `<table><thead><tr><th>Module</th><th>Relative depth</th><th>Line</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function htmlCandidateEdits(edits) {
  if (!edits.length) return `<p class="muted">No candidate textual transforms.</p>`;
  const rows = edits.map((e) => `<tr><td>${esc(e.line)}</td><td><pre class="code-block candidate-pre">${esc(e.before)}</pre></td><td><pre class="code-block candidate-pre">${esc(e.after)}</pre></td></tr>`).join("");
  return `<table><thead><tr><th>Line</th><th>Before</th><th>After (candidate)</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderFileResult(name, res) {
  const a = res.analysis;
  const out = document.createElement("section");
  out.className = "card";
  out.innerHTML = `
    <h3>${esc(name)}</h3>
    <p class="muted">${res.ok ? "Analyzed." : `Run stopped: ${esc(res.error)}`}</p>
    ${res.ok ? `
      <h4>Static metrics</h4>
      <table><tbody>
        <tr><td>Lines</td><td>${res.metrics.lines}</td></tr>
        <tr><td>Blank lines</td><td>${res.metrics.blank}</td></tr>
        <tr><td>Comment-like lines</td><td>${res.metrics.commentLike}</td></tr>
        <tr><td>Leading-tab lines</td><td>${res.metrics.leadingTab}</td></tr>
        <tr><td>Longest line (chars)</td><td>${res.metrics.maxLineLength}</td></tr>
        <tr><td>UTF-8 bytes</td><td>${res.metrics.bytes}</td></tr>
      </tbody></table>
      <h4>Static findings (pre-screen — not Core verdicts)</h4>
      ${htmlFindings(a.findings)}
      <h4>Imports</h4>${htmlImports(a.imports)}
      <h4>Candidate textual transforms (require Core dynamic validation)</h4>
      ${htmlCandidateEdits(a.candidateEdits)}
    ` : ""}
  `;
  return out;
}

async function run() {
  if (active) return;
  const inputFiles = [...$("analysis-files").files];
  if (!inputFiles.length) { status("Select at least one Python file."); return; }
  if (inputFiles.length > LIMITS.files) { status(`Too many files (max ${LIMITS.files}).`); return; }
  let total = 0;
  for (const f of inputFiles) total += f.size;
  if (total > LIMITS.totalBytes) { status(`Total exceeds ${LIMITS.totalBytes} bytes.`); return; }

  active = true;
  const controller = new AbortController();
  abortCtrl = controller;
  const signal = controller.signal;
  const container = $("analysis-results");
  container.replaceChildren();
  const bar = $("analysis-progress");
  bar.value = 0; bar.max = inputFiles.length;
  $("analysis-download").disabled = true;
  for (const id of ["analysis-run", "analysis-cancel", "analysis-files"]) $(id).disabled = true;
  const pool = new WorkerPool(
    () => new Worker(new URL("./analysis-worker.mjs", import.meta.url), { type: "module" }),
  );
  try {
    const slots = inputFiles.map(() => {
      const slot = document.createElement("div");
      container.appendChild(slot);
      return slot;
    });
    const results = new Array(inputFiles.length);
    let completed = 0;
    const record = (index, res) => {
      results[index] = res;
      completed++;
      slots[index].replaceChildren(renderFileResult(inputFiles[index].name, res));
      status(`${completed} / ${inputFiles.length} file(s) analyzed.`);
      bar.value = completed;
    };
    await Promise.all(inputFiles.map(async (f, index) => {
      if (signal.aborted) throw new Error("Cancelled.");
      let message, transfer = [];
      if (typeof f.arrayBuffer === "function") {
        const buffer = await f.arrayBuffer();
        if (signal.aborted) throw new Error("Cancelled.");
        message = { name: f.name, buffer };
        transfer = [buffer];
      } else {
        message = { name: f.name, text: await f.text() };
      }
      let res;
      try {
        res = await pool.run(message, { transfer, signal });
      } catch {
        if (signal.aborted) throw new Error("Cancelled.");
        res = { name: f.name, ok: false, error: "Worker error" };
      }
      record(index, res);
    }));
    const dsm = buildDSM(results.filter((r) => r.ok).map((r) => ({ name: r.name, imports: r.analysis ? r.analysis.imports : [] })));
    currentResult = {
      format: "arena-lite-static-analysis/1",
      limit_notice: "browser lexical pre-screen; Python not executed; not a score",
      files: results.map((r) => ({ name: r.name, bytes: r.ok ? r.metrics.bytes : 0, ok: r.ok, analysis: r.ok ? r.analysis : null, error: r.error })),
      dsm,
    };
    status(`${inputFiles.length} / ${inputFiles.length} file(s) analyzed. Lexical inventory only — not a score.`);
    $("analysis-download").disabled = false;
  } catch (e) {
    status(signal.aborted ? "Cancelled." : `Run stopped: ${e.message}`);
  } finally {
    pool.close();
    active = false;
    abortCtrl = null;
    $("analysis-cancel").disabled = true; $("analysis-run").disabled = false; $("analysis-files").disabled = false;
  }
}

if ($("analysis-run")) {
  $("analysis-run").addEventListener("click", run);
  $("analysis-cancel").addEventListener("click", () => { if (abortCtrl) abortCtrl.abort(); });
  $("analysis-download").addEventListener("click", () => {
    if (!currentResult) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(currentResult, null, 2) + "\n"], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "arena-lite-analysis.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
}
