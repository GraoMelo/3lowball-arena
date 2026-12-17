// H46 — Release assets backup: copy Core release artifacts (wheels, sdists, manifests, SBOM,
// logs) into the vault and verify SHA256SUMS entries.
import fs from "node:fs";
import path from "node:path";
import { CORE, vaultDir, ensureDir, listFiles, sha256File, writeJson, copyWithHash, redact, nowIso, receiptPath, manifestPath } from "./lib.mjs";

const vault = vaultDir();
const relRoot = path.join(CORE, "artifacts", "release");
if (!fs.existsSync(relRoot)) { console.error("H46 FAIL: core artifacts/release not found"); process.exitCode = 1; process.exit(); }

const releases = {};
let allOk = true;
for (const tag of fs.readdirSync(relRoot).sort()) {
  const srcDir = path.join(relRoot, tag);
  if (!fs.statSync(srcDir).isDirectory()) continue;
  const entries = [];
  for (const rel of listFiles(srcDir)) {
    const h = copyWithHash(path.join(srcDir, rel), path.join(vault, "releases", tag, rel));
    entries.push({ rel, vault_rel: `releases/${tag}/${rel}`, ...h });
  }
  // Verify SHA256SUMS entries against copied files (match by basename)
  const sumsFile = path.join(srcDir, "SHA256SUMS");
  const sumChecks = [];
  if (fs.existsSync(sumsFile)) {
    for (const line of fs.readFileSync(sumsFile, "utf8").split(/\r?\n/)) {
      const m = line.trim().match(/^([0-9a-f]{64})\s+(.+)$/);
      if (!m) continue;
      const [, expected, name] = m;
      const entry = entries.find((e) => path.posix.basename(e.rel) === path.posix.basename(name));
      const actual = entry ? sha256File(path.join(vault, entry.vault_rel)) : null;
      const ok = actual === expected;
      if (!ok) allOk = false;
      sumChecks.push({ name: path.posix.basename(name), expected_sha256: expected, actual, ok });
    }
  } else { sumChecks.push({ name: "SHA256SUMS", ok: false, error: "missing SHA256SUMS in release dir" }); allOk = false; }
  releases[tag] = { files: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0), entries, sha256sums: sumChecks };
}
const manifest = { harness: "H46", name: "Release assets backup", generated_at: nowIso(), vault: redact(vault), releases };
writeJson(manifestPath(vault, "H46"), manifest);
const status = allOk && Object.keys(releases).length > 0 ? "PASS" : "PARTIAL";
const summary = Object.fromEntries(Object.entries(releases).map(([t, r]) => [t, { files: r.files, bytes: r.bytes, sums_ok: r.sha256sums.filter((s) => s.ok).length, sums_total: r.sha256sums.length }]));
writeJson(receiptPath(vault, "H46"), { harness: "H46", name: "Release assets backup", status, generated_at: nowIso(), releases: summary, limitations: ["Local copy of locally built release assets; no public release upload performed (PyPI/Zenodo were not used)."] });
console.log(`H46 ${status}:`, JSON.stringify(summary));
process.exitCode = status === "PASS" ? 0 : 1;
