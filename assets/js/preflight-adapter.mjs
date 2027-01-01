// Browser Pre-Flight adapter (MVP public integration).
// Lightweight static eligibility assessment that mirrors the Core `lowball.preflight`
// classification contract (3lowball-preflight/1). It runs 100% in-browser over the
// imported project manifest; it never executes Python and never uploads anything.
//
// This is an ADAPTER, not the Core engine. Results are labeled "browser adapter"
// and parity with the Core classification is covered by shared test vectors
// (fixtures/rule-parity-vectors.json + preflight vectors).

export const PREFLIGHT_SCHEMA = "3lowball-preflight/1";
export const SUPPORTED_TARGETS = ["3.13", "3.14", "3.15"];

export const SUPPORT_ALLOWED = "ALLOWED_BY_METADATA";
export const SUPPORT_EXCLUDED = "EXCLUDED_BY_METADATA";
export const SUPPORT_UNKNOWN = "UNKNOWN";

function parseVersion(v) {
  const m = String(v).trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

function cmpVersion(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

// Interpret one declared range against one target version. Pure metadata
// logic: it never claims runtime support. Unparseable clauses -> UNKNOWN.
export function classifyDeclaredSupport(range, target) {
  const t = parseVersion(target);
  if (!t || typeof range !== "string" || !range.trim()) return SUPPORT_UNKNOWN;
  const clauses = range.split(",").map((c) => c.trim()).filter(Boolean);
  if (!clauses.length) return SUPPORT_UNKNOWN;
  for (const clause of clauses) {
    const m = clause.match(/^(>=|<=|==|!=|~=|>|<)\s*(\d+\.\d+(?:\.\d+)?)$/);
    if (!m) return SUPPORT_UNKNOWN;
    const base = parseVersion(m[2]);
    const cmp = cmpVersion(t, base);
    let ok;
    switch (m[1]) {
      case ">=": ok = cmp >= 0; break;
      case ">": ok = cmp > 0; break;
      case "<=": ok = cmp <= 0; break;
      case "<": ok = cmp < 0; break;
      case "==": ok = cmp === 0; break;
      case "!=": ok = cmp !== 0; break;
      case "~=": {
        // ~=X.Y  ==  >=X.Y, <(X+1).0 ; ~=X.Y.Z == >=X.Y.Z, <X.(Y+1).0
        const upper = m[2].split(".").length >= 3 ? [base[0], base[1] + 1, 0] : [base[0] + 1, 0, 0];
        ok = cmp >= 0 && cmpVersion(t, upper) < 0;
        break;
      }
      default: return SUPPORT_UNKNOWN;
    }
    if (!ok) return SUPPORT_EXCLUDED;
  }
  return SUPPORT_ALLOWED;
}

// Declared support for every range found in the manifest, kept strictly
// separate from the eligibility verdict and from any runtime claim.
export function evaluateDeclaredSupport(files = [], target = "3.15") {
  return declaredPython(files).map((range) => ({
    range,
    target,
    status: classifyDeclaredSupport(range, target),
  }));
}

export const VERDICT_READY = "READY_FOR_DRILL_BIT";
export const VERDICT_FUSE = "FUSE_CANDIDATE";
export const VERDICT_PREP = "PREPARATION_REQUIRED";

// Project-file detection (paths relative to import root).
function hasAny(files, names) {
  const set = new Set(files.map((f) => f.name));
  return names.some((n) => set.has(n));
}

export function classifyPreflight({
  pyCount = 0,
  parseablePyCount = 0,
  hasPyproject = false,
  hasLockfile = false,
} = {}) {
  const reasons = [];
  if (pyCount === 0) {
    return {
      verdict: VERDICT_PREP,
      reasons: ["no scoped Python (.py) sources found; nothing to assess statically"],
    };
  }
  if (hasPyproject) reasons.push("project declares a pyproject.toml");
  if (hasLockfile) reasons.push("lockfile present");
  if (parseablePyCount === pyCount) {
    reasons.push("all scoped Python sources parse under the browser pre-parser");
    return { verdict: VERDICT_READY, reasons };
  }
  reasons.push(
    `${pyCount - parseablePyCount} of ${pyCount} scoped files failed to parse`
  );
  return { verdict: VERDICT_FUSE, reasons };
}

// Deterministic over a stable, sorted file list. Uses the same decision rules as
// the Core classify_verdict (missing deps/fixtures are never auto-incompatibility).
export function runPreflight({ files = [], target = "3.15" } = {}) {
  const names = files.map((f) => f.name);
  const pyFiles = names.filter((n) => n.endsWith(".py"));
  const pyCount = pyFiles.length;

  let parseablePyCount = 0;
  for (const f of files) {
    if (!f.name.endsWith(".py")) continue;
    if (typeof f.parseable === "boolean") {
      if (f.parseable) parseablePyCount += 1;
    } else if (typeof f.text === "string" && parseSource(f.text)) {
      parseablePyCount += 1;
    }
  }

  const projectFiles = {
    has_pyproject: hasAny(files, ["pyproject.toml"]),
    has_setup_py: hasAny(files, ["setup.py", "setup.cfg"]),
    has_lockfile: hasAny(files, [
      "poetry.lock", "uv.lock", "Pipfile.lock", "requirements.lock",
    ]),
    has_requirements: hasAny(files, ["requirements.txt", "requirements-dev.txt"]),
  };

  const declared = declaredPython(files);
  const testInfra = {
    has_test_dir: names.some((n) => /^(tests|test)\//.test(n)),
    has_pytest_ini: hasAny(files, ["pytest.ini", "tox.ini"]),
    has_pyproject_tests: projectFiles.has_pyproject,
  };

  const missing = [];
  if (!projectFiles.has_pyproject) missing.push("pyproject.toml (optional)");
  if (declared.length === 0) missing.push("declared Python support target");
  if (!testInfra.has_test_dir) missing.push("tests/ directory (optional)");

  const { verdict, reasons } = classifyPreflight({
    pyCount,
    parseablePyCount,
    hasPyproject: projectFiles.has_pyproject,
    hasLockfile: projectFiles.has_lockfile,
  });

  return {
    schema: PREFLIGHT_SCHEMA,
    label: "browser-adapter",
    target: { version: target },
    project: {
      has_pyproject: projectFiles.has_pyproject,
      has_setup_py: projectFiles.has_setup_py,
      has_lockfile: projectFiles.has_lockfile,
      has_requirements: projectFiles.has_requirements,
      declared_python: declared,
      test_infra: testInfra,
    },
    coverage: {
      py_count: pyCount,
      parseable_py_count: parseablePyCount,
      files_total: files.length,
      supported_targets: [...SUPPORTED_TARGETS],
      target_versions_declared: declared,
    },
    verdict,
    reasons,
    missing,
    // Eligibility (verdict) is NOT declared support and NOT runtime proof:
    // READY_FOR_DRILL_BIT means "static analysis may proceed", never
    // "the target interpreter is supported".
    declared_support: evaluateDeclaredSupport(files, target),
    runtime: "not-tested (browser static demo; no Python is executed)",
  };
}

function parseSource(text) {
  // Minimal Python syntax sniff: balanced braces/parens and no obvious parse error.
  if (typeof text !== "string") return false;
  let depth = 0;
  for (const ch of text) {
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function declaredPython(files) {
  const out = [];
  for (const f of files) {
    if (f.name !== "pyproject.toml" || typeof f.text !== "string") continue;
    const m = f.text.match(/requires-python\s*=\s*["']([^"']+)["']/);
    if (m) out.push(m[1]);
    const t = f.text.match(/\[tool\.lowball\][\s\S]*?target\s*=\s*["']([^"']+)["']/);
    if (t) out.push(t[1]);
  }
  return out;
}

export function exportPreflightMarkdown(result) {
  const lines = [
    "# 3lowball Pre-Flight Scorecard (browser adapter)",
    "",
    `- **Verdict**: ${result.verdict}`,
    `- **Label**: ${result.label}`,
    "",
    "## Reasons",
    "",
    ...result.reasons.map((r) => `- ${r}`),
    "",
    "## Coverage",
    "",
    `- Python files: ${result.coverage.py_count}`,
    `- Parseable: ${result.coverage.parseable_py_count}`,
    `- Declared targets: ${result.coverage.target_versions_declared.join(", ") || "none"}`,
    "",
    "_Free automated browser adapter, distinct from the paid Pre-Flight Professional service. No performance improvement is guaranteed._",
  ];
  return lines.join("\n") + "\n";
}
