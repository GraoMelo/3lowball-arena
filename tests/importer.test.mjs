// H53/H54 importer unit tests (node --test tests/importer.test.mjs)
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import { classifyPath, isSafeArchivePath, openZip, parseTarGz, parseManifest, parseGithubUrl, importGithub, ImportError, isRetryableRateLimit, rateLimitDelayMs } from "../assets/js/importer.mjs";

test("classifies supported formats, metadata-only and exclusions", () => {
  assert.equal(classifyPath("pkg/mod.py").category, "python");
  assert.equal(classifyPath("pkg/mod.py").analyze, "python");
  assert.equal(classifyPath("stub.pyi").category, "stub");
  assert.equal(classifyPath("nb.ipynb").analyze, "notebook");
  assert.equal(classifyPath("cy.pyx").category, "cython");
  assert.equal(classifyPath("pyproject.toml").category, "packaging");
  assert.equal(classifyPath("requirements-dev.txt").category, "packaging");
  assert.equal(classifyPath("Dockerfile").category, "config");
  assert.equal(classifyPath("config/settings.yaml").supported, true);
  const comp = classifyPath("pkg/ext.cpython-315-x86_64-linux-gnu.so");
  assert.equal(comp.category, "compiled"); assert.equal(comp.metadataOnly, true);
  assert.equal(classifyPath(".env").excluded, true);
  assert.equal(classifyPath("config/.env.production").excluded, true);
  assert.equal(classifyPath("keys/id_rsa").excluded, true);
  assert.equal(classifyPath(".git/config").excluded, true);
  assert.equal(classifyPath(".venv/lib/python3.15/site-packages/x.py").excluded, true);
  assert.equal(classifyPath("__pycache__/x.py").excluded, true);
  assert.equal(classifyPath("assets/logo.png").category, "unsupported");
});

test("archive path safety", () => {
  assert.equal(isSafeArchivePath("pkg/mod.py"), true);
  for (const bad of ["../evil.py", "a/../../x.py", "/abs.py", "C:\\evil.py", "a\u0000b.py", ""]) assert.equal(isSafeArchivePath(bad), false, bad);
});

function makeStoredZip(entries) {
  const enc = new TextEncoder();
  const chunks = []; let offset = 0; const central = [];
  for (const { name, data } of entries) {
    const nameB = enc.encode(name), dataB = enc.encode(data);
    const local = new Uint8Array(30 + nameB.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(26, nameB.length, true); lv.setUint32(18, dataB.length, true); lv.setUint32(22, dataB.length, true);
    local.set(nameB, 30);
    chunks.push(local, dataB);
    const cd = new Uint8Array(46 + nameB.length); const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 0, true); cv.setUint32(20, dataB.length, true); cv.setUint32(24, dataB.length, true);
    cv.setUint16(28, nameB.length, true); cv.setUint32(42, offset, true);
    cd.set(nameB, 46); central.push(cd);
    offset += local.length + dataB.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22); const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const total = offset + cdSize + 22; const out = new Uint8Array(total); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  for (const c of central) { out.set(c, o); o += c.length; }
  out.set(eocd, o);
  return out;
}

test("ZIP: reads stored entries; rejects unsafe paths and malformed archives", async () => {
  const zip = makeStoredZip([{ name: "pkg/mod.py", data: "print('hi')\n" }, { name: "README.md", data: "# x\n" }]);
  const parsed = openZip(zip);
  assert.equal(parsed.entries.length, 2);
  const text = new TextDecoder().decode(await parsed.read(parsed.entries[0]));
  assert.equal(text, "print('hi')\n");
  assert.throws(() => openZip(makeStoredZip([{ name: "../evil.py", data: "x" }])), /Unsafe path/i);
  assert.throws(() => openZip(new Uint8Array([1, 2, 3])), /malformed|truncated|ZIP/i);
});

function makeTarGz(files) {
  const blocks = [];
  for (const { name, data } of files) {
    const buf = new TextEncoder().encode(data);
    const hdr = new Uint8Array(512);
    hdr.set(new TextEncoder().encode(name), 0);
    const octal = buf.length.toString(8).padStart(11, "0");
    hdr.set(new TextEncoder().encode(octal), 124);
    hdr[156] = 48; // '0'
    blocks.push(hdr, buf, new Uint8Array((512 - (buf.length % 512)) % 512));
  }
  blocks.push(new Uint8Array(1024));
  const tar = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0)); let o = 0;
  for (const b of blocks) { tar.set(b, o); o += b.length; }
  return new Uint8Array(gzipSync(tar));
}

test("TAR.GZ: parses files and rejects corrupt gzip", async () => {
  const gz = makeTarGz([{ name: "proj-1.0/setup.py", data: "from setuptools import setup\n" }]);
  const parsed = await parseTarGz(gz);
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].path, "proj-1.0/setup.py");
  assert.match(new TextDecoder().decode(await parsed.read(parsed.entries[0])), /setuptools/);
  await assert.rejects(() => parseTarGz(new Uint8Array([9, 9, 9])), /gzip/i);
});

test("manifest parsing: requirements, pyproject, setup.cfg", () => {
  const d = classifyPath("requirements.txt");
  const r = parseManifest(d, "requests>=2.31 # comment\nnumpy==2.0\n-r base.txt\n");
  assert.deepEqual(r.dependencies.map((x) => x.name), ["requests", "numpy"]);
  const p = classifyPath("pyproject.toml");
  const m = parseManifest(p, '[project]\nname = "demo"\nrequires-python = ">=3.13"\ndependencies = ["attrs>=23", "click"]\n');
  assert.equal(m.requiresPython, ">=3.13");
  assert.deepEqual(m.dependencies.map((x) => x.name), ["attrs", "click"]);
  const c = parseManifest(classifyPath("setup.cfg"), "[options]\ninstall_requires =\n    tomli\n    pyyaml\n");
  assert.deepEqual(c.dependencies.map((x) => x.name), ["tomli", "pyyaml"]);
});

test("GitHub URL parsing", () => {
  assert.deepEqual(parseGithubUrl("https://github.com/pypa/sampleproject"), { owner: "pypa", repo: "sampleproject", ref: null });
  assert.deepEqual(parseGithubUrl("https://github.com/pypa/sampleproject/tree/main"), { owner: "pypa", repo: "sampleproject", ref: "main" });
  assert.deepEqual(parseGithubUrl("pypa/sampleproject"), { owner: "pypa", repo: "sampleproject", ref: null });
  assert.throws(() => parseGithubUrl("https://gitlab.com/a/b"), /GitHub/i);
  assert.throws(() => parseGithubUrl("not a url"), /GitHub/i);
});

const SHA = "a".repeat(40);
const API = "https://api.github.com/repos/pypa/sampleproject";

function githubFixture(blobs, { rawHandler, apiHandler, delay = 0 } = {}) {
  const calls = [];
  let activeRaw = 0, maxActiveRaw = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    if (String(url) === API) return apiHandler ? apiHandler(url, init) : Response.json({ default_branch: "main" });
    if (String(url) === `${API}/commits/main`) return Response.json({ sha: SHA, commit: { tree: { sha: "t".repeat(40) } } });
    if (String(url) === `${API}/git/trees/${"t".repeat(40)}?recursive=1`) {
      return Response.json({ tree: blobs, truncated: false });
    }
    if (String(url).startsWith("https://raw.githubusercontent.com/")) {
      activeRaw++;
      maxActiveRaw = Math.max(maxActiveRaw, activeRaw);
      try {
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        if (rawHandler) return await rawHandler(String(url), init);
        const path = decodeURIComponent(String(url).split(`/${SHA}/`)[1]);
        return new Response(`# ${path}\n`, { status: 200 });
      } finally { activeRaw--; }
    }
    throw new Error("Unexpected URL " + url);
  };
  return { fetchImpl, calls, maxActiveRaw: () => maxActiveRaw };
}

test("GitHub import fetches supported files with bounded concurrency and deterministic order", async () => {
  const blobs = [
    ...Array.from({ length: 7 }, (_, i) => ({ path: `pkg/mod_${i}.py`, type: "blob", size: 20 })),
    { path: "README.md", type: "blob", size: 5 },
    { path: ".env", type: "blob", size: 5 },
    { path: "huge.py", type: "blob", size: 300_000 },
  ];
  const fixture = githubFixture(blobs, { delay: 10 });
  const events = [];
  const result = await importGithub("https://github.com/pypa/sampleproject", {
    fetchImpl: fixture.fetchImpl,
    onEvent: (event) => events.push(event),
  });
  assert.equal(result.meta.commit, SHA);
  assert.deepEqual(result.files.map((f) => f.path), Array.from({ length: 7 }, (_, i) => `pkg/mod_${i}.py`));
  assert.ok(result.files.every((f) => f.text === `# ${f.path}\n`));
  assert.ok(fixture.maxActiveRaw() >= 2 && fixture.maxActiveRaw() <= 4, `max active raw fetches ${fixture.maxActiveRaw()}`);
  assert.equal(result.excluded, 2);
  assert.equal(result.skipped, 1);
  assert.equal(result.truncated, true);
  assert.deepEqual(events.map((e) => e.phase), ["repo", "tree", ...Array(7).fill("file")]);
  assert.ok(fixture.calls.every((c) => !String(c.url).includes("/contents/")), "raw URL must remain the default path");
});

test("GitHub import retries 429 and 403 with rate-limit headers, respecting Retry-After/reset", async () => {
  const blobs = [{ path: "a.py", type: "blob", size: 5 }];
  const rawUrl = `https://raw.githubusercontent.com/pypa/sampleproject/${SHA}/a.py`;
  let attempts = 0;
  const sleeps = [];
  const fixture = githubFixture(blobs, {
    rawHandler: async (url) => {
      assert.equal(url, rawUrl);
      attempts++;
      if (attempts === 1) return new Response("wait", { status: 429, headers: { "Retry-After": "2" } });
      if (attempts === 2) return new Response("wait", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 30) } });
      return new Response("print(1)\n", { status: 200 });
    },
  });
  const result = await importGithub("https://github.com/pypa/sampleproject", {
    fetchImpl: fixture.fetchImpl,
    sleep: async (ms) => { sleeps.push(ms); },
  });
  assert.equal(result.files[0].text, "print(1)\n");
  assert.equal(attempts, 3);
  assert.equal(sleeps.length, 2);
  assert.equal(sleeps[0], 2000);
  assert.ok(sleeps[1] <= 30_000 && sleeps[1] >= 1000, `reset wait ${sleeps[1]}`);
});

test("GitHub import fails closed on non-rate-limit 403 and on exhausted retries", async () => {
  for (const [label, status, headers] of [
    ["plain 403", 403, {}],
    ["403 with remaining > 0 and reset", 403, { "x-ratelimit-remaining": "10", "x-ratelimit-reset": "9999999999" }],
  ]) {
    let apiCalls = 0, sleeps = 0;
    const fixture = githubFixture([], {
      apiHandler: () => {
        apiCalls++;
        return new Response("denied", { status, headers });
      },
    });
    await assert.rejects(
      importGithub("https://github.com/pypa/sampleproject", { fetchImpl: fixture.fetchImpl, sleep: async () => { sleeps++; } }),
      (error) => error instanceof ImportError && error.code === "RATE_LIMIT" && /rate limit/i.test(error.message),
      label,
    );
    assert.equal(apiCalls, 1, label);
    assert.equal(sleeps, 0, label);
  }

  const blobs = [{ path: "a.py", type: "blob", size: 5 }];
  let rawAttempts = 0;
  const sleeps = [];
  const fixture = githubFixture(blobs, {
    rawHandler: async () => {
      rawAttempts++;
      return new Response("wait", { status: 429, headers: { "Retry-After": "1" } });
    },
  });
  await assert.rejects(
    importGithub("https://github.com/pypa/sampleproject", {
      fetchImpl: fixture.fetchImpl,
      sleep: async (ms) => { sleeps.push(ms); },
    }),
    (error) => error instanceof ImportError && error.code === "RATE_LIMIT" && /rate limit reached/i.test(error.message),
  );
  assert.equal(rawAttempts, 3);
  assert.deepEqual(sleeps, [1000, 1000]);
  assert.ok(fixture.calls.every((c) => !String(c.url).includes("/contents/")));

  let longAttempts = 0, longSleeps = 0;
  const longFixture = githubFixture(blobs, {
    rawHandler: async () => {
      longAttempts++;
      return new Response("wait", { status: 429, headers: { "Retry-After": "3600" } });
    },
  });
  await assert.rejects(
    importGithub("https://github.com/pypa/sampleproject", {
      fetchImpl: longFixture.fetchImpl,
      sleep: async () => { longSleeps++; },
    }),
    (error) => error instanceof ImportError && error.code === "RATE_LIMIT",
  );
  assert.equal(longAttempts, 1);
  assert.equal(longSleeps, 0);
});

test("rate-limit response classification and wait parsing", () => {
  assert.equal(isRetryableRateLimit(new Response(null, { status: 429 })), true);
  assert.equal(isRetryableRateLimit(new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } })), true);
  assert.equal(isRetryableRateLimit(new Response(null, { status: 403, headers: { "Retry-After": "5" } })), true);
  assert.equal(isRetryableRateLimit(new Response(null, { status: 403, headers: { "x-ratelimit-reset": "9999999999" } })), true);
  assert.equal(isRetryableRateLimit(new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "1", "x-ratelimit-reset": "9999999999" } })), false);
  assert.equal(isRetryableRateLimit(new Response(null, { status: 403 })), false);
  assert.equal(isRetryableRateLimit(new Response(null, { status: 404 })), false);
  assert.equal(rateLimitDelayMs(new Response(null, { status: 429, headers: { "Retry-After": "3" } }), 0), 3000);
  assert.equal(rateLimitDelayMs(new Response(null, { status: 429, headers: { "Retry-After": "Thu, 01 Jan 1970 00:00:10 GMT" } }), 0), 10000);
  assert.equal(rateLimitDelayMs(new Response(null, { status: 429, headers: { "x-ratelimit-reset": "5" } }), 0), 5000);
  assert.equal(rateLimitDelayMs(new Response(null, { status: 429 }), 0), 60_000);
});

test("GitHub import aborts during rate-limit wait", async () => {
  const blobs = [{ path: "a.py", type: "blob", size: 5 }];
  const fixture = githubFixture(blobs, {
    rawHandler: async () => new Response("wait", { status: 429, headers: { "Retry-After": "1" } }),
  });
  const controller = new AbortController();
  let releaseSleep;
  const sleeping = new Promise((resolve) => { releaseSleep = resolve; });
  const run = importGithub("https://github.com/pypa/sampleproject", {
    fetchImpl: fixture.fetchImpl,
    signal: controller.signal,
    sleep: (ms, signal) => new Promise((resolve, reject) => {
      releaseSleep();
      signal?.addEventListener("abort", () => reject(new ImportError("CANCELLED", "Cancelled.")), { once: true });
    }),
  });
  await sleeping;
  controller.abort();
  await assert.rejects(run, (error) => error instanceof ImportError && error.code === "CANCELLED");
});
