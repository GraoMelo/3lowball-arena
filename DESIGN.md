# DESIGN.md — 3lowball website design system (H29)

Original DeepTech institutional identity: industrial precision + scientific visualization,
selective 8-bit illustrations. Reference (Startup Summit) inspired structure only (H27);
no assets, copy or identity copied.

## Tokens
| Token | Value | Use |
|---|---|---|
| `--bg` | `#10151E` | page background |
| `--surface` | `#19212D` | cards/panels |
| `--text` | `#F3F6FC` | primary text |
| `--muted` | `#A5B2C5` | secondary text |
| `--py-blue` | `#3776AB` | links/accents (Python-inspired, not the logo) |
| `--py-gold` | `#FFD343` | primary CTA/highlights sparingly |
| `--clubs` `--diamonds` `--hearts` `--spades` | `#269E65` `#347FE0` `#E34F59` `#D1D5DB` | 4 experimental stages (Pre-flop/Flop/Turn/River) + product identity |

No decorative gradients except functional viz. Contrast: muted on bg ≈ 7.0:1 (AA for normal text);
gold on bg used only for large/bold or button labels with dark text.

## Typography
System stack only (no downloads): display `system-ui` 800 tight; body system-ui 400/600;
labels `ui-monospace, "Cascadia Mono", Consolas` uppercase letterspaced. Fluid `clamp()` sizes.

## Layout rhythm
Max content 1180px; section padding clamp(4rem,9vw,7rem); numbered eyebrows `01 — PROBLEM`;
sticky header 64px (+ scroll progress 3px); alternating statement/figure/feature rows;
feature sections numbered 01/02/03 with figure opposite text (row-reverse alternating).

## Motion (H31 contract)
IntersectionObserver adds `.in` (opacity/translate, staggered via `--d` custom prop);
counters via rAF once; DSM path draw via stroke-dashoffset on `.in`; `prefers-reduced-motion`
disables all; animations paused off-screen (IO disconnect); no scroll hijacking; content
visible without JS (`.in` enhancement only, default state visible if no JS).

## Assets (H32)
`assets/brand/` wordmark/favicon/og; `assets/illustrations/` 12 original SVGs
(versions, dsm, state-graph, drill×4, deck, opponents, fuse, compute, evidence-flow).
All figures carry `<figcaption>`/alt text; decorative ones `aria-hidden`.
