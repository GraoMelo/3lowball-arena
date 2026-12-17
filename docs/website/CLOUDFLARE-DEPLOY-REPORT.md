# CLOUDFLARE-DEPLOY-REPORT.md — first Worker deployment (2026-12-17)

## Status
- Worker **DEPLOYED and verified** on Workers Free, subdomain `everton-win32.workers.dev`.
- **Site NOT merged/pushed in this stage** (feature branch `feature/investor-website` only; GitHub Pages unchanged).
- No paid plan, no payment method, no other Worker touched. Broad OAuth login was **not** used.

## Published endpoint
- Base URL: `https://3lowball-arena-api.everton-win32.workers.dev`
- Version: `1.0.0` · Environment: `production`
- Deployed version ID: `0a6be2e3-1b7b-4faa-bc42-8633e24179a5` (100% of traffic; `wrangler deployments list`, deployed 2026-12-17T14:17:16Z)
- Auth for the deploy: **scoped API token** (Editor, Individual Worker `3lowball-arena-api`, 7-day expiry, no billing) supplied by the operator
  in a local gitignored `.env.deploy.local` (inside the gitignored Cloudflare bundle folder); token value never printed, never in chat/Git.
  **Operator should revoke this token now that the deploy is done** (Cloudflare dashboard → API Tokens → Revoke).

## Resources effectively provisioned
- Worker script `3lowball-arena-api` (upload 30.36 KiB / gzip 9.19 KiB), `workers_dev: true`, observability off, `send_metrics: false`.
- Durable Object binding `ARENA_BUDGET` → class `ArenaBudget` (SQLite-backed, migration tag `v1-arena-budget`).
- Rate-limit bindings: `RATE_LIMITER` (20 req/60 s, namespace 315001), `SUBMIT_RATE_LIMITER` (3 req/60 s, namespace 315002).
- Vars: `ENVIRONMENT=production`, `ALLOWED_ORIGINS=https://graomelo.github.io`, `ALLOWED_REPOSITORIES=GraoMelo/3lowball-arena`.

## Resources NOT provisioned
- D1: **not bound** (no database, no migrations, no SUBMIT_TOKEN secret).
- KV, Queues, R2, Cache: not provisioned.
- `OTHER_WORKERS_SNAPSHOT` policy secret: **not set** → budget gate fail-closed (`budget_status: local_only`).

## Verification executed (HTTPS, live)
1. `node scripts/deploy-worker.mjs` — deploy succeeded; printed URL + version ID; no token in output.
2. `node scripts/verify-deployment.mjs` — **17/17 checks PASS**:
   - `GET /health` → 200 `{"status":"ok","version":"1.0.0","environment":"production"}`; `Access-Control-Allow-Origin: https://graomelo.github.io`.
   - `GET /capabilities` → 200; CORS allowed; `python_execution:false`; `report_submission:false`;
     `budget_status:"local_only"`; `github_public_reads:false`; `public_reports:false`.
   - Foreign origin `https://example.invalid` → **403** `origin_not_allowed`, no ACAO header.
   - `OPTIONS /reports/validate` from allowed origin → **204**, `Access-Control-Allow-Methods: POST, OPTIONS`.
   - `GET /github/repository?...` → **503** `local_only` (no upstream call — fail-closed).
   - `POST /reports/validate` → **503** `local_only` (budget admission closed).
   - `POST /reports/submit` with browser origin → **403** `browser_submission_disabled`.
3. `node scripts/production-smoke.mjs https://3lowball-arena-api.everton-win32.workers.dev --expect-local` → PASS (exit 0).
4. Note: the very first verify immediately after deploy saw transient old `Hello World!` responses on some paths
   (propagation); repeat after propagation was 17/17. Re-run `verify-deployment.mjs` to confirm anytime.

## Functionalities available vs blocked
| Capability | State |
|---|---|
| `/health`, `/capabilities` (liveness + configuration, CORS for GitHub Pages origin) | **AVAILABLE** |
| Fail-closed protected routes (`/github/*`, `/reports/validate` → 503 `local_only`) | **AVAILABLE** (by design) |
| GitHub public repo reads | **BLOCKED** — requires admission policy snapshot (see below) |
| Report validation endpoint | **BLOCKED** — same budget admission |
| Report submission (operator-only bearer) | **BLOCKED** — needs D1 + `SUBMIT_TOKEN`; never enabled in this stage |
| Public reports (D1 reads) | **BLOCKED** — D1 not provisioned |
| Arena website & browser-side analysis (`#diagnostic`, `#analysis`, inspector, calculator) | **AVAILABLE** — independent of the API; works offline/local |

## Operational policy for `OTHER_WORKERS_SNAPSHOT`
The snapshot is an operator forecast (same UTC day, expires after 60 min; `snapshot_max_age_seconds: 3600`)
bound to conservative admission `min(1000, 90000 − upper_bound)`. It is not live telemetry, and there is no
reliable automated source without account-level analytics credentials — and the account is shared with other Workers,
so no automated estimate can guarantee the shared Free quota.
Decision for the pilot: **keep no snapshot → `local_only` permanently** (cost US$ 0, zero maintenance, fail-closed).
If a future demonstration window is wanted, the operator enters one conservative upper bound from dashboard analytics
via `wrangler secret put OTHER_WORKERS_SNAPSHOT --env=` (valid ≤60 min); no fabricated numbers, no cron/token automation.
The Arena frontend never depends on the Worker: its local analysis and DEMO run without any API call.

## Budget/cost
- Workers Free only; no D1/KV/Queues usage; no paid plan activated; target US$ 0/month maintained.
- Free-plan exhaustion would interrupt the API, not the static site.

## Rollback
- `wrangler deployments list --env=` then `wrangler rollback <version-id> --env=`; or set `workers_dev:false` and redeploy.
- Site Pages deploy unaffected in this stage (not pushed).

## Exact commands reproduced
```powershell
cd C:\Users\baraka\Python7\3lowball-arena\3lowball-arena-cloudflare-browser-first\arena-cloudflare
node scripts\deploy-worker.mjs            # deploy + verify (reads .env.deploy.local; never prints token)
node scripts\verify-deployment.mjs        # 17/17 PASS against the deployed URL
node scripts\production-smoke.mjs "https://3lowball-arena-api.everton-win32.workers.dev" --expect-local
```
