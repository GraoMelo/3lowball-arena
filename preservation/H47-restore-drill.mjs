// H47 — Restore drill: clone both repos from the vault bundles into a temp dir, verify HEAD,
// verify restored evidence files against the H44 manifest and run site regression tests.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { vaultDir, manifestPath, writeJson, receiptPath, nowIso, sha256File, redact } from "./lib.mjs";

const vault = vaultDir();
const h44 = JSON.parse(fs.readFileSync(manifestPath(vault, "H44"), "utf8"));
const h45 = JSON.parse(fs.readFileSync(manifestPath(vault, "H45"), "utf8"));
const checks = [];
const rec = (name, ok, detail = "") => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lowball-restore-"));
try {
  const arenaDir = path.join(tmp, "arena");
  // autocrlf=false: restore exact blob bytes so evidence hashes match the manifest on Windows too.
  const c1 = spawnSync("git", ["-c", "core.autocrlf=false", "clone", "--quiet", path.join(vault, h45.arena.bundle), arenaDir], { encoding: "utf8" });
  rec("restore arena repo from bundle (git clone)", c1.status === 0, (c1.stderr || "").trim().slice(0, 160) || "ok");
  if (c1.status === 0) {
    const head1 = spawnSync("git", ["-C", arenaDir, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
    rec("restored arena HEAD matches backup", head1 === h45.arena.head, head1.slice(0, 12));
    const arenaEntries = h44.entries.filter((e) => e.repo === "arena");
    let missing = 0, mismatch = 0;
    for (const e of arenaEntries) {
      const p = path.join(arenaDir, e.source_rel);
      if (!fs.existsSync(p)) { missing++; continue; }
      if (sha256File(p) !== e.sha256) mismatch++;
    }
    rec("restored arena evidence files match H44 manifest", missing === 0 && mismatch === 0, `${arenaEntries.length} files, missing=${missing}, mismatch=${mismatch}`);
    const t1 = spawnSync(process.execPath, ["tests/viewer.test.mjs"], { cwd: arenaDir, encoding: "utf8" });
    rec("restored arena: node tests/viewer.test.mjs", t1.status === 0, (t1.stdout || "").trim().slice(0, 80));
    const t2 = spawnSync(process.execPath, ["--test", "tests/browser-analysis.test.mjs", "tests/diagnostic-engine.test.mjs"], { cwd: arenaDir, encoding: "utf8" });
    const out2 = (t2.stdout || "") + (t2.stderr || "");
    rec("restored arena: node --test browser-analysis + diagnostic-engine", t2.status === 0, (out2.match(/pass \d+|fail \d+/g) || []).join(" ").slice(0, 80));
  }
  const coreDir = path.join(tmp, "core");
  const c2 = spawnSync("git", ["-c", "core.autocrlf=false", "clone", "--quiet", path.join(vault, h45.core.bundle), coreDir], { encoding: "utf8" });
  rec("restore core repo from bundle (git clone)", c2.status === 0, (c2.stderr || "").trim().slice(0, 160) || "ok");
  if (c2.status === 0) {
    const head2 = spawnSync("git", ["-C", coreDir, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
    rec("restored core HEAD matches backup", head2 === h45.core.head, head2.slice(0, 12));
    const ok = fs.existsSync(path.join(coreDir, "docs", "development", "spec", "001-v0.5.md")) && fs.existsSync(path.join(coreDir, "LICENSE")) && fs.existsSync(path.join(coreDir, "src", "lowball", "__init__.py"));
    rec("restored core contains spec, LICENSE and src/lowball", ok);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
const failed = checks.filter((c) => !c.ok);
const status = failed.length === 0 ? "PASS" : "FAIL";
writeJson(receiptPath(vault, "H47"), {
  harness: "H47", name: "Restore drill from backup", status, generated_at: nowIso(), checks,
  limitations: ["Core test suite not re-executed in the drill (git-level + file presence verification only); site regression tests were run in the restored clone.", "Restore validates that backups are usable; it does not test off-machine media."],
});
console.log(`H47 ${status}: ${checks.length - failed.length}/${checks.length} checks`);
process.exitCode = failed.length ? 1 : 0;
