// Headless tests for Arena Lite viewer/scoring (run: node tests/viewer.test.mjs)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeScore } from "../assets/js/scoring.js";
import { actionForPacket, validatePacket } from "../assets/js/viewer-core.js";

const vectors = JSON.parse(readFileSync(new URL("../assets/data/score-vectors.json", import.meta.url), "utf8"));
for (const vector of vectors.vectors) {
  const result = computeScore(vector.packet);
  assert.equal(result.status, vector.expected_status, `${vector.name} status`);
  assert.equal(result.score, vector.expected_score, `${vector.name} score`);
}

// hostile strings are rejected by validation and never needed as HTML
const hostile = structuredClone(vectors.vectors[0].packet);
hostile.participant_alias = '<img src=x onerror=alert(1)>';
const aliasErrors = validatePacket(hostile);
assert.ok(aliasErrors.some((e) => e.includes("participant_alias")), aliasErrors.join(";"));

const leaked = structuredClone(vectors.vectors[0].packet);
leaked.metrics.improvement_percent = "203.0.113.9";
assert.ok(validatePacket(leaked).length > 0, "sensitive/type errors must be reported");

const failed = structuredClone(vectors.vectors[0].packet);
failed.functional_validation = { status: "failed", tests_run: true };
assert.equal(actionForPacket(failed, computeScore(failed)).action, "OUT");

const perfect = vectors.vectors[0].packet;
const perfectScore = computeScore(perfect);
assert.equal(actionForPacket(perfect, perfectScore).action, "RAISE");

const sample = JSON.parse(readFileSync(new URL("../assets/data/sample-packet.json", import.meta.url), "utf8"));
const sampleErrors = validatePacket(sample);
assert.deepEqual(sampleErrors, [], `sample packet must validate: ${sampleErrors.join("; ")}`);

console.log("viewer tests passed");
