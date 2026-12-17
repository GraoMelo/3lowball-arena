# WEBSITE-ARCHITECTURE.md (H36/H33; updated H50–H63)

> **H50–H63 product architecture (current):** root URL = product homepage `#page-arena`
> (SUBMIT → ANALYZE → VISUALIZE → EXPORT). Pages: `#page-history`, `#page-about`,
> `#page-technology`, `#page-research`, `#page-funding`, plus legacy tool views inside `#arena`
> (`#dashboard … #analysis`, `#diagnostic` alias). New modules: `assets/js/product.js`
> (state machine, pipeline, Forge, Fuse, results, exports), `assets/js/importer.mjs`
> (classification, ZIP/TAR.GZ, GitHub, manifests), `assets/js/project-worker.mjs` (Web Worker),
> `assets/js/history.mjs` (IndexedDB), `assets/css/product.css`. `assets/js/main.js` is the router
> (legacy leagues/calculator preserved). `diagnostic.js`/`analyzer.mjs` removed from public site
> (infrastructure UX). CSP adds `api.github.com` and `raw.githubusercontent.com` to connect-src.
> The deployed Worker is unchanged and not called by the product. See `PRODUCT-UX-RECOVERY.md`.

Static GitHub Pages site, no build step, no backend/database/tracking/CDN.

```
index.html                  landing (#home anchors) + single <main id=app>
                            └─ #landing (institutional §01–§13)
                            └─ #arena (10 hash views, unchanged markup/logic)
assets/css/main.css         Arena Lite base (unchanged tokens) + landing.css (H29 tokens, motion)
assets/js/main.js           hash routing (landing default; arena hashes preserved), leagues, calculator
assets/js/viewer.js         Evidence Inspector (unchanged)     viewer-core.js (unchanged)
assets/js/scoring.js        SPEC-004 port (UNCHANGED — parity vectors untouched)
assets/js/motion.js         reveal IO, counters, progress bar, active nav, mobile toggle
assets/js/demo.js           H34 DEMO opponent/Forge simulation (no network)
assets/js/i18n.js           EN complete; PT/ES heading dictionaries, EN fallback documented
assets/js/diagnostic*.js    browser-first Local Python Diagnostic (#diagnostic): Web Worker
assets/js/analyzer.mjs      lexical inventory only; online mode inert until Worker deployed
                            (see CLOUDFLARE-INTEGRATION.md)
assets/js/static-rules.mjs  browser static pre-screen (string/comment-aware lexical detection,
                            legacy-name candidates) — NOT the Core Drill Bit AST engine
assets/js/dsm.mjs           sparse import-graph DSM: adjacency, Kahn topo order, cycle residue, Warshall reach
assets/js/jcs.mjs           RFC 8785 canonicalization + OEP signed-content extraction
assets/js/oep-verify.mjs    WebCrypto SHA-256 digest + Ed25519 verification (E1/E2 classification)
assets/js/analysis.js       #analysis view: local files → Web Worker → metrics/findings/imports/DSM
assets/js/analysis-worker.mjs  per-file worker (static-rules + static metrics)
tests/browser-analysis.test.mjs  node --test: rules, masking, DSM, OEP crypto
assets/data/                rankings.json · sample-packet.json · score-vectors.json (unchanged)
assets/brand/               wordmark.svg · favicon.svg · og.svg (original)
assets/illustrations/       12 original SVGs (H32)
assets/svg/                 suits/drill/chip (pre-existing, kept)
tests/viewer.test.mjs       regression gate (must stay exit 0)
.github/workflows/pages.yml unchanged least-privilege Pages deploy
robots.txt · sitemap.xml    SEO (H37)
```

Routing contract: no hash or landing anchor → landing; `#dashboard #cpu-league #gpu-league
#compatibility-league #catalog #inspector #calculator #methodology #submission-guide #docs`
→ Arena (deep links preserved, no redirects). Rankings JSON loads lazily on first Arena entry.
CSP: `default-src 'self'` + sha256 hash for the JSON-LD block; `connect-src 'self'`.
( `frame-ancestors` removed: ignored via `<meta>` and only produced a console error.)
Deployment artifact excludes `artifacts/website/{screenshots,lighthouse}` via `.gitignore` (H41).
