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
