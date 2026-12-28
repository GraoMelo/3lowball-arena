# PRODUCT-UX-RECOVERY.md — H50–H63 implementation record

Date: 2026-12-17 · Frontend-only recovery (Worker unchanged; D1/KV/R2/Queues untouched; no paid services).

## H50 — Production bug investigation (root cause)
Reproduced against **production** `https://graomelo.github.io/3lowball-arena/#analysis` and `#diagnostic`
with full browser inspection (console, pageerror, requestfailed, Worker events, CSP):

- The analysis engine was **not broken**: the Web Worker loaded, ran, closed; status text updated to
  `1 / 1 file(s) analyzed`; results were produced; zero JS errors, zero CSP violations, zero network failures.
- **Actual root cause: invisible feedback + buried utility UX.**
  - The only progress/result indicators rendered **below the fold**: after clicking "Analyze files
    locally" the status element sat at `pageY ≈ 1624 px` (#analysis) and `≈ 1211 px` (#diagnostic),
    `feedbackVisible: false` in a 900 px viewport. No immediate state change next to the control.
  - The product flow was hidden inside documentation-style utility views reached from an institutional
    landing page; the selector accepted only flat `.py` files; there was no submit lifecycle, no project
    import (folder/ZIP/manifest/notebook/GitHub), no report, no history, and infrastructure controls
    (Worker origin input, API status check) were exposed to ordinary visitors.
- **Fix:** product homepage with SUBMIT → ANALYZE → VISUALIZE → EXPORT, visible deterministic state
  machine with real event counters and auto-scroll to progress/results, complete importer, Forge/Fuse,
  report + persistence, and infrastructure UX removed (see below).

## H51 — Homepage replacement
- Root URL (empty hash / `#arena`) = Arena submission experience.
- First viewport (1440×900, verified by E2E): wordmark, four-color suit identity, drag-and-drop dropzone,
  Select files / Select folder / Import ZIP, GitHub URL input + Import repository, SUBMIT PROJECT,
  privacy line ("Your files remain on your device…"). No account, no wizard, no infra controls.
- Institutional content moved to pages: `#about` (hero, problem, evidence, FAQ, final CTA),
  `#technology` (technology, compute, protocol, demo), `#research` (applications, sustainability,
  roadmap), `#funding`. Old anchors (`#home #problem #evidence #technology #compute #protocol
  #arena-demo #applications #sustainability #roadmap #funding #faq #final-cta`) all route correctly.
- Navigation simplified to **Arena · History · Catalog · About · Documentation** (+ language selector).
- Legacy deep links preserved: `#dashboard #cpu-league #gpu-league #compatibility-league #catalog
  #inspector #calculator #methodology #submission-guide #docs #analysis`; `#diagnostic` aliases the
  legacy analysis view without any infrastructure UI.

## H52 — Infrastructure removed from public UX
Removed from visitor-facing views and public scripts: trusted Worker origin input, endpoint
configuration, manual API status checks, budget/Cloudflare/CORS/rate-limiter details, capability JSON,
operator controls. `assets/js/diagnostic.js` and `assets/js/analyzer.mjs` deleted from the public site.
Infrastructure details remain in developer docs (`CLOUDFLARE-INTEGRATION.md`, `CLOUDFLARE-DEPLOY-REPORT.md`).
Product messages are concise: Ready / Local analysis available / Repository import temporarily
unavailable / Your files remain on your device / Analysis completed. Backend controls untouched.

## H53 — Project importer (implemented)
- Inputs: multiple files, directory selection (`webkitdirectory`), drag-and-drop (incl. folders via
  entries), ZIP (stored + deflate via `DecompressionStream`), `.tar.gz/.tgz` source distributions,
  public GitHub repositories.
- Recognized: `.py .pyw .pyi .ipynb .pyx .pxd`, `pyproject.toml`, `setup.py`, `setup.cfg`,
  requirements files, `Pipfile`, `uv.lock`, `poetry.lock`, `tox.ini`, `pytest.ini`, `Dockerfile`,
  `Makefile`, JSON/YAML/TOML/INI/CFG/TXT/lock configs; compiled extensions (`.so .pyd .dll .dylib`)
  as **metadata-only** artifacts; notebooks parsed for code cells (never executed).
- Excluded by default and never read: `.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`, `.pypirc`,
  credential/secret files, `.git/.hg/.svn`, `.venv/venv/env`, `node_modules`, `__pycache__`,
  `.pytest_cache/.mypy_cache/.ruff_cache/.tox`, `dist/build`, `*.egg-info`, `*.pyc/o/obj/log/whl/...`.
- Limits (`IMPORT_LIMITS` in `assets/js/importer.mjs`): 240 files, 256 KiB/file, 6 MiB total,
  24 MiB archive, 32 MiB decompressed, 1500 archive entries, 80 GitHub files / 3 MiB.
- Rejects malformed archives (bad EOCD/local header/gzip/entry), encrypted ZIPs, ZIP64, multi-disk
  archives, and unsafe paths (absolute, drive-letter, `..`, control chars, links in tar).
- Import summary panel always shows discovered/supported/skipped/excluded counts and lists skipped and
  excluded names; unsupported files are never silently ignored.

## H54 — GitHub repository import (implemented, no credentials)
`https://github.com/owner/repo` or `/tree/<branch>` (or `owner/repo`) → `GET api.github.com/repos/...`
→ default/explicit branch → commit SHA → recursive tree → classify/filter → file text via
`raw.githubusercontent.com/<owner>/<repo>/<commit>/<path>` (fallback: GitHub contents API raw) with
`credentials:"omit"`, `redirect:"error"`, bounded counts/sizes. Retries are limited to 429 or
403 responses carrying explicit rate-limit headers (`Retry-After`, exhausted `x-ratelimit-remaining`,
or `x-ratelimit-reset` when the remaining header is absent), at most 2 retries with a 60 s wait
cap; other 403s still fail closed with the ZIP alternative. Fetches use bounded concurrency
(`IMPORT_LIMITS.githubConcurrency = 4`) and deterministic selection/byte accounting.
CSP `connect-src` allows only the Worker origin + `api.github.com` + `raw.githubusercontent.com`.
Verified in a real browser against `pypa/sampleproject` (see test results). Private repos unsupported.
The direct GitHub import path does not use the Cloudflare Worker; `diagnostic-engine.mjs` may opt
into `POST /github/batch` only when the Worker URL is configured and `/capabilities` advertises
`github_batch`, with explicit consent and per-item fallback to the legacy route on failure.

## H55 — Submission lifecycle (implemented)
States: IDLE, SELECTED, IMPORTING, PREPARING, ANALYZING, COMPARING, GENERATING_REPORT, COMPLETE,
PARTIAL, BLOCKED, ERROR, CANCELLED. UI shows state badge, current operation, discovered/processed/
rules fired/skipped counts, elapsed time (real clock), determinate progress bar (processed/total in
ANALYZING — from actual file events) or indeterminate animation when totals are unknown (no invented
percentages), Cancel (AbortController) and Retry controls. Every error path sets a visible message.

## H56 — Drill Bit Forge restoration (implemented, honest scope)
Original inline pixel-art SVG drill bit with four tool tiers (Manual/Portable/Industrial/Infernal)
selected automatically from effort points (finding risk weights: Low 1, Medium 2, High 3; ≤3 / 4–9 /
10–20 / >20; documented in the UI) and nine states (Idle, Inspecting, Aligning, Drilling, Heating,
Cooling, Jammed, Broken, Precision Pass) driven by real pipeline events and findings: candidates
drive Heating, detection-only/blocked transformations drive Jammed, file failures drive Broken, clean
completion drives Precision Pass. The shaft fill equals real processed/total progress; the heat meter
derives from actual candidate/blocked finding counts; findings stream into the list as they arrive.
No lexical inventory is labelled full Drill Bit analysis: UI copy states pre-screen only.

## H57 — Fuse Arena restoration (implemented, honest scope)
Four pixel-art interpreter opponents (3.13, 3.14, 3.15, 3.16-preview) selectable at a poker table;
four streets (♣ Clubs Pre-flop, ♦ Diamonds Flop, ♥ Hearts Turn, ♠ Spades River); action model
CHECK / OUT / RAISE / HEADS UP / FOLD / DROP IT / ALL IN displayed with the current action highlighted.
Each opponent shows classification + reason. Classifications: static compatibility candidate,
validated compatibility (documented v0.7.0-rc.1 release evidence, labelled not re-run in browser),
untested (3.13/3.14 release host; 3.16 preview), incompatible (static Python 2 blockers). **RAISE is
never produced by static pre-screen** — it only appears when an imported OEP packet makes
`actionForPacket` return RAISE (SPEC-004). Local OEP import runs structural validation, WebCrypto
JCS/SHA-256/Ed25519 verification and lowball score recomputation via the existing untouched
`scoring.js` / `viewer-core.js` / `jcs.mjs` / `oep-verify.mjs`.

## H58 — Results experience (implemented)
Report sections: overview cards; project tree; files/modules table; Python capabilities & compatibility
requirements; dependency declarations (+requires-python); applicable modernization rules; transformation
candidates; blocked transformations; skipped/excluded/warnings (never silent); optimization
opportunities clearly labelled estimated (not confirmed improvements); evidence classification
(LOCAL_STATIC_PRE_SCREEN — no OEP evidence, no competitive score); optional collapsed Technical
details. Actions: Download report (JSON), Download patch candidates (`.patch`, labelled static
suggestions), Save to History, Start another analysis; Publish evidence disabled with explicit
UNAVAILABLE badge and concise note; Export OEP evidence disabled with explanation (requires Core
runtime run) — local export workflow is functional.

## H59 — History (IndexedDB, implemented)
DB `3lowball-arena-history` store `reports`, cap 100. Records are sanitized summaries: no source code,
no excerpts, no candidate patch text (verified by test). UI: open saved report (sanitized view; patch
download disabled), delete individual, export history JSON, restore from exported file (validated
format + sanitized flag), clear all local data (two-click confirm), storage note + estimate. Browser
storage is explicitly described as not a permanent backup.

## H60 — Public evidence submission
Separate "Publish evidence" panel after analysis, disabled with UNAVAILABLE badge; text: public
publishing is not available yet, local export works. No operator tokens, no private source upload,
no nonfunctional publication presented as operational. OEP packets can be imported for local
evaluation only.

## H61 — Visual/motion quality
Four-Color Deck (♣ #269E65 ♦ #347FE0 ♥ #E34F59 ♠ #D1D5DB) kept in dropzone, streets, seats; original
pixel-art drill/opponent SVGs; real state-driven transitions, progress, heat and forge animations;
reduced-motion disables animations/transitions; responsive 360–1920; no inline style attributes (CSP
style-src 'self' preserved); no external fonts/CDNs/tracking.

## H62 — Qualification summary (local, then production)
- Node tests: `viewer` pass; `node --test importer + browser-analysis + diagnostic-engine` = 20/20 pass.
- Playwright H62 suite (`h62.mjs`): **101/101 checks** local — covers all 20 mandatory cases:
  single file, multiple files, complete folder project, ZIP, real public GitHub repo (pypa/sampleproject),
  pyproject/deps, notebook, unsupported file, empty project, invalid+unsafe archives, oversized project,
  Worker failure fallback, GitHub rate limit (blocked message), Cloudflare-blocked run, cancelled
  analysis, report+patch export, history persistence after refresh, history open/export/restore/clear,
  mobile submission (390×844), keyboard-only submission. Progress is verified from MutationObserver
  logs of the actual state/counter elements (SELECTED→IMPORTING→PREPARING→ANALYZING→COMPARING→
  GENERATING_REPORT→COMPLETE; processed 0→1→2).
- Responsive matrix: 56/56 checks (6 viewports × pages + reduced-motion submission).
- Privacy: local scenarios make zero foreign requests and zero POST requests; GitHub case contacts
  only api.github.com + raw.githubusercontent.com; pipeline makes zero requests to the Worker.
- Screenshots: `artifacts/website/screenshots/h62/` (local-only, gitignored); evidence JSON:
  `artifacts/website/functional-tests/h62/`.

## Production qualification (2026-12-17, published site)
- Published URL: `https://graomelo.github.io/3lowball-arena/` (root = product homepage; title
  "3lowball Arena — Submit. Analyze. Visualize. Export."; deployed from `main` commit `5f3939a`).
- Playwright H62 against production: **101/101 checks PASS** (`artifacts/website/functional-tests/h62-published/h62-results.json`).
  The very first production run scored 100/101 solely because a static asset returned a transient GitHub
  Pages 503 (console error); a navigation probe re-run and the second full run were clean (101/101).
- Responsive matrix against production: **56/56 PASS** (360/390/768/1024/1440/1920 across pages +
  reduced-motion submission) — `artifacts/website/functional-tests/h62-published/responsive.json`.
- Lighthouse mobile on production (2 runs, lab, 4× CPU throttle): Performance **67 / 77**, Accessibility
  **100 / 100**, Best Practices **100 / 100**, SEO **100 / 100**, LCP **1.5 s / 1.2 s**, CLS **0 / 0**,
  transferred **83 KiB**. Performance remains below the 90 target on this host lab (TBT dominated by
  throttled JS parse/exec); reported as measured, not hidden.
- Cloudflare Worker unchanged and re-verified: `scripts/verify-deployment.mjs` → **17/17 PASS**; from the
  published origin `GET /health` 200 (`1.0.0`, production) and `GET /capabilities` 200 via CORS
  (`python_execution:false`, `report_submission:false`, `budget_status:local_only`, `github_public_reads:false`).
  The product makes **zero** requests to the Worker during submissions (test case 14).
- Real public GitHub import verified from production: `pypa/sampleproject` imported via
  `api.github.com` + `raw.githubusercontent.com` only (no credentials) and analyzed locally.
- Screenshots (gitignored local evidence): `artifacts/website/screenshots/h62/` (local) and
  `artifacts/website/screenshots/h62-published/` (production).
- Secrets: 0 hits of the Cloudflare token value across 105 candidate files; no `.env`/bundle tracked.
  Cloudflare deployment, D1/KV/R2/Queues, billing and other Workers were not touched.

## Remaining limitations (honest)
- Static pre-screen only (string/comment-aware lexical rules) — not the Core Drill Bit AST engine;
  no Fuse runtime experiments or performance confirmation in browser; no competitive score from static
  analysis; patch candidates are textual suggestions needing Core validation.
- Package metadata parsing is best-effort (no full TOML/YAML AST parser).
- GitHub public API is unauthenticated: subject to rate limits and repo size caps; private repos
  unsupported (ZIP fallback provided).
- ZIP reader does not verify CRC32; ZIP64/encrypted entries rejected.
- Public evidence publishing and OEP export are unavailable (backend disabled, runtime evidence required).
- Browser storage (IndexedDB) is local per-browser, not a backup.
- PT/ES i18n partial (navigation/hero buttons; body English fallback).
- Lighthouse lab measurements vary on this host (Performance below the 90 target in throttled lab runs).


---

## H64–H79 — Drill Bit First (implementation record)

Date: 2026-12-17. Frontend-only (Cloudflare Worker, D1/KV/R2/Queues, billing and imported-code
non-execution boundaries untouched; US$ 0/month; product makes zero Worker requests).

### Implemented (completed, locally verified)

- **H64 baseline audit**: `docs/website/H64-BASELINE-AUDIT.md`,
  `artifacts/website/functional-tests/h64-baseline.json`, baseline screenshots (gitignored)
  `artifacts/website/screenshots/h64-baseline/`. Audit confirmed the old site was lexical-only,
  with the drill illustration and embedded Fuse (3.13/3.14/3.15/3.16-preview).
- **H65 two modules**: homepage `#arena` is Drill Bit (default); `#fuse` is a separate page with
  module switch; primary nav and all legacy routes/anchors preserved; importer untouched in
  capability and re-verified.
- **H66 inventory/coverage**: every discovered file is in exactly one disposition
  (analyzed / ignored / metadata_only / failed / pending; sum == total); 8 ignored reasons
  (`security_exclusion`, `virtual_environment`, `cache`, `generated_artifact`, `unsupported_format`,
  `size_limit`, `user_exclusion`, `irrelevant_asset`); expandable reason/file breakdown; percentages
  share the explicit denominator of total discovered files; total vs analyzed size, measured
  duration; coverage ≠ progress; parse/read failures counted separately.
- **H67/H68 version matrix & opponents**: stable matrix 3.11, 3.12, 3.13, 3.14, 3.15 (TARGET) from
  devguide lifecycle (fetched 2026-12-17, cached locally); 3.16 excluded by default and only shown
  via explicit experimental toggle isolated as UNTESTED experimental; per-version independent
  evaluation of syntax/API/removed-API/declared `requires-python`; actions CHECK / ! / OUT / UNTESTED
  / HEADS UP (target-only, all other stable versions OUT with complete coverage) / ALL IN
  (user-selected strategy) / RAISE only from OEP evidence; selectable pixel opponents with full
  detail panel (lifecycle, verdict, blockers with source locations, rules, target features,
  declared restrictions, next steps, evidence limitations).
- **H69 parser + rules**: vendored `@lezer/python@1.1.22` ESM bundle (90,002 bytes, SHA-256
  `0f6d0b8a627a9d02c9a3798949c2c22b4a010c0064ec48b9c6725d63ed85e747`; bundled @lezer/lr 1.4.14,
  @lezer/common 1.5.7, @lezer/highlight 1.2.5; MIT; no WASM/eval/CSP change). Same-length
  preprocessors: PEP 810 lazy imports (validated against local CPython 3.15.0), PEP 750 t-strings
  (strict code-only mask), and Lezer grammar-gap recovery (bare yield, with-as tuple, match-case
  fallback with warning). Versioned registry `2026-12-17.drillbit.1`: 34 rules (14 candidate,
  10 review, 10 blocker) with spec refs, mechanisms, limitations and validation requirements.
- **H70 checklist**: grouped findings, filters (All/Safe candidates/Review required/Compatibility
  blockers/Experimental opportunities), per-finding details with rule id, spec link, file:line:col,
  symbol, current/suggested, min Python, impact area, risk, required validation, limitations and
  candidate diff; selection + downloadable Markdown modernization plan; patches only for
  transform-capable rules; original files never modified.
- **H71 lazy import intelligence**: classifications eager / explicit lazy / `__lazy_modules__`
  listed / function-deferred / optional-conditional / side-effect-or-unused / dynamic unresolved;
  three proposed strategies (explicit `lazy import`, compatibility-preserving `__lazy_modules__`
  list ignored by older interpreters, function-level deferral); explicit whole-module execution and
  side-effect warnings; proposals bounded to ≤2 diffs per production file; test/example/docs/
  benchmark paths classified only; side-effect imports never auto-transformed.
- **H72 static differential analysis**: original vs candidate text without execution (syntax
  features/required version, AST summary, imports, signatures, rules before/after, compatibility
  changes, conflicts, SHA-256 hashes, provenance), labelled not functional regression testing;
  overlapping edits produce conflict status and no combined candidate.
- **H73/H74 Fuse Preview**: static compatibility matrix, sparse observed import graph + DSM,
  transformation applicability, conflicts, experiment requirements (5 environments, capabilities,
  workloads), planning budget labelled as estimate, observed vs inferred separation; exact required
  statement “Performance model not available — runtime evidence required.”; no fabricated numeric
  performance gains; checklist uses potential-impact wording.
- **H75 Precision Engine**: original concentric-ring SVG with four-color suits replacing the drill
  illustration; rings animate only while real analysis events occur; real processed/total progress
  and counters; reduced-motion respected; no artificial delay.
- **H76 persistence v2**: sanitized IndexedDB v2 record includes alias, GitHub revision/commit,
  summary, dispositions, findings metadata, selected checklist items, compatibility results, rule
  registry version, differential summaries and reports; open/resume review/export plan/delete/clear/
  export/restore; sanitized — no raw source, excerpts, candidate diff text or import statements;
  storage errors visible; browser storage explicitly not a backup.
- **H77 tiers**: Drill Bit Free · Fuse Preview Free · Fuse Professional from US$ 250 · Fuse ALL IN
  from US$ 750, presented as contracted experimental services subject to scope/availability; no
  checkout/payment; free features unrestricted.

### Verification (local)

- Node tests: `node --test tests/importer.test.mjs tests/browser-analysis.test.mjs
  tests/diagnostic-engine.test.mjs tests/drillbit-engine.test.mjs tests/viewer.test.mjs` →
  **35/35 PASS** (14 Drill Bit engine tests incl. CPython 3.15 lazy-import oracle check).
- Playwright H79 local: **114/114 PASS** against `http://127.0.0.1:8741/` (0 console errors);
  evidence `artifacts/website/functional-tests/h79/h79-results.json`; screenshots in gitignored
  `artifacts/website/screenshots/h79/` (submission, progress, coverage, interpreter details,
  checklist, candidate diff, Fuse Preview, saved reports, mobile).
- H78 controlled fixture mapping: `docs/website/H78-VERIFICATION.md`.
- Local public-repo pre-qualification (2026-12-17, local preview): freebsd/pytoport COMPLETE
  (8 files, 4 analyzed, no blockers, `!` opportunities); pallets/click COMPLETE (179 files,
  107 analyzed, 0 failed, `!` opportunities, no blockers; PEP 701/t-string/LONG false positives
  found and fixed during audit); Textualize/rich PARTIAL (553 files, 240 analyzed due to GitHub
  cap, 0 failed, `!` opportunities); controlled lazy fixture 3.11–3.14 OUT syntax / 3.15 HEADS UP.
- Fixes found during public-repo audit: strict code-only mask for t-string preprocessor
  (escaped `\t"` no longer false positive); PEP 701 detector accounts for nested format-spec braces;
  Lezer recovery shims remove false parse failures for bare `yield` and `with ... as (tuple)`;
  match-case pattern fallback recovery; definition names excluded from legacy-name rules;
  role-based lazy-import classification.

### Production qualification (H79) — published 2026-12-17

Commit `8c2d119` pushed to `main`; GitHub Pages served the new build
(`3lowball Arena — Drill Bit: Submit. Analyze. Modernize.`).

- **Playwright H79 production**: **114/114 PASS** against
  `https://graomelo.github.io/3lowball-arena/` (0 console errors). Evidence:
  `artifacts/website/functional-tests/h79-published/h79-results.json`; screenshots (gitignored):
  `artifacts/website/screenshots/h79-published/` (submission, progress indicator, coverage summary,
  interpreter details, checklist, candidate diff, Fuse Preview, saved reports, mobile).
  Includes real GitHub import `pypa/sampleproject` (commit `621e4974ca…`), ZIP import, worker-fallback,
  Cloudflare-unreachable/local-only checks, history v2 after browser refresh, mobile 390 and
  keyboard-only submission.
- **Responsive production check**: 20 checks across widths 360/768/1024/1440 × home/fuse/results/
  history → **0 horizontal-overflow failures** (`artifacts/website/functional-tests/h79-published/
  responsive-h79.json`).
- **Public repositories on production** (`artifacts/website/functional-tests/h79-public-repos-production/
  public-repos-summary.json`, public GitHub import only, unauthenticated API):

| Repo | State | Total / analyzed / ignored / failed | Duration (measured) | Verdicts 3.11–3.15 | Rules |
|---|---|---|---|---|---|
| freebsd/pytoport | COMPLETE | 8 / 4 / 4 / 0 | 1.84 s | `!` all (no blockers) | UTF001×4, GEN001×3, LAZY001×2, BUI001, UTF002 |
| pallets/click | COMPLETE | 179 / 107 / 72 / 0 | 22.21 s | `!` all (no blockers) | LAZY001×27, UTF001×15, GEN001×13, UTF002×8, STR001 |
| Textualize/rich | PARTIAL (GitHub cap 240 files / 6 MiB; 553 discovered) | 553 / 240 / 313 / 0 | 43.45 s | `!` all (no blockers) | LAZY001×16, GEN001×2, UTF001×2, ITER002, UTF002 |
| Controlled lazy fixture `lazy import json…` | COMPLETE | 1 / 1 / 0 / 0 | ms | 3.11–3.14 OUT (syntax PEP 810 requires 3.15); 3.15 CHECK + HEADS UP | syntax pep810-lazy-import |

  Note: this is static syntax/API analysis only — 3.15 passing the static syntax check is not
  functional proof. Rich is PARTIAL because the public GitHub import is bounded at 240 files/6 MiB
  (coverage is reported with denominator 553).
- **Lighthouse production** (Lighthouse 13.9.0 CLI, local host lab — measured, host-dependent;
  reports gitignored under `artifacts/website/lighthouse/h79-published/`, summary at
  `artifacts/website/functional-tests/h79-published/lighthouse-summary.json`):
  mobile Performance **80**, Accessibility **100**, Best Practices **100**, SEO **100**, LCP 1.2 s,
  TBT 860 ms, CLS 0, total size 160 KiB; desktop Performance **71**, Accessibility/Best Practices/
  SEO **100**, LCP 0.4 s, TBT 910 ms, CLS 0. Performance remains host-lab limited (TBT dominated by
  JS parse/exec); reported as measured, not hidden.
- **Worker unchanged**: `GET https://3lowball-arena-api.everton-win32.workers.dev/health` → 200
  `{status:ok, version:1.0.0, environment:production}`; `/capabilities` → 200
  (`budget_status: local_only`, `python_execution:false`, `report_submission:false`,
  `public_reports:false`, `github_public_reads:false`). No Worker/D1/KV/R2/Queues/billing changes;
  product makes zero Worker requests (verified in H79 local and production).

### Remaining limitations (honest)

- Browser analysis is static only; runtime regression testing, dependency installation,
  benchmarking and confirmed performance gains require the full Fuse (Core).
- Lezer 1.1.22 grammar gaps are bridged by documented recovery shims; match-case patterns reached
  through fallback recovery are not analyzed internally; syntax checks are not CPython compile
  validation.
- Package metadata parsing is best-effort; `requires-python` evaluation is major.minor only;
  legacy-name rules are name-based heuristics.
- GitHub public import is unauthenticated (rate limits, 240-file / 6 MiB caps); large repos are
  PARTIAL with explicit `size_limit` ignored reasons.
- History storage is per-browser IndexedDB, sanitized, not a backup; public evidence publishing and
  OEP export remain unavailable; PT/ES i18n partial for new surfaces.
