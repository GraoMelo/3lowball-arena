// Node tests for the public cases pilot (D03/D04/D20 demos).
// Validates content integrity of assets/data/public-cases/cases.json and the
// absence of the old generic "#evidence" case links. Static only: no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const casesData = JSON.parse(
  readFileSync(new URL("../assets/data/public-cases/cases.json", import.meta.url), "utf8")
);
const integrationSrc = readFileSync(
  new URL("../assets/js/public-integration.mjs", import.meta.url),
  "utf8"
);

test("cases: three pilot cases with individual slugs and required fields", () => {
  assert.equal(casesData.schema, "3lowball-public-cases/1");
  assert.equal(casesData.cases.length, 3);
  assert.deepEqual(casesData.cases.map((c) => c.service_code), ["D03", "D04", "D20"]);
  const slugs = new Set();
  for (const c of casesData.cases) {
    assert.ok(c.slug && !slugs.has(c.slug), `unique slug for ${c.id}`);
    slugs.add(c.slug);
    for (const field of ["entry", "decision", "rationale", "limits", "next_test"]) {
      assert.ok(typeof c[field] === "string" && c[field].length > 20, `${c.service_code}.${field}`);
    }
  }
});

test("cases: no generic #evidence placeholder links remain", () => {
  assert.ok(!integrationSrc.includes('href = "#evidence"'));
  assert.ok(integrationSrc.includes("#cases/${c.slug}"), "per-case deep links rendered");
});

test("cases D20: numbers match the labeled OEP packet on disk", () => {
  const packet = JSON.parse(
    readFileSync(new URL("../assets/data/public-oep/sample-inconclusive.json", import.meta.url), "utf8")
  );
  const d20 = casesData.cases.find((c) => c.service_code === "D20");
  assert.equal(d20.demo.improvement_percent, packet.metrics.improvement_percent);
  assert.equal(d20.demo.relative_noise_percent, packet.uncertainty.relative_noise_percent);
  assert.equal(d20.demo.status, "INCONCLUSIVE");
  assert.equal(packet.label, "demo");
});

test("cases D04: synthetic diff keeps original, proposed and caller contract", () => {
  const d04 = casesData.cases.find((c) => c.service_code === "D04");
  assert.ok(d04.demo.original.includes("[x.id for x in rows]"));
  assert.ok(d04.demo.caller.includes("[0]"), "indexing caller is part of the demo");
  assert.ok(d04.decision.toLowerCase().includes("reject"));
});
