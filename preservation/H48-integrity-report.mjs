// H48 — Integrity report: recompute every vault file hash against the H44/H46 manifests and the
// H45 bundles; flag missing/mismatched/unlisted files; produce an overall vault digest.
import fs from "node:fs";
import path from "node:path";
import { vaultDir, manifestPath, writeJson, receiptPath, nowIso, sha256File, sha256Text, listFiles } from "./lib.mjs";

const vault = vaultDir();
const h44 = JSON.parse(fs.readFileSync(manifestPath(vault, "H44"), "utf8"));
const h45 = JSON.parse(fs.readFileSync(manifestPath(vault, "H45"), "utf8"));
const h46 = JSON.parse(fs.readFileSync(manifestPath(vault, "H46"), "utf8"));

const issues = [];
const rows = [];
function expectHash(vaultRel, expected) {
  const p = path.join(vault, vaultRel);
  if (!fs.existsSync(p)) { issues.push({ file: vaultRel, issue: "missing" }); return; }
  const h = sha256File(p);
  if (h !== expected) issues.push({ file: vaultRel, issue: "sha256_mismatch", expected, actual: h });
  rows.push(`${vaultRel}:${h}`);
}
for (const e of h44.entries) expectHash(e.vault_rel, e.sha256);
for (const rel of Object.values(h46.releases)) for (const e of rel.entries) expectHash(e.vault_rel, e.sha256);
expectHash(h45.arena.bundle, h45.arena.sha256);
expectHash(h45.core.bundle, h45.core.sha256);

// Unlisted files inside managed vault subtrees
const listed = new Set(rows.map((r) => r.split(":")[0]));
const unlisted = [];
for (const sub of ["evidence", "releases"]) {
  for (const rel of listFiles(path.join(vault, sub))) {
    const vr = `${sub}/${rel}`;
    if (!listed.has(vr)) unlisted.push(vr);
  }
}
if (unlisted.length) issues.push({ issue: "unlisted_files_in_managed_subtrees", count: unlisted.length, files: unlisted.slice(0, 20) });

const overall = sha256Text(rows.slice().sort().join("\n"));
const report = { harness: "H48", name: "Vault integrity verification", generated_at: nowIso(), checked_files: rows.length, issues, unlisted_count: unlisted.length, overall_digest_sha256: overall };
writeJson(path.join(vault, "manifests", "H48-integrity-report.json"), report);
const status = issues.length === 0 ? "PASS" : "FAIL";
writeJson(receiptPath(vault, "H48"), { harness: "H48", name: "Vault integrity verification", status, generated_at: nowIso(), checked_files: rows.length, issues: issues.length, overall_digest_sha256: overall });
console.log(`H48 ${status}: checked ${rows.length} files; issues=${issues.length}; overall=${overall.slice(0, 16)}…`);
process.exitCode = issues.length ? 1 : 0;
