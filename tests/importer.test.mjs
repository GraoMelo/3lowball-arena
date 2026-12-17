// H53/H54 importer unit tests (node --test tests/importer.test.mjs)
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import { classifyPath, isSafeArchivePath, openZip, parseTarGz, parseManifest, parseGithubUrl } from "../assets/js/importer.mjs";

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
