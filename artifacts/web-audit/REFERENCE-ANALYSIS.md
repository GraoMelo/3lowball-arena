# H27 — Reference analysis: startupsummit.com.br/pt

Method: fetched page structure/text 2026-12-17 (server-rendered markup via fetch tool).
Limitation: JavaScript-rendered motion, scroll effects and mobile rendering could **not** be
inspected from fetched markup; nothing below assumes unobserved animation. No source code,
imagery, logos or marketing text copied. Patterns below are generic interaction structures,
reimplemented originally for 3lowball.

## Observed patterns → original 3lowball adaptation
| Observed (structure) | 3lowball adaptation (original) |
|---|---|
| Sticky top header: logo left, anchor nav, PT/EN/ES language selector, primary CTA button | Sticky header: original wordmark, section anchors, EN/PT/ES selector, "Explore the Arena" CTA |
| Hero: mono metadata line (edition · dates · place), very large headline, supporting line, 2 CTAs, scroll cue ("Role para entrar") | §01 Hero: mono label `OPEN-SOURCE · DEEPTECH · PYTHON`, headline "Software evolves. Evidence matters.", dual CTA + scroll cue, § = concept viz labelled |
| Animated-stat band (big numbers with `+` prefixes and captions) | §03 counters counting to *verified dev metrics only* (450/451 tests, 15 rules, MIT) with release label; no adoption stats |
| Numbered feature triptych `01/03 … 02/03 … 03/03` with big imagery | §04 three numbered editorial features (01 Drill Bit, 02 Fuse, 03 DSM) with original SVG illustrations |
| Full-bleed image sections alternating with statement headlines | Alternating statement/evidence sections §02–§13 with technical figures, DSM scroll viz |
| FAQ section (expandable Q&A in fetched structure) | §12 native `<details>` accordion, keyboard accessible, no-JS safe |
| Final CTA section repeating primary action | §13 final CTA with 4 routes (Arena, Methodology, Roadmap, Funding) |
| Footer: brand statement + link columns + contact | Footer: MIT note, Arena links, legit repo contact channel, "no tracking" statement |
| Cookie consent banner | **Not adopted** — site has no cookies/tracking; nothing to consent to |

## Explicitly not copied
Brand identity, turquoise palette, event photography, sponsor logos, copy, dates,
registration/payment flows. 3lowball uses its own token palette (H29) and no transactions.

## Not verified (documented limitation)
Entrance animations, parallax, carousel autoplay, mobile layout of the reference.
3lowball motion (H31) is therefore designed from the *structure* above plus native
IntersectionObserver/CSS, respecting prefers-reduced-motion.
