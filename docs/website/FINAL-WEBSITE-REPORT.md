# FINAL-WEBSITE-REPORT.md (H43) — Investor website transformation

Date: 2026-12-17 · Branch: `feature/investor-website` (sibling public repo `3lowball-arena`) · Core repo: **unchanged** (read-only).
Production (`main` → GitHub Pages) **not deployed**: push/publication requires explicit operator authorization (H41).

## Local preview
```powershell
cd ../3lowball-arena
python -m http.server 8734 --bind 127.0.0.1
# http://127.0.0.1:8734/          institutional landing
# http://127.0.0.1:8734/#dashboard  Arena app (deep links preserved)
node tests/viewer.test.mjs        regression gate (expect: viewer tests passed)
```

## Deployment procedure (when authorized)
1. Review this report + Lighthouse reports; run `node tests/viewer.test.mjs` on the branch.
2. Merge/fast-forward `feature/investor-website` → `main` in this repo; push `main`.
3. Existing `.github/workflows/pages.yml` deploys automatically (least-privilege, path ".";
   heavy artifacts excluded via `.gitignore`). No secrets, no build step, no transaction system.
4. Verify: `/`, `/#dashboard`, `/#inspector` with sample packet, subpath asset URLs, 404 fallback (Pages default).

## Gate ledger
| Phase | Gate | Evidence |
|---|---|---|
| H26 Audit | PASS | `artifacts/web-audit/BASELINE.md`; baseline node tests exit 0 |
| H27 Reference | PARTIAL | `REFERENCE-ANALYSIS.md` from fetched structure; JS-rendered motion/mobile of reference not inspectable |
| H28 Skills/MCP | PARTIAL | 3 project skills created; `frontend-design`/`playwright-cli` unavailable here (not installed); Lighthouse 13.9.0 via npx |
| H29 Design system | PASS | `DESIGN.md`, `BRAND.md`, `assets/brand/` |
| H30 Homepage §01–§13 | PASS | landing in `index.html`; metrics reconciled to v0.7.0-rc.1 |
| H31 Motion | PASS | `motion.js` + CSS; reduced-motion/no-JS verified |
| H32 Assets | PASS | 12 original SVGs in `assets/illustrations/` |
| H33 Arena preservation | PASS | all 10 views/routes; scoring.js/vectors untouched; node tests exit 0 |
| H34 Demo | PASS | `demo.js` labelled DEMO; browser-verified HEADS UP + Forge states |
| H35 i18n | PARTIAL | EN complete; PT/ES headings+CTAs with documented EN fallback |
| H36 Tech | PASS | vanilla static, relative URLs, CSP, no CDN/tracking |
| H37 SEO | PASS | meta/OG/canonical/robots/sitemap/JSON-LD; INVESTOR-OVERVIEW.md |
| H38 Accessibility/responsive | PARTIAL | Lighthouse a11y 100; only ~785px viewport renderable here |
| H39 Performance | PARTIAL | Perf 71–75 (target ≥90 unmet, lab/host-bound); LCP 1.5s, CLS 0, 98KiB met |
| H40 Visual/functional | PARTIAL | 8 screenshots + 2 refinement cycles; no Playwright multi-viewport suite (tooling unavailable) |
| H41 Deploy prep | PASS (prep only) | workflow unchanged; NO deploy performed |
| H42 Investor review | PARTIAL | 85/100 (below 90 target — see below; not inflated) |
| H43 Delivery | PASS | this report set; local commits per phase group; core untouched |

## H42 investor-readiness scorecard (internal, subjective except where noted)
| Criterion | Max | Score | Basis |
|---|---|---|---|
| Visual identity | 20 | 17 | Original token system/wordmark/illustrations; drill figures are minimal-geometric (could be richer) |
| Narrative & value proposition | 20 | 18 | §01–§13 arc complete; problem→funding clear in first viewports |
| Technical credibility | 20 | 19 | Every figure traced (EVIDENCE-SOURCES.md); blockers named on-page |
| Functional demonstration | 15 | 12 | Working Arena + DEMO; demo outcomes are simulated-by-design |
| Performance & accessibility | 15 | 11 | A11y/BP/SEO 100 (measured); Perf 71–75 measured below target |
| Research & funding clarity | 10 | 8 | Funding section concrete; no confirmed partners to cite (by design) |
| **Total** | **100** | **85** | Target ≥90 **not met**; deficiencies above are the honest remainder |

## Remaining deficiencies (explicit)
1. Lighthouse Performance ≥90 unmet in this lab environment (71–75; TBT-bound). Re-measure on
   deployment hardware/CI before claiming.
2. Multi-viewport (360–1920) screenshot verification incomplete — only ~785px rendered here.
   Playwright unavailable; `webapp-testing` browser tooling used instead.
3. PT/ES locales: headings/CTAs translated, body paragraphs EN fallback (documented).
4. Reference-site motion/mobile patterns unverified (fetch-only inspection, H27).
5. OG image is SVG (some platforms prefer PNG) — acceptable for GitHub Pages static hosting; revisit if sharing metrics matter.
6. Stale-content fix scope: dashboard/docs release references updated to v0.7.0-rc.1; league datasets
   themselves were **not** regenerated (core pipeline untouched per instructions).

## Addendum 2026-12-17 — Cloudflare browser-first integration
Bundle analyzed (Worker API **not deployed**; bundle tests 15/15 pass locally). Integrated as
Arena view `#diagnostic` (local-first lexical diagnostic in a Web Worker; online GitHub-read mode
inert until operator deploys Worker + `/capabilities` feature-detect). CSP gained exact
connect origins + `worker-src 'self'`. Bundle folder/zip gitignored (Pages publishes path ".").
Details: `docs/website/CLOUDFLARE-INTEGRATION.md`. No deploy, no D1, no secrets touched.

## Addendum 2026-12-17 (final round) — integration, tests, publication
- Worker URL integrated in `#diagnostic` (prefilled trusted origin) with on-demand single-request status
  check (no polling, no credentials) and Worker URL kept in CSP `connect-src`. Local modes never call it.
- Evidence Inspector now performs real WebCrypto verification (JCS SHA-256 digest + Ed25519) and exports a
  local inspection report; `#analysis` export includes real bytes; static pre-screen + sparse DSM views live.
- Playwright E2E: **65/65 checks pass** locally (landing, 10 Arena routes, analysis/DSM, diagnostic,
  inspector crypto+score+export, malformed rejection, calculator, Worker-blocked offline scenario,
  reduced-motion, responsive 360/390/768/1024/1440/1920 + mobile nav). See
  `artifacts/website/functional-tests/playwright-results.json`.
- Lighthouse mobile (local preview, 2026-12-17): Perf 87 · A11y 100 · BP 100 · SEO 100 · LCP 1.6 s ·
  CLS 0 · 136 KiB (`artifacts/website/lighthouse/final-local.json`). Perf remains below the 90 target
  under lab CPU throttling on this host — reported as measured.
- Secrets check: token value scan over all tracked files = 0 hits; no `.env`/secret files tracked.
- Feature state documented in `FEATURE-STATUS.md` (available / blocked / planned).
- Merge `feature/investor-website` → `main`, push and GitHub Pages publication: executed after tests passed.
  Worker deployment + verification: see `CLOUDFLARE-DEPLOY-REPORT.md`.

The lowest valid state wins.
