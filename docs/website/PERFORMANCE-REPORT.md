# PERFORMANCE-REPORT.md (H39)

Lighthouse 13.9.0, headless Chrome 159, mobile form factor (4× CPU throttle), local
`python -m http.server` on Windows host, 2026-12-17. Raw JSON: `artifacts/website/lighthouse/report{1,2,3}.json`.

| Run | Perf | A11y | Best practices | SEO | LCP | CLS | TBT | Bytes |
|---|---|---|---|---|---|---|---|---|
| 1 (pre-fix) | 69 | 98 | 96 | 100 | 1.6s | 0 | 2610ms | 129KiB |
| 2 (post-fix) | 75 | 100 | 100 | 100 | 1.5s | 0 | 1350ms | 98KiB |
| 3 | 71 | 100 | 100 | 100 | 1.5s | 0 | 2290ms | 98KiB |

Targets vs actual: Performance ≥90 **NOT MET** (71–75, lab-throttled on this host; TBT dominated by
simulated Moto-G CPU on a busy Windows desktop). Accessibility ≥95 **MET** (100). Best practices ≥95
**MET** (100). SEO ≥95 **MET** (100). LCP ≤2.5s **MET** (1.5s). CLS ≤0.1 **MET** (0). ≤500KB initial
**MET** (~98KiB transferred; whole site tree ≈136KB).

Post-fix improvements applied between runs 1→2: single-main landmark, lazy below-fold illustrations,
lazy rankings fetch (Arena entry only), removed ignored `frame-ancestors` meta directive (was a
console error). Remaining low audits: render-blocking insight, cache lifetimes (server-dependent —
GitHub Pages sets its own), document latency (local server). No field data / CWV claimed.
Gate H39: **PARTIAL** (perf target unmet in this lab; all other targets met).
