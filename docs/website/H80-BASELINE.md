# H80 — Baseline of the preserved implementation (before H80–H95)

Production baseline captured **2026-12-17** from `https://graomelo.github.io/3lowball-arena/`
(post-H79 build, commits `8c2d119` → `b9d6cb4`), before any H80–H95 interface change.

Machine-readable evidence: `artifacts/website/functional-tests/h80-baseline.json`.
Screenshots (gitignored): `artifacts/website/screenshots/h80-baseline/` —
`01-home-before.png`, `02-results-before.png`, `03-fuse-before.png`, `04-history-before.png`.

## Verified working state that MUST be preserved

- **Importers**: local files/folder/ZIP/TAR.GZ + public GitHub import
  (`assets/js/importer.mjs`; 240 files / 6 MiB caps; exclusive dispositions with 8 ignore reasons;
  excluded/security files never read).
- **Python parser**: `@lezer/python@1.1.22` vendored ESM bundle (90,002 bytes,
  SHA-256 `0f6d0b8a627a9d02c9a3798949c2c22b4a010c0064ec48b9c6725d63ed85e747`) with same-length
  preprocessors (PEP 810, PEP 750) and Lezer gap-recovery shims.
- **Rule registry** `2026-12-17.drillbit.1` — 34 rules (14 candidate / 10 review / 10 blocker).
- **Compatibility matrix** Python 3.11–3.15 (TARGET) with lifecycle from devguide; 3.16 excluded by
  default (experimental toggle isolated).
- **Precision Engine** concentric-ring indicator (four-color suits; animates only during real work).
- **Interpreter opponents** (pixel characters) with selectable detail panel and evidence-based
  actions (CHECK / ! / OUT / UNTESTED / HEADS UP / ALL IN / RAISE-via-OEP).
- **Static Differential Analysis** per file (syntax/AST/import/signature/rules diff, conflicts,
  SHA-256 provenance; labelled not-regression-testing).
- **Fuse Preview** (static compatibility matrix, sparse DSM, applicability, conflicts, experiment
  requirements, planning budget, “Performance model not available — runtime evidence required.”).
- **IndexedDB sanitized persistence v2** (`3lowball-arena-history/2`) with resume/export/restore.
- **Report exports**: JSON report, `.patch` candidates, Markdown modernization plan, history export.
- **Privacy/evidence boundaries**: nothing executed or installed; zero Worker/Cloudflare calls from
  the product; no raw source persisted in history; OEP export/publishing disabled.

## Baseline behaviour observed (production run, fixture `candidates/mod.py`)

- Analysis state `COMPLETE`; checklist `0/4 selected`; old filter row
  `all/safe/review/blocker/experimental`.
- Opponent seats rendered `!` for all five stable versions (fixture has review items); seat eyebrow
  still used the “CPython 3.15 · TARGET” label (H82 changes this to “Python 3.15 · TARGET”).
- Inventory used the H79 layout (denominator note present; path lists expanded in DOM).
- Zero console/page errors; product made only same-origin requests.

## Known UX gaps driving H81–H94 (recorded, not yet changed)

- Verdict colors not yet semantically unified (orange FOLD absent; gray family missing).
- Repeated findings rendered as individual cards (no rule-group aggregation).
- No quantitative check counters per opponent; no compact “what works / needs review” blocks.
- No optimization projection engine; no opportunity map.
- No dependency advisory lookup; no SEND TO FUSE handoff; services copy not yet refined per v1.3.
- Large collections not paginated everywhere; no sticky report navigation; no expand/collapse-all.

Cloudflare Worker, D1/KV/R2/Queues, billing: untouched (verified again in H95 delivery).
