// H44 — Local Evidence Vault: copy site/core evidence docs + receipts into a local vault
// outside the public repo, with a SHA-256 manifest and verification. Public repo stays clean.
import fs from "node:fs";
import path from "node:path";
import { ARENA, CORE, vaultDir, ensureDir, listFiles, sha256File, writeJson, copyWithHash, git, redact, nowIso, receiptPath, manifestPath, sha256Text } from "./lib.mjs";

const vault = vaultDir();
// Fresh snapshot: remove stale files from previous runs so manifest == vault content.
fs.rmSync(path.join(vault, "evidence"), { recursive: true, force: true });
ensureDir(path.join(vault, "evidence"));
const entries = [];
const tracked = {
  arena: new Set(git(ARENA, ["ls-files"]).split(/\r?\n/).filter(Boolean)),
  core: new Set(git(CORE, ["ls-files"]).split(/\r?\n/).filter(Boolean)),
};
const posix = (p) => p.split(path.sep).join("/");

function addArenaDir(relDir) {
  const dir = path.join(ARENA, relDir);
  for (const rel of listFiles(dir)) {
    const sourceRel = posix(`${relDir}/${rel}`);
    if (!tracked.arena.has(sourceRel)) continue; // only evidence committed to the repo can be restored from its bundle
    const dst = path.join(vault, "evidence", "arena", sourceRel);
    const h = copyWithHash(path.join(ARENA, sourceRel), dst);
    entries.push({ repo: "arena", source_rel: sourceRel, vault_rel: `evidence/arena/${sourceRel}`, ...h });
  }
}
function addSingle(repo, base, relRaw) {
  const rel = posix(relRaw);
  if (!tracked[repo].has(rel)) return;
  const src = path.join(base, rel);
  if (!fs.existsSync(src)) return;
  const dst = path.join(vault, "evidence", repo, rel);
  const h = copyWithHash(src, dst);
  entries.push({ repo, source_rel: rel, vault_rel: `evidence/${repo}/${rel}`, ...h });
}

// Arena evidence (public site reports, E2E results, audit docs, design docs)
for (const d of ["docs/website", "artifacts/web-audit", "artifacts/website/functional-tests"]) addArenaDir(d);
for (const f of ["DESIGN.md", "BRAND.md", "README.md", "LICENSE"]) addSingle("arena", ARENA, f);

// Core evidence (read-only copies; core repo is not modified)
const harnessRoot = path.join(CORE, "artifacts", "harness");
if (fs.existsSync(harnessRoot)) {
  for (const d of fs.readdirSync(harnessRoot).filter((n) => /^H\d+$/.test(n)).sort()) {
    const rec = path.join("artifacts", "harness", d, "receipt.json");
    if (fs.existsSync(path.join(CORE, rec))) addSingle("core", CORE, rec);
  }
}
for (const f of ["FINAL-RELEASE.md", "LIMITATIONS.md", "RUN.md", "CHANGELOG.md", "docs/release-notes-v0.7.0-rc.1.md", "artifacts/harness/H25/FINAL-H15-H25.md"]) addSingle("core", CORE, f);
const specDir = path.join(CORE, "docs", "development", "spec");
if (fs.existsSync(specDir)) for (const f of fs.readdirSync(specDir).sort()) addSingle("core", CORE, `docs/development/spec/${f}`);

entries.sort((a, b) => a.vault_rel.localeCompare(b.vault_rel));
// verify by recomputing from disk
let bad = 0;
for (const e of entries) if (sha256File(path.join(vault, e.vault_rel)) !== e.sha256) bad++;

const manifest = {
  harness: "H44", name: "Local Evidence Vault", generated_at: nowIso(),
  vault: redact(vault),
  sources: { arena_head: git(ARENA, ["rev-parse", "HEAD"]), core_head: git(CORE, ["rev-parse", "HEAD"]) },
  counts: { files: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0), arena: entries.filter((e) => e.repo === "arena").length, core: entries.filter((e) => e.repo === "core").length },
  entries,
};
writeJson(manifestPath(vault, "H44"), manifest);
const status = bad === 0 && entries.length > 0 ? "PASS" : "FAIL";
const receipt = { harness: "H44", name: "Local Evidence Vault", status, generated_at: nowIso(), vault: redact(vault), files: entries.length, total_bytes: manifest.counts.bytes, verify_mismatches: bad, manifest_sha256: sha256Text(JSON.stringify(manifest)), limitations: ["Vault is local-only; to be independent from this machine it must be copied to offline media by the operator.", "Core evidence copied read-only from the private core repo; not published by the website."] };
writeJson(receiptPath(vault, "H44"), receipt);
console.log(`H44 ${status}: ${entries.length} files (${manifest.counts.bytes} bytes) → ${redact(vault)}; mismatches=${bad}`);
process.exitCode = status === "PASS" ? 0 : 1;
