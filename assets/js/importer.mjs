// H53/H54 — project importer (classification, safe ZIP/TAR.GZ readers, public GitHub import).
// Security: imported content is never executed or installed; excluded files are never read;
// archive paths and sizes are validated; no credentials, no redirects.
export const IMPORT_LIMITS = Object.freeze({
  files: 240, fileBytes: 262_144, totalBytes: 6 * 1024 * 1024,
  archiveBytes: 24 * 1024 * 1024, decompressedBytes: 32 * 1024 * 1024,
  archiveEntries: 1500, githubFiles: 240, githubFileBytes: 262_144, githubTotalBytes: 6 * 1024 * 1024,
  githubConcurrency: 4,
});

// H66 — explicit ignore reasons (every ignored file belongs to exactly one reason).
export const IGNORE_REASONS = Object.freeze({
  security_exclusion: "Security exclusion (credentials / private keys / env files)",
  virtual_environment: "Virtual environment",
  cache: "Cache directory",
  generated_artifact: "Generated artifact",
  unsupported_format: "Unsupported format",
  size_limit: "Size limit",
  user_exclusion: "User exclusion",
  irrelevant_asset: "Irrelevant project asset",
});

export class ImportError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const VENV_DIRS = new Set([".venv", "venv", "env", "virtualenv", ".virtualenv"]);
const CACHE_DIRS = new Set(["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", ".nox", ".cache", ".hypothesis"]);
const GENERATED_DIRS = new Set(["dist", "build", ".eggs", "htmlcov", ".coverage"]);
const IRRELEVANT_DIRS = new Set([".git", ".hg", ".svn", ".idea", ".vscode", "node_modules", ".github"]);
const SECURITY_FILES = [
  /^\.env(\.|$)/i, /\.pem$/i, /\.key$/i, /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, /^\.npmrc$/i, /^\.pypirc$/i,
  /credential/i, /secret/i, /\.(p12|pfx|jks|keystore)$/i, /^\.netrc$/i,
];
const GENERATED_FILE_RE = /\.(pyc|pyo|o|obj|a|lib|class|jar|whl|egg|log)$/i;
const PY_EXT = new Set([".py", ".pyw"]);
const STUB_EXT = new Set([".pyi"]);
const CYTHON_EXT = new Set([".pyx", ".pxd"]);
const COMPILED_EXT = new Set([".so", ".pyd", ".dll", ".dylib", ".dSYM"]);
const CONFIG_EXT = new Set([".json", ".yaml", ".yml", ".toml", ".ini", ".cfg"]);
const IRRELEVANT_EXT = new Set([".md", ".rst", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".webp", ".pdf", ".mp4", ".mov", ".woff", ".woff2", ".ttf"]);
const KNOWN_NAMES = new Map([
  ["pyproject.toml", "packaging"], ["setup.py", "packaging"], ["setup.cfg", "packaging"],
  ["pipfile", "packaging"], ["uv.lock", "packaging"], ["poetry.lock", "packaging"],
  ["tox.ini", "config"], ["pytest.ini", "config"], ["dockerfile", "config"], ["makefile", "config"],
]);

export function normalizePath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/");
}

/** Validate an archive/member path: rejects absolute paths, drive letters, '..' traversal, NUL, control chars. */
export function isSafeArchivePath(raw) {
  if (typeof raw !== "string" || !raw || raw.includes("\0")) return false;
  if (/[\x00-\x1f]/.test(raw)) return false;
  const p = raw.replace(/\\/g, "/");
  if (p.startsWith("/")) return false;
  if (/^[A-Za-z]:/.test(p)) return false;
  const segs = p.split("/");
  if (segs.some((s) => s === "..")) return false;
  return true;
}

export function classifyPath(rawPath) {
  const path = normalizePath(rawPath);
  const lower = path.toLowerCase();
  const base = lower.split("/").pop();
  const parts = lower.split("/").filter(Boolean);
  const ext = base.includes(".") ? "." + base.split(".").pop() : "";
  const dirs = parts.slice(0, -1);
  const ignored = (category, ignoreReason, reason) => ({ path, category, excluded: true, ignored: true, supported: false, analyze: null, metadataOnly: false, ignoreReason, reason });

  if (dirs.some((d) => VENV_DIRS.has(d))) return ignored("excluded", "virtual_environment", "virtual environment directory excluded by default");
  if (dirs.some((d) => CACHE_DIRS.has(d))) return ignored("excluded", "cache", "cache directory excluded by default");
  if (dirs.some((d) => GENERATED_DIRS.has(d) || d.endsWith(".egg-info"))) return ignored("excluded", "generated_artifact", "build/generated directory excluded by default");
  if (dirs.some((d) => IRRELEVANT_DIRS.has(d))) return ignored("excluded", "irrelevant_asset", "VCS/IDE/dependency-install directory excluded by default");
  if (SECURITY_FILES.some((re) => re.test(path) || re.test(base))) return ignored("excluded", "security_exclusion", "credential/private/env file excluded by default (never read)");
  if (GENERATED_FILE_RE.test(base)) return ignored("excluded", "generated_artifact", "generated artifact excluded by default");
  if (KNOWN_NAMES.has(base)) {
    const category = KNOWN_NAMES.get(base);
    return { path, category, ext, supported: true, ignored: false, analyze: base === "setup.py" ? "python" : "manifest", metadataOnly: false, reason: category };
  }
  if (PY_EXT.has(ext)) return { path, category: "python", ext, supported: true, ignored: false, analyze: "python", metadataOnly: false, reason: "Python source" };
  if (STUB_EXT.has(ext)) return { path, category: "stub", ext, supported: true, ignored: false, analyze: "python", metadataOnly: false, reason: "Python type stub" };
  if (ext === ".ipynb") return { path, category: "notebook", ext, supported: true, ignored: false, analyze: "notebook", metadataOnly: false, reason: "Jupyter notebook" };
  if (CYTHON_EXT.has(ext)) return { path, category: "cython", ext, supported: true, ignored: false, analyze: "python", metadataOnly: false, reason: "Cython source (approximate lexical pre-screen)" };
  if (COMPILED_EXT.has(ext)) return { path, category: "compiled", ext, supported: true, ignored: false, analyze: null, metadataOnly: true, reason: "compiled extension (metadata only, never loaded)" };
  if (base === "requirements.txt" || /^requirements[\w.-]*\.txt$/.test(base) || /^(pipfile|constraints)[\w.-]*\.txt$/.test(base)) {
    return { path, category: "packaging", ext, supported: true, ignored: false, analyze: "manifest", metadataOnly: false, reason: "dependency manifest" };
  }
  if (base.startsWith("requirements") && ext === ".txt") return { path, category: "packaging", ext, supported: true, ignored: false, analyze: "manifest", metadataOnly: false, reason: "dependency manifest" };
  if (CONFIG_EXT.has(ext)) return { path, category: "config", ext, supported: true, ignored: false, analyze: "manifest", metadataOnly: false, reason: "project configuration" };
  if (IRRELEVANT_EXT.has(ext) || ext === ".txt") return ignored("unsupported", "irrelevant_asset", "documentation/media/text asset excluded as irrelevant");
  return ignored("unsupported", "unsupported_format", "unsupported file format");
}

// ---------- dependency / manifest metadata (best-effort, non-executing) ----------
export function parseManifest(descriptor, text) {
  const path = descriptor.path.toLowerCase();
  const out = { dependencies: [], requiresPython: null, metadata: {} };
  const pushDep = (spec, source) => {
    const name = String(spec).trim().split(/[\s<>=!~;\[@]/)[0];
    if (name && /^[A-Za-z0-9_.-]+$/.test(name)) out.dependencies.push({ name, spec: String(spec).trim().slice(0, 120), source });
  };
  try {
    if (path.endsWith("pyproject.toml")) {
      const name = text.match(/^\s*name\s*=\s*["']([^"']+)["']/m); if (name) out.metadata.project = name[1];
      const rp = text.match(/requires-python\s*=\s*["']([^"']+)["']/); if (rp) out.requiresPython = rp[1];
      const depsBlock = text.match(/^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m);
      if (depsBlock) for (const m of depsBlock[1].matchAll(/["']([^"']+)["']/g)) pushDep(m[1], "pyproject.toml dependencies");
      for (const m of text.matchAll(/^\s*([A-Za-z0-9_-]+)\s*=\s*\[([\s\S]*?)\]/gm)) {
        if (m[1] === "dependencies") continue;
        if (/optional/i.test(m[1])) for (const s of m[2].matchAll(/["']([^"']+)["']/g)) pushDep(s[1], `pyproject.toml ${m[1]}`);
      }
    } else if (path.endsWith("requirements.txt") || /(^|\/)requirements[\w.-]*\.txt$/.test(path)) {
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/#.*$/, "").trim();
        if (!line || /^[-.]/.test(line)) continue;
        pushDep(line, "requirements");
      }
    } else if (path.endsWith("setup.cfg")) {
      const m = text.match(/\[options\][\s\S]*?install_requires\s*=\s*([\s\S]*?)(?:\n\[|\n\w+\s*=|$)/);
      if (m) for (const l of m[1].split(/\r?\n/)) { const t = l.trim(); if (t && !t.startsWith("#")) pushDep(t, "setup.cfg install_requires"); }
      const rp = text.match(/python_requires\s*=\s*(.+)/); if (rp) out.requiresPython = rp[1].trim();
      const n = text.match(/^\s*name\s*=\s*(.+)/m); if (n) out.metadata.project = n[1].trim();
    } else if (path.endsWith("setup.py")) {
      const m = text.match(/install_requires\s*=\s*\[([\s\S]*?)\]/);
      if (m) for (const s of m[1].matchAll(/["']([^"']+)["']/g)) pushDep(s[1], "setup.py install_requires");
      const rp = text.match(/python_requires\s*=\s*["']([^"']+)["']/); if (rp) out.requiresPython = rp[1];
    } else if (path.endsWith("pipfile")) {
      let section = "";
      for (const line of text.split(/\r?\n/)) {
        const h = line.match(/^\s*\[([^\]]+)\]/); if (h) { section = h[1]; continue; }
        if (section === "packages" || section === "dev-packages") {
          const d = line.match(/^\s*["']?([A-Za-z0-9_.-]+)["']?\s*=/); if (d) pushDep(d[1], `Pipfile ${section}`);
        }
      }
    } else if (path.endsWith("poetry.lock") || path.endsWith("uv.lock")) {
      // Capture resolved lockfile versions when the name/version pair appears in the same block.
      const blocks = text.split(/\[\[package\]\]/).slice(1);
      let found = 0;
      for (const b of blocks) {
        const nm = b.match(/^\s*name\s*=\s*["']([^"']+)["']/m); const vm = b.match(/^\s*version\s*=\s*["']([^"']+)["']/m);
        if (nm && vm) { out.dependencies.push({ name: nm[1], spec: `${nm[1]}==${vm[1]}`, version: vm[1], source: path.split("/").pop() }); found++; }
      }
      if (!found) for (const m of text.matchAll(/^\s*name\s*=\s*["']([^"']+)["']/gm)) out.dependencies.push({ name: m[1], spec: m[1], source: path.split("/").pop() });
    } else if (path.endsWith("package.json")) {
      try { const j = JSON.parse(text); for (const sec of ["dependencies", "devDependencies"]) if (j[sec] && typeof j[sec] === "object") for (const k of Object.keys(j[sec])) out.dependencies.push({ name: k, spec: `${k}@${j[sec][k]}`, source: `package.json ${sec}` }); } catch { /* invalid JSON is reported as warning elsewhere */ }
    }
  } catch { /* best-effort parsing; never fatal */ }
  return out;
}

// ---------- ZIP (stored/deflate) ----------
const u16 = (dv, o) => dv.getUint16(o, true);
const u32 = (dv, o) => dv.getUint32(o, true);

export function openZip(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22) throw new ImportError("INVALID_ARCHIVE", "ZIP archive is truncated or not a ZIP file.");
  let eocd = -1;
  const min = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= min; i--) if (u32(dv, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ImportError("INVALID_ARCHIVE", "ZIP end-of-central-directory not found (malformed archive).");
  const disk = u16(dv, eocd + 4), cdDisk = u16(dv, eocd + 6), entriesDisk = u16(dv, eocd + 8), total = u16(dv, eocd + 10);
  const cdSize = u32(dv, eocd + 12), cdOffset = u32(dv, eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || entriesDisk !== total) throw new ImportError("INVALID_ARCHIVE", "Multi-disk ZIP archives are not supported.");
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ImportError("INVALID_ARCHIVE", "ZIP64 archives are not supported by this importer.");
  if (cdOffset + cdSize > bytes.length) throw new ImportError("INVALID_ARCHIVE", "ZIP central directory is out of bounds.");
  if (total > IMPORT_LIMITS.archiveEntries) throw new ImportError("ARCHIVE_TOO_LARGE", `ZIP has ${total} entries (limit ${IMPORT_LIMITS.archiveEntries}).`);
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < total; i++) {
    if (p + 46 > cdOffset + cdSize || u32(dv, p) !== 0x02014b50) throw new ImportError("INVALID_ARCHIVE", "Malformed ZIP central directory entry.");
    const flags = u16(dv, p + 8), method = u16(dv, p + 10);
    const compSize = u32(dv, p + 20), uncompSize = u32(dv, p + 24);
    const nameLen = u16(dv, p + 28), extraLen = u16(dv, p + 30), commentLen = u16(dv, p + 32);
    const localOffset = u32(dv, p + 42);
    const nameBytes = bytes.subarray(p + 46, p + 46 + nameLen);
    const name = new TextDecoder("utf-8").decode(nameBytes);
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x1) throw new ImportError("INVALID_ARCHIVE", "Encrypted ZIP entries are not supported.");
    if (!isSafeArchivePath(name)) throw new ImportError("UNSAFE_ARCHIVE_PATH", `Unsafe path in archive: ${name.slice(0, 80)}`);
    const isDir = name.endsWith("/");
    entries.push({ path: name, isDir, method, flags, compSize, uncompSize, localOffset });
  }
  async function read(entry) {
    if (entry.isDir) return new Uint8Array(0);
    if (entry.method !== 0 && entry.method !== 8) throw new ImportError("INVALID_ARCHIVE", `Unsupported ZIP compression method (${entry.method}) for ${entry.path}`);
    const lo = entry.localOffset;
    if (lo + 30 > bytes.length || u32(dv, lo) !== 0x04034b50) throw new ImportError("INVALID_ARCHIVE", `Malformed ZIP local header for ${entry.path}`);
    const nameLen = u16(dv, lo + 26), extraLen = u16(dv, lo + 28);
    const start = lo + 30 + nameLen + extraLen;
    if (start + entry.compSize > bytes.length) throw new ImportError("INVALID_ARCHIVE", `ZIP entry data out of bounds: ${entry.path}`);
    const comp = bytes.subarray(start, start + entry.compSize);
    if (entry.uncompSize > IMPORT_LIMITS.decompressedBytes) throw new ImportError("ARCHIVE_TOO_LARGE", `Entry too large when decompressed: ${entry.path}`);
    if (entry.method === 0) {
      if (entry.compSize !== entry.uncompSize && entry.uncompSize !== 0) throw new ImportError("INVALID_ARCHIVE", `Stored entry size mismatch: ${entry.path}`);
      return comp.slice();
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(comp).catch(() => {});
    writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = []; let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > entry.uncompSize && entry.uncompSize > 0 || total > IMPORT_LIMITS.decompressedBytes) throw new ImportError("ARCHIVE_TOO_LARGE", `Expanded size exceeds limit: ${entry.path}`);
        chunks.push(value);
      }
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError("INVALID_ARCHIVE", `Corrupt compressed data in ${entry.path}`);
    }
    const out = new Uint8Array(total); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.byteLength; }
    return out;
  }
  return { entries, read };
}

// ---------- TAR.GZ (source distributions) ----------
export async function parseTarGz(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new ImportError("INVALID_ARCHIVE", "Not a gzip archive.");
  let tar;
  try {
    const ds = new DecompressionStream("gzip");
    const writer = ds.writable.getWriter();
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > IMPORT_LIMITS.decompressedBytes) throw new ImportError("ARCHIVE_TOO_LARGE", "Decompressed archive exceeds limit.");
      chunks.push(value);
    }
    tar = new Uint8Array(total); let o = 0;
    for (const c of chunks) { tar.set(c, o); o += c.byteLength; }
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError("INVALID_ARCHIVE", "Corrupt gzip stream.");
  }
  const entries = [];
  let pos = 0;
  const dec = new TextDecoder("utf-8");
  const str = (from, len) => { const seg = tar.subarray(from, from + len); const z = seg.indexOf(0); return dec.decode(z >= 0 ? seg.subarray(0, z) : seg); };
  while (pos + 512 <= tar.length) {
    const name = str(pos, 100);
    if (!name) { if (tar[pos] === 0) break; pos += 512; continue; }
    const prefix = str(pos + 345, 155);
    const full = prefix ? `${prefix}/${name}` : name;
    const sizeField = dec.decode(tar.subarray(pos + 124, pos + 136)).replace(/[^0-7]/g, "") || "0";
    const size = parseInt(sizeField, 8);
    const type = String.fromCharCode(tar[pos + 156] || 48);
    if (!Number.isFinite(size) || size < 0 || pos + 512 + size > tar.length) throw new ImportError("INVALID_ARCHIVE", "Malformed tar entry (bad size).");
    if (!isSafeArchivePath(full)) throw new ImportError("UNSAFE_ARCHIVE_PATH", `Unsafe path in archive: ${full.slice(0, 80)}`);
    if (type === "2" || type === "1") throw new ImportError("INVALID_ARCHIVE", "Archive contains links, which are not supported.");
    if (type === "x" || type === "g") { pos += 512 + Math.ceil(size / 512) * 512; continue; }
    if (type === "0" || type === "\0" || type === "5") entries.push({ path: full, isDir: type === "5" || full.endsWith("/"), size: type === "5" ? 0 : size, dataOffset: pos + 512 });
    if (entries.length > IMPORT_LIMITS.archiveEntries) throw new ImportError("ARCHIVE_TOO_LARGE", "Archive has too many entries.");
    pos += 512 + Math.ceil(size / 512) * 512;
  }
  if (!entries.length) throw new ImportError("INVALID_ARCHIVE", "Archive contains no files.");
  return { entries, read: async (e) => e.isDir ? new Uint8Array(0) : tar.slice(e.dataOffset, e.dataOffset + e.size) };
}

// ---------- GitHub public repository import (no credentials) ----------
export function parseGithubUrl(input) {
  const s = String(input || "").trim();
  let m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^\s#?]+))?\/?$/i);
  if (!m) m = s.match(/^([A-Za-z0-9-]{1,39})\/([-A-Za-z0-9_.]{1,100})$/);
  if (!m) throw new ImportError("BAD_URL", "Enter a public GitHub repository URL like https://github.com/owner/repo");
  const owner = m[1], repo = m[2].replace(/\.git$/i, "");
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^[-A-Za-z0-9_.]{1,100}$/.test(repo)) throw new ImportError("BAD_URL", "Invalid GitHub owner or repository name.");
  return { owner, repo, ref: m[3] || null };
}

const GITHUB_RATE_LIMIT_RETRIES = 2;
const MAX_RATE_LIMIT_WAIT_MS = 60_000;

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new ImportError("CANCELLED", "Cancelled.")); return; }
    const onAbort = () => { clearTimeout(timer); reject(new ImportError("CANCELLED", "Cancelled.")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function rateLimitDelayMs(res, now = Date.now()) {
  const retryAfter = res.headers.get("Retry-After");
  if (retryAfter != null) {
    const trimmed = retryAfter.trim();
    if (/^\d+$/.test(trimmed)) return Math.max(1000, Number(trimmed) * 1000);
    const when = Date.parse(trimmed);
    if (Number.isFinite(when)) return Math.max(1000, when - now);
  }
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  if (Number.isFinite(reset) && reset > 0) return Math.max(1000, reset * 1000 - now);
  return 60_000;
}

/** Retry only on 429 or on 403 carrying rate-limit headers; other 403 responses fail closed. */
export function isRetryableRateLimit(res) {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  const remaining = res.headers.get("x-ratelimit-remaining");
  const retryAfter = res.headers.get("Retry-After");
  const reset = res.headers.get("x-ratelimit-reset");
  if (remaining === "0" || retryAfter != null) return true;
  // GitHub normally sends x-ratelimit-reset on every response; trust it only when remaining is absent.
  return reset != null && remaining == null;
}

function rateLimitMessage(res, now = Date.now()) {
  const remaining = res.headers.get("x-ratelimit-remaining");
  const waitMs = rateLimitDelayMs(res, now);
  const waitMin = waitMs > 0 ? Math.max(1, Math.ceil(waitMs / 60000)) : null;
  const why = (res.status === 429 || remaining === "0") ? "rate limit reached" : "rate limit or access restriction";
  return `GitHub ${why}${waitMin ? ` (try again in ~${waitMin} min)` : ""}. Use ZIP import instead.`;
}

async function runPool(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  let failure = null;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    for (;;) {
      if (failure) return;
      const index = next++;
      if (index >= items.length) return;
      try { results[index] = await task(items[index], index); }
      catch (error) { if (!failure) failure = error; return; }
    }
  });
  await Promise.all(workers);
  if (failure) throw failure;
  return results;
}

export async function importGithub(input, {
  signal, onEvent = () => {}, fetchImpl = fetch, limits = IMPORT_LIMITS,
  sleep = defaultSleep, now = Date.now,
} = {}) {
  const { owner, repo, ref } = parseGithubUrl(input);
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const headers = { Accept: "application/vnd.github+json" };
  const fetchWithRateLimit = async (url, init = {}, localSignal = signal) => {
    for (let attempt = 0; ; attempt++) {
      if (localSignal?.aborted || signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      let res;
      try { res = await fetchImpl(url, { ...init, credentials: "omit", redirect: "error", cache: "no-store", signal: localSignal ?? signal }); }
      catch (e) {
        if (localSignal?.aborted || signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
        throw e;
      }
      if (!isRetryableRateLimit(res)) return res;
      if (attempt >= GITHUB_RATE_LIMIT_RETRIES) {
        void res.body?.cancel().catch(() => {});
        throw new ImportError("RATE_LIMIT", rateLimitMessage(res, now()));
      }
      const wait = rateLimitDelayMs(res, now());
      void res.body?.cancel().catch(() => {});
      if (wait > MAX_RATE_LIMIT_WAIT_MS) throw new ImportError("RATE_LIMIT", rateLimitMessage(res, now()));
      await sleep(wait, localSignal);
    }
  };
  const get = async (url, type = "json") => {
    if (signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    let res;
    try { res = await fetchWithRateLimit(url, { headers }); }
    catch (e) {
      if (e instanceof ImportError) throw e;
      if (signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      throw new ImportError("NETWORK", "GitHub could not be reached from this browser.");
    }
    if (res.status === 404) {
      void res.body?.cancel().catch(() => {});
      throw new ImportError("NOT_FOUND", "Repository not found or not public. Private repositories are not supported.");
    }
    if (res.status === 403 || res.status === 429) {
      void res.body?.cancel().catch(() => {});
      // 403/429 without retryable rate-limit headers fail closed; no retry loop.
      throw new ImportError("RATE_LIMIT", rateLimitMessage(res, now()));
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new ImportError("NETWORK", `GitHub request failed (HTTP ${res.status}).`);
    }
    return type === "text" ? res.text() : res.json();
  };
  onEvent({ type: "github", phase: "repo" });
  const info = await get(api);
  const branch = ref || info.default_branch;
  const commit = await get(`${api}/commits/${encodeURIComponent(branch)}`);
  const sha = commit?.sha;
  const treeSha = commit?.commit?.tree?.sha;
  if (!sha || !treeSha) throw new ImportError("NETWORK", "GitHub returned an unexpected revision payload.");
  onEvent({ type: "github", phase: "tree" });
  const tree = await get(`${api}/git/trees/${treeSha}?recursive=1`);
  const blobs = (tree.tree || []).filter((e) => e.type === "blob" && typeof e.path === "string").map((e) => ({ path: e.path, size: Number(e.size) || 0 }));
  const metadata = [];
  let skipped = 0, excluded = 0, truncated = !!tree.truncated;
  const skippedList = [], excludedList = [];
  const supported = [];
  for (const b of blobs) {
    const c = classifyPath(b.path);
    if (c.excluded) { excluded++; excludedList.push({ path: c.path, size: b.size, reason: c.reason, reasonCode: c.ignoreReason || "irrelevant_asset" }); continue; }
    if (!c.supported) { skipped++; skippedList.push({ path: c.path, size: b.size, reason: c.reason, reasonCode: c.ignoreReason || "unsupported_format" }); continue; }
    if (c.category === "compiled") { metadata.push({ ...b, ...c }); continue; }
    if (b.size > limits.githubFileBytes) { skipped++; skippedList.push({ path: c.path, size: b.size, reason: `exceeds per-file limit (${limits.githubFileBytes} B)`, reasonCode: "size_limit" }); truncated = true; continue; }
    supported.push({ ...b, ...c });
  }
  supported.sort((a, b) => a.path.localeCompare(b.path));
  const selected = [];
  let plannedBytes = 0;
  for (const entry of supported) {
    if (signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    if (selected.length >= limits.githubFiles) {
      truncated = true; skipped++;
      skippedList.push({ path: entry.path, size: entry.size, reason: `exceeds GitHub file count limit (${limits.githubFiles})`, reasonCode: "size_limit" });
      continue;
    }
    if (plannedBytes + entry.size > limits.githubTotalBytes) {
      truncated = true; skipped++;
      skippedList.push({ path: entry.path, size: entry.size, reason: `exceeds GitHub total size limit (${limits.githubTotalBytes} B)`, reasonCode: "size_limit" });
      continue;
    }
    selected.push(entry);
    plannedBytes += entry.size;
  }
  const concurrency = Math.max(1, Math.min(4, Number.isInteger(limits.githubConcurrency) ? limits.githubConcurrency : 4));
  const localController = new AbortController();
  const onOuterAbort = () => localController.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) throw new ImportError("CANCELLED", "Cancelled.");
    signal.addEventListener("abort", onOuterAbort, { once: true });
  }
  const fetchFileText = async (entry, localSignal) => {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${entry.path.split("/").map(encodeURIComponent).join("/")}`;
    try {
      const r = await fetchWithRateLimit(rawUrl, {}, localSignal);
      if (!r.ok) { void r.body?.cancel().catch(() => {}); throw new Error(`HTTP ${r.status}`); }
      return await r.text();
    } catch (e) {
      if (e instanceof ImportError) throw e;
      if (localSignal?.aborted || signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      // Fallback: GitHub contents API raw (still public, no credentials)
      const apiUrl = `${api}/contents/${entry.path.split("/").map(encodeURIComponent).join("/")}?ref=${sha}`;
      let r2;
      try { r2 = await fetchWithRateLimit(apiUrl, { headers: { Accept: "application/vnd.github.raw" } }, localSignal); }
      catch (err) {
        if (err instanceof ImportError) throw err;
        if (localSignal?.aborted || signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
        throw new ImportError("NETWORK", "GitHub file download failed.");
      }
      if (r2.status === 403 || r2.status === 429) {
        void r2.body?.cancel().catch(() => {});
        throw new ImportError("RATE_LIMIT", rateLimitMessage(r2, now()));
      }
      if (!r2.ok) { void r2.body?.cancel().catch(() => {}); throw new ImportError("NETWORK", "GitHub file download failed."); }
      return await r2.text();
    }
  };
  let texts;
  try {
    texts = await runPool(selected, concurrency, async (entry) => {
      if (localController.signal.aborted || signal?.aborted) throw new ImportError("CANCELLED", "Cancelled.");
      onEvent({ type: "github", phase: "file", path: entry.path });
      try { return await fetchFileText(entry, localController.signal); }
      catch (e) {
        localController.abort();
        throw e;
      }
    });
  } finally {
    signal?.removeEventListener("abort", onOuterAbort);
  }
  const encoder = new TextEncoder();
  const files = [];
  let total = 0;
  for (let i = 0; i < selected.length; i++) {
    const entry = selected[i];
    const text = texts[i];
    const byteLength = encoder.encode(text).byteLength;
    if (byteLength > limits.githubFileBytes) {
      truncated = true; skipped++;
      skippedList.push({ path: entry.path, size: entry.size, reason: `exceeds per-file limit (${limits.githubFileBytes} B)`, reasonCode: "size_limit" });
      continue;
    }
    total += byteLength;
    files.push({ path: entry.path, text, descriptor: entry });
  }
  return { meta: { owner, repo, ref: branch, commit: sha, url: `https://github.com/${owner}/${repo}`, defaultBranch: info.default_branch, treeTruncated: !!tree.truncated }, files, metadata, skipped, excluded, skippedList, excludedList, truncated };
}
