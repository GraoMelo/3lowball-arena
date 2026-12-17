# FEATURE-STATUS.md — 3lowball Arena: available / blocked / planned (2026-12-17, H64–H79)

Verified locally by Node tests **35/35 PASS** (`node --test tests/importer.test.mjs
tests/browser-analysis.test.mjs tests/diagnostic-engine.test.mjs tests/drillbit-engine.test.mjs
tests/viewer.test.mjs`) and Playwright **H79 local 114/114 PASS**. Production qualification: **H79 114/114 PASS** against
`https://graomelo.github.io/3lowball-arena/` (2026-12-17, commit `8c2d119`); Lighthouse mobile
Perf 80 / A11y 100 / BP 100 / SEO 100; desktop Perf 71 / A11y 100 / BP 100 / SEO 100 (host lab,
measured). Details in `docs/website/PRODUCT-UX-RECOVERY.md`. The product works entirely client-side with
zero Worker/Cloudflare requests and US$ 0/month infrastructure.

## Available (working, verified in a real browser)

| Feature | Where | What is really implemented |
|---|---|---|
| Two product modules | homepage `#arena` (Drill Bit default) + `#fuse` page | Module switch; Drill Bit free static engineering; Fuse experimental engineering (Preview free + Professional services presentation); primary nav and all legacy anchors/routes preserved |
| Drill Bit submission | homepage | Drag-drop, Select files / folder / ZIP / TAR.GZ, GitHub public URL, SUBMIT PROJECT, privacy line; state machine IDLE→SELECTED→IMPORTING→PREPARING→ANALYZING→COMPARING→GENERATING_REPORT→COMPLETE/PARTIAL/BLOCKED/ERROR/CANCELLED with real counters, elapsed, cancel, retry |
| Importer (preserved + refined) | `assets/js/importer.mjs` | Same safe ZIP/TAR.GZ/GitHub readers; limits: 240 files / 256 KiB per file / 6 MiB total (GitHub 240 files / 6 MiB); classification with **exclusive dispositions** and 8 ignore reasons (security exclusion, virtual environment, cache, generated artifact, unsupported format, size limit, user exclusion, irrelevant asset); excluded/security files never read |
| Real parser + AST | `assets/vendor/lezer/python-parser.mjs` (v1.1.22 MIT) + `assets/js/python-parser.mjs` | Locally vendored `@lezer/python@1.1.22` ESM bundle (90 KB, no WASM/eval, CSP unchanged); same-length preprocessors for PEP 810 lazy imports, PEP 750 t-strings, and Lezer grammar-gap recovery (bare yield, with-as tuple, match-case fallback); records parser/preprocessor/limitations metadata |
| Versioned rule registry + engine | `assets/js/rule-registry.mjs`, `assets/js/drillbit-engine.mjs` | Registry `2026-12-17.drillbit.1`: **34 rules** (14 candidate, 10 review, 10 blocker) aligned with Core catalog snapshot `2026-12-16.bundled.1`; AST rules for UTF001/002, IMP001/002, ITER001/002, STR001, GEN001, COL001/002, BUI001/002, LEG001–004, ALLOC001, DEP001, LAZY001, PKG001 and AST legacy-name rules; labelled lexical heuristic fallbacks for Python 2 syntax blockers |
| Version policy + compatibility matrix | `assets/js/python-versions.mjs`, `assets/js/compatibility.mjs` | Stable matrix **Python 3.11, 3.12, 3.13, 3.14, 3.15 (TARGET)** with lifecycle from devguide (fetched 2026-12-17); 3.16 excluded by default and isolated behind an explicit experimental toggle (shown UNTESTED experimental); independent per-version status CHECK / `!` / OUT / UNTESTED, HEADS UP only for target when all other stable versions are OUT with complete coverage; PEP 810/686 target features; declared `requires-python` and dependency restriction evaluation; RAISE only from OEP evidence |
| Inventory + coverage report | Drill Bit results | Every discovered file in exactly one disposition (analyzed / ignored / metadata-only / failed / pending); percentages with explicit denominator; expandable reasons and file lists; analyzed vs total size, measured duration, lines scanned; failed parse/read reported separately; coverage ≠ progress |
| Precision Engine (H75) | homepage `#precision-section` | Original concentric SVG rings with four-color suits; 8 real phases; progress ring + counters driven only by real processed/total events; rings animate only during real analysis (`data-active`); reduced-motion respected; old drill illustration removed |
| Modernization checklist (H70) | Drill Bit results | Grouped by compatibility/startup/CPU/memory/dependency/reliability/maintainability; filters All / Safe candidates / Review required / Compatibility blockers / Experimental opportunities; each finding shows rule id, title, spec link, file:line:column, symbol, current, suggested, min required Python, impact area (potential impact wording), risk, validation, limitations, optional candidate diff; selection persists to history; **Export modernization plan** (Markdown) from selected items; original files never modified |
| Lazy Import Intelligence (H71) | Drill Bit results | Classifies eager / explicit lazy / `__lazy_modules__` listed / function-deferred / optional-conditional / side-effect-or-unused / dynamic unresolved; explains PEP 810 and compatibility-preserving `__lazy_modules__` (older interpreters ignore it) and whole-module execution; proposes explicit `lazy import` diff, `__lazy_modules__` list, function-level deferral; bounded policy (≤2 diffs per production file; test/example/docs/benchmark paths classified only); side-effect imports never auto-transformed |
| Static Differential Analysis (H72) | Drill Bit results | Original vs generated candidate without execution: syntax features/required version, AST summary, imports, function/class/type signatures, rules before/after, compatibility before/after, conflicts (overlapping edits produce no combined candidate), SHA-256 hashes and provenance; explicitly labelled not functional regression testing; candidate text not stored in history |
| Fuse Arena (H68) | `#fuse` | Five stable pixel opponents 3.11–3.15 (3.15 TARGET) with selectable detail panel: lifecycle, verdict/action, analyzed scope, blockers with file:line/method, applicable rules, target features, declared restrictions, next steps, evidence limitations; actions CHECK / `!` / OUT / UNTESTED / HEADS UP / ALL IN (user-selected strategy selecting checklist items) / RAISE only via OEP evidence; experimental 3.16 isolated toggle |
| Fuse Preview (H73/H74) | `#fuse` | Static compatibility matrix, sparse observed module dependency graph + DSM, transformation applicability + conflicts, experiment requirements (5 environments, capabilities, suggested workloads), planning budget (labeled estimate) and mandatory “Performance model not available — runtime evidence required.”; observed vs inferred relationships separated; no fabricated numeric performance gains |
| OEP import + evidence inspector | `#fuse` + legacy `#inspector` | Unchanged local verification/recompute (SPEC-004); sample packet evaluates INCONCLUSIVE/E2; no competitive score without required evidence |
| Persistence v2 (H76) | `#history` | IndexedDB sanitized report: alias, GitHub revision/commit, summary, dispositions, findings metadata, selected checklist items (resume review), compatibility results, rule registry version, differential summaries, reports; open/resume/re-export plan/delete/clear/export/restore; storage errors visible; no raw source/excerpts/candidate diff text; browser storage explicitly not a backup |
| Service tiers (H77) | `#fuse` | Drill Bit Free · Fuse Preview Free · Fuse Professional from US$ 250 · Fuse ALL IN from US$ 750 presented as contracted experimental services subject to scope/availability; no checkout/payment; free features unrestricted |
| Exports | results actions | JSON report, `.patch` candidate suggestions only for transform-capable rules, Markdown modernization plan for selected items; history export/restore |
| Institutional + legacy views | nav + legacy hashes | All existing routes (`#dashboard … #analysis`, `#diagnostic`) preserved; SEO/a11y/reduced motion/i18n hooks preserved |

## Blocked / disabled (by design or not provisioned)

| Item | State | Reason |
|---|---|---|
| Runtime compatibility / regression testing / confirmed performance gain | **NOT IN BROWSER** | Requires full Fuse (Core) execution; Fuse Preview states no performance model |
| Dependency install / execution / publish | **NEVER / UNAVAILABLE** | Imported content is only parsed as text; public evidence publishing and OEP export buttons remain disabled |
| Competitive Lowball Score from static run | **NOT ASSIGNED** | SPEC-004 evidence requirements not met by static pre-screen |
| RAISE from static analysis | **NEVER** | RAISE can only come from imported OEP evidence |
| Private GitHub repositories | **NOT SUPPORTED** | Public GitHub API only; ZIP fallback available |
| Cloudflare Worker remote reads/validation | **UNCHANGED** | Product makes zero Worker calls; Worker not modified; D1/KV/R2/Queues/billing untouched |
| Checkout / payment for Fuse Professional / ALL IN | **NOT IMPLEMENTED** | Presentation only; services are optional contracted experimental work |

## Known limitations

- Lezer 1.1.22 grammar gaps are handled by documented recovery shims; match-case patterns reached
  via fallback recovery are not analyzed internally; parser is not a CPython compile oracle.
- Package metadata/manifest parsing is best-effort (regex-based, not full TOML/YAML parsers).
- GitHub public API unauthenticated: rate limits, 240-file/6 MiB caps; large repos are PARTIAL with
  explicit `size_limit` ignored reasons.
- Legacy-name rules are name-based heuristics; `requires-python` evaluation is major.minor only.
- Lazy import proposals are bounded (≤2 per production file) and require semantic review.
- History is per-browser sanitized IndexedDB, not a backup; exporting history is recommended.
- PT/ES i18n partial (new H64–H79 surfaces are English with fallback).
- Lighthouse lab measurements vary on this host; measured results are reported as-is.
