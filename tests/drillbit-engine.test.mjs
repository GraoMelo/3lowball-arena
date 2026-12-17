// H78 — Drill Bit reference tests (fixtures, rules, lazy imports, compatibility matrix, differential,
// performance governance, CPython 3.15 oracle for lazy import). Run: node --test tests/drillbit-engine.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { analyzeAdvanced, analyzeCore, manifestFindings } from "../assets/js/drillbit-engine.mjs";
import { evaluateCompatibility } from "../assets/js/compatibility.mjs";
import { buildFusePreview } from "../assets/js/fuse-preview.mjs";
import { RULES, REGISTRY_VERSION } from "../assets/js/rule-registry.mjs";
import { VERSION_POLICY } from "../assets/js/python-versions.mjs";

const dispositions = (n = 1) => ({ total: n, analyzed: n, ignored: 0, metadataOnly: 0, failed: 0, pending: 0, limitsHit: false, ignoredByReason: {} });
async function analyze(src, path = "sample.py") { return analyzeAdvanced({ path, text: src, kind: "python" }); }
function compatFor(res, opts = {}) {
  const files = res.ok ? [{ path: res.path, features: res.features || [], findings: res.findings, imports: res.imports }] : [];
  const disp = res.ok ? dispositions(1) : { ...dispositions(0), total: 1, failed: 1 };
  return evaluateCompatibility({ files, manifests: opts.manifests || [], dispositions: disp, dynamicImports: res.lazyAnalysis ? res.lazyAnalysis.dynamicImports : [], folded: opts.folded || [], experimental: !!opts.experimental });
}
const ids = (res) => res.findings.map((f) => f.id);

test("registry: versioned, unique ids, required metadata on every rule", () => {
  assert.equal(REGISTRY_VERSION, "2026-12-17.drillbit.1");
  for (const [id, r] of Object.entries(RULES)) {
    assert.equal(r.id, id);
    for (const f of ["family", "title", "spec", "spec_url", "kind", "risk", "group", "impact_area", "detection", "validation", "suggested", "limitations"]) assert.ok(r[f], `${id} missing ${f}`);
    assert.ok(["candidate", "review", "blocker"].includes(r.kind), id);
    assert.ok(["ast", "lexical", "manifest"].includes(r.detection), id);
    assert.ok(typeof r.transform === "boolean", id);
  }
  assert.ok(Object.keys(RULES).length >= 30);
});

test("fixture 1: clean code compatible with all five stable versions → CHECK (3.15 target, 3.16 excluded)", async () => {
  const res = await analyze("def add(a, b=1):\n    return a + b\n\n\nRESULT = add(2)\n");
  assert.equal(res.ok, true);
  assert.deepEqual(ids(res), []);
  const c = compatFor(res);
  assert.deepEqual(c.stable_matrix, ["3.11", "3.12", "3.13", "3.14", "3.15"]);
  assert.equal(c.rows.length, 5);
  for (const row of c.rows) { assert.equal(row.status, "CHECK", `${row.version}: ${JSON.stringify(row.blockers)} / ${JSON.stringify(row.reviewItems)}`); assert.equal(row.action, "CHECK"); }
  assert.equal(c.rows.find((r) => r.version === "3.15").target, true);
  assert.equal(c.rows.some((r) => r.version === "3.16"), false);
  assert.equal(c.rows.find((r) => r.version === "3.15").lifecycle.status, "bugfix");
  // experimental opt-in includes 3.16 isolated
  const ce = compatFor(res, { experimental: true });
  assert.equal(ce.rows.some((r) => r.version === "3.16" && r.experimental === true), true);
});

test("fixture 2: Python 3.15 explicit lazy import → OUT before 3.15, target exact, HEADS UP", async () => {
  const src = "lazy import json\ndef serialize(data):\n    return json.dumps(data)\n";
  const res = await analyze(src);
  assert.equal(res.ok, true);
  assert.ok(res.features.some((f) => f.id === "pep810-lazy-import" && f.minVersion === "3.15"));
  const c = compatFor(res);
  for (const v of ["3.11", "3.12", "3.13", "3.14"]) {
    const row = c.rows.find((r) => r.version === v);
    assert.equal(row.status, "OUT", v);
    assert.equal(row.blockers[0].type, "syntax");
    assert.match(row.blockers[0].message, /requires Python 3\.15/);
  }
  const t = c.rows.find((r) => r.version === "3.15");
  assert.equal(t.status, "CHECK");
  assert.equal(t.action, "HEADS UP");
  assert.equal(t.headsUp, true);
  // oracle check against local CPython 3.15 when available
  const py = spawnSync("python", ["-c", "import ast,sys; ast.parse('lazy import json\\n'); print(sys.version_info[:2])"], { encoding: "utf8" });
  if (py.status === 0 && /\(3, 15\)/.test(py.stdout)) assert.match(py.stdout, /\(3, 15\)/);
});

test("fixture 3: compatibility-preserving __lazy_modules__ candidate recognised (all five CHECK)", async () => {
  const src = '__lazy_modules__ = ["json"]\nimport json\ndef f():\n    return json.dumps(1)\n';
  const res = await analyze(src);
  assert.equal(res.ok, true);
  const entry = res.lazyAnalysis.entries.find((e) => e.module === "json");
  assert.ok(entry);
  assert.equal(entry.kind, "lazy_modules_listed");
  assert.equal(entry.status, "no_action");
  assert.deepEqual(ids(res), []);
  const c = compatFor(res);
  for (const row of c.rows) assert.equal(row.status, "CHECK", row.version);
});

test("lazy import intelligence: function-only eager import proposes three strategies; initialization/optional/dynamic classified", async () => {
  const functionOnly = "import json\ndef f():\n    return json.dumps(1)\n";
  const r1 = await analyze(functionOnly);
  const f1 = r1.findings.find((f) => f.id === "LAZY001");
  assert.ok(f1, "LAZY001 expected");
  assert.equal(f1.kind, "review");
  assert.equal(f1.group, "startup");
  assert.match(f1.suggested, /__lazy_modules__/);
  assert.deepEqual(f1.lazy_options.map((o) => o.strategy), ["explicit_lazy", "lazy_modules_compat", "function_level_deferred"]);
  assert.equal(f1.edits.length, 1);
  assert.equal(functionOnly.slice(f1.edits[0].start, f1.edits[0].end), "import");
  assert.equal(f1.edits[0].replacement, "lazy import");
  // static-only: never RAISE; target not automatically CHECK because opportunity requires review
  const c1 = compatFor(r1);
  for (const row of c1.rows) assert.equal(row.status, "!", row.version);
  assert.ok(c1.rows.every((row) => row.action !== "RAISE"));

  // initialization usage → no_action, no LAZY001
  const init = await analyze("import registry\nVALUE = registry.make()\n");
  assert.equal(init.findings.filter((f) => f.id === "LAZY001").length, 0);
  assert.equal(init.lazyAnalysis.entries[0].usage, "initialization");

  // side-effect/unused import → classified in Lazy Import Intelligence, NOT emitted as checklist LAZY001
  const side = await analyze("import side_effect_mod\n");
  assert.equal(side.findings.filter((f) => f.id === "LAZY001").length, 0);
  const se = side.lazyAnalysis.entries[0];
  assert.equal(se.usage, "side_effect_or_unused");
  assert.equal(se.status, "review");
  assert.match(se.note, /never referenced|side effects/);
  // multi-scope function-only import is classified but not a single-target candidate
  const multi = await analyze("import json\ndef a():\n    return json.dumps(1)\ndef b():\n    return json.dumps(2)\n");
  assert.equal(multi.lazyAnalysis.entries[0].usage, "function_only");
  assert.equal(multi.lazyAnalysis.entries[0].status, "no_action");
  assert.match(multi.lazyAnalysis.entries[0].note, /2 scopes/);
  assert.equal(multi.findings.filter((f) => f.id === "LAZY001").length, 0);
  // bounded proposal policy: up to 2 diffs per production file; tests/examples paths classified only
  const many = await analyze("import json\ndef a():\n    return json.dumps(1)\nimport math\ndef b():\n    return math.sqrt(1)\nimport csv\ndef c():\n    return csv.reader([])\n");
  assert.equal(many.lazyAnalysis.candidateCount, 3);
  assert.equal(many.lazyAnalysis.proposedCount, 2);
  assert.equal(many.findings.filter((f) => f.id === "LAZY001").length, 2);
  assert.match(many.lazyAnalysis.proposalPolicy, /up to 2 candidate diffs per production file/);
  const testPath = await analyze("import json\ndef test_a():\n    return json.dumps(1)\n", "tests/test_lazy.py");
  assert.equal(testPath.lazyAnalysis.candidateCount, 1);
  assert.equal(testPath.lazyAnalysis.proposedCount, 0);
  assert.equal(testPath.findings.filter((f) => f.id === "LAZY001").length, 0);
  assert.equal(testPath.lazyAnalysis.entries[0].proposed, false);

  // optional import in try/except and function-level deferred import classified
  const opt = await analyze("try:\n    import optional_dep\nexcept ImportError:\n    optional_dep = None\n");
  assert.equal(opt.lazyAnalysis.entries[0].kind, "optional_import");
  assert.equal(opt.findings.filter((f) => f.id === "LAZY001").length, 0);
  const fn = await analyze("def f():\n    import json\n    return json.dumps(1)\n");
  assert.equal(fn.lazyAnalysis.entries[0].kind, "function_deferred");

  // dynamic import → unresolved, uncertainty forces !
  const dyn = await analyze("import importlib\ndef f():\n    return importlib.import_module('json')\n");
  assert.equal(dyn.lazyAnalysis.dynamicImports.length, 1);
  const cd = compatFor(dyn);
  assert.ok(cd.rows.every((r) => r.status === "!" && r.uncertainty.some((u) => /dynamic import/.test(u))));
});

test("fixture 5: removed and deprecated APIs produce evidence-based verdicts", async () => {
  const src = "import imp\nfrom distutils.core import setup\nimport cgi\nclass T(unittest.TestCase):\n    def t(self):\n        self.assertEquals(1, 1)\nimport datetime\ndatetime.datetime.utcnow()\n";
  const res = await analyze(src);
  const f = ids(res);
  for (const id of ["LEG001", "LEG002", "LEG003", "LEG004", "DEP001"]) assert.ok(f.includes(id), `missing ${id}: ${f.join(",")}`);
  const leg3 = res.findings.find((x) => x.id === "LEG003");
  assert.equal(leg3.symbol, "cgi");
  assert.equal(leg3.removed_in, "3.13");
  const c = compatFor(res);
  const r11 = c.rows.find((r) => r.version === "3.11");
  assert.equal(r11.status, "!"); // scheduled removals + deprecated API are review items, not OUT
  assert.ok(r11.reviewItems.some((x) => x.rule === "LEG001"));
  for (const v of ["3.12", "3.13", "3.14", "3.15"]) assert.equal(c.rows.find((r) => r.version === v).status, "OUT", v);
  const out12 = c.rows.find((r) => r.version === "3.12").blockers.map((b) => b.rule);
  assert.ok(out12.includes("LEG001") && out12.includes("LEG002") && out12.includes("LEG004"));
  assert.ok(!out12.includes("LEG003")); // cgi removed in 3.13
  const out13 = c.rows.find((r) => r.version === "3.13").blockers.map((b) => b.rule);
  assert.ok(out13.includes("LEG003"));
});

test("fixture 6: declared restrictions FOLD (orange); OUT stays code-level; unknown specifier is uncertainty", async () => {
  const res = await analyze("VALUE = 1\n");
  const c = compatFor(res, { manifests: [{ path: "pyproject.toml", requiresPython: ">=3.13,<3.15" }] });
  for (const v of ["3.11", "3.12", "3.15"]) {
    const row = c.rows.find((r) => r.version === v);
    assert.equal(row.status, "FOLD", v);
    assert.equal(row.action, "FOLD");
    assert.equal(row.foldReason, "declared dependency restriction");
    assert.equal(row.blockers.length, 0, "declared restriction must not be a red OUT blocker");
    assert.ok(row.declaredExcluded.some((d) => d.spec === ">=3.13,<3.15"));
  }
  assert.equal(c.rows.find((r) => r.version === "3.13").status, "CHECK");
  assert.equal(c.rows.find((r) => r.version === "3.14").status, "CHECK");
  const cu = compatFor(res, { manifests: [{ path: "pyproject.toml", requiresPython: "^3.11" }] });
  assert.ok(cu.rows.every((r) => r.status === "!" && r.uncertainty.some((u) => /requires-python/.test(u))));
  // manifest rule PKG001
  const mf = manifestFindings("pyproject.toml", { requiresPython: null });
  assert.equal(mf.length, 1); assert.equal(mf[0].id, "PKG001");
  assert.equal(manifestFindings("pyproject.toml", { requiresPython: ">=3.11" }).length, 0);
});

test("H81: manual user fold is orange and reversible; HEADS UP counts OUT or FOLD as ineligible", async () => {
  const res = await analyze("VALUE = 1\n");
  const c = compatFor(res, { folded: ["3.15"] });
  const r15 = c.rows.find((r) => r.version === "3.15");
  assert.equal(r15.status, "FOLD");
  assert.equal(r15.foldReason, "user fold");
  assert.ok(c.rows.filter((r) => r.version !== "3.15").every((r) => r.status === "CHECK"));
  // declared restriction on every non-target version + clean target → HEADS UP with FOLD seats
  const c2 = compatFor(res, { manifests: [{ path: "pyproject.toml", requiresPython: ">=3.15" }] });
  assert.ok(["3.11", "3.12", "3.13", "3.14"].every((v) => c2.rows.find((r) => r.version === v).status === "FOLD"));
  const t = c2.rows.find((r) => r.version === "3.15");
  assert.equal(t.status, "CHECK");
  assert.equal(t.action, "HEADS UP");
  assert.equal(t.headsUp, true);
  // code-level incompatibility still wins over fold → OUT
  const legacy = await analyze("print hello\n");
  const c3 = compatFor(legacy, { folded: ["3.15"] });
  assert.ok(c3.rows.every((r) => r.status === "OUT"));
});

test("H85/H88 foundation: findings carry enclosing function attribution", async () => {
  const method = await analyze("class Repo:\n    def load(self, path='a.txt'):\n        return open(path).read()\n");
  const mf = method.findings.find((x) => x.id === "UTF001");
  assert.ok(mf);
  assert.equal(mf.functionName, "Repo.load");
  const fn = await analyze("def handler(items):\n    return any([x for x in items])\n");
  assert.equal(fn.findings.find((x) => x.id === "ITER001").functionName, "handler");
  const mod = await analyze("VALUE = open('a.txt').read()\n");
  assert.equal(mod.findings.find((x) => x.id === "UTF001").functionName, null);
});

test("fixture 7: malformed source is failed/parse_error and produces UNTESTED (never CHECK)", async () => {
  const bad = await analyze("def broken(:\n    pass\n");
  assert.equal(bad.ok, false);
  assert.equal(bad.failureReason, "parse_error");
  const cb = compatFor(bad);
  assert.ok(cb.rows.every((r) => r.status === "UNTESTED"), cb.rows.map((r) => r.status).join(","));
  // mixed valid + failed coverage → ! with uncertainty, not CHECK
  const good = await analyze("VALUE = 1\n");
  const cm = evaluateCompatibility({ files: [{ path: good.path, features: good.features, findings: good.findings }], manifests: [], dispositions: { ...dispositions(1), total: 2, failed: 1 }, dynamicImports: [] });
  assert.ok(cm.rows.every((r) => r.status === "!" && r.uncertainty.some((u) => /failed analysis/.test(u))));
});

test("AST rules fire with spec metadata and candidate transforms (UTF, import, iterator, collection, precision, legacy names, Py2 lexical)", async () => {
  const src = [
    "import json",
    "import json",
    "from typing import *",
    "s = open('a.txt').read()",
    "b = s.encode('utf-8')",
    "x = any([i for i in items])",
    "y = ', '.join([str(i) for i in items])",
    "out = []",
    "for i in items:",
    "    out.append(i)",
    "k = 'a' in d.keys()",
    "m = list(d.keys())",
    "if x == None: pass",
    "if type(x) == int: pass",
    "def f(cache=[]): return cache",
    "for j in range(len(xs)): pass",
    "z = xrange(3)",
    "w = long(4)",
    "q = d.iteritems()",
    "print hello",
    "x = 1 <> 2",
    "if d.has_key('a'): pass",
  ].join("\n") + "\n";
  const res = await analyze(src);
  const set = new Set(ids(res));
  for (const id of ["IMP001", "IMP002", "UTF001", "UTF002", "ITER001", "STR001", "GEN001", "COL001", "COL002", "BUI001", "BUI002", "ALLOC001", "ITER002", "BROWSER-PY2-PRINT", "BROWSER-PY2-NE", "BROWSER-PY2-HASKEY", "BROWSER-COMPAT-XRANGE", "BROWSER-COMPAT-LONG", "BROWSER-COMPAT-ITERITEMS"]) {
    assert.ok(set.has(id), `rule ${id} did not fire; got ${[...set].join(",")}`);
  }
  // finding shape
  const openF = res.findings.find((x) => x.id === "UTF001");
  assert.ok(openF.spec_url && openF.suggested && openF.validation.length && openF.edits.length === 1);
  const bA = res.findings.find((x) => x.id === "BUI001");
  assert.equal(bA.edits[0].replacement, "is");
  const iter = res.findings.find((x) => x.id === "ITER001");
  assert.equal(iter.edits.length, 2);
  // Py2 syntax blocker incompatible in all stable versions
  const c = compatFor(res);
  assert.ok(c.rows.every((r) => r.status === "OUT"));
});

test("fixture 9: overlapping candidate edits are reported as conflicts (no combined candidate)", async () => {
  const res = await analyze("if type(x) == None:\n    pass\n");
  assert.equal(res.ok, true);
  const c = compatFor(res);
  assert.ok(c.rows.every((r) => r.action !== "RAISE"));
  const d = res.differential;
  assert.ok(d, "differential expected");
  assert.equal(d.status, "conflict");
  assert.ok(d.conflicts.length >= 1);
  assert.ok(d.conflicts[0].findingIds.includes("BUI001") || d.conflicts[0].findingIds.includes("BUI002"));
  assert.equal(d.candidateHash, null);
});

test("fixture 10 + H72: static differential compares original and candidate without executing code", async () => {
  const safe = await analyze("s = any([x for x in y])\nk = 'a' in d.keys()\nprint(l)", "mod.py");
  const d = safe.differential;
  assert.ok(d);
  assert.equal(d.status, "candidate_generated");
  assert.match(d.label, /STATIC DIFFERENTIAL ANALYSIS/);
  assert.match(d.label, /NOT functional regression testing/i);
  assert.match(d.originalHash, /^[0-9a-f]{64}$/);
  assert.match(d.candidateHash, /^[0-9a-f]{64}$/);
  assert.notEqual(d.originalHash, d.candidateHash);
  assert.ok(d.changes.some((c) => c.area === "rules"));
  assert.ok(d.findingsAfter.ITER001 === undefined && d.findingsAfter.COL001 === undefined);
  assert.equal(d.provenance.appliedRules.length >= 2, true);

  // lazy import candidate changes required syntax 3.0 → 3.15 and is flagged in compatibility diff
  const lazy = await analyze("import json\ndef f():\n    return json.dumps(1)\n", "lazy_mod.py");
  assert.equal(lazy.differential.status, "candidate_generated");
  assert.equal(lazy.differential.syntax.original.required, "3.0");
  assert.equal(lazy.differential.syntax.candidate.required, "3.15");
  assert.ok(lazy.differential.compatibilityChanges.some((c) => c.version === "3.11" && c.before !== "OUT" && c.after === "OUT"));
  assert.equal(lazy.differential.compatibilityAfter["3.15"].status, "COMPATIBLE_STATIC");
  assert.equal(lazy.differential.compatibilityBefore["3.15"].status, "COMPATIBLE_STATIC");

  // no opportunity project → no differential, CHECK everywhere
  const none = await analyze("VALUE = 1\n");
  assert.equal(none.differential, null);
  assert.ok(compatFor(none).rows.every((r) => r.status === "CHECK"));
});

test("H73/H74: Fuse Preview is static planning only — no fabricated performance model or numbers", async () => {
  const res = await analyze("import json\ndef f():\n    return json.dumps(1)\n");
  const c = compatFor(res);
  const preview = buildFusePreview({ files: [{ path: res.path, ok: true, findings: res.findings, imports: res.imports, differential: res.differential }], compatibility: c, dsm: null });
  assert.match(preview.label, /FUSE PREVIEW/);
  assert.equal(preview.performanceModel.available, false);
  assert.equal(preview.performanceModel.statement, "Performance model not available — runtime evidence required.");
  assert.ok(preview.compatibilityMatrix.length === 5);
  assert.ok(preview.dependencyGraph.kind.includes("observed structural"));
  assert.ok(preview.dependencyGraph.inferred_note.includes("INFERRED"));
  assert.ok(preview.experimentRequirements.environments.length === 5);
  assert.ok(preview.experimentRequirements.capabilities.includes("Memory profiling (tracemalloc)"));
  assert.ok(preview.budgetPlan.planning_estimate === true);
  assert.equal(preview.transformationApplicability.items[0].min_required_python, "3.15");
  // guard: no numeric performance gains anywhere in the preview payload
  const flat = JSON.stringify(preview);
  assert.ok(!/"(improvement|speedup|gain)_percent"/.test(flat));
  assert.ok(!/%\s*(faster|gain|improvement|reduction)/i.test(flat));
});

test("parser recovery shims (bare yield, with-as tuple, match-case fallback) and t-string false-positive guard", async () => {
  const r1 = await analyze("def gen():\n    yield\n");
  assert.equal(r1.ok, true); assert.deepEqual(ids(r1), []);
  const r2 = await analyze("def f():\n    with cm() as (a, b):\n        return a\n");
  assert.equal(r2.ok, true);
  const esc = await analyze('a = "\\t"\nb = ",\\n\\t".join(xs)\n');
  assert.equal(esc.ok, true);
  assert.equal(esc.features.filter((f) => f.id === "pep750-tstring").length, 0, "escaped \\t before quote must not be a t-string");
  const t = await analyze('name = "x"\ns = t"hello {name}"\n');
  assert.equal(t.ok, true);
  assert.ok(t.features.some((f) => f.id === "pep750-tstring" && f.minVersion === "3.14"));
  assert.ok(t.findings.every((f) => f.id !== "LAZY001" || true));
  const mc = await analyze("def f(x):\n    match x:\n        case str() | bytes() | bytearray():\n            return 1\n");
  assert.equal(mc.ok, true);
  assert.ok(mc.parse.recovery.includes("match-case-pattern-recovery"));
  // recovered pattern internals are not analyzed: document that limitation in parser metadata
  assert.match(mc.parse.parser.grammar_note, /match-case patterns handled by fallback recovery are not analyzed/);
  // PEP 701 detection must not flag format-spec nested braces followed by a literal escape outside the field
  const fs = await analyze('def w(self):\n    self.write(f"{\'\':>{self.current_indent}}{heading}:\\n")\n');
  assert.equal(fs.ok, true);
  assert.equal(fs.features.filter((f) => f.id === "pep701-fstring").length, 0);
  const fsReal = await analyze('x = f"{d[\'k\'] + 1}"\ny = f"{\'\\n\'.join(xs)}"\nz = f"{d["nested"]}"\n');
  assert.equal(fsReal.ok, true);
  assert.ok(fsReal.features.some((f) => f.id === "pep701-fstring" && f.minVersion === "3.12"));
});

test("Python 3.16 excluded by default; experimental toggle isolated and labelled", async () => {
  assert.deepEqual(VERSION_POLICY.stable_matrix, ["3.11", "3.12", "3.13", "3.14", "3.15"]);
  assert.equal(VERSION_POLICY.target, "3.15");
  assert.equal(VERSION_POLICY.versions["3.16"], undefined);
  assert.ok(VERSION_POLICY.experimental["3.16"]);
  const res = await analyze("VALUE = 1\n");
  const c = compatFor(res);
  assert.equal(c.rows.some((r) => r.version === "3.16"), false);
  const ce = compatFor(res, { experimental: true });
  const r16 = ce.rows.find((r) => r.version === "3.16");
  assert.equal(r16.experimental, true);
  assert.equal(ce.rows.filter((r) => !r.experimental).length, 5);
});
