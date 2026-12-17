// Browser-first diagnostic view (Cloudflare OPENCODE handoff, local mode default).
// Local .py files are analyzed in a Web Worker on-device: never executed, never uploaded.
// Online mode (optional) talks ONLY to an operator-supplied Worker origin after
// /capabilities feature-detection; the browser never calls operator submission endpoints.
import { LIMITS, boundedText, browserBudget, checkTrustedBase, collectRepo, makeApi } from "./diagnostic-engine.mjs";

const $ = (id) => document.getElementById(id);
const budget = browserBudget();
let currentData = null, controller = null;

function analyze(worker, text, signal) {
  return new Promise((resolve, reject) => {
    const clean = () => { signal.removeEventListener("abort", abort); worker.onmessage = null; worker.onerror = null; };
    const abort = () => { clean(); reject(signal.reason); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => { clean(); data.error ? reject(Error(data.error)) : resolve(data.result); };
    worker.onerror = () => { clean(); reject(Error("Analysis worker unavailable")); };
    worker.postMessage(text);
  });
}

async function run(mode) {
  if (controller || !$("diag-files")) return;
  const inputFiles = [...$("diag-files").files], rows = [];
  const cfg = mode === "online"
    ? { owner: $("diag-owner").value.trim(), repo: $("diag-repo").value.trim(), branch: $("diag-branch").value.trim() || undefined }
    : null;
  if (mode === "local" && !inputFiles.length) { $("diag-status").textContent = "Select at least one Python file."; return; }
  if (mode === "online" && !$("diag-base").value.trim()) { $("diag-status").textContent = "Enter the operator Worker origin first — or use local mode (no API needed)."; return; }
  const c = controller = new AbortController(), signal = c.signal, expires = Date.now() + LIMITS.ttlMs;
  const timer = setTimeout(() => c.abort(Error("Queue deadline exceeded.")), LIMITS.ttlMs);
  let worker;
  currentData = null;
  for (const id of ["diag-local", "diag-online", "diag-download"]) $(id).disabled = true;
  $("diag-cancel").disabled = false;
  $("diag-results").textContent = "No results yet.";
  $("diag-status").textContent = "Starting…";
  try {
    worker = new Worker(new URL("./analyzer.mjs", import.meta.url), { type: "module" });
    const add = async (name, text) => {
      rows.push({ name, ...(await analyze(worker, text, signal)) });
      $("diag-status").textContent = `${rows.length} file(s) analyzed.`;
    };
    let provenance;
    if (mode === "local") {
      let skipped = 0, used = 0;
      for (const f of inputFiles) {
        signal.throwIfAborted();
        if (!f.name.endsWith(".py") || rows.length >= LIMITS.files || f.size > LIMITS.fileBytes || used + f.size > LIMITS.totalBytes) { skipped++; continue; }
        try { await add(f.name, await boundedText(f.stream(), LIMITS.fileBytes)); used += f.size; }
        catch (e) { if (signal.aborted) throw e; skipped++; }
      }
      provenance = { partial: skipped > 0, skipped };
    } else {
      const call = makeApi($("diag-base").value.trim(), {
        budget, signal, expires,
        onWait: (ms) => { $("diag-status").textContent = `API paused ${Math.ceil(ms / 1000)}s; you can cancel.`; },
      });
      const caps = await call("/capabilities");
      if (caps.github_public_reads !== true || caps.python_execution !== false) throw Error("API does not offer compatible public reads");
      provenance = await collectRepo({ ...cfg, call, onFile: add, shouldStop: () => signal.aborted });
    }
    signal.throwIfAborted();
    currentData = {
      format: "arena-lite-static-inventory/1", mode, benchmark_verified: false,
      provenance: { ...cfg, ...provenance },
      summary: { files: rows.length, bytes: rows.reduce((n, r) => n + r.bytes, 0), lines: rows.reduce((n, r) => n + r.lines, 0) },
      files: rows,
    };
    $("diag-results").textContent = JSON.stringify(currentData, null, 2); // text only, never HTML
    $("diag-download").disabled = false;
    $("diag-status").textContent = `${provenance.partial ? "Partial analysis: " : "Done: "}${rows.length} file(s). Lexical inventory only — not a benchmark, not a score.`;
  } catch (e) {
    $("diag-status").textContent = signal.aborted
      ? String(signal.reason?.message ?? "Cancelled.")
      : `Run stopped: ${e.message}. Use local mode if the API is unavailable.`;
  } finally {
    clearTimeout(timer); worker?.terminate(); controller = null;
    $("diag-cancel").disabled = true; $("diag-local").disabled = false; $("diag-online").disabled = false;
  }
}

// On-demand API status check: TWO GET requests total (health + capabilities), no polling, no credentials.
async function checkApi() {
  const status = $("diag-api-status");
  if (!status) return;
  let origin;
  try { origin = checkTrustedBase($("diag-base").value.trim()); }
  catch (e) { status.textContent = `Invalid Worker origin: ${e.message}`; return; }
  status.textContent = "Checking API (single request)…";
  try {
    const get = async (path) => {
      const res = await fetch(origin + path, { redirect: "error", credentials: "omit", cache: "no-store", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw Error(`${path} HTTP ${res.status}`);
      return res.json();
    };
    const health = await get("/health");
    const caps = await get("/capabilities");
    status.textContent =
      `API reachable: version ${health.version} · ${health.environment} · budget_status=${caps.budget_status} · ` +
      `github_public_reads=${caps.github_public_reads} · report_validation=${caps.report_validation} · ` +
      `report_submission=${caps.report_submission} · python_execution=${caps.python_execution}. ` +
      `Local mode works without the API.`;
  } catch (e) {
    status.textContent = `API unavailable (${e.message}). Local mode works without it.`;
  }
}

if ($("diag-local")) {
  $("diag-local").addEventListener("click", () => run("local"));
  if ($("diag-check")) $("diag-check").addEventListener("click", checkApi);
  $("diag-online").addEventListener("click", () => run("online"));
  $("diag-cancel").addEventListener("click", () => controller?.abort(Error("Run cancelled.")));
  $("diag-download").addEventListener("click", () => {
    if (!currentData) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(currentData, null, 2) + "\n"], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "arena-lite-metrics.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
}
