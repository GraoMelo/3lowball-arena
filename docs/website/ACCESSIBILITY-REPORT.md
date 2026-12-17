# ACCESSIBILITY-REPORT.md (H38)

Target WCAG 2.2 AA for applicable elements — **not** a certification claim; automated + manual checks only.

## Verified (2026-12-17, local Chrome via browser tooling + Lighthouse 13.9.0 mobile)
- Lighthouse Accessibility: **100** all three runs (categories) — report*.json in artifacts/website/lighthouse/.
- Single `<main>` landmark (fixed after run 1 flagged landmark-one-main); header/nav/footer landmarks; skip route to Arena.
- Keyboard: visible `:focus-visible` outlines (pre-existing + landing inherits); FAQ uses native
  `<details>/<summary>` (keyboard-operable, no-JS safe); mobile nav button with `aria-expanded`;
  language `<select>` labelled; Arena digit shortcuts retained in Arena context only.
- Reduced motion: `prefers-reduced-motion` disables smooth scroll, reveals, counters animate instantly,
  Forge cycle jumps to final state (CSS + JS both guard).
- No-JS: all content visible by default (`.reveal` hiding applied only under `.js` set by motion.js);
  Arena dashboard section visible without JS.
- Contrast: `--text #F3F6FC` and `--muted #A5B2C5` on `#10151E` pass AA for normal text;
  gold `#FFD343` reserved for large/bold and dark-text-on-gold buttons.
- Responsive: no horizontal overflow at tested 785px viewport
  (`scrollWidth == clientWidth`); breakpoints at 860px (single-column grids, collapsible nav).
  ≤768/1024/1440/1920 layouts share the same fluid `clamp()` system — **not individually screenshot-verified**
  (browser window could not be resized by available tooling; see VISUAL-REGRESSION-REPORT.md limitation).
- Figures: meaningful illustrations carry alt text + figcaption; decorative marks `aria-hidden`.

## Known gaps
- 360/390px physical-device rendering untested in this environment (code-reviewed only).
- PT/ES dictionaries cover headings/CTAs; body paragraphs fall back to EN (documented in i18n.js).
  Mixed-language headings-over-EN-body is a known partial state (H35 PARTIAL), not a contrast/keyboard issue.
- No screen-reader pass was performed; claims limited to semantics + automated audits.
