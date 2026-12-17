// Shared helpers for preservation harnesses H44–H49. Vault lives outside the public repo:
// default C:\Users\<user>\Python7\3lowball-vault (override with LOWBALL_VAULT env var).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ARENA = path.resolve(HERE, "..");
export const CORE = path.resolve(ARENA, "..", "Py_Triple-Lowball");

export function vaultDir() { return process.env.LOWBALL_VAULT || path.join(os.homedir(), "Python7", "3lowball-vault"); }
export function sha256File(p) { return createHash("sha256").update(fs.readFileSync(p)).digest("hex"); }
export function sha256Text(s) { return createHash("sha256").update(s, "utf8").digest("hex"); }
export function redact(p) {
  const h = os.homedir();
  return String(p).split(h).join("<HOME>").split(h.replace(/\\/g, "/")).join("<HOME>");
}
export function nowIso() { return new Date().toISOString(); }
export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
export function listFiles(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(full, base));
    else if (e.isFile()) out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}
export function writeJson(p, obj) { ensureDir(path.dirname(p)); fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n"); }
export function copyWithHash(src, dst) {
  ensureDir(path.dirname(dst));
  fs.copyFileSync(src, dst);
  return { bytes: fs.statSync(dst).size, sha256: sha256File(dst) };
}
export function git(repo, args) { return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim(); }
export function receiptPath(vault, id) { return path.join(vault, "receipts", `${id}-receipt.json`); }
export function manifestPath(vault, id) { return path.join(vault, "manifests", `${id}-manifest.json`); }
