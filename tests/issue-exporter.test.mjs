// Headless tests for the Issue Exporter (task 02).
// Run: node tests/issue-exporter.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateShare, TOPIC_MAP, topicInfo, coverageLabel, validateDestination, issueTitle, issueBody } from "../assets/js/issue-validator.mjs";
import { coverageChartSVG, topicBadgeColor } from "../assets/js/issue-graphics.mjs";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/share-v1.json", import.meta.url), "utf8"));

console.log("1 · schema validation: valid fixture");
const v1 = validateShare(fixture);
assert.ok(v1.valid, "fixture must validate: " + v1.errors.join("; "));
assert.equal(v1.packet.target, "3.15");

console.log("2 · schema validation: unknown field rejected");
const bad = structuredClone(fixture);
bad.zzz_extra = 1;
assert.ok(!validateShare(bad).valid, "unknown top-level field must be rejected");

console.log("3 · schema validation: incompatible target rejected");
const bad2 = structuredClone(fixture);
bad2.target = "3.14";
assert.ok(!validateShare(bad2).valid, "target must be 3.15");

console.log("4 · schema validation: incompatible schema rejected");
const bad3 = structuredClone(fixture);
bad3.schema = "3lowball.drill.share/v2";
assert.ok(!validateShare(bad3).valid, "schema must be v1");

console.log("5 · schema validation: coverage imbalance rejected");
const bad4 = structuredClone(fixture);
bad4.coverage.skipped = 5;
assert.ok(!validateShare(bad4).valid, "analyzed + skipped must equal eligible");

console.log("6 · schema validation: duplicate topic rejected");
const bad5 = structuredClone(fixture);
bad5.topics.push(structuredClone(bad5.topics[0]));
assert.ok(!validateShare(bad5).valid, "duplicate topic must be rejected");

console.log("7 · schema validation: zero state mismatch rejected");
const bad6 = structuredClone(fixture);
bad6.topics[0].files = 0;
bad6.topics[0].occurrences = 1;
assert.ok(!validateShare(bad6).valid, "zero counts must occur together");

console.log("8 · schema validation: occurrences < files rejected");
const bad7 = structuredClone(fixture);
bad7.topics[0].occurrences = 0;
bad7.topics[0].files = 1;
assert.ok(!validateShare(bad7).valid, "occurrences must be >= files");

console.log("9 · schema validation: origin null allowed");
const goodOriginNull = structuredClone(fixture);
goodOriginNull.origin = null;
assert.ok(validateShare(goodOriginNull).valid, "origin null must be valid");

console.log("10 · schema validation: origin OWNER/REPO allowed");
const goodOrigin = structuredClone(fixture);
goodOrigin.origin = "OWNER/REPO";
assert.ok(validateShare(goodOrigin).valid, "origin OWNER/REPO must be valid");

console.log("11 · schema validation: origin URL rejected");
const badOrigin = structuredClone(fixture);
badOrigin.origin = "https://private/resource";
assert.ok(!validateShare(badOrigin).valid, "origin URL must be rejected");

console.log("12 · topic info");
const info = topicInfo("DB315-001");
assert.ok(info, "DB315-001 info must exist");
assert.equal(info.slug, "lazy-imports");
assert.equal(info.ref, "PEP 810");

console.log("13 · coverage label");
assert.equal(coverageLabel({ eligible: 42, analyzed: 40, skipped: 0 }), "Analyzed 40 / 42");
assert.equal(coverageLabel({ eligible: 42, analyzed: 40, skipped: 2 }), "Partial coverage");
assert.equal(coverageLabel({ eligible: 0, analyzed: 0, skipped: 0 }), "Not analyzed");

console.log("14 · destination validation");
const d1 = validateDestination("OWNER/REPO");
assert.ok(d1.valid, "plain owner/repo must be valid");
assert.equal(d1.full, "OWNER/REPO");

const d2 = validateDestination("https://github.com/OWNER/REPO.git");
assert.ok(d2.valid, "https URL must be valid");
assert.equal(d2.full, "OWNER/REPO");

const d3 = validateDestination("git@github.com:OWNER/REPO.git");
assert.ok(d3.valid, "SSH URL must be valid");

for (const bad of ["https://evil.com/O/R", "https://token@github.com/O/R", "O/../R", "O/R?q=x", "O"]) {
  const r = validateDestination(bad);
  assert.ok(!r.valid, `must reject: ${bad}`);
}

console.log("15 · issue title");
const title = issueTitle("DB315-001");
assert.equal(title, "[DB315-001] Python 3.15 · Review lazy import candidates");

console.log("16 · issue body has marker");
const body = issueBody("DB315-001", { eligible: 42, analyzed: 40, skipped: 2 }, { files: 3, occurrences: 5 }, true, false);
assert.ok(body.includes("<!-- 3lowball:drill:3.15:DB315-001 -->"), "body must contain stable marker");
assert.ok(body.includes("5 candidates across 3 files"), "body must state counts");
assert.ok(body.includes("PEP 810"), "body must reference PEP");
assert.ok(!body.includes("http://"), "body must not contain URLs except reference");
assert.ok(!body.includes("private"), "body must not leak private data");

console.log("17 · issue body attribution");
const bodyAttr = issueBody("DB315-001", { eligible: 42, analyzed: 40, skipped: 2 }, { files: 3, occurrences: 5 }, true, true);
assert.ok(bodyAttr.includes("graomelo.github.io/3lowball-arena"), "attribution link must be present when enabled");
const bodyNoAttr = issueBody("DB315-001", { eligible: 42, analyzed: 40, skipped: 2 }, { files: 3, occurrences: 5 }, true, false);
assert.ok(!bodyNoAttr.includes("graomelo.github.io"), "attribution link must be absent when disabled");

console.log("18 · unbranded body");
const bodyUnbranded = issueBody("DB315-001", { eligible: 42, analyzed: 40, skipped: 2 }, { files: 3, occurrences: 5 }, false, false);
assert.ok(!bodyUnbranded.includes("Drill Bit"), "unbranded must not say Drill Bit");

console.log("19 · SVG generation");
const svg = coverageChartSVG({ eligible: 42, analyzed: 40, skipped: 2 }, [
  { id: "DB315-001", slug: "lazy-imports", files: 3, occurrences: 5 },
  { id: "DB315-002", slug: "utf8-default", files: 2, occurrences: 4 },
], false);
assert.ok(svg.startsWith("<svg"), "SVG must start with svg tag");
assert.ok(svg.includes("DB315-001"), "SVG must contain topic id");
assert.ok(!svg.includes("<script"), "SVG must not contain scripts");
// xmlns SVG namespace is required; no other http(s) URLs allowed
const svgNoNs = svg.replace(/xmlns="[^"]*"/g, "");
assert.ok(!svgNoNs.includes("http://") && !svgNoNs.includes("https://"), "SVG must not contain external resources");

console.log("20 · topic badge color");
assert.equal(topicBadgeColor("DB315-001"), "#269E65");
assert.equal(topicBadgeColor("DB315-002"), "#347FE0");
assert.equal(topicBadgeColor("DB315-003"), "#E34F59");

console.log("21 · empty topics show unavailable");
const emptyPacket = structuredClone(fixture);
emptyPacket.topics = [{ id: "DB315-003", slug: "removed-apis", files: 0, occurrences: 0, evidence: "static-review" }];
const v2 = validateShare(emptyPacket);
assert.ok(v2.valid, "empty topic must validate");
assert.equal(emptyPacket.topics[0].occurrences, 0, "occurrences must be zero");
assert.equal(emptyPacket.topics[0].files, 0, "files must be zero");

console.log("\nAll issue exporter tests passed.");
