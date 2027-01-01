// Public integration for the MVP M01-M09 public features (browser-local).
// Wires the #preflight, #reports, #cases and #evidence views into the existing
// Arena router (LEGACY_VIEWS inside #arena). Loads only public assets under
// assets/data/; never touches commercial/ or management/.
import {
  runPreflight,
  exportPreflightMarkdown,
  classifyDeclaredSupport,
  SUPPORT_ALLOWED,
} from "./preflight-adapter.mjs";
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

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function renderDemo(c) {
  // Static, synthetic-only demos: nothing is uploaded and no visitor code runs.
  const wrap = el("div", null, "case-demo");
  const demo = c.demo || {};
  if (c.service_code === "D03") {
    wrap.appendChild(el("p", "Synthetic demo — declared range vs target 3.15 (metadata only; runtime not tested):", "muted"));
    for (const range of [">=3.11,<3.15", ">=3.11"]) {
      const status = classifyDeclaredSupport(range, "3.15");
      const note =
        status === SUPPORT_ALLOWED
          ? "3.15 allowed by metadata. Installation and runtime remain untested."
          : "3.15 excluded by the declared upper bound. Find why it exists before changing it.";
      wrap.appendChild(el("p", `${range} → ${status}. ${note}`));
    }
    wrap.appendChild(
      el("p", "Both fixtures reach the same eligibility verdict in the adapter (READY_FOR_DRILL_BIT): eligibility for static analysis is not declared support, and declared support is not runtime proof.", "muted small")
    );
  } else if (c.service_code === "D04") {
    wrap.appendChild(el("p", "Synthetic review — fictional diff (not executed):", "muted"));
    for (const [label, code] of [
      ["Original", demo.original],
      ["Proposed", demo.proposed],
      ["Caller contract", demo.caller],
    ]) {
      if (!code) continue;
      wrap.appendChild(el("h4", label));
      wrap.appendChild(el("pre", code, "code-block"));
    }
    wrap.appendChild(el("p", "Proposed regressions: indexing returns the first id; empty input returns an empty result; repeated iteration yields the same ids twice.", "muted small"));
    const btn = el("button", "Download annotated sample (Markdown)", "btn ghost");
    btn.type = "button";
    btn.onclick = () =>
      downloadText(
        "d04-annotated-sample.md",
        [
          "# D04 synthetic sample — annotated review (fictional)",
          "",
          `Decision: ${c.decision}`,
          "",
          `Rationale: ${c.rationale}`,
          "",
          "```python",
          demo.original || "",
          "```",
          "",
          "Proposed (rejected):",
          "",
          "```python",
          demo.proposed || "",
          "```",
          "",
          `Next test: ${c.next_test}`,
          "",
          "_Synthetic demo. No code was executed and no memory saving is claimed._",
          "",
        ].join("\n")
      );
    wrap.appendChild(btn);
  } else if (c.service_code === "D20") {
    wrap.appendChild(el("p", `Status: ${demo.status || "INCONCLUSIVE"} — apparent improvement ${demo.improvement_percent}% vs relative noise ${demo.relative_noise_percent}%.`, "muted"));
    wrap.appendChild(el("p", "Paired plan: same workload and environment, interleaved baseline/candidate runs, and a pre-registered rule that the effect must exceed the measured noise before any improvement is attributed.", "muted small"));
    if (demo.source) wrap.appendChild(el("p", `Source packet: ${demo.source}`, "muted small"));
  }
  return wrap;
}

export function renderCasesView() {
  // Public case pages are static content under assets/data/public-cases.
  // Each case links to its own navigable section (#cases/<slug>); the router
  // in main.js opens this view for those deep links, including on refresh.
  const container = document.getElementById("cases-body");
  if (!container) return;
  container.textContent = "Loading public case studies…";
  void fetchCases().then((cases) => {
    container.innerHTML = "";
    for (const c of cases) {
      const article = el("article", null, "case-card");
      article.id = `case-${c.slug}`;
      const heading = c.service_code ? `${c.service_code} · ${c.title}` : c.title;
      article.append(el("h3", heading), el("p", c.summary));
      const a = el("a", "Read case →", "text-link");
      a.href = `#cases/${c.slug}`;
      article.appendChild(a);
      const detail = el("section", null, "case-detail");
      detail.setAttribute("aria-label", heading);
      for (const [label, value] of [
        ["Entry", c.entry],
        ["Decision", c.decision],
        ["Rationale", c.rationale],
        ["Limits", c.limits],
        ["Next test", c.next_test],
      ]) {
        if (!value) continue;
        const div = el("div");
        div.append(el("h4", label), el("p", value));
        detail.appendChild(div);
      }
      if (c.demo) detail.appendChild(renderDemo(c));
      article.appendChild(detail);
      container.appendChild(article);
    }
    const m = String(location.hash || "").match(/^#cases\/(.+)$/);
    if (m) document.getElementById(`case-${m[1]}`)?.scrollIntoView({ block: "start" });
  });
}

export function wirePublicViews() {
  const preflightBtn = document.getElementById("preflight-run");
  if (preflightBtn) preflightBtn.onclick = () => renderPreflightView();
  if (location.hash === "#preflight") renderPreflightView();
  if (location.hash === "#reports") renderReportsView();
  if (location.hash === "#cases" || String(location.hash).startsWith("#cases/")) renderCasesView();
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
