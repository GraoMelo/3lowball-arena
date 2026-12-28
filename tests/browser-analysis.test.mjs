// Node tests for browser static-rules / DSM / JCS / OEP crypto (run: node --test tests/browser-analysis.test.mjs)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { analyzeSource, maskStringsAndComments } from "../assets/js/static-rules.mjs";
import { buildDSM } from "../assets/js/dsm.mjs";
import { verifyPacketCrypto } from "../assets/js/oep-verify.mjs";

test("masking hides strings/comments from detection", () => {
  const src = 's = "xrange(3)"\n# unicode(x)\nt = """\nprint hi\n"""\n';
  const { findings } = analyzeSource(src);
  assert.equal(findings.length, 0, JSON.stringify(findings));
  assert.equal(maskStringsAndComments(src).length, src.length);
});

test("detects Py2 syntax and legacy names with candidates", () => {
  const src = "print hello\nfor i in xrange(3):\n    pass\ntry:\n    f()\nexcept ValueError, e:\n    raise RuntimeError, 'x'\nd = {}\nd.iteritems()\n";
  const { findings, candidateText, candidateEdits } = analyzeSource(src);
  const rules = findings.map((f) => f.rule);
  assert.ok(rules.includes("BROWSER-PY2-PRINT"), rules.join(","));
  assert.ok(rules.includes("BROWSER-COMPAT-XRANGE"));
  assert.ok(rules.includes("BROWSER-PY2-EXCEPT"));
  assert.ok(rules.includes("BROWSER-PY2-RAISE"));
  assert.ok(rules.includes("BROWSER-COMPAT-ITERITEMS"));
  assert.ok(candidateText.includes("range(3)") && candidateText.includes(".items()"), candidateText);
  assert.ok(candidateEdits.length >= 2);
});

test("open without encoding mirrors UTF001; mutable default detected", () => {
  const { findings } = analyzeSource("def f(cache=[]):\n    return open('a.txt').read()\n");
  const rules = findings.map((f) => f.rule);
  assert.ok(rules.includes("UTF001"), rules.join(","));
  assert.ok(rules.includes("BROWSER-MUTABLE-DEFAULT"));
});

test("shared Core<->browser rule parity vectors", () => {
  const data = JSON.parse(readFileSync(new URL("../fixtures/rule-parity-vectors.json", import.meta.url), "utf8"));
  assert.equal(data.schema, "3lowball-rule-parity-vectors/1");
  assert.ok(data.rules.length >= 3);
  const mappedBrowser = new Set(data.rules.map((r) => r.browser));
  const ids = new Set();
  for (const vector of data.vectors) {
    assert.ok(!ids.has(vector.id), `duplicate vector ${vector.id}`);
    ids.add(vector.id);
    const { findings } = analyzeSource(vector.source);
    const actual = findings
      .filter((f) => mappedBrowser.has(f.rule))
      .map((f) => `${f.rule}@${f.line}`)
      .sort();
    const expected = vector.expect.map((e) => `${e.browser}@${e.line}`).sort();
    assert.deepEqual(actual, expected, `${vector.id}: ${JSON.stringify(findings)}`);
  }
});

test("DSM: acyclic topo order, reachability, and cycle residue", () => {
  const acyclic = buildDSM([
    { name: "a.py", imports: [{ module: "b" }, { module: "os" }] },
    { name: "b.py", imports: [{ module: "c" }] },
    { name: "c.py", imports: [] },
  ]);
  assert.deepEqual(acyclic.topologicalOrder, ["c", "b", "a"]);
  assert.deepEqual(acyclic.cyclicModules, []);
  assert.equal(acyclic.reachability.find((r) => r.module === "a").reaches, 2);

  const cyclic = buildDSM([
    { name: "a.py", imports: [{ module: "b" }] },
    { name: "b.py", imports: [{ module: "a" }] },
    { name: "c.py", imports: [] },
  ]);
  assert.equal(cyclic.topologicalOrder, null);
  assert.deepEqual(cyclic.cyclicModules, ["a", "b"]);
});

test("OEP sample packet: digest + Ed25519 verify in this runtime", async () => {
  const packet = JSON.parse(readFileSync(new URL("../assets/data/sample-packet.json", import.meta.url), "utf8"));
  const v = await verifyPacketCrypto(packet);
  assert.equal(v.digestMatch, true, v.digestComputed);
  assert.equal(v.signatureValid, true);
  assert.equal(v.computedClass, "E2");
  const tampered = structuredClone(packet);
  tampered.metrics.improvement_percent = 99;
  const tv = await verifyPacketCrypto(tampered);
  assert.equal(tv.digestMatch, false);
  assert.equal(tv.computedClass, "E1");
});
