# Arena exporter release scope

This supersedes the initial local-only task plan. The owner subsequently
authorized publishing the community front end to GraoMelo/3lowball-arena.

- Scope: sanitized JSON importer, issue preview/handoff and native glass CSS.
- Dependencies: existing browser ES modules and Node tests; no new packages.
- Budget: one bounded release, no account/resource creation or checkout deploy.
- Acceptance: all eight Node test scripts pass, browser smoke passes, public
  staging excludes local evidence/backend, and protected files match origin/main.
- Rollback: deploy the previously successful Pages artifact or create a revert
  commit. Never force-push, reset user work or delete unknown files.
- Starfall Observatory, Fuse, Core and proprietary plugin are outside scope.
- Commercial readiness and a React/Liqui pilot are not release claims.

State: TODO → PLANNED → IMPLEMENTING → LOCALLY_VALIDATED.
DONE additionally requires the authorized Pages workflow and live HTTP checks.
