// Issue Exporter — UI module (task 02).
// Local-first: reads the sanitized JSON exported by the standalone Drill Bit plugin.
// No server, sign-in, analytics or automatic upload. No issue is created unless the
// user explicitly clicks "Review on GitHub" and GitHub opens a blank form.

import { parseShare, validateShare, TOPIC_MAP, topicInfo, coverageLabel, validateDestination, issueTitle, issueBody } from "./issue-validator.mjs";
import { coverageChartSVG, issueSignature, topicBadgeColor } from "./issue-graphics.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- State ----------
let state = {
  packet: null,
  validated: null,
  destination: null, // { owner, repo, full }
  selectedTopic: null,
  bodyEdited: false,
  branded: true,
  attribution: false,
  urlCutoff: 1800,
  confirmed: false,
  fixture: false,
};

// ---------- DOM ----------
const fileInput = $("issue-file-input");
const dropZone = $("issue-dropzone");
const importBtn = $("issue-import");
const summaryPanel = $("issue-summary");
const topicsList = $("issue-topics-list");
const destinationPanel = $("issue-destination-panel");
const destInput = $("issue-dest-input");
const destConfirm = $("issue-dest-confirm");
const destApply = $("issue-dest-apply");
const previewPanel = $("issue-preview-panel");
const titleOut = $("issue-title-out");
const bodyOut = $("issue-body-out");
const bodyEdit = $("issue-body-edit");
const editBtn = $("issue-edit-toggle");
const saveEditBtn = $("issue-save-edit");
const cancelEditBtn = $("issue-cancel-edit");
const brandedToggle = $("issue-branded-toggle");
const attributionToggle = $("issue-attribution-toggle");
const copyBtn = $("issue-copy-md");
const downloadMdBtn = $("issue-download-md");
const downloadJsonBtn = $("issue-download-json");
const downloadSvgBtn = $("issue-download-svg");
const existingBtn = $("issue-check-existing");
const githubBtn = $("issue-review-github");
const copyPrivateBtn = $("issue-copy-private");
const blankFormBtn = $("issue-blank-form");
const warningPanel = $("issue-warning");
const urlLengthInfo = $("issue-url-length");
const svgPreview = $("issue-svg-preview");
const svgTextEquiv = $("issue-svg-text");

// ---------- Helpers ----------
function show(id, show = true) { const el = $(id); if (el) el.hidden = !show; }
function escapeHtml(s) { return esc(s); }
function downloadBlob(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function copyToClipboard(text) {
  return navigator.clipboard && navigator.clipboard.writeText
    ? navigator.clipboard.writeText(text)
    : new Promise((resolve, reject) => {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try { if (document.execCommand("copy")) resolve(); else reject(new Error("Copy unavailable")); } catch (e) { reject(e); }
        document.body.removeChild(ta);
      });
}
function setStatus(text, kind = "muted") {
  const el = $("issue-status");
  if (el) { el.textContent = text; el.className = kind; }
}

// ---------- File import ----------
async function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, "utf-8");
  });
}

function handleImportResult(text) {
  state.packet = null;
  state.selectedTopic = null;
  state.confirmed = false;
  for (const id of ["issue-summary", "issue-preview-panel", "issue-destination-panel", "issue-actions", "issue-reject-panel"]) show(id, false);
  let parsed;
  try { parsed = parseShare(text); }
  catch (e) { setStatus("Rejected: invalid share-v1 JSON (64 KiB maximum; duplicate keys rejected).", "error"); return; }

  const result = validateShare(parsed);
  if (!result.valid) {
    setStatus("Rejected: " + result.errors.join("; "), "error");
    const ul = $("issue-reject-list");
    if (ul) {
      ul.replaceChildren(...result.errors.map((e) => { const li = document.createElement("li"); li.textContent = e; return li; }));
      show("issue-reject-panel", true);
    }
    return;
  }

  state.packet = result.packet;
  state.validated = result;
  state.destination = normalizeOriginFromPacket(result.packet);
  state.selectedTopic = null;
  state.bodyEdited = false;
  // The shared synthetic fixture has no evidence suitable for GitHub handoff.
  state.fixture = parsed.coverage.eligible === 42 && parsed.coverage.analyzed === 40 && parsed.coverage.skipped === 2 &&
    parsed.topics.length === 3 && parsed.topics.every((t, i) => t.id === ["DB315-001", "DB315-002", "DB315-003"][i] && t.files === [3, 2, 0][i] && t.occurrences === [5, 4, 0][i]);

  renderSummary();
  renderDestination();
  show("issue-summary", true);
  show("issue-destination-panel", true);
  show("issue-preview-panel", false);
  setStatus(`${state.fixture ? "DEMO fixture — GitHub handoff disabled. " : ""}Imported ${state.packet.coverage.analyzed} / ${state.packet.coverage.eligible} files. Select a category to preview.`, "ok");
}

function normalizeOriginFromPacket(packet) {
  if (!packet || !packet.origin) return null;
  const v = validateDestination(packet.origin);
  return v.valid ? { owner: v.owner, repo: v.repo, full: v.full } : null;
}

fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 65536) { handleImportResult(""); return; }
  try {
    const text = await readFileAsText(file);
    handleImportResult(text);
  } catch (err) {
    setStatus("Failed to read file.", "error");
  }
});

if (importBtn) importBtn.addEventListener("click", () => fileInput.click());
if (dropZone) {
  dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("drag-over"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", async (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.size > 65536) { handleImportResult(""); return; }
    try {
      const text = await readFileAsText(file);
      handleImportResult(text);
    } catch (err) {
      setStatus("Failed to read dropped file.", "error");
    }
  });
}

// ---------- Summary ----------
function renderSummary() {
  if (!state.validated) return;
  const p = state.packet;
  const c = p.coverage;
  $("issue-eligible").textContent = c.eligible;
  $("issue-analyzed").textContent = c.analyzed;
  $("issue-skipped").textContent = c.skipped;
  $("issue-coverage-label").textContent = coverageLabel(c);
  $("issue-origin").textContent = p.origin || "— (private / local)";
  $("issue-origin-confirmed").textContent = p.origin ? "confirm before export" : "not set";

  topicsList.replaceChildren();
  const nonempty = p.topics.filter((t) => t.occurrences > 0);
  if (nonempty.length === 0) {
    topicsList.appendChild(document.createElement("p"));
    topicsList.lastChild.className = "muted";
    topicsList.lastChild.textContent = "No review findings in this packet.";
  }
  for (const t of p.topics) {
    const card = document.createElement("article");
    card.className = "topic-card glass-card";
    const info = TOPIC_MAP[t.id];
    const color = topicBadgeColor(t.id);
    card.innerHTML = `
      <div class="topic-header">
        <strong>${t.id}</strong> <span class="topic-slug">${esc(t.slug)}</span>
        <span class="topic-pill ${t.occurrences > 0 ? "has" : "empty"}">${t.occurrences > 0 ? t.occurrences + " findings" : "No findings (static review)"}</span>
      </div>
      <div class="topic-meta">
        <span><b>${t.files}</b> files</span>
        <span><b>${t.occurrences}</b> occurrences</span>
        <span>static-review</span>
      </div>
      <p class="topic-advice small muted">${esc(info.advice)}</p>
      <button type="button" class="btn primary select-topic" data-id="${t.id}" ${t.occurrences === 0 ? "disabled" : ""} data-i18n="select_category">${t.occurrences > 0 ? "Select category" : "Unavailable"}</button>
      <a href="${info.url}" target="_blank" rel="noopener noreferrer" class="topic-ref small">${info.ref}</a>
    `;
    topicsList.appendChild(card);
  }
  for (const id of Object.keys(TOPIC_MAP)) {
    if (!p.topics.some((t) => t.id === id)) {
      const note = document.createElement("p");
      note.textContent = `${id}: Not analyzed`;
      topicsList.appendChild(note);
    }
  }

  topicsList.querySelectorAll("button.select-topic").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const topic = p.topics.find((t) => t.id === id);
      if (!topic || topic.occurrences === 0) return;
      selectTopic(topic);
    });
  });
}

// ---------- Destination ----------
function renderDestination() {
  if (!state.destination) {
    destInput.value = "";
    destConfirm.textContent = "—";
    destApply.disabled = false;
    show("issue-dest-required", true);
    return;
  }
  destInput.value = state.destination.full;
  destConfirm.textContent = `${state.destination.full}${state.confirmed ? " (confirmed)" : " (unconfirmed hint)"}`;
  destApply.disabled = false;
  show("issue-dest-required", false);
}

if (destApply) destApply.addEventListener("click", () => {
  const raw = destInput.value;
  const v = validateDestination(raw);
  if (!v.valid) { setStatus(v.error, "error"); return; }
  state.destination = { owner: v.owner, repo: v.repo, full: v.full };
  state.confirmed = true;
  $("issue-handoff-consent").checked = false;
  renderDestination();
  renderPreview();
  setStatus(`Destination confirmed: ${state.destination.full}`, "ok");
});
destInput.addEventListener("input", () => {
  state.confirmed = false;
  $("issue-handoff-consent").checked = false;
  destConfirm.textContent = "Destination changed — confirm again";
  updateHandoff();
});
$("issue-handoff-consent").addEventListener("change", updateHandoff);

function updateHandoff() {
  const ready = !!state.destination && state.confirmed && !state.fixture;
  const url = new URL(`https://github.com/${state.destination?.full || "OWNER/REPO"}/issues/new`);
  url.search = new URLSearchParams({ title: titleOut.textContent, body: bodyOut.textContent });
  const tooLong = url.href.length > state.urlCutoff;
  urlLengthInfo.textContent = `Encoded URL length: ${url.href.length} chars (cutoff ${state.urlCutoff})`;
  show("issue-url-long", tooLong);
  githubBtn.disabled = !ready || tooLong || !$("issue-handoff-consent").checked;
  existingBtn.disabled = !ready;
  blankFormBtn.disabled = !ready;
  $("issue-disclosure").textContent = `Destination: ${state.destination?.full || "not confirmed"}. ${state.fixture ? "DEMO — GitHub handoff disabled. " : ""}Only the title and edited body leave this browser in a URL handoff. URLs can persist in history, logs and sync. Prefer Copy privately + Open blank form for unknown/private visibility. GitHub controls required forms, permissions and submission; duplicate prevention is not verified.`;
}

// ---------- Topic selection ----------
function selectTopic(topic) {
  state.selectedTopic = topic;
  state.bodyEdited = false;
  $("issue-handoff-consent").checked = false;
  renderPreview();
  show("issue-preview-panel", true);
  show("issue-actions", true);
  setStatus(`${state.fixture ? "DEMO — " : ""}Selected ${topic.id} — preview generated locally.`, "ok");
}

function renderPreview() {
  if (!state.packet || !state.selectedTopic) return;
  const { packet, selectedTopic, branded, attribution } = state;
  const title = issueTitle(selectedTopic.id);
  const body = issueBody(selectedTopic.id, packet.coverage, selectedTopic, branded, attribution);
  titleOut.textContent = title;
  if (!state.bodyEdited) bodyOut.textContent = body;
  bodyEdit.value = bodyOut.textContent;
  show("issue-edit-ui", false);
  editBtn.textContent = "Edit text";

  // SVG chart
  const svg = coverageChartSVG(packet.coverage, packet.topics, false);
  svgPreview.innerHTML = svg;
  svgTextEquiv.textContent = `Coverage: ${packet.coverage.analyzed} / ${packet.coverage.eligible}. ` +
    packet.topics.filter((t) => t.occurrences > 0).map((t) => `${t.id} ${t.occurrences} locations / ${t.files} files`).join("; ") ||
    "No review findings.";

  // URL length check
  const url = `https://github.com/${state.destination?.full || "OWNER/REPO"}/issues/new`;
  const params = new URLSearchParams({ title, body });
  const fullUrl = url + "?" + params.toString();
  urlLengthInfo.textContent = `Encoded URL length: ${fullUrl.length} chars (cutoff ${state.urlCutoff})`;
  if (fullUrl.length > state.urlCutoff) {
    show("issue-url-long", true);
    githubBtn.disabled = true;
    copyPrivateBtn.disabled = false;
    blankFormBtn.disabled = false;
  } else {
    show("issue-url-long", false);
    githubBtn.disabled = false;
    copyPrivateBtn.disabled = false;
    blankFormBtn.disabled = false;
  }

  // Warning about edits
  warningPanel.textContent = "Warning: editing the issue body can reveal sensitive information. Review before copying or downloading.";
  updateHandoff();
}

// ---------- Edit ----------
if (editBtn) editBtn.addEventListener("click", () => {
  bodyEdit.value = bodyOut.textContent;
  show("issue-edit-ui", true);
  editBtn.textContent = "Cancel edit";
});

if (saveEditBtn) saveEditBtn.addEventListener("click", () => {
  state.bodyEdited = true;
  const marker = `<!-- 3lowball:drill:3.15:${state.selectedTopic.id} -->`;
  bodyOut.textContent = bodyEdit.value.includes(marker) ? bodyEdit.value : `${bodyEdit.value}\n\n${marker}`;
  $("issue-handoff-consent").checked = false;
  renderPreview();
  show("issue-edit-ui", false);
  editBtn.textContent = "Edit text";
  setStatus("Issue text edited locally.", "ok");
});

if (cancelEditBtn) cancelEditBtn.addEventListener("click", () => {
  show("issue-edit-ui", false);
  editBtn.textContent = "Edit text";
});

if (brandedToggle) brandedToggle.addEventListener("change", (e) => {
  state.branded = e.target.checked;
  $("issue-handoff-consent").checked = false;
  renderPreview();
});
if (attributionToggle) attributionToggle.addEventListener("change", (e) => {
  state.attribution = e.target.checked;
  $("issue-handoff-consent").checked = false;
  renderPreview();
});

// ---------- Actions ----------
if (copyBtn) copyBtn.addEventListener("click", async () => {
  const text = bodyOut.textContent;
  try {
    await copyToClipboard(text);
    setStatus("Issue Markdown copied to clipboard.", "ok");
  } catch (err) {
    setStatus("Clipboard unavailable — use download instead.", "error");
  }
});

if (downloadMdBtn) downloadMdBtn.addEventListener("click", () => {
  const title = issueTitle(state.selectedTopic.id);
  const body = bodyOut.textContent;
  downloadBlob(`3lowball-drill-${state.selectedTopic.id}.md`, `# ${title}\n\n${body}\n`, "text/markdown");
});

if (downloadJsonBtn) downloadJsonBtn.addEventListener("click", () => {
  const share = {
    schema: state.packet.schema,
    target: state.packet.target,
    origin: $("issue-include-origin").checked && state.confirmed ? state.destination.full : null,
    coverage: state.packet.coverage,
    topics: state.packet.topics.filter((t) => t.id === state.selectedTopic.id),
  };
  downloadBlob(`3lowball-drill-share-${state.selectedTopic.id}.json`, JSON.stringify(share, null, 2), "application/json");
});

if (downloadSvgBtn) downloadSvgBtn.addEventListener("click", () => {
  const svg = coverageChartSVG(state.packet.coverage, state.packet.topics, false);
  downloadBlob(`3lowball-drill-coverage.svg`, svg, "image/svg+xml");
});

if (existingBtn) existingBtn.addEventListener("click", () => {
  if (!state.destination || !state.confirmed || state.fixture) return;
  const title = issueTitle(state.selectedTopic.id);
  const search = new URL(`https://github.com/${state.destination.full}/issues`);
  search.search = new URLSearchParams({ q: `is:issue in:title "${state.selectedTopic.id}"` });
  const searchUrl = search.href;
  // Open in same tab? No — new tab with noopener noreferrer.
  window.open(searchUrl, "_blank", "noopener,noreferrer");
  setStatus("Opened GitHub issue search in a new tab. No claim of duplicate prevention without verified lookup.", "ok");
});

if (githubBtn) githubBtn.addEventListener("click", () => {
  updateHandoff();
  if (githubBtn.disabled) return;
  const title = issueTitle(state.selectedTopic.id);
  const body = bodyOut.textContent;
  const url = `https://github.com/${state.destination.full}/issues/new`;
  const params = new URLSearchParams({ title, body });
  const fullUrl = url + "?" + params.toString();
  if (fullUrl.length > state.urlCutoff) {
    setStatus("URL too long for safe handoff. Use Copy privately or Blank form.", "error");
    return;
  }
  const win = window.open(fullUrl, "_blank", "noopener,noreferrer");
  if (!win) {
    setStatus("Popup blocked. Use Copy privately and open blank form.", "error");
    return;
  }
  setStatus("Opened GitHub new-issue form. GitHub handles login and submission — no issue is created merely by opening the tab.", "ok");
});

if (copyPrivateBtn) copyPrivateBtn.addEventListener("click", async () => {
  const title = issueTitle(state.selectedTopic.id);
  const body = bodyOut.textContent;
  const text = `Title: ${title}\n\nBody:\n${body}`;
  try {
    await copyToClipboard(text);
    setStatus("Issue text copied privately (no URL).", "ok");
  } catch (err) {
    setStatus("Clipboard unavailable.", "error");
  }
});

if (blankFormBtn) blankFormBtn.addEventListener("click", () => {
  if (!state.destination || !state.confirmed || state.fixture) return;
  const url = `https://github.com/${state.destination.full}/issues/new`;
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) setStatus("Popup blocked.", "error");
  else setStatus("Opened blank GitHub issue form. Paste the preview manually.", "ok");
});

// ---------- Expose for integration ----------
window.__3lowballIssueExporter = {
  getState: () => ({ ...state, destination: state.destination ? { ...state.destination } : null }),
  setDestination: (input) => {
    const v = validateDestination(input);
    if (!v.valid) return { valid: false, error: v.error };
    state.destination = { owner: v.owner, repo: v.repo, full: v.full };
    renderDestination();
    return { valid: true, destination: state.destination };
  },
  selectTopic: (ruleId) => {
    if (!state.packet) return { valid: false, error: "no packet imported" };
    const topic = state.packet.topics.find((t) => t.id === ruleId);
    if (!topic || topic.occurrences === 0) return { valid: false, error: "topic unavailable or empty" };
    selectTopic(topic);
    return { valid: true, topic };
  },
};
