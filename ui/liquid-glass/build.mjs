import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(here, "../../assets/vendor/liqui");
await mkdir(output, { recursive: true });
const result = await build({
  absWorkingDir: here, entryPoints: ["site.jsx"], outfile: resolve(output, "site.js"),
  bundle: true, minify: true, format: "esm", platform: "browser", target: ["es2022"],
  jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  metafile: true, legalComments: "eof", sourcemap: false, charset: "utf8",
});
const dependencies = ["@liqui-design/glass", "react", "react-dom", "scheduler"];
const inventory = [];
const notices = ["3lowball Arena — self-hosted Liquid Glass runtime\n"];
for (const name of dependencies) {
  const dir = resolve(here, "node_modules", name);
  const pkg = JSON.parse(await readFile(resolve(dir, "package.json"), "utf8"));
  const license = await readFile(resolve(dir, "LICENSE"), "utf8");
  inventory.push({ name, version: pkg.version, license: pkg.license });
  notices.push(`\n--- ${name}@${pkg.version} ---\n${license}`);
}
await writeFile(resolve(output, "THIRD-PARTY-NOTICES.txt"), notices.join("\n"));
const artifacts = {};
for (const name of ["site.js", "site.css", "THIRD-PARTY-NOTICES.txt"]) {
  const bytes = await readFile(resolve(output, name));
  artifacts[name] = { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
const lock = await readFile(resolve(here, "package-lock.json"));
await writeFile(resolve(output, "provenance.json"), JSON.stringify({
  schema: "3lowball.liqui-build/v1", packages: inventory,
  lockfile_sha256: createHash("sha256").update(lock).digest("hex"), artifacts,
}, null, 2) + "\n");
// Detailed dependency graph remains local; it is not part of the Pages artifact.
await writeFile(resolve(here, "build-meta.json"), JSON.stringify(result.metafile, null, 2));
console.log(JSON.stringify({ packages: inventory, artifacts }, null, 2));
