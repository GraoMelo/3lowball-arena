# Preservation harnesses H44–H49

Local preservation and independent backup of the 3lowball evidence, repositories and releases.
The **vault lives outside the public repo** (default `C:\Users\<user>\Python7\3lowball-vault`,
override with the `LOWBALL_VAULT` env var) so private Core evidence and local paths are never
published by GitHub Pages. Only the scripts and a redacted summary
(`artifacts/preservation/H44-H49-summary.json`) are committed.

## Harnesses
| ID | Script | What it does | Gate |
|---|---|---|---|
| H44 | `H44-evidence-vault.mjs` | Copies **committed blob bytes** (`git show HEAD:path`) of site evidence (docs/website, web-audit, functional-tests) + read-only Core evidence (harness receipts, release notes, specs, FINAL/H25 reports) into `vault/evidence/` with a SHA-256 manifest | PASS = all copied files re-hash equal |
| H45 | `H45-repo-backup.mjs` | `git bundle create --all` for the arena repo and the Core repo into `vault/repos/<name>.bundle`, records HEAD/refs, runs `git bundle verify` | PASS = bundles created and verified |
| H46 | `H46-release-backup.mjs` | Copies Core release artifacts (`artifacts/release/v0.5.0-rc.1`, `v0.7.0-rc.1`: wheel, sdist, SHA256SUMS, SBOM, manifests, logs) into `vault/releases/<tag>/` and verifies every SHA256SUMS entry | PASS = all SHA256SUMS entries match |
| H47 | `H47-restore-drill.mjs` | Clones both repos from the vault bundles into a temp dir (`core.autocrlf=false`), verifies HEAD, re-hashes restored arena evidence against H44, runs site tests in the restored clone, removes the temp dir | PASS = all checks ok |
| H48 | `H48-integrity-report.mjs` | Re-hashes every vault file against H44/H46 manifests + H45 bundles; flags missing/mismatched/unlisted files; computes an overall vault digest | PASS = 0 issues |
| H49 | `H49-run-all.mjs` | Runs H44→H48 in order, writes `vault/manifests/H49-manifest.json`, `vault/PRESERVATION-INDEX.md`, `vault/receipts/H49-receipt.json` and the redacted repo summary | PASS = all five harnesses PASS |

## Run
```powershell
node preservation/H49-run-all.mjs
```
Receipts and manifests are written under the vault (`vault/receipts/H4x-receipt.json`,
`vault/manifests/H4x*.json`). The redacted public summary is written to
`artifacts/preservation/H44-H49-summary.json`.

## Restore (manual)
```powershell
git -c core.autocrlf=false clone <vault>\repos\arena.bundle arena-restored
git -c core.autocrlf=false clone <vault>\repos\core.bundle core-restored
node tests/viewer.test.mjs
node --test tests/browser-analysis.test.mjs tests/diagnostic-engine.test.mjs
```

## Limitations (honest)
- The vault is on the same machine. It is independent from GitHub and Cloudflare, but not from
  this computer: copy the vault directory to independent offline media (operator action).
- Core tests are not re-executed in the restore drill (git-level + file-presence checks only);
  the site regression tests are executed in the restored clone.
- Release assets copied are the locally built ones from the Core repo (`artifacts/release/`);
  no public package registry (PyPI/Zenodo) was used, so nothing else is claimed.
- H44 collects only Git-tracked evidence, captured from committed blobs (`git show HEAD:path`), so
  hashes are byte-identical to the restore clone made with `core.autocrlf=false` on any platform.
  Uncommitted working-tree edits are not captured until committed.
- No secrets/tokens are copied into the vault: `.env.deploy.local` is excluded.
