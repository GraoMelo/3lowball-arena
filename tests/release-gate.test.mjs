import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseShare, validateShare, validateDestination } from "../assets/js/issue-validator.mjs";
import { coverageChartSVG } from "../assets/js/issue-graphics.mjs";

const fixtureText = readFileSync(new URL("../fixtures/share-v1.json", import.meta.url), "utf8");
const fixture = parseShare(fixtureText);
assert.deepEqual(fixture, JSON.parse(fixtureText));
assert.throws(() => parseShare(fixtureText.replace('"target": "3.15"', '"target": "3.15", "target": "3.15"')), /Duplicate/);
assert.throws(() => parseShare('{"x":1,"\\u0078":2}'), /Duplicate/);
for (const field of Object.keys(fixture)) {
  const p = structuredClone(fixture); delete p[field];
  assert.equal(validateShare(p).valid, false, `missing ${field}`);
}
for (const input of ["O/.", "O/..", "O/R%2Fextra", "O/R\n", " O/R", "O-/R", "O--R/R", "https://github.com/O/R/issues", "https://user:pass@github.com/O/R", "https://example.com/O/R"]) {
  assert.equal(validateDestination(input).valid, false, input);
}
for (const input of ["O/R", "https://github.com/O/R.git", "git@github.com:O/R.git"]) assert.equal(validateDestination(input).valid, true);
const overlapping = structuredClone(fixture);
overlapping.topics.forEach(t => { t.files = 40; t.occurrences = 45; });
assert.equal(validateShare(overlapping).valid, true, "counts may overlap across topics");
overlapping.topics[0].files = Number.MAX_SAFE_INTEGER + 1;
assert.equal(validateShare(overlapping).valid, false);
const svg = coverageChartSVG(fixture.coverage, fixture.topics.map(t => ({...t, files: 1, occurrences: 1})));
assert.ok(svg.includes('viewBox="0 0 760 332"'), "three rows fit chart");
assert.ok(!/<script|href=|url\(/i.test(svg));
const css = readFileSync(new URL("../assets/css/glass.css", import.meta.url), "utf8");
assert.ok(css.includes("@supports") && css.includes("prefers-reduced-motion") && css.includes("prefers-reduced-transparency"));
assert.ok(!/url\(|@import/i.test(css));
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.ok(html.includes('href="assets/css/glass.css"'));
assert.ok(html.includes('id="issue-handoff-consent"'));
console.log("Release gate: strict parsing, required fields, destinations, overlapping counts, SVG and glass checks passed.");
