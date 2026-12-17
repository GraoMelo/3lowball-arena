# 3lowball Evidence Governance

Prevent misleading claims and disclosure of private information on the website.

## Hard rules
- DEMO and REAL never mix. Simulated data labelled `DEMO` everywhere; conceptual viz labelled CONCEPT.
- Never invent: users, customers, revenue, downloads, partnerships, investors, testimonials, ratings,
  pricing, confirmed performance gains. Mozilla/PSF/FreeBSD/Tenstorrent are **not** partners unless confirmed.
- Metrics must trace to a release receipt. Current truth (v0.7.0-rc.1): 450/451 tests passing at capture,
  15 executable rules, MIT Core, overall qualification PARTIAL (GPU BLOCKED, 3.13/3.14 UNTESTED on release host).
  Re-verify before publishing any number; cite release id next to figures.
- Backend/hardware statuses use only: AVAILABLE / EXPERIMENTAL / BLOCKED / UNTESTED / PLANNED.
- Integrity-verified evidence (E2) ≠ independently reproduced execution. State this wherever evidence shown.
- Private source/evidence never transmitted: inspector/demo process locally only; no network with user data.
- Core repo is private: website must not imply it is public, nor leak private paths/secrets.
- Contact channels: only legitimate, already-public ones (no invented emails).
