// H49 — Preservation index: runs H44→H48 in order, writes the vault index (markdown + JSON),
// and a redacted summary into the public repo artifacts (no absolute local paths).
// Usage: node preservation/H49-run-all.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { HERE, ARENA, vaultDir, writeJson, receiptPath, manifestPath, nowIso, redact, ensureDir } from "./lib.mjs";

const vault = vaultDir();
const scripts = ["H44-evidence-vault.mjs", "H45-repo-backup.mjs", "H46-release-backup.mjs", "H47-restore-drill.mjs", "H48-integrity-report.mjs"];
const runs = [];
for (const s of scripts) {
  const r = spawnSync(process.execPath, [path.join(HERE, s)], { encoding: "utf8" });
  const id = s.slice(0, 3);
  let receipt = null;
  try { receipt = JSON.parse(fs.readFileSync(receiptPath(vault, id), "utf8")); } catch { /* not written on early fail */ }
  const status = receipt?.status || (r.status === 0 ? "PASS" : "FAIL");
  const summary = ((r.stdout || "") + "\n" + (r.stderr || "")).trim().split(/\r?\n/).filter(Boolean).pop() || "";
  runs.push({ id, status, exit: r.status, summary });
  console.log(`${id} ${status} (exit ${r.status}) — ${summary}`);
}
const read = (id) => JSON.parse(fs.readFileSync(receiptPath(vault, id), "utf8"));
const h44 = read("H44"), h45 = read("H45"), h46 = read("H46"), h47 = read("H47"), h48 = read("H48");
const h45m = JSON.parse(fs.readFileSync(manifestPath(vault, "H45"), "utf8"));
const index = {
  harness: "H49", generated_at: nowIso(), vault: redact(vault),
  runs: runs.map((r) => ({ harness: r.id, status: r.status })),
  evidence: { files: h44.files, bytes: h44.total_bytes },
  repositories: {
    arena: { head: h45m.arena.head, bundle: h45m.arena.bundle, bytes: h45m.arena.bytes, sha256: h45m.arena.sha256 },
    core: { head: h45m.core.head, bundle: h45m.core.bundle, bytes: h45m.core.bytes, sha256: h45m.core.sha256 },
  },
  releases: h46.releases,
  integrity: { checked_files: h48.checked_files, issues: h48.issues, overall_digest_sha256: h48.overall_digest_sha256 },
  restore_drill_checks: h47.checks,
};
writeJson(manifestPath(vault, "H49"), index);
const md = [
  "# 3lowball local preservation vault — index",
  "",
  `Generated: ${index.generated_at}`,
  "",
  "| Harness | Purpose | Status |",
  "|---|---|---|",
  "| H44 Evidence Vault | Evidence docs + receipts copied with SHA-256 manifest | " + h44.status + " |",
  "| H45 Repository backup | git bundle --all of arena + core, verified | " + h45.status + " |",
  "| H46 Release assets backup | release artifacts + SHA256SUMS verification | " + h46.status + " |",
  "| H47 Restore drill | clone from bundles, verify HEAD/evidence, run site tests | " + h47.status + " |",
  "| H48 Integrity report | re-hash every vault file against manifests | " + h48.status + " |",
  "",
  `- Evidence files: ${h44.files} (${h44.total_bytes} bytes)`,
  `- Repo bundles: arena ${h45m.arena.head} (${h45m.arena.bytes} B), core ${h45m.core.head} (${h45m.core.bytes} B)`,
  `- Releases archived: ${Object.keys(h46.releases).join(", ")}`,
  `- Overall vault digest: ${h48.overall_digest_sha256}`,
  "",
  "Copy this vault directory to independent offline media; it is not uploaded anywhere.",
].join("\n") + "\n";
fs.writeFileSync(path.join(vault, "PRESERVATION-INDEX.md"), md);

ensureDir(path.join(ARENA, "artifacts", "preservation"));
// Deterministic redacted summary for the public repo (no local paths, no volatile timestamps or
// commit-dependent hashes — those live in the vault receipts/manifests).
const summary = {
  harness: "H44-H49",
  vault_location: "<HOME>/Python7/3lowball-vault (local, outside the public repository; override with LOWBALL_VAULT)",
  runs: runs.map((r) => ({ harness: r.id, status: r.status })),
  evidence_files: h44.files, evidence_bytes: h44.total_bytes,
  repositories: { arena: { bytes: h45m.arena.bytes }, core: { bytes: h45m.core.bytes } },
  releases: h46.releases,
  integrity: { checked_files: h48.checked_files, issues: h48.issues },
  restore_drill: { status: h47.status, checks: h47.checks.map((c) => ({ name: c.name, ok: c.ok })) },
  commands: ["node preservation/H49-run-all.mjs"],
};
writeJson(path.join(ARENA, "artifacts", "preservation", "H44-H49-summary.json"), summary);

const allPass = runs.every((r) => r.status === "PASS");
writeJson(receiptPath(vault, "H49"), { harness: "H49", name: "Preservation index", status: allPass ? "PASS" : "PARTIAL", generated_at: nowIso(), runs });
console.log(`H49 ${allPass ? "PASS" : "PARTIAL"} — ${runs.filter((r) => r.status === "PASS").length}/${runs.length} harnesses PASS`);
process.exitCode = allPass ? 0 : 1;
