// MVP P07: in-browser report renderer for the four public profiles.
// Consumes the Arena analysis result (product.js buildResult) + optional OEP
// evidence packet. Renders Markdown/HTML locally. Never submits issues.
export const REPORT_PROFILES = ["executive", "engineering", "research", "issue-draft"];

export function renderReportMarkdown(profile, { result, oepPacket = null } = {}) {
  const r = result || {};
  const summary = r.summary || {};
  const rules = r.rules || [];
  const findings = r.findings || [];
  const candidates = r.candidates || [];
  const compat = r.compatibility || {};
  const dsm = r.dsm || null;
  const metrics = oepPacket?.metrics || r.metrics || null;
  const noise = oepPacket?.uncertainty?.relative_noise_percent ?? r.relative_noise_percent ?? null;
  const scenario = oepPacket?.scenario || r.scenario || null;

  const head = [
    "# 3lowball Report",
    "",
    `- **Profile**: ${profile}`,
    `- **Project**: ${r.alias || summary.label || "n/a"}`,
    `- **Revision**: ${r.revision || r.gitRevision || summary.revision || "n/a"}`,
    `- **Evidence class**: ${oepPacket?.evidence_class || r.evidence_class || "E1 (self-reported)"}`,
    "",
  ];

  if (profile === "executive") {
    return head.concat([
      "## Executive summary",
      "",
      `- **Files discovered**: ${summary.discovered ?? 0}`,
      `- **Analyzed**: ${summary.analyzed ?? 0}`,
      `- **Rules fired**: ${rules.length}`,
      `- **Candidate transformations**: ${candidates.length}`,
      `- **Review-required**: ${findings.filter((f) => f.kind === "review").length}`,
      `- **Compatibility verdict**: ${compat.verdict || compat.overall || "n/a"}`,
      "",
      "No performance improvement is guaranteed. A reliable finding that no improvement is justified is a valid deliverable.",
    ]).join("\n") + "\n";
  }

  if (profile === "engineering") {
    const lines = head.concat([
      "## Engineering detail",
      "",
      "### Rules by count",
      "",
    ]);
    for (const rule of rules.slice(0, 30)) {
      lines.push(`- **${rule.id}** — ${rule.title} (${rule.count})`);
    }
    lines.push("", "### Candidate transformations", "");
    for (const c of candidates.slice(0, 20)) {
      lines.push(`- \`${c.path}\`:${c.line} ${c.rule} ${c.before ?? ""} → ${c.after ?? ""}`);
    }
    if (dsm && Array.isArray(dsm.topologicalOrder)) {
      lines.push("", `### DSM (observed)`, "", `- Topological order: ${dsm.topologicalOrder.length} modules`);
      if (dsm.cyclicModules?.length) lines.push(`- Cycles: ${dsm.cyclicModules.join(", ")}`);
    }
    return lines.join("\n") + "\n";
  }

  if (profile === "research") {
    const lines = head.concat([
      "## Research / methodology",
      "",
      `- **Baseline median (ms)**: ${metrics?.baseline_median_ms ?? "n/a"}`,
      `- **Candidate median (ms)**: ${metrics?.candidate_median_ms ?? "n/a"}`,
      `- **Apparent improvement (%)**: ${metrics?.improvement_percent ?? "n/a"}`,
      `- **Relative noise (%)**: ${noise ?? "n/a"}`,
      `- **Scenario**: ${scenario ?? "n/a"}`,
      "",
      "A valid signature demonstrates authenticity relative to the key used and packet integrity; it does not prove the measurements were collected honestly.",
    ]);
    return lines.join("\n") + "\n";
  }

  // issue-draft
  if (!findings.length) {
    return head.concat([
      "## Issue Draft",
      "",
      "- No evidence-supported findings to draft. Auto-submission is disabled.",
    ]).join("\n") + "\n";
  }
  const lines = head.concat(["## Issue Draft (authorized target required)", ""]);
  for (const f of findings.slice(0, 20)) {
    lines.push(`- **${f.id}** at ${f.path}:${f.line ?? "?"} — ${f.title || f.message || ""}`);
  }
  lines.push(
    "",
    "> Auto-submission is disabled. Draft requires operator approval and an explicit authorized target.",
    "",
    "_Generated locally; no issue was submitted._",
  );
  return lines.join("\n") + "\n";
}

function mdToHtml(md) {
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const out = [];
  let inList = false;
  for (const line of md.split("\n")) {
    if (line.startsWith("# ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<h2>${esc(line.slice(2))}</h2>`); }
    else if (line.startsWith("## ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<h3>${esc(line.slice(3))}</h3>`); }
    else if (line.startsWith("- ")) { if (!inList) { out.push("<ul>"); inList = true; } out.push(`<li>${esc(line.slice(2))}</li>`); }
    else if (line.startsWith("> ")) { if (inList) { out.push("</ul>"); inList = false; } out.push(`<blockquote>${esc(line.slice(2))}</blockquote>`); }
    else {
      if (inList) { out.push("</ul>"); inList = false; }
      if (line.trim()) out.push(`<p>${esc(line)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("\n");
}

export function renderReportHtml(profile, data) {
  const md = renderReportMarkdown(profile, data);
  return (
    "<!doctype html><html><head><meta charset='utf-8'><title>3lowball Report</title>" +
    "<style>body{font-family:system-ui,sans-serif;max-width:820px;margin:2rem auto;padding:0 1rem;color:#1a1a1a}" +
    "h1{color:#1a5d3a}h2{color:#2b5f8a;border-bottom:1px solid #ddd;padding-bottom:.2rem}" +
    "li{margin:.2rem 0}blockquote{color:#555;border-left:3px solid #b8860b;padding-left:.6rem}</style></head><body>" +
    mdToHtml(md) + "</body></html>"
  );
}

export function exportMarkdown(filename, text) {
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
