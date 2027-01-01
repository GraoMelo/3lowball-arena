// Node tests for the browser Pre-Flight adapter (MVP public integration).
// Parity with the Core `lowball.preflight` classification contract is covered by
// the shared rule/verdict vectors (fixtures/rule-parity-vectors.json) plus these
// verdict-level checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  classifyPreflight,
  runPreflight,
  VERDICT_READY,
  VERDICT_FUSE,
  VERDICT_PREP,
  PREFLIGHT_SCHEMA,
} from "../assets/js/preflight-adapter.mjs";

test("preflight: schema and verdict constants", () => {
  assert.equal(PREFLIGHT_SCHEMA, "3lowball-preflight/1");
  assert.equal(VERDICT_READY, "READY_FOR_DRILL_BIT");
  assert.equal(VERDICT_FUSE, "FUSE_CANDIDATE");
  assert.equal(VERDICT_PREP, "PREPARATION_REQUIRED");
});

test("preflight: ready when all python parses (mirrors Core classify_verdict)", () => {
  const r = classifyPreflight({ pyCount: 3, parseablePyCount: 3, hasPyproject: true, hasLockfile: true });
  assert.equal(r.verdict, VERDICT_READY);
  assert.ok(r.reasons.length >= 1);
});

test("preflight: fuse-candidate when some files fail", () => {
  const r = classifyPreflight({ pyCount: 3, parseablePyCount: 2, hasPyproject: true, hasLockfile: false });
  assert.equal(r.verdict, VERDICT_FUSE);
  assert.ok(r.reasons.some((x) => x.includes("failed to parse")));
});

test("preflight: preparation required when no python", () => {
  const r = classifyPreflight({ pyCount: 0, parseablePyCount: 0 });
  assert.equal(r.verdict, VERDICT_PREP);
});

test("preflight: missing deps never auto-incompatibility", () => {
  // No pyproject/lockfile but all sources parse -> still READY.
  const r = classifyPreflight({ pyCount: 2, parseablePyCount: 2, hasPyproject: false, hasLockfile: false });
  assert.equal(r.verdict, VERDICT_READY);
});

test("preflight: run over file list with manifest detection", () => {
  const files = [
    { name: "workload.py", text: "def run():\n    return 1\n" },
    { name: "pyproject.toml", text: '[project]\nrequires-python = ">=3.13"\n' },
  ];
  const r = runPreflight({ files, target: "3.15" });
  assert.equal(r.schema, PREFLIGHT_SCHEMA);
  assert.equal(r.label, "browser-adapter");
  assert.equal(r.verdict, VERDICT_READY);
  assert.equal(r.coverage.py_count, 1);
  assert.equal(r.coverage.parseable_py_count, 1);
  assert.deepEqual(r.coverage.target_versions_declared, [">=3.13"]);
  assert.ok(r.project.has_pyproject);
});

test("preflight: shared vectors file present and parseable", () => {
  const data = JSON.parse(
    readFileSync(new URL("../fixtures/rule-parity-vectors.json", import.meta.url), "utf8")
  );
  assert.equal(data.schema, "3lowball-rule-parity-vectors/1");
  assert.ok(data.vectors.length >= 3);
});

test("preflight D03 fixtures: same eligibility, different declared 3.15 support", () => {
  const load = (dir) =>
    ["app.py", "pyproject.toml", "uv.lock"].map((name) => ({
      name,
      text: readFileSync(new URL(`../fixtures/public-cases/${dir}/${name}`, import.meta.url), "utf8"),
    }));
  const a = runPreflight({ files: load("d03-a"), target: "3.15" });
  const b = runPreflight({ files: load("d03-b"), target: "3.15" });
  // Eligibility is identical: READY_FOR_DRILL_BIT never means "3.15 supported".
  assert.equal(a.verdict, VERDICT_READY);
  assert.equal(b.verdict, VERDICT_READY);
  assert.deepEqual(a.declared_support, [{ range: ">=3.11,<3.15", target: "3.15", status: "EXCLUDED_BY_METADATA" }]);
  assert.deepEqual(b.declared_support, [{ range: ">=3.11", target: "3.15", status: "ALLOWED_BY_METADATA" }]);
  assert.ok(a.runtime.includes("not-tested"));
  assert.ok(b.runtime.includes("not-tested"));
});

test("preflight: declared support interpretation edge cases", async () => {
  const { classifyDeclaredSupport, SUPPORT_UNKNOWN } = await import("../assets/js/preflight-adapter.mjs");
  assert.equal(classifyDeclaredSupport(">=3.11,<3.15", "3.14"), "ALLOWED_BY_METADATA");
  assert.equal(classifyDeclaredSupport("~=3.11", "3.15"), "ALLOWED_BY_METADATA");
  assert.equal(classifyDeclaredSupport("not-a-range", "3.15"), SUPPORT_UNKNOWN);
  assert.equal(classifyDeclaredSupport("", "3.15"), SUPPORT_UNKNOWN);
  assert.equal(classifyDeclaredSupport(">=3.11", "bogus"), SUPPORT_UNKNOWN);
});

test("preflight: export markdown includes verdict and free-assessment disclaimer", async () => {
  const files = [{ name: "a.py", text: "x = 1\n" }];
  const r = runPreflight({ files, target: "3.15" });
  const { exportPreflightMarkdown } = await import("../assets/js/preflight-adapter.mjs");
  const md = exportPreflightMarkdown(r);
  assert.ok(md.includes("READY_FOR_DRILL_BIT"));
  assert.ok(md.includes("distinct from the paid Pre-Flight Professional"));
});
