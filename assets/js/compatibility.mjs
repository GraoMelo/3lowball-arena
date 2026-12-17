// H67/H68 — Independent static compatibility evaluation per stable Python version.
// Verdicts: CHECK | ! | OUT | FOLD | UNTESTED (static); HEADS UP is derived for the target only
// when every other stable version is OUT (code-level incompatibility) or FOLD (declared dependency
// restriction / user fold) and coverage is complete. RAISE is never derived from static analysis —
// it can only come from imported OEP evidence (evaluated by the caller).
import { VERSION_POLICY, compareVersions, versionAtLeast, versionTuple } from "./python-versions.mjs";
import { RULES } from "./rule-registry.mjs";

/** Parse a requires-python style specifier (major.minor evaluation; unsupported syntax → unknown). */
export function parseRequiresPython(spec) {
  if (!spec || typeof spec !== "string") return { known: false, clauses: [] };
  const clauses = [];
  for (const raw of spec.split(",")) {
    const c = raw.trim();
    if (!c) continue;
    const m = c.match(/^(~=|==|!=|>=|<=|>|<)\s*(\d+)(?:\.(\d+|\*))?(?:\.(\d+|\*))?$/);
    if (!m) return { known: false, clauses: [], unsupported: c };
    const op = m[1];
    const major = Number(m[2]);
    const minor = m[3] === undefined ? null : m[3] === "*" ? null : Number(m[3]);
    const wildcard = m[3] === "*" || m[4] === "*" || /\.\*$/.test(c);
    if ((op === ">" || op === "<" || op === ">=" || op === "<=" || op === "~=") && wildcard) return { known: false, clauses: [], unsupported: c };
    clauses.push({ op, major, minor, patch: m[4] !== undefined && m[4] !== "*" ? Number(m[4]) : null, wildcard });
  }
  return clauses.length ? { known: true, clauses } : { known: false, clauses: [] };
}

/** Returns true / false / null (unknown). Evaluates major.minor; patch-level specifiers compare conservatively. */
export function satisfiesRequiresPython(version, spec) {
  const parsed = parseRequiresPython(spec);
  if (!parsed.known) return null;
  const vt = versionTuple(version); if (!vt) return null;
  const [vmaj, vmin] = vt;
  const cmp = (major, minor) => vmaj !== major ? vmaj - major : vmin - (minor ?? 0);
  for (const c of parsed.clauses) {
    let ok;
    switch (c.op) {
      case ">=": ok = cmp(c.major, c.minor) >= 0; break;
      case "<=": ok = cmp(c.major, c.minor) <= 0; break;
      case ">": ok = cmp(c.major, c.minor) > 0; break;
      case "<": ok = cmp(c.major, c.minor) < 0; break;
      case "==": ok = c.wildcard ? (vmaj === c.major && (c.minor === null || vmin === c.minor)) : (vmaj === c.major && (c.minor === null || vmin === c.minor)); break;
      case "!=": ok = !(vmaj === c.major && (c.minor === null || vmin === c.minor)); break;
      case "~=": {
        const lower = cmp(c.major, c.minor) >= 0;
        const upperMajor = c.patch !== null && c.minor !== null ? c.major : c.major + 1;
        const upperMinor = c.patch !== null && c.minor !== null ? c.minor + 1 : 0;
        ok = lower && cmp(upperMajor, upperMinor) < 0;
        break;
      }
      default: ok = true;
    }
    if (!ok) return false;
  }
  return true;
}

function ruleRemovedIn(finding) {
  const rule = RULES[finding.id] || {};
  return finding.removed_in || rule.removed_in || null;
}
function isPy2SyntaxBlocker(finding) {
  const rule = RULES[finding.id] || {};
  return finding.kind === "blocker" && rule.detection === "lexical";
}

export function staticCompatibilityForFile(file, version) {
  const reasons = [];
  for (const feat of (file.features || [])) {
    if (compareVersions(feat.minVersion, version) > 0) reasons.push({ type: "syntax", rule: "SYNTAX", file: file.path, line: feat.line, message: `${feat.label} requires Python ${feat.minVersion}`, method: "parser+preprocessor" });
  }
  for (const f of (file.findings || [])) {
    if (f.kind !== "blocker") continue;
    if (isPy2SyntaxBlocker(f)) reasons.push({ type: "legacy-syntax", rule: f.id, file: file.path, line: f.line, message: `${f.title} — not valid in Python 3`, method: "lexical heuristic" });
    else { const rem = ruleRemovedIn(f); if (rem && versionAtLeast(version, rem)) reasons.push({ type: "removed-api", rule: f.id, file: file.path, line: f.line, message: `${f.title} — removed in Python ${rem}`, method: f.detection === "ast" ? "ast" : f.detection }); }
  }
  return reasons;
}

/**
 * input: { files (analyzed python-like files: {path, features, findings}), manifests: [{path, requiresPython}],
 *          dispositions: {total, analyzed, ignored, metadataOnly, failed, pending, ignoredByReason, limitsHit}, dynamicImports: [{file,line,expression}], experimental: false }
 */
export function evaluateCompatibility(input) {
  const files = input.files || [];
  const manifests = input.manifests || [];
  const dispositions = input.dispositions || { total: 0, analyzed: files.length, failed: 0, pending: 0, limitsHit: false };
  const dynamicImports = input.dynamicImports || [];
  const coverageComplete = files.length > 0 && (dispositions.failed || 0) === 0 && (dispositions.pending || 0) === 0 && !dispositions.limitsHit;
  const allFindings = files.flatMap((f) => (f.findings || []).map((x) => ({ ...x, path: f.path })));
  const versionsToEval = [...VERSION_POLICY.stable_matrix];
  if (input.experimental) versionsToEval.push(...Object.keys(VERSION_POLICY.experimental));

  // declared requirements
  const declared = [];
  for (const m of manifests) {
    if (!m.requiresPython) continue;
    const parsed = parseRequiresPython(m.requiresPython);
    declared.push({ file: m.path, spec: m.requiresPython, known: parsed.known, results: Object.fromEntries(versionsToEval.map((v) => [v, parsed.known ? satisfiesRequiresPython(v, m.requiresPython) : null])) });
  }
  const declaredUnknown = declared.some((d) => !d.known);

  const rows = versionsToEval.map((version) => {
    const isExperimental = version in VERSION_POLICY.experimental;
    const target = version === VERSION_POLICY.target;
    const lifecycle = isExperimental ? VERSION_POLICY.experimental[version] : VERSION_POLICY.versions[version];
    // code-level blockers only (syntax / legacy syntax / removed APIs). Declared dependency
    // restrictions are kept separate and produce FOLD (orange), never OUT (red).
    const blockers = [];
    for (const file of files) for (const b of staticCompatibilityForFile(file, version)) blockers.push(b);
    const declaredExcluded = [];
    for (const d of declared) {
      if (d.results[version] === false) declaredExcluded.push({ path: d.file, spec: d.spec, message: `Declared requires-python '${d.spec}' excludes Python ${version}` });
    }
    const userFolded = (input.folded || []).includes(version);
    // scheduled removals / review items / opportunities
    const reviewItems = [];
    const opportunities = [];
    for (const f of allFindings) {
      const rule = RULES[f.id] || {};
      if (f.kind === "blocker") {
        const rem = ruleRemovedIn(f);
        if (rem && !versionAtLeast(version, rem)) reviewItems.push({ rule: f.id, path: f.path, line: f.line, title: f.title, message: `Removed in Python ${rem} — compatible with ${version}, but migration is scheduled.` });
        continue;
      }
      const item = { rule: f.id, path: f.path, line: f.line, title: f.title, kind: f.kind, risk: f.risk, impact_area: f.impact_area };
      if (f.kind === "review" || f.risk === "MEDIUM" || f.risk === "HIGH") reviewItems.push(item); else opportunities.push(item);
    }
    const uncertainty = [];
    if ((dispositions.failed || 0) > 0) uncertainty.push(`${dispositions.failed} file(s) failed analysis (parse/analysis error) — not covered by compatibility evidence`);
    if ((dispositions.pending || 0) > 0) uncertainty.push(`${dispositions.pending} file(s) pending`);
    if (dispositions.limitsHit) uncertainty.push("import limits were applied (partial coverage)");
    if (dynamicImports.length > 0) uncertainty.push(`${dynamicImports.length} dynamic import(s) cannot be resolved statically`);
    if (declaredUnknown) uncertainty.push("declared requires-python specifier could not be evaluated");

    // H86 — quantitative counters (every percentage shown by the UI names its denominator)
    const checksPerformed = files.reduce((n, f) => n + (f.features || []).length, 0) + allFindings.filter((f) => f.kind === "blocker").length + declared.length;
    const checksFailed = blockers.length + declaredExcluded.length;
    const checksPassed = Math.max(0, checksPerformed - checksFailed);
    const applicableRules = [...new Set([...opportunities, ...reviewItems].map((i) => i.rule))];
    const eligibleCandidates = allFindings.filter((f) => {
      const rule = RULES[f.id] || {};
      const hasDiff = (Array.isArray(f.edits) && f.edits.length > 0) || f.has_candidate_diff === true;
      const minReq = f.transform_min_python || rule.transform_min_python || f.min_required_python || rule.min_required_python || null;
      return hasDiff && (!minReq || versionAtLeast(version, minReq));
    }).length;

    let status;
    let foldReason = null;
    if (blockers.length > 0) status = "OUT";
    else if (files.length === 0) status = "UNTESTED";
    else if (userFolded || declaredExcluded.length > 0) { status = "FOLD"; foldReason = userFolded && declaredExcluded.length > 0 ? "user fold + declared dependency restriction" : userFolded ? "user fold" : "declared dependency restriction"; }
    else if (!coverageComplete) status = "!";
    else if (opportunities.length > 0 || reviewItems.length > 0 || dynamicImports.length > 0 || uncertainty.length > 0) status = "!";
    else status = "CHECK";
    return {
      version, target, experimental: isExperimental, lifecycle, status, action: status, headsUp: false, foldReason,
      blockers, declaredExcluded, declaredSatisfied: declared.filter((d) => d.results[version] === true).map((d) => ({ path: d.file, spec: d.spec })),
      reviewItems, opportunities, uncertainty, dynamicImports,
      checks: { performed: checksPerformed, passed: checksPassed, failed: checksFailed, untested: uncertainty.length },
      applicableRules, eligibleCandidates,
      scope: { filesAnalyzed: files.length, filesDiscovered: dispositions.total ?? files.length, coverageComplete, dispositions },
      targetFeatures: target ? (VERSION_POLICY.target_features[version] || []) : [],
      limitations: [
        "Static analysis only: Lezer 1.1.22 grammar + PEP 810/PEP 750 preprocessors; syntax checks are not CPython compile validation.",
        "Runtime compatibility is UNTESTED in the browser; runtime evidence requires the full Fuse (Core).",
      ],
    };
  });

  // HEADS UP derivation (target only, after all rows exist)
  for (const row of rows) {
    if (!row.target || row.experimental) continue;
    const others = rows.filter((r) => r.version !== row.version && !r.experimental);
    if ((row.status === "CHECK" || row.status === "!") && row.scope.coverageComplete && row.scope.filesAnalyzed > 0 && others.length > 0 && others.every((r) => r.status === "OUT" || r.status === "FOLD")) {
      row.action = "HEADS UP";
      row.headsUp = true;
    }
    // next steps
    const steps = [];
    if (row.blockers.length) {
      for (const b of row.blockers.slice(0, 4)) steps.push(`Fix blocker ${b.rule} at ${b.file}:${b.line} — ${b.message}.`);
    }
    if (row.declaredExcluded.length) steps.push(`Declared dependency restriction excludes this interpreter (${row.declaredExcluded.map((d) => d.spec).join(", ")}) — FOLD until requires-python is updated.`);
    if (row.opportunities.length + row.reviewItems.length > 0) steps.push(`Review ${row.opportunities.length + row.reviewItems.length} modernization checklist item(s) applicable to this evaluation.`);
    if (row.target && row.targetFeatures.length) steps.push("Target-specific capabilities available: " + row.targetFeatures.map((t) => t.id.toUpperCase()).join(", ") + ".");
    steps.push("Validate runtime compatibility and performance with the full Fuse (Core) before claiming runtime compatibility or RAISE.");
    row.nextSteps = steps;
    row.evidenceLimitations = row.limitations.slice();
  }
  return {
    schema_version: "1.0",
    policy_source: VERSION_POLICY.source,
    policy_fetched_at: VERSION_POLICY.fetched_at,
    target: VERSION_POLICY.target,
    stable_matrix: VERSION_POLICY.stable_matrix,
    rows,
    declared,
    coverageComplete,
    analyzedFiles: files.length,
  };
}
