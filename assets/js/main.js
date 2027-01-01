// Router + preserved Arena legacy views (leagues, catalog, inspector, calculator, docs).
// Root URL = product homepage (#page-arena). Institutional pages: #about #technology #research #funding.
// Legacy deep links (#dashboard, #cpu-league, #inspector, #calculator, #docs, #analysis, ...) preserved.
import { wirePublicViews, bindAnalysisCompleteEvent } from "./public-integration.mjs";
const LEGACY_VIEWS = ["dashboard", "cpu-league", "gpu-league", "compatibility-league", "catalog", "inspector", "calculator", "methodology", "submission-guide", "docs", "analysis", "issue-exporter", "preflight", "reports", "cases"];
const PAGE_ANCHOR_TO_PAGE = {
  about: "about", home: "about", problem: "about", evidence: "about", faq: "about", "final-cta": "about",
  technology: "technology", compute: "technology", protocol: "technology", "arena-demo": "technology",
  research: "research", applications: "research", sustainability: "research", roadmap: "research",
  funding: "funding",
};
const PAGE_IDS = ["arena", "fuse", "history", "about", "technology", "research", "funding"];
const NAV_MAP = { arena: "arena", fuse: "arena", history: "history", catalog: "catalog", docs: "docs", about: "about", technology: "about", research: "about", funding: "about" };
function setModuleSwitch(page) {
  document.querySelectorAll(".module-switch .module-tab").forEach((a) => {
    const on = (page === "arena" && a.dataset.module === "drillbit") || (page === "fuse" && a.dataset.module === "fuse");
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}

function hideAll() {
  for (const p of PAGE_IDS) { const el = document.getElementById("page-" + p); if (el) el.hidden = true; }
  const arena = document.getElementById("arena"); if (arena) arena.hidden = true;
}
function setActiveNav(key) {
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.remove("active"));
  document.querySelectorAll("nav.main-nav a[data-nav]").forEach((a) => {
    const on = a.dataset.nav === NAV_MAP[key];
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}
function showLegacyView(id) {
  hideAll();
  const arena = document.getElementById("arena"); if (arena) arena.hidden = false;
  for (const v of LEGACY_VIEWS) { const node = document.getElementById(v); if (node) node.hidden = v !== id; }
  const docs = document.getElementById("docs"); if (docs) docs.hidden = id !== "docs";
  setActiveNav(id === "catalog" ? "catalog" : id === "docs" ? "docs" : "arena");
  maybeLoadArenaData();
  wirePublicViews();
}
function showPage(page, anchor) {
  hideAll();
  const el = document.getElementById("page-" + page);
  if (el) el.hidden = false;
  setActiveNav(page);
  if (typeof window.__3lowballOnRoute === "function") window.__3lowballOnRoute(page);
  if (el && anchor && anchor !== page) {
    const target = document.getElementById(anchor);
    if (target) setTimeout(() => target.scrollIntoView({ block: "start" }), 30);
  } else {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}
function route() {
  const raw = decodeURIComponent((location.hash || "").replace(/^#/, "")).trim();
  if (!raw || raw === "arena" || raw === "submit") { showPage("arena"); setModuleSwitch("arena"); return; }
  if (raw === "fuse") { showPage("fuse"); setModuleSwitch("fuse"); return; }
  if (raw === "history") { showPage("history"); return; }
  if (raw === "diagnostic" || raw === "analysis") { showLegacyView("analysis"); return; } // legacy deep link: no infrastructure UI
  if (raw.startsWith("cases/")) { showLegacyView("cases"); return; } // per-case deep links: #cases/<slug> (scroll handled after render)
  if (LEGACY_VIEWS.includes(raw)) { showLegacyView(raw); return; }
  if (PAGE_IDS.includes(raw)) { showPage(raw); return; }
  if (PAGE_ANCHOR_TO_PAGE[raw]) { showPage(PAGE_ANCHOR_TO_PAGE[raw], raw); return; }
  showPage("arena");
}

// ---------- legacy Arena data (lazy, only when Arena legacy views open) ----------
let dataLoaded = false;
function el(tag, text) { const n = document.createElement(tag); if (text != null) n.textContent = String(text); return n; }
function renderLeague(containerId, groups, emptyMessage) {
  const container = document.getElementById(containerId); if (!container) return;
  container.replaceChildren();
  if (!groups || groups.length === 0) { container.appendChild(el("p", emptyMessage)); return; }
  for (const group of groups) {
    container.appendChild(el("h3", `${group.key.workload} — ${group.key.backend} (${group.key.evidence_class})`));
    const table = document.createElement("table");
    const thead = document.createElement("thead"); const headRow = document.createElement("tr");
    for (const label of ["Rank", "Score", "Submission", "Alias", "Improvement %", "Baseline ms", "Candidate ms", "Status"]) headRow.appendChild(el("th", label));
    thead.appendChild(headRow); table.appendChild(thead);
    const tbody = document.createElement("tbody");
    for (const entry of group.entries) {
      const row = document.createElement("tr");
      const cells = [entry.rank == null ? "-" : entry.rank, entry.score == null ? "-" : entry.score, entry.submission_id || "-", entry.participant_alias || "-", entry.improvement_percent == null ? "-" : entry.improvement_percent, entry.baseline_median_ms == null ? "-" : entry.baseline_median_ms, entry.candidate_median_ms == null ? "-" : entry.candidate_median_ms, entry.score_status || "-"];
      for (const cell of cells) row.appendChild(el("td", cell));
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    const wrapper = el("div"); wrapper.className = "table-scroll"; wrapper.appendChild(table); container.appendChild(wrapper);
    if (group.tie_groups && group.tie_groups.length > 0) container.appendChild(el("p", `Ties: ${group.tie_groups.map((t) => `${t.score} (${t.submission_ids.length} entries)`).join("; ")}`));
  }
}
async function loadData() {
  if (dataLoaded) return; dataLoaded = true;
  try {
    const response = await fetch("assets/data/rankings.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`rankings HTTP ${response.status}`);
    const data = await response.json();
    renderLeague("cpu-league-body", data.leagues.cpu, "No CPU league entries yet (sample data ships with the repository).");
    renderLeague("gpu-league-body", data.leagues.gpu, "No GPU league entries: GPU results are BLOCKED unless a real CUDA/accelerator run is published.");
    renderLeague("compatibility-league-body", data.leagues.compatibility, "No compatibility entries yet.");
    const cpuCount = (data.leagues.cpu || []).reduce((n, g) => n + g.entries.length, 0);
    const gpuCount = (data.leagues.gpu || []).reduce((n, g) => n + g.entries.length, 0);
    const setText = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = String(value); };
    setText("stat-cpu-entries", cpuCount); setText("stat-gpu-entries", gpuCount); setText("stat-formula", data.formula_version || "-");
  } catch (err) {
    for (const id of ["cpu-league-body", "gpu-league-body", "compatibility-league-body"]) {
      const node = document.getElementById(id);
      if (node) node.replaceChildren(el("p", `League data unavailable (${err.message}). Rankings are generated by the maintainer pipeline.`));
    }
  }
}
function maybeLoadArenaData() {
  const arena = document.getElementById("arena");
  if (arena && !arena.hidden) loadData();
}
function wireCalculator() {
  const form = document.getElementById("calculator-form");
  const out = document.getElementById("calculator-result");
  if (!form || !out) return;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const num = (key) => { const value = Number(data.get(key)); return Number.isFinite(value) ? value : null; };
    const validated = form.querySelectorAll("input[name=validated]:checked");
    const packet = {
      rule_category: data.get("rule_category") || "op",
      metrics: { baseline_median_ms: num("baseline_ms"), candidate_median_ms: num("candidate_ms"), improvement_percent: num("improvement_percent"), samples: Math.trunc(num("samples") || 0), memory_baseline_bytes: num("memory_baseline_bytes"), memory_candidate_bytes: num("memory_candidate_bytes") },
      uncertainty: { relative_noise_percent: num("noise_percent"), samples: Math.trunc(num("samples") || 0) },
      compatibility: { interpreter: "3.15", technical_status: "TEST_VALIDATED", required_interpreters: ["3.12", "3.13", "3.14", "3.15"], validated_interpreters: [...validated].map((node) => node.value) },
      functional_validation: { status: String(data.get("functional_status") || "passed"), tests_run: true },
      budget: { attempts: Math.trunc(num("attempts") || 0), benchmarks: 5, timeout_seconds: 300 },
      patch_reduction: { original_changed_lines: Math.trunc(num("original_lines") || 0), reduced_changed_lines: Math.trunc(num("reduced_lines") || 0), rules: [] },
      evidence_class: "E1",
    };
    import("./scoring.js").then(({ computeScore }) => {
      const score = computeScore(packet);
      out.replaceChildren(el("h3", `Score status: ${score.status}`));
      out.appendChild(el("p", score.score == null ? "No competitive score (see reasons)." : `Total: ${score.score} / 100`));
      const pre = el("pre", JSON.stringify(score, null, 2)); pre.className = "code-block"; out.appendChild(pre);
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  route();
  window.addEventListener("hashchange", route);
  bindAnalysisCompleteEvent();
  document.addEventListener("keydown", (event) => {
    const raw = (location.hash || "").replace(/^#/, "");
    if (!LEGACY_VIEWS.includes(raw)) return; // digit shortcuts are Arena-legacy context only
    const tag = (event.target && event.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    const digit = Number(event.key);
    if (Number.isInteger(digit) && digit >= 0 && digit <= 9) {
      const target = LEGACY_VIEWS[digit === 0 ? 9 : digit - 1];
      if (target) location.hash = target;
    }
  });
  wireCalculator();
});
