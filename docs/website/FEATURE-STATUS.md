# FEATURE-STATUS.md — 3lowball Arena: available / blocked / planned (2026-12-17, H50–H63)

Verified by Node tests (20 pass + viewer parity) and Playwright H62 suite (101/101 local checks;
re-run against production after deployment). The product works entirely client-side with no API.

## Available (working, verified in a real browser)
| Feature | Where | What is really implemented |
|---|---|---|
| Product homepage (root URL) | `/` → `#arena` | Wordmark, four-color identity, drag-drop, Select files / Select folder / Import ZIP, GitHub URL import, SUBMIT PROJECT, privacy line; no account/wizard/infra controls |
| Submission lifecycle | homepage run panel | IDLE→SELECTED→IMPORTING→PREPARING→ANALYZING→COMPARING→GENERATING_REPORT→COMPLETE/PARTIAL/BLOCKED/ERROR/CANCELLED; real counters, elapsed, determinate (processed/total) or indeterminate bar, Cancel, Retry; auto-scroll feedback |
| Import — local | files, folder, drag-drop | Classification of `.py .pyw .pyi .ipynb .pyx .pxd`, packaging manifests, configs, metadata-only compiled extensions; excluded credentials/venvs/caches never read; limits 240 files / 256 KiB file / 6 MiB total; import summary lists skipped+excluded |
| Import — archives | ZIP (stored/deflate), `.tar.gz/.tgz` | Safe-path validation, malformed/encrypted/ZIP64 rejection, decompression limits (24 MiB archive, 32 MiB expanded, 1500 entries) |
| Import — GitHub | public repo URL | api.github.com repo/commit/tree + raw.githubusercontent.com files (fallback contents API), no credentials, bounded size/count, rate-limit → BLOCKED + ZIP alternative, private repos unsupported; verified with pypa/sampleproject |
| Static pre-screen + candidates | Web Worker `project-worker.mjs` (+ main-thread fallback) | String/comment-aware rules (Py2 print/except/raise/<>/backticks, has_key, wildcard import, mutable default, open() without encoding, legacy xrange/unicode/basestring/long/iteritems/iterkeys/itervalues) with candidate textual edits; notebook code cells; **pre-screen only — NOT Core Drill Bit AST engine** |
| Sparse DSM | results/comparing | Import-graph adjacency, Kahn topological order, cycles, Warshall reachability |
| Drill Bit Forge | homepage Forge section | 4 tool tiers auto-selected by effort points; 9 states driven by real events; pixel-art drill; shaft = real progress; heat = findings; live findings list |
| Fuse Arena | homepage Fuse section | 4 pixel-art opponents (3.13/3.14/3.15/3.16-preview), 4 streets, action model CHECK/OUT/RAISE/HEADS UP/FOLD/DROP IT/ALL IN; classifications; RAISE only from OEP evidence, never static |
| Results report | results section | Overview, structure, files, capabilities/compatibility, dependencies+requires-python, rules, candidates, blocked, skipped/excluded/warnings, estimated opportunities (not confirmed), evidence class LOCAL_STATIC_PRE_SCREEN, optional collapsed technical details |
| Exports | results actions | Download report JSON; download `.patch` candidates (clearly static suggestions); history export/restore |
| Evidence Inspector (legacy view) + OEP import in Fuse | `#inspector`, Fuse | Structural OEP validation, SPEC-004 score recompute, WebCrypto JCS SHA-256 + Ed25519 verify, local inspection report |
| History | `#history` | IndexedDB sanitized summaries (no source/excerpts/patches), open, delete, export, restore, clear all, storage note |
| Institutional pages | `#about #technology #research #funding` | Preserved institutional content; all legacy anchors work |
| Legacy Arena views | `#dashboard #cpu-league #gpu-league #compatibility-league #catalog #inspector #calculator #methodology #submission-guide #docs #analysis` | Preserved; `#diagnostic` aliases legacy analysis without infra UI |

## Blocked / disabled (by design or not provisioned)
| Item | State | Reason |
|---|---|---|
| Public evidence publishing | **UNAVAILABLE** (button disabled + badge + note) | Backend public submissions disabled; no operator token exposed |
| OEP evidence export from browser run | **UNAVAILABLE** (disabled + note) | Requires Core runtime run; static pre-screen is not eligible |
| Competitive Lowball Score from static analysis | **NOT ASSIGNED** | SPEC-004 requires required evidence; no score shown without packet |
| Fuse runtime experiments / confirmed performance | **NOT IN BROWSER** | Requires Core CLI/TUI runs; browser shows documented release facts labelled as such |
| Worker remote reads/validation, public reports | **BLOCKED** (503 `local_only` / 403) | Unchanged: no budget snapshot, no D1/SUBMIT_TOKEN; product does not call the Worker |
| Python execution (browser/server) | **NEVER** | `python_execution:false`; imported content only parsed as text |
| Private GitHub repositories | **NOT SUPPORTED** | Public API only; ZIP alternative offered |
| D1 / KV / R2 / Queues | **NOT PROVISIONED** | Per operator instruction |
| PT/ES full translations | **PARTIAL** | Navigation/hero/buttons + institutional headings; body English fallback |
| Complete WCAG 2.2 AA certification | **NOT CLAIMED** | Automated + manual checks only |
| Field Core Web Vitals | **NOT AVAILABLE** | No analytics/tracking; lab measurements only |

## Planned
- Optional operator-defined budget snapshot for temporary cloud-read windows (never fabricated).
- D1-backed public reports after operator retention policy + review.
- Richer browser-side rules aligned with the Core catalog; full TOML/YAML dependency parsers.
- Complete PT/ES translations; PNG social image.

## Reliability rule
No local feature depends on the Cloudflare Worker: with all Worker requests blocked the full pipeline
passes (Playwright case 14) and the product makes zero Worker requests.
