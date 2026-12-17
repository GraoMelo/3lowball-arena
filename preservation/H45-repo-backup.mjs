// H45 — Independent repository backup: git bundle --all for both repos into the local vault,
// plus bundle verification and ref/HEAD records.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ARENA, CORE, vaultDir, ensureDir, sha256File, writeJson, git, redact, nowIso, receiptPath, manifestPath, sha256Text } from "./lib.mjs";

const vault = vaultDir();
const reposDir = path.join(vault, "repos");
ensureDir(reposDir);

function backup(name, repo) {
  const file = path.join(reposDir, `${name}.bundle`);
  if (fs.existsSync(file)) fs.rmSync(file);
  const create = spawnSync("git", ["-C", repo, "bundle", "create", file, "--all"], { encoding: "utf8" });
  if (create.status !== 0) return { name, repo: redact(repo), ok: false, error: (create.stderr || create.stdout || "").trim() };
  const verify = spawnSync("git", ["-C", repo, "bundle", "verify", file], { encoding: "utf8" });
  const verifyOut = `${verify.stdout || ""}${verify.stderr || ""}`.trim();
  const refs = git(repo, ["for-each-ref", "--format=%(refname) %(objectname)"]).split(/\r?\n/).filter(Boolean);
  return {
    name, head: git(repo, ["rev-parse", "HEAD"]), refs,
    bundle: `repos/${name}.bundle`, bytes: fs.statSync(file).size, sha256: sha256File(file),
    verify_exit: verify.status, verify_ok: verify.status === 0, verify_output: verifyOut.split(/\r?\n/).slice(-3).join(" | "),
  };
}

const arena = backup("arena", ARENA);
const core = backup("core", CORE);
const ok = arena.ok !== false && core.ok !== false && arena.verify_ok && core.verify_ok;
const manifest = { harness: "H45", name: "Independent repository backup", generated_at: nowIso(), vault: redact(vault), arena, core };
writeJson(manifestPath(vault, "H45"), manifest);
const status = ok ? "PASS" : "FAIL";
writeJson(receiptPath(vault, "H45"), { harness: "H45", name: "Independent repository backup", status, generated_at: nowIso(), arena: { head: arena.head, bundle_sha256: arena.sha256, bytes: arena.bytes, verify_ok: arena.verify_ok }, core: { head: core.head, bundle_sha256: core.sha256, bytes: core.bytes, verify_ok: core.verify_ok }, limitations: ["Bundles are local-only; copy the vault to independent media for off-machine backup."] });
console.log(`H45 ${status}: arena ${arena.head?.slice(0, 7)} (${arena.bytes} B, verify=${arena.verify_ok}); core ${core.head?.slice(0, 7)} (${core.bytes} B, verify=${core.verify_ok})`);
process.exitCode = ok ? 0 : 1;
