// Public integration for the MVP M01-M09 public features (browser-local).
// Wires the #preflight, #reports, #cases and #evidence views into the existing
// Arena router (LEGACY_VIEWS inside #arena). Loads only public assets under
// assets/data/; never touches commercial/ or management/.
import { runPreflight, exportPreflightMarkdown } from "./preflight-adapter.mjs";
import {
  REPORT_PROFILES,
  renderReportMarkdown,
  renderReportHtml,
  exportMarkdown,
} from "./report-renderer.mjs";

export const PUBLIC_VIEWS = ["preflight", "reports", "cases", "evidence-center"];

let filesCache = [];
let lastReport = null;

export function setImportedFiles(files) {
  filesCache = Array.isArray(files) ? files : [];
}

export function getImportedFiles() {
  return filesCache;
}

export function getLastReport() {
  return lastReport;
}

export function renderPreflightView() {
  const container = document.getElementById("preflight-results");
  if (!container) return;
  const result = runPreflight({ files: filesCache, target: "3.15" });
  const badge = container.querySelector(".verdict-badge");
  const reasons = container.querySelector(".preflight-reasons");
  const coverage = container.querySelector(".preflight-coverage");
  const exportBtn = container.querySelector(".preflight-export");
  if (badge) {
    badge.textContent = result.verdict;
    badge.className = "verdict-badge verdict-" + result.verdict.toLowerCase();
  }
  if (reasons) {
    reasons.innerHTML = "";
    for (const r of result.reasons) {
      const li = document.createElement("li");
      li.textContent = r;
      reasons.appendChild(li);
    }
  }
  if (coverage) {
    coverage.innerHTML = "";
    const rows = [
      ["Python files", result.coverage.py_count],
      ["Parseable", result.coverage.parseable_py_count],
      ["Declared targets", result.coverage.target_versions_declared.join(", ") || "none"],
      ["Files total", result.coverage.files_total],
    ];
    for (const [label, value] of rows) {
      const row = document.createElement("div");
      row.className = "stat-row";
      const l = document.createElement("span");
      l.textContent = label;
      const v = document.createElement("strong");
      v.textContent = String(value);
      row.append(l, v);
      coverage.appendChild(row);
    }
  }
  if (exportBtn) {
    exportBtn.onclick = () => {
      const md = exportPreflightMarkdown(result);
      downloadText(`preflight-report.md`, md);
    };
  }
}

export function renderReportsView() {
  const container = document.getElementById("reports-body");
  if (!container) return;
  const files = getImportedFiles();
  const report = getLastReport();
  if (!files.length && !report) {
    container.textContent =
      "Import a project first (Arena) to populate reports, or import an OEP packet in the Evidence Inspector.";
    return;
  }
  const profiles = REPORT_PROFILES;
  container.innerHTML = "";
  const hint = document.createElement("p");
  hint.className = "muted";
  hint.textContent =
    "Four report profiles render locally from the current project and imported evidence. Export Markdown/HTML; PDF via browser print dialog.";
  container.appendChild(hint);
  for (const profile of profiles) {
    const md = renderReportMarkdown(profile, { result: report });
    const html = renderReportHtml(profile, { result: report });
    const card = document.createElement("div");
    card.className = "panel report-card";
    const h = document.createElement("h2");
    h.textContent = profile;
    const pre = document.createElement("pre");
    pre.className = "report-preview";
    pre.textContent = md.slice(0, 600) + (md.length > 600 ? "\n…" : "");
    const btnMd = document.createElement("button");
    btnMd.type = "button";
    btnMd.className = "btn ghost";
    btnMd.textContent = "Export Markdown";
    btnMd.onclick = () => exportMarkdown(`3lowball-${profile}.md`, md);
    const btnHtml = document.createElement("button");
    btnHtml.type = "button";
    btnHtml.className = "btn ghost";
    btnHtml.textContent = "Export HTML";
    btnHtml.onclick = () => exportMarkdown(`3lowball-${profile}.html`, html);
    card.append(h, pre, btnMd, btnHtml);
    container.appendChild(card);
  }
}

export function renderCasesView() {
  // Public case pages are static content under assets/data/public-cases.
  const container = document.getElementById("cases-body");
  if (!container) return;
  container.textContent = "Loading public case studies…";
  void fetchCases().then((cases) => {
    container.innerHTML = "";
    for (const c of cases) {
      const article = document.createElement("article");
      article.className = "case-card";
      const h = document.createElement("h3");
      h.textContent = c.title;
      const p = document.createElement("p");
      p.textContent = c.summary;
      const a = document.createElement("a");
      a.className = "text-link";
      a.textContent = "Read case →";
      a.href = "#evidence"; // placeholder link (full case pages in later phase)
      article.append(h, p, a);
      container.appendChild(article);
    }
  });
}

export function wirePublicViews() {
  const preflightBtn = document.getElementById("preflight-run");
  if (preflightBtn) preflightBtn.onclick = () => renderPreflightView();
  if (location.hash === "#preflight") renderPreflightView();
  if (location.hash === "#reports") renderReportsView();
  if (location.hash === "#cases") renderCasesView();
  if (location.hash === "#inspector") renderInspectorHint();
}

export function bindAnalysisCompleteEvent() {
  window.addEventListener("3lowball:analysis-complete", (e) => {
    const detail = e.detail || {};
    const files = detail.files;
    if (Array.isArray(files)) {
      setImportedFiles(files);
      lastReport = detail.report || null;
      const empty = document.getElementById("preflight-empty");
      if (empty) empty.hidden = true;
      const results = document.getElementById("preflight-results");
      if (results) results.hidden = false;
      renderPreflightView();
    }
  });
}

function renderInspectorHint() {
  // #inspector already verifies OEP packets; nothing extra required.
}

async function fetchCases() {
  try {
    const resp = await fetch("assets/data/public-cases/cases.json");
    if (!resp.ok) return [];
    const data = await resp.json();
    return Array.isArray(data.cases) ? data.cases : [];
  } catch {
    return [];
  }
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
