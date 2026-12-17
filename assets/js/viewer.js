// Local evidence viewer wiring (H22). Files are parsed locally only;
// nothing is transmitted and untrusted fields are rendered via textContent.
import { computeScore } from "./scoring.js";
import { actionForPacket, validatePacket } from "./viewer-core.js";

function el(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = String(text);
  return node;
}

function renderResult(packet, errors, score, actionInfo) {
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
    ["evidence_class", packet.evidence_class || "-"],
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

document.addEventListener("DOMContentLoaded", () => {
  const input = document.getElementById("evidence-file");
  if (!input) return;
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const text = await file.text();
    const { packet, errors, score, actionInfo } = inspectPacketText(text);
    const out = document.getElementById("viewer-result");
    if (!packet) {
      out.replaceChildren(el("h3", "Invalid packet"), el("p", errors.join("; ")));
      return;
    }
    renderResult(packet, errors, score, actionInfo);
  });
});
