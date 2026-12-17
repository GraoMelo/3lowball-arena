# CLOUDFLARE-INTEGRATION.md — browser-first bundle analysis & integration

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
4. **CSP delta (exact, no wildcards):** `connect-src` += the planned Worker origin +
   `http://127.0.0.1:8787` (local Wrangler dev); `worker-src 'self'`. Site remains functional
   with the API absent (kill-switch property required by the handoff).
5. Digit shortcuts 1–9/0 unchanged (diagnostic appended as 11th section).

## Explicitly NOT done
- No `wrangler deploy`, no D1 enablement, no secrets, no production smoke (no live URL exists).
- No report publication path from the browser; scores from API reports would be self-reported.
- Bundle source itself is not vendored into the published site (only the adapted browser engine).

## Residual risks (from bundle docs, concurred)
DO budget/rate-limit counters are per-location approximations; GitHub unauthenticated quotas
(~60 req/h/IP) bind online mode first; Free-plan exhaustion = unavailability, not an upgrade trigger.
