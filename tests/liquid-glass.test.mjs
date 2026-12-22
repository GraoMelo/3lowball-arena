// Production integrity gate, no browser or package installation required.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const provenance = JSON.parse(read("assets/vendor/liqui/provenance.json"));
const pkg = JSON.parse(read("ui/liquid-glass/package.json"));
const lockBytes = read("ui/liquid-glass/package-lock.json");
const lock = JSON.parse(lockBytes);
assert.equal(sha256(lockBytes), provenance.lockfile_sha256, "lockfile must match the released bundle");
for (const [name, artifact] of Object.entries(provenance.artifacts)) {
  assert.match(name, /^[\w.-]+$/);
  const bytes = read(`assets/vendor/liqui/${name}`);
  assert.equal(bytes.length, artifact.bytes, `${name} byte count`);
  assert.equal(sha256(bytes), artifact.sha256, `${name} hash`);
}
for (const dependency of provenance.packages) {
  assert.equal(lock.packages[`node_modules/${dependency.name}`].version, dependency.version);
  if (pkg.dependencies[dependency.name]) assert.equal(pkg.dependencies[dependency.name], dependency.version);
}
const html = read("index.html").toString();
for (const asset of ["assets/vendor/liqui/site.js", "assets/vendor/liqui/site.css", "assets/css/liquid-site.css"]) {
  assert.ok(html.includes(`"${asset}"`), `${asset} must be linked`);
  assert.ok(read(asset).length > 0);
}
console.log("Liquid Glass integrity: lockfile, production hashes, dependency versions and local assets verified.");
