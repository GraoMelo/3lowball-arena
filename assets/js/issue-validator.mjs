// Issue Exporter — strict share-v1 validator (task 02).
// Mirrors the exact interchange contract from the standalone Drill Bit plugin.
// No network, no secrets, no repository content in messages.

export const SHARE_SCHEMA_ID = "3lowball.drill.share/v1";
export const SHARE_TARGET = "3.15";

export const TOPIC_MAP = Object.freeze({
  "DB315-001": { slug: "lazy-imports", ref: "PEP 810", url: "https://peps.python.org/pep-0810/", advice: "Check import-time side effects and support for older interpreters. Compare startup and first use before adopting changes. Performance impact is unmeasured." },
  "DB315-002": { slug: "utf8-default", ref: "PEP 686", url: "https://peps.python.org/pep-0686/", advice: "Confirm locale intent and actual file encodings. Validate accented text, multilingual JSONL, legacy encodings and a round-trip check. Do not assume UTF-8 or rewrite files automatically." },
  "DB315-003": { slug: "removed-apis", ref: "Python 3.15 notes", url: "https://docs.python.org/3.15/whatsnew/3.15.html", advice: "Review ctypes.SetPointerType references against the official Python 3.15 removal notes. Check aliases and shadowing. Coverage is not exhaustive; deprecated does not mean removed." },
});

export const TOPIC_IDS = Object.freeze(Object.keys(TOPIC_MAP));
export const MAX_SAFE_INT = 2 ** 53 - 1;
export const OWNER_REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/;
export const OWNER_REPO_RE = OWNER_REPO;

function isSafeInteger(value) {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value <= MAX_SAFE_INT;
}

export function validateShare(packet) {
  const errors = [];
  if (!packet || typeof packet !== "object" || Array.isArray(packet)) {
    errors.push("packet must be a JSON object");
    return { valid: false, errors, packet: null };
  }

  const topKeys = Object.keys(packet);
  const allowedTopKeys = new Set(["schema", "target", "origin", "coverage", "topics"]);
  for (const k of allowedTopKeys) if (!Object.hasOwn(packet, k)) errors.push(`missing field: ${k}`);
  for (const k of topKeys) {
    if (!allowedTopKeys.has(k)) errors.push(`unknown top-level field: ${k}`);
  }

  if (packet.schema !== SHARE_SCHEMA_ID) errors.push(`unsupported schema: ${packet.schema}`);
  if (packet.target !== SHARE_TARGET) errors.push(`unsupported target: ${packet.target}`);
  if (packet.origin !== null && packet.origin !== undefined) {
    if (typeof packet.origin !== "string" || !validateDestination(packet.origin).valid || !OWNER_REPO.test(packet.origin)) {
      errors.push("origin must be null or an explicit OWNER/REPO");
    }
  }

  const c = packet.coverage;
  if (!c || typeof c !== "object" || Array.isArray(c)) {
    errors.push("coverage must be an object");
  } else {
    const cKeys = Object.keys(c);
    const allowedC = new Set(["eligible", "analyzed", "skipped"]);
    for (const k of cKeys) if (!allowedC.has(k)) errors.push(`unknown coverage field: ${k}`);
    const eligible = c.eligible, analyzed = c.analyzed, skipped = c.skipped;
    if (!isSafeInteger(eligible)) errors.push("coverage.eligible must be a safe nonnegative integer");
    if (!isSafeInteger(analyzed)) errors.push("coverage.analyzed must be a safe nonnegative integer");
    if (!isSafeInteger(skipped)) errors.push("coverage.skipped must be a safe nonnegative integer");
    if (isSafeInteger(eligible) && isSafeInteger(analyzed) && isSafeInteger(skipped)) {
      if (analyzed + skipped !== eligible) errors.push("coverage must balance: analyzed + skipped = eligible");
    }
  }

  if (!Array.isArray(packet.topics)) {
    errors.push("topics must be an array");
  } else {
    if (packet.topics.length > TOPIC_IDS.length) errors.push(`topics exceeds ${TOPIC_IDS.length} known rule IDs`);
    const seen = new Set();
    for (const t of packet.topics) {
      if (!t || typeof t !== "object" || Array.isArray(t)) {
        errors.push("each topic must be an object");
        continue;
      }
      const tKeys = Object.keys(t);
      const allowedT = new Set(["id", "slug", "files", "occurrences", "evidence"]);
      for (const k of tKeys) if (!allowedT.has(k)) errors.push(`unknown topic field: ${k}`);
      if (typeof t.id !== "string" || !TOPIC_IDS.includes(t.id)) errors.push(`unknown rule id: ${t.id}`);
      else {
        if (seen.has(t.id)) errors.push(`duplicate topic: ${t.id}`);
        seen.add(t.id);
        if (t.slug !== TOPIC_MAP[t.id].slug) errors.push(`slug mismatch for ${t.id}`);
        if (t.evidence !== "static-review") errors.push(`evidence must be 'static-review' for ${t.id}`);
      }
      if (!isSafeInteger(t.files)) errors.push(`topic ${t.id}: files must be a safe nonnegative integer`);
      if (!isSafeInteger(t.occurrences)) errors.push(`topic ${t.id}: occurrences must be a safe nonnegative integer`);
      if (isSafeInteger(t.files) && isSafeInteger(t.occurrences)) {
        if (t.files > (c && isSafeInteger(c.analyzed) ? c.analyzed : Infinity)) errors.push(`topic ${t.id}: files cannot exceed analyzed count`);
        if (t.occurrences < t.files) errors.push(`topic ${t.id}: occurrences must be >= files`);
        if ((t.files === 0) !== (t.occurrences === 0)) errors.push(`topic ${t.id}: file and occurrence zero states must occur together`);
      }
    }
  }

  return { valid: errors.length === 0, errors, packet: errors.length === 0 ? packet : null };
}

export function topicInfo(ruleId) {
  return TOPIC_MAP[ruleId] || null;
}

export function isNonemptyTopic(topic) {
  return topic && topic.occurrences > 0 && topic.files > 0;
}

export function coverageLabel(coverage) {
  if (!coverage) return "Not analyzed";
  const { eligible, analyzed, skipped } = coverage;
  if (!isSafeInteger(eligible) || eligible === 0) return "Not analyzed";
  if (isSafeInteger(skipped) && skipped > 0) return "Partial coverage";
  return `Analyzed ${analyzed} / ${eligible}`;
}

export function normalizeOrigin(origin) {
  if (!origin) return null;
  if (typeof origin !== "string") return null;
  return OWNER_REPO.test(origin) ? origin : null;
}

// Validate a GitHub destination (owner/repo). Rejects other hosts, credentials,
// traversal, encoded separators, control characters and invalid names.
export function validateDestination(input) {
  if (typeof input !== "string" || !input) return { valid: false, error: "destination is required" };
  if (/[\u0000-\u0020\u007f%]/.test(input)) return { valid: false, error: "destination contains whitespace, controls or encoding" };
  const trimmed = input;
  if (!trimmed) return { valid: false, error: "destination is required" };
  // reject credentials (user:pass@ host), control chars; allow git@github.com: and https://
  if (/^(?!git@)[^:@]*:[^:@]*@/.test(trimmed)) return { valid: false, error: "destination must not contain embedded credentials" };
  if (/[\u0000-\u001f]/.test(trimmed)) return { valid: false, error: "destination must not contain control characters" };
  // plain owner/repo or https://github.com/owner/repo or git@github.com:owner/repo.git
  let name = trimmed;
  if (name.startsWith("https://github.com/")) name = name.slice("https://github.com/".length);
  else if (name.startsWith("git@github.com:")) name = name.slice("git@github.com:".length);
  if (name.endsWith(".git")) name = name.slice(0, -4);
  if (!OWNER_REPO.test(name)) return { valid: false, error: "use owner/repo or a github.com HTTPS/SSH URL" };
  if (name.split("/")[0].endsWith("-") || name.split("/")[0].includes("--") || name.split("/")[1] === ".") return { valid: false, error: "invalid GitHub name" };
  if (name.includes("..")) return { valid: false, error: "path traversal not allowed" };
  return { valid: true, owner: name.split("/")[0], repo: name.split("/")[1], full: name };
}

export function issueTitle(ruleId) {
  const info = TOPIC_MAP[ruleId];
  if (!info) return null;
  const labels = { "DB315-001": "lazy import candidates", "DB315-002": "UTF-8 default readiness", "DB315-003": "removed API references" };
  return `[${ruleId}] Python 3.15 · Review ${labels[ruleId]}`;
}

export function issueBody(ruleId, coverage, topic, branded = true, attribution = false) {
  const info = TOPIC_MAP[ruleId];
  if (!info) return null;
  const name = branded ? "Drill Bit" : "Static analysis";
  const skipped = coverage.skipped === 2 ? "Two files were skipped." : `${coverage.skipped} files were skipped.`;
  let body = `${name} found ${topic.occurrences} candidates across ${topic.files} files. Static coverage was ${coverage.analyzed} of ${coverage.eligible} eligible files. ${skipped}\n\n`;
  body += `${info.advice}\n\n${info.ref} · Generated locally${branded ? " with 3lowball Drill Bit" : ""}\n\n`;
  body += `Reference: ${info.url}\n`;
  if (attribution) body += `\nTechnical documentation: https://graomelo.github.io/3lowball-arena/\n`;
  body += `\n<!-- 3lowball:drill:3.15:${ruleId} -->`;
  return body;
}

// JSON.parse alone silently accepts duplicate keys. Reject them before validation.
export function parseShare(text) {
  if (typeof text !== "string" || text.length > 65536) throw new Error("Report exceeds 64 KiB");
  const packet = JSON.parse(text);
  const stack = [];
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g) || [];
  for (const token of tokens) {
    const top = stack.at(-1);
    if (token === "{") stack.push({ object: true, key: true, seen: new Set() });
    else if (token === "[") stack.push({ object: false });
    else if (token === "}" || token === "]") stack.pop();
    else if (token === "," && top?.object) top.key = true;
    else if (token.startsWith('"') && top?.object && top.key) {
      const key = JSON.parse(token);
      if (top.seen.has(key)) throw new Error("Duplicate JSON key");
      top.seen.add(key);
      top.key = false;
    }
  }
  const result = validateShare(packet);
  if (!result.valid) throw new Error("Invalid share-v1 report");
  return packet;
}
