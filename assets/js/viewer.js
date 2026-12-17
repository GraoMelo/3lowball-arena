// Local evidence viewer wiring (H22 + browser crypto verification). Files are parsed locally only;
// nothing is transmitted and untrusted fields are rendered via textContent.
import { computeScore } from "./scoring.js";
import { actionForPacket, validatePacket } from "./viewer-core.js";
import { verifyPacketCrypto } from "./oep-verify.mjs";

function el(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = String(text);
  return node;
}

function renderResult(packet, errors, score, actionInfo, crypto) {
  const out = document.getElementById("viewer-result");
  out.replaceChildren();
  const heading = el("h3", actionInfo ? `Action: ${actionInfo.action}` : "Viewer result");
  out.appendChild(heading);
  if (actionInfo && actionInfo.note) {
    const note = el("p", actionInfo.note);
    note.className = "muted";
    out.appendChild(note);
  }
  if (errors.length > 0) {
    const title = el("h4", "Rejected / missing fields");
    const list = el("ul");
    for (const err of errors) list.appendChild(el("li", err));
    out.append(title, list);
  }
  const dl = document.createElement("dl");
  const rows = [
    ["submission_id", packet.submission_id || "-"],
    ["evidence_class (claimed)", packet.evidence_class || "-"],
    ["workload", packet.workload ? `${packet.workload.id}@${packet.workload.revision}` : "-"],
    ["python_version", packet.python_version || "-"],
    ["hardware_class", packet.hardware_class || "-"],
    ["compute_backend", packet.compute_backend ? `${packet.compute_backend.name} (${packet.compute_backend.kind})` : "-"],
    ["technical_status", (packet.compatibility || {}).technical_status || "-"],
    ["functional_validation", (packet.functional_validation || {}).status || "-"],
    ["improvement_percent", packet.metrics ? packet.metrics.improvement_percent : "-"],
    ["uncertainty (relative_noise_percent)", packet.uncertainty ? packet.uncertainty.relative_noise_percent : "-"],
    ["score_status", score ? score.status : "-"],
    ["score_total", score && score.score != null ? score.score : "-"],
    ["sample_packet_note", packet.packet_type === "public" ? "public evidence (minimized, pseudonymous)" : "unknown packet type"],
  ];
  for (const [key, value] of rows) {
    dl.appendChild(el("dt", key));
    dl.appendChild(el("dd", value == null ? "-" : value));
  }
  out.appendChild(dl);

  if (crypto) {
    out.appendChild(el("h4", "Integrity verification (WebCrypto, local — integrity ≠ independent reproduction)"));
    const cdl = document.createElement("dl");
    const crows = [
      ["canonicalization", crypto.canonicalization || "-"],
      ["digest_claimed", crypto.digestClaimed || "-"],
      ["digest_computed", crypto.digestComputed || "-"],
      ["digest_match", crypto.digestMatch === null ? "-" : String(crypto.digestMatch)],
      ["signature_present", String(crypto.signaturePresent)],
      ["signature_valid", crypto.signatureValid === null ? "-" : String(crypto.signatureValid)],
      ["computed_evidence_class", crypto.computedClass || "-"],
      ["note", crypto.note || ""],
    ];
    if (crypto.signatureError) crows.push(["signature_error", crypto.signatureError]);
    for (const [key, value] of crows) {
      cdl.appendChild(el("dt", key));
      cdl.appendChild(el("dd", value == null ? "-" : value));
    }
    out.appendChild(cdl);
  }

  if (score && score.components) {
    const pre = el("pre", JSON.stringify(score, null, 2));
    pre.className = "code-block";
    out.appendChild(pre);
  }
}

export function inspectPacketText(text) {
  let packet;
  try {
    packet = JSON.parse(text);
  } catch (err) {
    return { packet: null, errors: [`invalid JSON: ${err.message}`], score: null, actionInfo: null };
  }
  const errors = validatePacket(packet);
  const score = computeScore(packet);
  const actionInfo = actionForPacket(packet, score);
  return { packet, errors, score, actionInfo };
}

let currentReport = null;
function setCurrentReport(report) {
  currentReport = report;
  const btn = document.getElementById("viewer-download");
  if (btn) btn.disabled = !report;
}

document.addEventListener("DOMContentLoaded", () => {
  const input = document.getElementById("evidence-file");
  const download = document.getElementById("viewer-download");
  if (download) {
    download.addEventListener("click", () => {
      if (!currentReport) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(currentReport, null, 2) + "\n"], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "arena-lite-inspection-report.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
  }
  if (!input) return;
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const text = await file.text();
    const { packet, errors, score, actionInfo } = inspectPacketText(text);
    const out = document.getElementById("viewer-result");
    if (!packet) {
      setCurrentReport(null);
      out.replaceChildren(el("h3", "Invalid packet"), el("p", errors.join("; ")));
      return;
    }
    const crypto = await verifyPacketCrypto(packet);
    renderResult(packet, errors, score, actionInfo, crypto);
    setCurrentReport({
      format: "arena-lite-evidence-inspection/1",
      local_only: true,
      upload: false,
      validation_errors: errors,
      score,
      action: actionInfo,
      crypto,
      packet_summary: {
        submission_id: packet.submission_id ?? null,
        oep_version: packet.oep_version ?? null,
        packet_type: packet.packet_type ?? null,
        evidence_class_claimed: packet.evidence_class ?? null,
        evidence_class_computed: crypto.computedClass,
        python_version: packet.python_version ?? null,
        workload: packet.workload ?? null,
        score_status: score ? score.status : null,
        score_total: score ? score.score : null,
      },
    });
  });
});
