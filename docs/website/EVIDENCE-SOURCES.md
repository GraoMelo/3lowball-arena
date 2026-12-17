# EVIDENCE-SOURCES.md (H37/H42 traceability)

Every factual website figure traces to the private Core repo's public-facing release documentation
(read-only references; core repo itself unchanged and not implied public):

| Website claim | Source |
|---|---|
| 450 passed / 1 skipped / 451 tests | Core `docs/release-notes-v0.7.0-rc.1.md` Verification summary; `RUN.md` C12/C13 |
| 15 executable rules (9+6) | Core `FINAL-RELEASE.md` H05; `rules/catalog.json` |
| G15–G25 PASS local; overall PARTIAL (3.13/3.14 UNTESTED, GPU BLOCKED, no sandbox) | Core `RUN.md:5`, `LIMITATIONS.md`, release notes Qualification table |
| MIT Core, stdlib-only | Core `LICENSE`, README Requirements |
| Backend statuses (CPU/NumPy available, CUDA blocked, probes experimental) | SPEC-002 `docs/development/spec/002-compute.md`; H15 receipt |
| E1/E2 classes, E3/E4 reserved; integrity ≠ reproduced | SPEC-003; Methodology view |
| Score 40/20/15/15/10 (SPEC-004) | SPEC-004; `assets/data/score-vectors.json` parity tests |
| Sample packet = real allowlist export from local fixture | Arena README "Data provenance" |

No figure on the site lacks a row above. DEMO figures are simulations and labelled as such on-page.
