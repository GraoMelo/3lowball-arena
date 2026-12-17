// Pure validation/action helpers for the local evidence viewer (no DOM).
// Mirrors the public allowlist in SPEC-003; rendering uses textContent only.

export const ALLOWED_FIELDS = new Set([
  "oep_version", "packet_type", "submission_id", "participant_alias",
  "framework_version", "rule_category", "workload", "python_version",
  "hardware_class", "compute_backend", "metrics", "uncertainty",
  "compatibility", "functional_validation", "budget", "patch_reduction",
  "evidence_class", "score", "integrity",
]);

const ALIAS_RE = /^[A-Za-z0-9_-]{1,32}$/;
const SUBMISSION_RE = /^[0-9a-f]{32}$/;
const SENSITIVE_RE = /password|passwd|secret|credential|begin private|counterexample|falsifying|api[_-]?key|access[_-]?token|[A-Za-z]:\\|\/Users\/|\/home\/|\b(?:\d{1,3}\.){3}\d{1,3}\b/i;

export function validatePacket(packet) {
  const errors = [];
  if (!packet || typeof packet !== "object" || Array.isArray(packet)) {
    return ["packet must be a JSON object"];
  }
  for (const key of Object.keys(packet)) {
    if (!ALLOWED_FIELDS.has(key)) errors.push(`unknown top-level field: ${key}`);
  }
  if (packet.oep_version !== "0.1") errors.push(`unsupported oep_version: ${packet.oep_version}`);
  if (packet.packet_type !== "public") errors.push("packet_type must be 'public' for the public viewer");
  if (packet.participant_alias != null && !ALIAS_RE.test(String(packet.participant_alias))) {
    errors.push("participant_alias must match ^[A-Za-z0-9_-]{1,32}$ (no free text)");
  }
  if (!SUBMISSION_RE.test(String(packet.submission_id || ""))) {
    errors.push("submission_id must be 32 lowercase hex characters");
  }
  if (packet.evidence_class === "E3" || packet.evidence_class === "E4") {
    errors.push(`unsupported evidence claim ${packet.evidence_class} (reserved classes)`);
  } else if (!["E1", "E2"].includes(packet.evidence_class)) {
    errors.push(`unknown evidence_class: ${packet.evidence_class}`);
  }
  const metrics = packet.metrics || {};
  for (const key of ["baseline_median_ms", "candidate_median_ms", "improvement_percent", "memory_baseline_bytes", "memory_candidate_bytes"]) {
    const value = metrics[key];
    if (value != null && typeof value !== "number") errors.push(`metrics.${key} must be a number or null`);
  }
  const serialized = JSON.stringify(packet);
  if (SENSITIVE_RE.test(serialized)) {
    errors.push("sensitive-content pattern detected (paths, IPs, credentials or counterexample text)");
  }
  return errors;
}

export function actionForPacket(packet, scoreResult) {
  const functional = (packet && packet.functional_validation) || {};
  const compat = (packet && packet.compatibility) || {};
  if (functional.status === "failed" || compat.technical_status === "INCOMPATIBLE") {
    return { action: "OUT", note: "functional validation failed or confirmed incompatibility" };
  }
  const status = scoreResult ? scoreResult.status : "UNSCORED";
  if (status === "OUT") return { action: "OUT", note: "functional validation failed" };
  if (status === "INCONCLUSIVE") return { action: "INCONCLUSIVE", note: "insufficient or noisy evidence" };
  if (status === "UNSCORED") return { action: "UNSCORED", note: "required metrics missing" };
  if (status === "CANDIDATE") return { action: "CHECK", note: "static candidate only (CHECK pending dynamic validation)" };
  const perfPoints = scoreResult && scoreResult.components && scoreResult.components.performance
    ? scoreResult.components.performance.points : 0;
  const validated = Array.isArray(compat.validated_interpreters) ? compat.validated_interpreters : [];
  const target = compat.interpreter || packet.python_version;
  const hasPrior = validated.some((v) => v !== target);
  if (perfPoints >= 36 && hasPrior) {
    return { action: "RAISE", note: "confirmed relevant improvement over a prior interpreter" };
  }
  return { action: "CHECK", note: "compatible and scored; HEADS UP requires the full matrix (not in a public packet alone)" };
}
