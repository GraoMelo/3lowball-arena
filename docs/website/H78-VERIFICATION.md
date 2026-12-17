# H78 — Controlled fixtures, tests and public repository qualification

Status: local verification complete (**H79 local 114/114 PASS**, Node tests 35/35 PASS, 2026-12-17).
Production re-run recorded in `docs/website/PRODUCT-UX-RECOVERY.md` (H79 production section) and
`artifacts/website/functional-tests/h79-published/h79-results.json`.

## Parser, grammar and rule registry actually in use

- Parser: **@lezer/python 1.1.22** vendored locally (`assets/vendor/lezer/python-parser.mjs`,
  90,002 bytes, SHA-256 `0f6d0b8a627a9d02c9a3798949c2c22b4a010c0064ec48b9c6725d63ed85e747`,
  MIT; bundled `@lezer/lr 1.4.14`, `@lezer/common 1.5.7`, `@lezer/highlight 1.2.5`).
- Preprocessors (same-length, offset-preserving) in `assets/js/python-parser.mjs`:
  - PEP 810 `lazy import` / `lazy from` (validated against local CPython **3.15.0** `ast.parse`:
    `ast.Import.is_lazy == 1`; `__lazy_modules__` behaviour also probed locally on 3.15.0).
  - PEP 750 t-strings (`t"..."`, `tr"..."`) detected with strict code-only mask (escape `\t"` is not
    flagged; regression test added).
  - Lezer 1.1.22 recovery shims: bare `yield` → `...  `, `with ... as (a, b):` → single placeholder
    identifier; and only when an initial parse still fails, `case <pattern>:` lines → wildcard `_`
    placeholder (`parse.recovery = ["match-case-pattern-recovery"]`, warning emitted; pattern
    internals are not analyzed).
- Rule registry: **`2026-12-17.drillbit.1`** (aligned with Core catalog snapshot
  `2026-12-16.bundled.1` where portable), **34 rules**: 14 candidate, 10 review, 10 blocker.
  Every rule declares id, family, spec/spec_url, detection mechanism, limitations, validation,
  risk, group/impact area and transform capability (`assets/js/rule-registry.mjs`).
- Version policy: `assets/js/python-versions.mjs` from `https://devguide.python.org/versions/`
  fetched 2026-12-17: matrix **3.11, 3.12, 3.13, 3.14, 3.15 (TARGET)**; 3.16 only behind an
  explicit experimental toggle, isolated and shown as UNTESTED experimental.
- Supported (approx.) grammars: Python 3.10+ constructs parsed by Lezer (`match`, `except*`,
  PEP 695 type params/aliases, PEP 701 f-strings), plus preprocessed PEP 810/750 and the recovery
  shims above. **Not supported / limitations:** match-case patterns handled by fallback recovery are
  not inspected internally; Lezer is permissive on some Python 2 constructs (lexical heuristic rules
  cover Py2 print/except/raise/`<>`/backticks); notes/`setup.py` manifest parsing is best-effort
  regex-based; syntax checks are static and **not** CPython compile validation.

## Controlled fixtures (H78) and where they are asserted

Fixtures are deterministic originals generated locally (outside the repo) by the qualification
harness; they are never installed or executed.

| # | Fixture / requirement | Assertions | Unit (`tests/drillbit-engine.test.mjs`) | E2E (`h79.mjs`) |
|---|---|---|---|---|
| 1 | Code compatible with all 5 stable versions | clean source → 0 findings; all rows CHECK; 5 rows; 3.16 absent | fixture 1 | clean/clean.py: all five seats CHECK |
| 2 | Python 3.15 lazy import example | `pep810-lazy-import` min 3.15; 3.11–3.14 OUT syntax; 3.15 CHECK + HEADS UP; CPython 3.15 oracle check | fixture 2 | lazy315/lazy_mod.py: OUT×4, HEADS UP |
| 3 | Compatibility-preserving lazy candidate (`__lazy_modules__`) | classified `lazy_modules_listed`; no LAZY001 finding; all five CHECK | fixture 3 | lazycompat/mod.py |
| 4 | Side-effect import + lazy classification | init used = no_action; unused = side_effect_or_unused (review, no checklist item); optional/dynamic classified; dynamic import ⇒ `!` | lazy intelligence test | sideeffect/{init_used,side_effect_mod,optional_dep,dynamic_import}.py |
| 5 | Deprecated / removed APIs | LEG001/002/003/004 + DEP001; 3.11 `!` (scheduled removals/review), 3.12+ OUT; LEG003 removed 3.13 not blocker at 3.12 | fixture 5 | removed/legacy_api.py |
| 6 | Dependency constraint restricting interpreter | `requires-python >=3.13,<3.15` → OUT 3.11/3.12/3.15, CHECK 3.13/3.14; unknown spec ⇒ `!`; PKG001 when missing | fixture 6 + PKG001 | requires/proj folder + seat detail |
| 7 | Incompatible / malformed source | parse_error → file failed; no analyzed Python ⇒ UNTESTED (never CHECK); mixed valid+failed ⇒ `!` uncertainty | fixture 7 | malformed/broken.py: PARTIAL + UNTESTED |
| 8 | Mixed ignored / metadata-only / valid project | disposition invariant sum == total; all ignored reasons; metadata-only compiled; security files never analyzed; percentages sum ~100%; expandable UI | (importer unit tests) | mixed folder (6 analyzed + 1 metadata + 8 ignored across 6 reason codes) |
| 9 | Multiple transformations on same location | overlapping edits ⇒ differential status conflict, no combined candidate; conflict listed in Fuse Preview | fixture 9 | conflict/conflict.py |
| 10 | No-opportunity project | 0 findings; explicit no-items checklist; no differential generated; CHECK all five | fixture 10 + no-op check | noop/nothing.py |
| 11 | Large repo cancellation / progress / coverage | Precision Engine active with real counters during ANALYZING; cancel → CANCELLED; completed batch reports measured duration + coverage invariant (40/40) | — | large fixture (200 files × ~17 KB) cancel + 40-file complete run |
| 12 | Persisted report after refresh + resume selection | history v2 sanitized record survives reload; selected checklist items restored; toggling while reviewing persists; export sanitized; no source/diff text stored | — | history v2 flow |
| 13 | 3.16 excluded by default | absent from stable matrix; experimental toggle shows isolated EXPERIMENTAL UNTESTED seat | fixture 3.16 test | Fuse page toggle |
| 14 | Every opponent evidence-based; no static RAISE | RAISE only from OEP evidence; static findings never produce RAISE; check/! /OUT/UNTESTED/HEADS UP derived from recorded evidence | across tests | seats & OEP import (sample packet INCONCLUSIVE/E2) |
| 15 | No performance claims without measurements | Fuse Preview `performanceModel.available=false` with exact required statement; checklist impact wording; regex guard against fabricated % gains | H73/H74 test | full page text guard |
| 16 | No private source transmitted | local flows zero POST/external requests; imported code never executed (side-effect probe file) | — | privacy & no-execution checks |

Additional E2E coverage: checklist filters/select/plan Markdown export; patch export only for
transform-capable rules; module routes & legacy anchors; mobile 390 overflow; keyboard-only
submission; Web Worker failure fallback; Cloudflare unreachable; GitHub/ZIP import preserved.

## H79 local results

`artifacts/website/functional-tests/h79/h79-results.json`: **114/114 PASS** against
`http://127.0.0.1:8741/` (0 console errors). Screenshots (gitignored):
`artifacts/website/screenshots/h79/` (submission, progress, coverage, interpreter details,
checklist, candidate diff, Fuse Preview, saved reports, mobile).

## Public repositories — local pre-qualification (2026-12-17, local preview)

| Repo | State | Discovered / analyzed / ignored / failed | Duration | Verdicts (3.11–3.15) | Rules fired |
|---|---|---|---|---|---|
| freebsd/pytoport | COMPLETE | 8 / 4 / 4 / 0 | 0.28–1.0 s | `!` all (no blockers) | UTF001×4, GEN001×3, LAZY001×2, BUI001, UTF002 |
| pallets/click | COMPLETE | 179 / 107 / 72 / 0 | 5.8–20.6 s (variance on host) | `!` all (no blockers; PEP 701 false positive removed after audit) | UTF001×15, GEN001×13, UTF002×8, LAZY001×27, STR001 |
| Textualize/rich | PARTIAL (GitHub cap 240 files / 6 MiB; 553 discovered) | 553 / 240 / 313 / 0 | 5.8–43.1 s | `!` all (no blockers) | LAZY001×16, GEN001×2, UTF001×2, ITER002, UTF002 |
| Controlled lazy fixture | COMPLETE | 1 / 1 / 0 / 0 | ms | 3.11–3.14 OUT (syntax 3.15); 3.15 CHECK + HEADS UP | syntax PEP 810 |

Production qualification (2026-12-17): H79 **114/114 PASS** against
`https://graomelo.github.io/3lowball-arena/`; public repositories on production:
pytoport COMPLETE (1.84 s), click COMPLETE (22.21 s, 107/179 analyzed), rich PARTIAL (43.45 s,
240/553 analyzed due to GitHub cap, 0 failed), lazy fixture 3.11–3.14 OUT / 3.15 HEADS UP.
Evidence: `artifacts/website/functional-tests/h79-published/` and
`artifacts/website/functional-tests/h79-public-repos-production/public-repos-summary.json`.

## Honest limitations

- Runtime validation, dependency installation, execution, benchmarking and confirmed performance
  gains are out of scope in the browser; Fuse Preview is a static plan and explicitly states
  "Performance model not available — runtime evidence required."
- Syntax compatibility is a static approximation (Lezer grammar + preprocessors), not CPython
  compile validation; recovery shims may hide pattern internals.
- Legacy-name rules are name-based heuristics (e.g. `xrange`, `long`; definition names excluded).
- Lazy Import Intelligence proposals are bounded: up to 2 diffs per production file, test/example/
  docs/benchmark paths classified only; side-effect/unused imports are classified but never
  auto-transformed. "Importing a symbol still executes the whole module when first used" is shown.
- GitHub public import is unauthenticated (rate-limited) with 240-file / 6 MiB caps; large repos are
  PARTIAL with ignored `size_limit` reasons; private repos unsupported (ZIP fallback).
- Manifest parsing (`pyproject.toml`, `setup.cfg`, requirements, etc.) is best-effort, not a full
  TOML/YAML parser.
- History is local IndexedDB, sanitized (no source/candidate diffs), not a backup.
- OEP import is verification/read-only; scores are never assigned without required evidence and
  `RAISE` cannot originate from static analysis.
