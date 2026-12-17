// H67 — Python version policy. Lifecycle statuses derived from https://devguide.python.org/versions/
// (fetched 2026-12-17; cached locally so analysis never performs network requests).
export const VERSION_POLICY = Object.freeze({
  schema_version: "1.0",
  source: "https://devguide.python.org/versions/",
  fetched_at: "2026-12-17",
  target: "3.15",
  stable_matrix: ["3.11", "3.12", "3.13", "3.14", "3.15"],
  versions: {
    "3.11": { status: "security", status_label: "Security-only", first_release: "2022-10-24", eol: "2027-10", pep: "PEP 664", note: "Security fixes only." },
    "3.12": { status: "security", status_label: "Security-only", first_release: "2023-10-02", eol: "2028-10", pep: "PEP 693", note: "Security fixes only." },
    "3.13": { status: "security", status_label: "Security-only", first_release: "2024-10-07", eol: "2029-10", pep: "PEP 719", note: "Security fixes only." },
    "3.14": { status: "bugfix", status_label: "Stable (bugfix)", first_release: "2025-10-07", eol: "2030-10", pep: "PEP 745", note: "Stable release; bug and security fixes." },
    "3.15": { status: "bugfix", status_label: "Stable (bugfix) · TARGET", first_release: "2026-10-09", eol: "2031-10", pep: "PEP 790", note: "Current stable release and 3lowball target." },
  },
  experimental: {
    "3.16": { status: "feature", status_label: "In development (experimental)", first_release: "2027-10-06 (scheduled)", eol: "2032-10", pep: "PEP 826", note: "Main branch in development. Excluded from the stable matrix by default." },
  },
  target_features: {
    "3.15": [
      { id: "pep810", label: "PEP 810 — explicit lazy imports (`lazy import`) and `__lazy_modules__` compatibility mechanism", spec_url: "https://peps.python.org/pep-0810/" },
      { id: "pep686", label: "PEP 686 — UTF-8 mode enabled by default", spec_url: "https://peps.python.org/pep-0686/" },
    ],
  },
});
export function versionTuple(v) { const m = String(v).match(/^(\d+)\.(\d+)/); return m ? [Number(m[1]), Number(m[2])] : null; }
export function compareVersions(a, b) { const x = versionTuple(a), y = versionTuple(b); if (!x || !y) return 0; return x[0] !== y[0] ? x[0] - y[0] : x[1] - y[1]; }
export function versionAtLeast(v, min) { return compareVersions(v, min) >= 0; }
