# Changelog

All notable Arena changes are documented here. Format follows
Keep a Changelog; Arena versions are independent of the Core framework
release line (currently `0.7.0-rc.1`, experimental/PARTIAL).

## [1.1.0] — 2027-01-01

Public cases pilot and complete Arena publication (no maintenance mode
in the deploy workflow; the reversible Coming soon staging mode remains
available in `scripts/stage_pages.py`, see `docs/MAINTENANCE.md`).

### Added

- Per-case public sections with individual deep links
  (`#cases/preflight-python-support`, `#cases/list-to-generator`,
  `#cases/performance-or-noise`), each with entry, decision, rationale,
  limits and next test — replacing the generic "Read case" links.
- D03 synthetic demo in the real browser Pre-Flight adapter: two
  fixtures differing only in the declared `requires-python` range.
  Eligibility, declared metadata support and runtime testing are now
  reported separately; uninterpretable declarations are `UNKNOWN` and
  upper bounds are never removed automatically.
- D04 synthetic static-review demo (list-to-generator contract break)
  with a downloadable annotated Markdown sample.
- D20 case grounded in the labeled public OEP packet
  (`0.8415%` apparent improvement vs `10.0158%` relative noise →
  `INCONCLUSIVE`) with a paired-measurement plan.

### Changed

- Legacy `US$250`/`US$750` launch-surface prices replaced by scoped
  quotes; free Drill Bit/Fuse Preview remain free and distinct from
  paid services. No checkout exists on this site.
- `arena_version` bumped to `1.1.0`; `features.cases_pilot` added to
  `build-info.json` (commit SHA and build date are stamped at staging).

### Notes

- Qualification remains PARTIAL, inherited from the Core release line.
  Demos are synthetic or use the labeled demo packet; no visitor code
  is executed or uploaded.
