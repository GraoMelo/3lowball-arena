# Site-wide Liqui integration

## Plan and gate

State: TODO → PLANNED → IMPLEMENTING.

Scope: install the actual MIT @liqui-design/glass package in an isolated UI build;
apply it to the existing site shell, cards, forms, panels and dynamically created
reports. Preserve semantic HTML, business logic, original pixel art and four suits.
Starfall Observatory, backend, billing, Core and proprietary plugin are excluded.

Dependencies are exactly pinned, with a lockfile, no install scripts or runtime
CDNs. Inspect the installed library API before choosing the integration mechanism.
Budget: one bounded frontend branch; no migration of the domain engines to React.

Acceptance: deterministic production build; license/provenance inventory; Node
regression tests; browser checks of the principal routes, analysis/import/export,
mobile layout, no external traffic from the visual layer, and motion/transparency
fallbacks. Before/after previews where tooling supports them. No visual-only change
may alter acceptance, coverage, finding counts or issue submission decisions.

Backup: four file snapshots and three complete verified Git bundles with SHA-256
manifests were retained locally before editing. Source dependencies/caches excluded.
Rollback: a revert of this isolated release or prior Pages artifact, no force-push,
no destructive reset or cleanup of user work. Publication waits at the review gate.

## Follow-up: runtime and reproducible release

State: TODO → PLANNED → IMPLEMENTING.
Owner authorized corrective commit and Pages deployment in this follow-up.
Inspect the live runtime before attributing the pending state to a failure.
Scope/files: `ui/liquid-glass/`, its generated `assets/vendor/liqui/`, scoped
presentation CSS if needed, release tests, workflow and this ledger. Track the
previously omitted source and lockfile; keep dependencies at installed versions.
Budget: one corrective release, local Chrome desktop/mobile smoke, eight existing
Node suites plus a build-integrity gate, two builds compared byte-for-byte.
Acceptance: visible mounted library surfaces, working local analysis/export,
keyboard and preference fallbacks, zero outbound requests during local smoke,
public-only staging, GraoMelo commit/push, successful Pages run and live hashes.
Rollback: revert only this corrective commit. Protected engine files must retain
their baseline hashes. Evidence logs/screenshots stay outside the Pages tree.
No RUN.md or additional repository harness/task ledger was found in Arena.

Scope adjustment from browser evidence: `assets/js/motion.js` needs an observer
capability guard so the existing scroll animation cannot abort mobile navigation
initialization when IntersectionObserver is absent. Engine files stay unchanged.

### Local gate — 2026-12-22

State at corrective code commit: LOCALLY_VALIDATED; deployment receipt below.

- Live baseline in Chrome: four mounted surfaces, no console/runtime errors.
  The earlier pending desktop-tab snapshot did not demonstrate a broken bundle.
- Initial discovery now runs immediately; later frame callbacks enter the solid
  fallback on errors. Missing observers also produce an explicit fallback state.
- Nine Node scripts passed, including the new lockfile/artifact integrity gate.
- Two builds produced identical output hashes. Bundle JS SHA-256:
  `bbad1819e4797e3e5b0094a910578d86e9bbc918149674b01d4e8779add86e32`.
- Chrome 159.0.8154.113 smoke: 35 checks passed at 1440×1000 and 390×844;
  local analysis/download, share import/preview/download, mobile navigation,
  keyboard skip link, three material modes and fallbacks. Zero outbound requests,
  page errors or console/CSP errors. Screenshots inspected locally.
- Public staging: 75 files. Source, dependencies and evidence excluded.
- Fuse preview, product logic and Drill Bit/diagnostic engines match `c3e1301`.
- Failures retained: inline PowerShell/Node quoting; initial keyboard test started
  at a fragment rather than document start; exporter test omitted category
  selection; the missing-observer scenario exposed the motion-script error above.
  The final smoke fixes the test workflow and verifies the capability correction.

Reproduction commands are in `ui/liquid-glass/README.md`. Exact commands, separate
stdout/stderr, exit codes, screenshots and negative runs are retained in the local
evidence directory `liqui-correction-20261222` under the harness temporary root.
Local environment: Windows, Node v26.11.0; CI uses Node 22 and Python 3.13.
Limitations: no Safari/Firefox or physical-phone certification; reduced-transparency
uses a simulated media signal. No external issue was created.

### Release receipt — DONE

Transition: TODO → PLANNED → IMPLEMENTING → LOCALLY_VALIDATED → DONE.

- Corrective commit: `e94e66f661c92a4a8292af76510e4066fdddecb5`, authored and
  pushed as GraoMelo to `GraoMelo/3lowball-arena` main, without force-push.
- Pages run [51079084863](https://github.com/GraoMelo/3lowball-arena/actions/runs/51079084863)
  completed successfully, including the clean Linux rebuild comparison and tests.
- Live checks: `index.html`, `assets/css/liquid-site.css`, Liqui `site.js`,
  `site.css`, `provenance.json` and `assets/js/motion.js` each returned HTTP 200
  and SHA-256 identical to the corresponding committed Git object.
- Live Chrome: mode `auto`, four mounted surfaces, library version 0.8.0,
  no console/runtime errors. This is separate from the offline smoke evidence.
- Site: https://graomelo.github.io/3lowball-arena/#arena
- Exact release commands/results: `commit`, `push`, `deploy-watch`,
  `live-hashes`, `live-runtime` logs in the same local evidence directory.
- The credential-bearing remote URL was removed. Git now uses the active gh
  account through a repository-local helper, without tokens in URLs/arguments.
  The owner was informed that the token exposed in prior history must be revoked.
