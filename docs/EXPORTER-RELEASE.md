# Arena exporter and glass release

## Architecture and boundaries

The Arena is a static HTML/CSS site with vanilla JavaScript ES modules, hash
routing and browser workers. GitHub Pages serves the front end. Local file APIs
read sanitized share-v1 JSON; the exporter never receives a raw repository.
Titles, validation advice and SVG labels come from trusted templates. GitHub
handoff is an explicit user navigation, not an API write or a created issue.

The standalone Python plugin and Core run locally in separate projects. Commerce
is a separate, unfinished test-only project, not a production backend and not
included in this deployment. Existing optional Worker integrations are unchanged.
Starfall Observatory and Fuse files are unchanged relative to origin/main.

## Glass decision

`assets/css/glass.css` is native progressive CSS, **not** the Liqui React library.
Liqui metadata was checked (0.8.0; React/React DOM 18 or 19). No Liqui dependency,
React island or real SVG refraction pilot was installed or tested. There is no
claim of cross-browser library verification. The exporter gets a restrained
frost/rim treatment, solid fallback, reduced-motion and reduced-transparency hooks.
The rest of the app and its artwork remain unchanged.

## Validation and limitations

All eight `tests/*.test.mjs` scripts passed locally under Node 26.11.0, exit 0.
This includes the new release gate for duplicate JSON keys, required fields,
destination normalization, overlapping counts, safe SVG and glass wiring.
CI repeats those tests on Node 22 before staging the public-only artifact.

A local Chromium browser smoke passed 14 assertions: fixture DEMO labelling,
null-origin preview/actions, disabled fixture handoff, no automatic tab,
confirmed fork destination, preserved Unicode edits and marker, explicit consent,
intercepted encoded handoff, noopener/noreferrer, revoked consent after destination
change, long-URL fallback, cancelled edit retention and origin suppression default.
No external resource requests were observed and no issue was created. Browser
smoke is local evidence, not Safari/Firefox or hosted validation.

Only the shared canonical synthetic fixture is auto-detected as DEMO. The v1
contract has no general provenance field, so arbitrary synthetic imports cannot
be authenticated as real scans. Unreviewed edits may expose private information.
Browser duplicate lookup is manual; no verified duplicate prevention is claimed.
Phone viewport and full keyboard navigation still need independent review.
Screenshot capture was unavailable because the browser tool required a visible
desktop window; no screenshot-based visual approval is claimed.
Browser analysis-to-share mapping, PNG export, title editing and a React/Liqui
pilot are not part of this bounded release. JSON import remains the supported path.

## Commands and deployment

Run each `node tests/<name>.test.mjs` independently and check every exit code.
Stage with `python scripts/stage_pages.py NEW_OUTPUT_DIRECTORY` (outside source).
Serve that directory on loopback with `python -m http.server --bind 127.0.0.1`.
Open `#issue-exporter`, choose a local sanitized JSON file and select a category.
Origin stays omitted from downloaded JSON unless explicitly enabled and confirmed.
Use Copy privately then Open blank form for unknown/private destinations.

Only `index.html`, `assets/`, `robots.txt`, `sitemap.xml`, `LICENSE` and `.nojekyll`
enter the Pages artifact. Tests, local evidence, auxiliary projects and commercial
code do not. The release does not modify those auxiliary projects.
Backups were verified before implementation: three complete Git bundles and four
file ZIPs with integrity checks and SHA-256 manifests, retained locally.

Launch gate: tests → public staging/privacy review → commit as GraoMelo → push to
GraoMelo/3lowball-arena main → Pages workflow success → live HTTP/content hashes.
The push triggers deployment, so it necessarily occurs before deployment success.
If deployment fails, preserve the failed run and fix within scope; do not claim DONE.
Rollback uses a revert commit or a previously successful Pages artifact, never a
force-push. Do not activate commerce or change Starfall infrastructure.
