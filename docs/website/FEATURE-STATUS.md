# FEATURE-STATUS.md — 3lowball Arena: available / blocked / planned (2026-12-17)

Verified by Node regression tests (14 pass) and Playwright E2E (65/65 pass against local preview;
re-run against the published origin after deployment). Everything under "Available" works fully
client-side, without any API call.

## Available (working, verified in a real browser)
| Feature | Where | What is really implemented |
|---|---|---|
| Institutional landing §01–§13 | `/` (`index.html`) | Sections, hero, CTA links, roadmap, funding, FAQ, footer; EN complete; PT/ES headings/CTAs with EN fallback |
| Arena views (10 preserved routes) | `#dashboard` … `#docs` | Dashboard stats, CPU/GPU/Compatibility leagues from `rankings.json`, Optimization Catalog, Methodology, Submission Guide, Docs |
| Evidence Inspector (local) | `#inspector` | OEP public allowlist validation, Lowball Score recompute (SPEC-004 JS port, parity vectors), action mapping (OUT/INCONCLUSIVE/UNSCORED/CANDIDATE/CHECK/RAISE), **WebCrypto SHA-256 over RFC 8785 JCS + Ed25519 signature verify** → computed class E1/E2, inspection report JSON export (no upload) |
| Local Python Diagnostic | `#diagnostic` | Web Worker lexical inventory (bytes, lines, blank, comment-like, leading-tab, longest line); bounded (≤32 files, ≤64 KiB/file, ≤512 KiB total); JSON export; zero network in local mode |
| Browser Static Analysis + sparse DSM | `#analysis` | String/comment-aware pre-screen (Py2 `print`/`except X, e:`/`raise X, msg`/`<>`/backticks, `has_key`, wildcard import, mutable default, `open()` without encoding = UTF001 mirror, legacy names `xrange`/`unicode`/`basestring`/`long`/`.iteritems/.iterkeys/.itervalues`) with candidate textual edits; top-level import extraction; import-graph DSM (adjacency matrix, Kahn topological order, cycle residue, Warshall reachability); JSON export (no full source). **Pre-screen only — NOT the Core Drill Bit AST engine** |
| Local Score Calculator | `#calculator` | SPEC-004 recompute from form inputs (same formula/vectors as Python engine tests) |
| Interactive DEMO | `#arena-demo` | Labelled DEMO opponent street outcomes + Forge simulated load cycle (not hardware temperature) |
| Cloudflare Worker liveness | `#diagnostic` "Check API status" | One on-demand `GET /health` + `GET /capabilities` with CORS; no polling; works from `https://graomelo.github.io` origin |
| Worker protected behavior | `https://3lowball-arena-api.everton-win32.workers.dev` | `/health`, `/capabilities` 200; foreign origin 403; `/github/*` and `/reports/validate` fail-closed 503 `local_only`; `/reports/submit` with browser origin 403 `browser_submission_disabled`; `python_execution:false` |

## Blocked / disabled (by design or not provisioned)
| Item | State | Reason |
|---|---|---|
| Worker remote GitHub repo reads | **BLOCKED** (503 `local_only`) | Fail-closed budget admission; no `OTHER_WORKERS_SNAPSHOT` policy set |
| Worker server-side report validation | **BLOCKED** (503 `local_only`) | Same budget admission |
| Public report submission | **BLOCKED** (403 browser; operator channel off) | No D1 database, no `SUBMIT_TOKEN` secret |
| Public reports storage/read | **BLOCKED** | D1 not provisioned (per instruction) |
| KV / Queues / R2 | **NOT PROVISIONED** | Per instruction |
| Python execution (browser or server) | **BLOCKED / not implemented** | `python_execution:false`; files never executed |
| Core Drill Bit AST engine, Fuse runtime experiments, real benchmarks in browser | **NOT IMPLEMENTED in browser** | Requires Core CLI/TUI runtimes; browser has a documented lexical pre-screen only |
| Pyodide / WebAssembly / WebGPU | **NOT INTEGRATED** | Evaluated; no demonstrated need for this scope, would add large external downloads; offline/cost constraints |
| PT/ES full body translations | **PARTIAL** | Heading/CTA dictionaries; body falls back to EN (documented) |
| Complete WCAG 2.2 AA certification | **NOT CLAIMED** | Automated + manual checks only |
| Field Core Web Vitals / real-user INP | **NOT AVAILABLE** | No analytics/tracking; lab measurements only |

## Planned (not implemented)
- Operator-defined conservative budget snapshot for temporary cloud-read windows (no fabricated estimates; not automated).
- D1-backed public reports after operator review/retention policy exists.
- More browser-side rules aligned 1:1 with Core `rules/catalog.json`; richer DSM visualization.
- Full PT/ES translations; PNG social image.

## Reliability rule
No local feature depends on the Worker: with all requests to `workers.dev` blocked, local diagnostic,
static analysis, DSM, inspector, score calculator and exports still pass (Playwright scenario F).
