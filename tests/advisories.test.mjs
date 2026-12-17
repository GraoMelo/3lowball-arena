// H89 — OSV advisory module unit tests (deterministic mocked fetch; no network).
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBatchPayload, dedupeAdvisories, lookupAdvisories, normalizeAdvisory, normalizeDependencies, sanitizeAdvisoryData, ADVISORY_STATUS, OSV_BATCH_URL } from "../assets/js/advisories.mjs";

test("payload contains only PyPI names and resolved versions — never paths, specs or source", () => {
  const deps = [
    { name: "requests", spec: "requests==2.19.0", source: "requirements.txt", path: "internal/secret/path/requirements.txt" },
    { name: "click", spec: "click>=8.1", source: "pyproject.toml dependencies", path: "C:/private/pyproject.toml" },
    { name: "leftpad", spec: "leftpad@1.0.0", source: "package.json dependencies" },
  ];
  const items = normalizeDependencies(deps);
  assert.equal(items.length, 2); // npm package excluded
  const payload = buildBatchPayload(items);
  assert.deepEqual(payload, { queries: [
    { package: { ecosystem: "PyPI", name: "requests" }, version: "2.19.0" },
    { package: { ecosystem: "PyPI", name: "click" } },
  ] });
  const flat = JSON.stringify(payload);
  assert.ok(!/path|spec|source|secret|private|C:/i.test(flat), "payload must not contain paths/specs/source metadata");
});

test("dedupe aliases (CVE/GHSA/OSV) and preserve fixed versions", () => {
  const a = normalizeAdvisory({ id: "PYSEC-2020-1", aliases: ["CVE-2020-0001", "GHSA-aaaa-bbbb-cccc"], summary: "One", affected: [{ package: { name: "requests" }, ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "0" }, { fixed: "2.20.0" }] }] }], database_specific: { severity: "HIGH" } });
  const b = normalizeAdvisory({ id: "GHSA-aaaa-bbbb-cccc", aliases: ["CVE-2020-0001", "PYSEC-2020-1"], summary: "Duplicate", affected: [{ package: { name: "requests" }, ranges: [{ type: "ECOSYSTEM", events: [{ fixed: "2.20.0" }] }] }] });
  const merged = dedupeAdvisories([a, b]);
  assert.equal(merged.length, 1);
  assert.ok(merged[0].ids.includes("CVE-2020-0001") && merged[0].ids.includes("GHSA-aaaa-bbbb-cccc") && merged[0].ids.includes("PYSEC-2020-1"));
  assert.equal(merged[0].cve, "CVE-2020-0001");
  assert.equal(merged[0].ghsa, "GHSA-aaaa-bbbb-cccc");
  assert.deepEqual(merged[0].fixed, ["2.20.0"]);
  assert.equal(merged[0].severity, "HIGH");
  assert.match(merged[0].link, /^https:\/\/osv\.dev\/vulnerability\//);
});

test("states: KNOWN AFFECTED for resolved version, POTENTIALLY AFFECTED for unresolved range, VERSION UNRESOLVED without constraint, NO KNOWN MATCH, NOT CHECKED on failure", async () => {
  const vuln = { id: "PYSEC-2020-1", aliases: ["CVE-2020-0001"], summary: "bad", affected: [{ package: { name: "requests" }, ranges: [{ events: [{ fixed: "2.20.0" }] }] }] };
  let sentBody = null;
  const fetchImpl = async (url, opts) => {
    assert.equal(url, OSV_BATCH_URL);
    sentBody = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ results: [
      { vulns: [vuln] }, // pinned affected
      { vulns: [vuln] }, // range unresolved (hasConstraint) → potentially
      { vulns: [vuln] }, // no constraint → version unresolved
      {},                // no match
    ] }) };
  };
  const deps = [
    { name: "requests", spec: "requests==2.19.0", source: "requirements.txt" },
    { name: "click", spec: "click>=2.0", source: "requirements.txt" },
    { name: "urllib3", spec: "urllib3", source: "requirements.txt" },
    { name: "idna", spec: "idna==3.6", source: "requirements.txt" },
  ];
  const res = await lookupAdvisories({ deps, fetchImpl, now: () => "2026-12-17T00:00:00.000Z" });
  assert.equal(res.lookedUpAt, "2026-12-17T00:00:00.000Z");
  assert.equal(res.unavailable, false);
  const by = Object.fromEntries(res.results.map((r) => [r.name, r]));
  assert.equal(by.requests.status, ADVISORY_STATUS.KNOWN);
  assert.equal(by.click.status, ADVISORY_STATUS.POTENTIAL);
  assert.equal(by.urllib3.status, ADVISORY_STATUS.UNRESOLVED);
  assert.equal(by.idna.status, ADVISORY_STATUS.NO_MATCH);
  assert.equal(res.summary.knownAffected, 1);
  assert.equal(res.summary.potentiallyAffected, 1);
  assert.equal(res.summary.unresolved, 1);
  assert.equal(res.summary.noKnownMatch, 1);
  assert.equal(res.summary.advisories, 3);
  // exact payload sent had only names/version
  assert.ok(sentBody.queries.every((q) => q.package.ecosystem === "PyPI" && Object.keys(q).every((k) => ["package", "version"].includes(k))));
  // network failure → NOT CHECKED, never inferred safe/affected
  const failRes = await lookupAdvisories({ deps, fetchImpl: async () => { throw new Error("network down"); } });
  assert.equal(failRes.unavailable, true);
  assert.ok(failRes.results.every((r) => r.status === ADVISORY_STATUS.NOT_CHECKED && r.advisories.length === 0));
  // sanitized storage keeps metadata only
  const san = sanitizeAdvisoryData(res);
  assert.equal(san.results[0].status, ADVISORY_STATUS.KNOWN);
  assert.ok(!JSON.stringify(san).includes("source"));
});
