# H64 — Baseline capability audit (before H64–H79)

Production baseline captured **2026-12-17T16:33:24Z** from
`https://graomelo.github.io/3lowball-arena/` before any H64–H79 code was published.

Machine-readable evidence: `artifacts/website/functional-tests/h64-baseline.json`.
Screenshots (gitignored local evidence): `artifacts/website/screenshots/h64-baseline/`
(`baseline-homepage.png`, `baseline-result.png`, `baseline-mobile.png`).

## What the published site actually had (H50–H63)

- Title `3lowball Arena — Submit. Analyze. Visualize. Export.`; product homepage `#page-arena`;
  nav Arena / History / Catalog / About / Documentation.
- Importer `assets/js/importer.mjs`: files/folder/ZIP/TAR.GZ/public GitHub import, safe-path checks,
  classification, manifest parsing, limits (240 local files / 6 MiB; GitHub 80 files / 3 MiB).
- Analysis: **string/comment-aware lexical pre-screen only** (`static-rules.mjs`) in a Web Worker
  with main-thread fallback. No parser, no AST, no per-version evaluation.
- History: IndexedDB sanitized summaries (`history.mjs`, schema v1).
- Homepage `#forge-section`: pixel-art drill illustration with 4 tool tiers (Manual/Portable/
  Industrial/Infernal) and 9 state labels (`Precision Pass` reached on the baseline run).
- Homepage `#fuse-section`: 4 pixel opponents 3.13 / 3.14 / 3.15 / **3.16-preview**, 4 streets,
  old action model (`CHECK OUT RAISE HEADS UP FOLD DROP IT ALL IN`), local OEP packet import.
- Results report: overview, files, dependencies, rules, candidate/blocked tables, JSON report and
  `.patch` export, local evidence inspector, legacy anchors preserved.
- Zero console/page errors on baseline run (`single.py` → COMPLETE); mobile 390 px had no horizontal
  overflow; product made no Worker/Cloudflare requests.

## Capability gaps found by the audit (driving H65–H79)

| Requirement | Baseline reality |
|---|---|
| H65 Drill Bit default / Fuse separate module | Single page; no module switch; Fuse embedded in homepage |
| H66 exclusive dispositions + ignored reasons + coverage | Only "skipped/excluded" counts; no reason taxonomy, no failed/pending split, no denominator explanation |
| H67 stable matrix 3.11–3.15 (3.16 excluded by default) | Fuse used 3.13/3.14/3.15/3.16-preview; no 3.11/3.12; no lifecycle table; no per-version independent evaluation |
| H68 opponents with full evidence detail | No per-version detail panel, blockers/lifecycle/next steps; old action list |
| H69 real parser/AST + versioned rule registry | No parser; regex-only rules with no registry metadata (spec ref/target/limitations/validation) |
| H70 modernization checklist + plan export | Findings table only; no selection, grouping, filters, candidate diffs per item, plan export |
| H71 PEP 810 lazy import intelligence | Not implemented |
| H72 static differential analysis | Not implemented |
| H73 Fuse Preview | Not implemented (OEP import only) |
| H74 performance governance | "Estimated opportunities" wording; no governance statement |
| H75 Precision Engine | Low-quality drill SVG illustration; no concentric-ring real-counter engine |
| H76 extended IndexedDB persistence v2 | v1 summaries only: no findings/selection/compatibility/registry version/revision |
| H77 service tiers | Not presented |
| H78 controlled fixtures/tests | 4 test files (lexical/importer/viewer) + old H62 E2E |
| H79 production qualification | Old H62 evidence; not covering H64–H79 |

The Cloudflare Worker, D1/KV/R2/Queues, billing and imported-code non-execution boundaries were not
touched. Baseline screenshots are kept for before/after comparison.
