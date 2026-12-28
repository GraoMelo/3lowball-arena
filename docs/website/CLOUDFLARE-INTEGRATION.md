# CLOUDFLARE-INTEGRATION.md — browser-first bundle analysis & integration

> **Status update 2026-12-17 (H50–H63 product recovery):** the public UX no longer exposes any
> Worker origin input, API status check, budget/CORS/rate-limit details or capability JSON; those
> developer details live only in documentation. The product homepage analyzes projects entirely
> client-side (Web Workers + local export) and makes **zero requests** to the Worker. The deployed
> Worker, its allowlist, fail-closed budget policy and routes are unchanged. See
> `PRODUCT-UX-RECOVERY.md`.
>
> **Status update 2026-12-17 (final round):** the Worker `3lowball-arena-api` **is deployed** at
> `https://3lowball-arena-api.everton-win32.workers.dev` (version 1.0.0, production) with a scoped
> API token, on Workers Free. Budget policy has no snapshot → `local_only` (protected routes 503).
> D1/KV/Queues/secrets not provisioned. The frontend now integrates this URL as the prefilled
> trusted origin in `#diagnostic` (on-demand status check only; local modes never call it) and the
> Worker origin is allowed in CSP `connect-src`. See `CLOUDFLARE-DEPLOY-REPORT.md` and
> `FEATURE-STATUS.md`. Earlier statements in this file that the Worker is undeployed describe the
> bundle-analysis state before deployment.

Date: 2026-12-17 · Source bundle (user-provided, local-only, gitignored here):
`3lowball-arena-cloudflare-browser-first/arena-cloudflare/` (+ .zip). Not committed, not published
by GitHub Pages (`.gitignore` entries added — Pages workflow uploads path ".").

## What the bundle is (verified by inspection + tests)
- **Worker API** (`src/worker.mjs`, wrangler 4.175.0 pinned, Node ≥22): `GET /health`,
  `GET /capabilities` (`python_execution:false`), `GET /github/repository|tree|file`
  (allowlisted public repos only, redirect:error, bounded sizes/pages), `POST /reports/validate`,
  operator-only `POST /reports/submit` (bearer secret server-side), `GET /reports/{id}`.
  Abuse/cost controls: IP rate limiters (20/min, submit 3/min), SQLite Durable Object budget
  (`ArenaBudget`), D1 optional/unbound by default, observability off, no KV/Queues/billing.
- **Browser demo** (`browser/`): local `.py` lexical inventory in a Web Worker
  (`staticMetrics`: bytes/lines/blank/comment-like/leading-tab/max-line) + optional GitHub-read
  mode with commit-pinned BFS queue, client budget 18 req/60s, Retry-After handling, expiry.
  Never executes Python; export is on-device JSON.
- **Local verification run 2026-12-17:** `node --test test/budget.test.mjs test/worker.test.mjs
  test/quota-review.test.mjs browser/engine.test.mjs` → **15 pass / 0 fail** (+20 mocked Worker
  assertions). `npm ci`/wrangler dry-run **not** run (would download; no deploy authorized).
- **Status honesty:** Worker **not deployed**. Planned workers.dev origin in docs/config is a
  format, not a live API. Nothing here changes that.

## Integration into this site (this commit)
Following the bundle's own `docs/OPENCODE.md` ("First frontend change" + browser-first contract):
1. New Arena view **`#diagnostic`** (`assets/js/diagnostic.js` + `diagnostic-engine.mjs` +
   `analyzer.mjs` Web Worker, adapted from the bundle's MIT demo engine; tests ported to
   `tests/diagnostic-engine.test.mjs`).
2. **Local mode is the default and fully functional:** file picker → Worker computes metrics →
   text-only render → optional on-device JSON download. Zero network, zero execution.
3. **Online mode stays inert until an operator deploys the Worker:** base URL empty by default;
   flow = `/capabilities` feature-detect (`github_public_reads===true && python_execution===false`
   required) → commit-pinned `collectRepo`. Browser never calls `/reports/submit`.
   `collectRepo(..., {batch:true})` is opt-in only: it requires `github_batch` in `/capabilities`,
   sends at most 15 validated `.py` paths per batch (2 MB browser ceiling, 512 KiB Worker
   aggregate), and falls back to legacy `/github/file` on unsupported/invalid/partial-error
   responses. The default import path remains direct GitHub API with zero Worker calls.
4. **CSP delta (exact, no wildcards):** `connect-src` += the planned Worker origin +
   `http://127.0.0.1:8787` (local Wrangler dev); `worker-src 'self'`. Site remains functional
   with the API absent (kill-switch property required by the handoff).
5. Digit shortcuts 1–9/0 unchanged (diagnostic appended as 11th section).

## Browser-side analysis (architectural revision)

The Arena does not depend on the Worker for its core analysis. Client-side modules shipped:
- **Static pre-screen** (`static-rules.mjs`, `analysis-worker.mjs`, `#analysis` view): string/comment-aware
  lexical detection of Py2-era syntax (`print x`, `except X, e:`, `raise X, msg`, `<>`, backticks), legacy
  names (`xrange`, `unicode`, `basestring`, `long`, `.iteritems/.iterkeys/.itervalues`) with candidate textual
  transforms, `open()` without encoding (UTF001 mirror), mutable defaults, wildcard imports — plus metrics.
  **Pre-screen only, NOT the Core Drill Bit AST engine; all candidates require Core dynamic validation.**
- **Sparse DSM** (`dsm.mjs`): adjacency matrix over the selected files' import graph, Kahn topological order,
  cycle residue, Warshall reachability. Bounded (≤32 files).
- **OEP cryptographic verification** (`jcs.mjs`, `oep-verify.mjs`): RFC 8785 JCS canonicalization,
  SHA-256 digest recomputation, WebCrypto Ed25519 verification → computed class E2/E1. Verified against the
  real bundled sample packet in Node tests (digest + signature match).
- **Lowball Score** and structural validation remain the existing `scoring.js` + `viewer-core.js`
  (SPEC-004 vectors, untouched); Evidence Inspector combines them with the crypto verifier.
- WebAssembly/Pyodide/WebGPU were evaluated and **not** added: no proven need for this static scope, would add
  large downloads/CDN dependencies, violate the no-external-resource constraint and the cost/offline design.
  Revisit only with measured benefit and a local bundle.

Taxonomy shown in the UI: browser lexical inventory < Core Drill Bit static analysis < Fuse experimental
validation < OEP evidence validation < confirmed SPEC-004 performance score. No competitive score is ever
attached to browser pre-screen results.

## Explicitly NOT done
- No `wrangler deploy`, no D1 enablement, no secrets, no production smoke (no live URL exists).
- No report publication path from the browser; scores from API reports would be self-reported.
- Bundle source itself is not vendored into the published site (only the adapted browser engine).

## Residual risks (from bundle docs, concurred)
DO budget/rate-limit counters are per-location approximations; GitHub unauthenticated quotas
(~60 req/h/IP) bind online mode first; Free-plan exhaustion = unavailability, not an upgrade trigger.
