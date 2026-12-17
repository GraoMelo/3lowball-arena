# VISUAL-REGRESSION-REPORT.md (H40)

Screenshots: `artifacts/website/screenshots/{hero,technology,compute,protocol,arena-demo,funding,faq,arena-dashboard}.png`
(local, gitignored from Pages artifact; captured 2026-12-17 via browser tooling at ~785px viewport).

## Cycle 1 findings → fixes (cycle 2)
1. Header: wordmark image + text span duplicated brand → span removed; suit pips repositioned to baseline.
2. Footer links rendered default browser blue → `footer.site-footer a{color:var(--text)}` added; verified computed `rgb(243,246,252)`.
3. Reveal transitions captured mid-fade in stills → threshold lowered to 0.08 + rootMargin; print stylesheet forces visibility. (Full-page capture still shows mid-transition sections — a screenshot-timing artifact, not missing content; verified by DOM text checks.)
4. Missing `<main>` landmark on landing (Lighthouse) → single `<main id=app>` wraps landing+arena.
5. CSP meta console error → removed ignored `frame-ancestors`.

## Functional checks performed (browser, local server)
- Landing default visible, arena hidden; `#dashboard/#cpu-league` deep links show correct Arena view; return to `#home` works.
- DEMO: CPython 3.15 + Hearts → `HEADS UP` with reason; Forge click → Heating state (labelled simulated).
- i18n: PT switch translates hero/headings (`lang=pt`); EN restoration verified after fix.
- Counters reach 450; FAQ `<details>` opens; lazy rankings populate CPU stat (`4`) only after Arena entry.
- `performance.getEntriesByType('resource')`: only same-origin relative assets; inspector untouched files never fetched/uploaded (no code path transmits; CSP `connect-src 'self'`).
- `node tests/viewer.test.mjs` exit 0 before and after redesign (scoring parity unchanged).
- Console: zero errors after fixes.

## Limitations (honest)
- Viewport matrix 360/390/768/1024/1440/1920: only ~785px could be rendered by available browser tooling
  (no resize capability). CSS breakpoints code-reviewed; multi-viewport Playwright suite BLOCKED in this
  environment (Playwright browsers not installed; `playwright-cli` skill unavailable). H40: **PARTIAL**.
- Malformed-evidence rejection is covered by the pre-existing Node parity/hostile-string tests;
  no new browser upload test was added beyond inspector's unchanged logic.
