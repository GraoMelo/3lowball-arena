// H89 — Optional Dependency Security Intelligence (defensive, read-only, consent-gated).
// Uses the official OSV public API (batched queries). Only dependency names and resolved versions
// parsed from manifests are sent — never source code, local paths, credentials or unrelated data.
// States: KNOWN AFFECTED DEPENDENCY | POTENTIALLY AFFECTED | VERSION UNRESOLVED |
//         NO KNOWN MATCH FOUND | NOT CHECKED.
// Absence of known matches is NOT proof of security. Unresolved ranges are never confirmed
// vulnerabilities. No exploitability/reachability is inferred and no offensive testing is performed.
export const OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch";
export const ADVISORY_DISCLAIMER = "Defensive lookup of established public vulnerability records (OSV). Absence of known matches is not proof of security; unresolved version ranges are not confirmed vulnerabilities; no exploitability or application-level reachability is inferred.";

const PYPI_SOURCES = /(pyproject\.toml|requirements|setup\.cfg|setup\.py|pipfile|poetry\.lock|uv\.lock)/i;
export function isPypiSource(source, spec) {
  if (source && /package\.json/i.test(source)) return false;
  if (source) return PYPI_SOURCES.test(String(source));
  return !/@/.test(String(spec || ""));
}

/** Normalize manifest dependency declarations into query items + local declared range. */
export function normalizeDependencies(deps, max = 60) {
  const seen = new Map();
  for (const d of (deps || [])) {
    const name = String(d.name || "").trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(name)) continue;
    if (!isPypiSource(d.source, d.spec)) continue;
    const spec = String(d.spec || name).trim();
    const rest = spec.startsWith(name) ? spec.slice(name.length).trim() : spec.replace(/^[A-Za-z0-9_.-]+/, "").trim();
    let version = d.version && /^[0-9][\w.\-+]*$/.test(String(d.version)) ? String(d.version) : null;
    if (!version) { const exact = rest.match(/^===?\s*([0-9][\w.\-+]*)$/); if (exact) version = exact[1]; }
    const hasConstraint = /^(===|==|~=|>=|<=|>|<|!=)\s*[0-9]/.test(rest);
    const key = name.toLowerCase() + "@" + (version || "?");
    if (seen.has(key)) continue;
    seen.set(key, { name, version, declared_range: version ? null : (rest || null), hasConstraint, source: d.source || null });
  }
  return [...seen.values()].slice(0, max);
}

export function chunk(list, size) { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }

/** Exact batched payload that is sent to OSV (only PyPI name + optional resolved version). */
export function buildBatchPayload(items) {
  return { queries: items.map((it) => { const q = { package: { ecosystem: "PyPI", name: it.name } }; if (it.version) q.version = it.version; return q; }) };
}

export function normalizeAdvisory(v) {
  const ids = [...new Set([v.id, ...(v.aliases || [])].filter(Boolean))];
  const fixed = [...new Set((v.affected || []).flatMap((a) => (a.ranges || []).flatMap((r) => (r.events || []).map((e) => e.fixed).filter(Boolean))))];
  const affectedPackages = [...new Set((v.affected || []).map((a) => a.package && a.package.name).filter(Boolean))];
  let severity = v.database_specific && v.database_specific.severity ? String(v.database_specific.severity) : null;
  if (!severity && Array.isArray(v.severity) && v.severity[0] && v.severity[0].score) severity = String(v.severity[0].score);
  return {
    id: v.id || ids[0] || "OSV-UNKNOWN",
    ids,
    cve: ids.find((x) => /^CVE-/i.test(x)) || null,
    ghsa: ids.find((x) => /^GHSA-/i.test(x)) || null,
    summary: v.summary || (v.details ? String(v.details).slice(0, 180) : "Advisory"),
    severity,
    fixed,
    affectedPackages,
    link: `https://osv.dev/vulnerability/${encodeURIComponent(v.id || ids[0] || "")}`,
    published: v.published || null,
  };
}

/** Merge advisories sharing any identifier/alias (CVE/GHSA/OSV duplicates). */
export function dedupeAdvisories(list) {
  const merged = [];
  for (const adv of list) {
    const match = merged.find((m) => m.ids.some((id) => adv.ids.includes(id)));
    if (!match) { merged.push({ ...adv, ids: [...adv.ids] }); continue; }
    match.ids = [...new Set([...match.ids, ...adv.ids])];
    match.cve = match.ids.find((x) => /^CVE-/i.test(x)) || match.cve;
    match.ghsa = match.ids.find((x) => /^GHSA-/i.test(x)) || match.ghsa;
    match.fixed = [...new Set([...match.fixed, ...adv.fixed])];
    match.affectedPackages = [...new Set([...match.affectedPackages, ...adv.affectedPackages])];
    if (!match.severity && adv.severity) match.severity = adv.severity;
  }
  return merged;
}

export const ADVISORY_STATUS = Object.freeze({
  KNOWN: "KNOWN AFFECTED DEPENDENCY",
  POTENTIAL: "POTENTIALLY AFFECTED",
  UNRESOLVED: "VERSION UNRESOLVED",
  NO_MATCH: "NO KNOWN MATCH FOUND",
  NOT_CHECKED: "NOT CHECKED",
});

/**
 * Batched OSV lookup. Returns { lookedUpAt, results, summary, queryCount, unavailable, note }.
 * fetchImpl is injectable for deterministic tests. Network failure marks affected items NOT CHECKED
 * (never inferred as safe or affected).
 */
export async function lookupAdvisories({ deps, fetchImpl = fetch, max = 60, now = () => new Date().toISOString(), batchSize = 40 }) {
  const items = normalizeDependencies(deps, max);
  const lookedUpAt = now();
  if (!items.length) {
    return { lookedUpAt, results: [], queryCount: 0, unavailable: false, note: "No eligible public PyPI dependency declarations found — nothing queried.", summary: summarize([]) };
  }
  const results = [];
  let queryCount = 0, failedBatches = 0;
  for (const batch of chunk(items, batchSize)) {
    const payload = buildBatchPayload(batch);
    let data = null; let error = null;
    try {
      queryCount++;
      const res = await fetchImpl(OSV_BATCH_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), credentials: "omit", redirect: "error" });
      if (!res || !res.ok) throw new Error("OSV request failed (HTTP " + (res ? res.status : "?") + ")");
      data = await res.json();
    } catch (e) { error = e && e.message ? e.message : String(e); failedBatches++; }
    batch.forEach((item, idx) => {
      if (error || !data || !Array.isArray(data.results)) {
        results.push({ ...item, status: ADVISORY_STATUS.NOT_CHECKED, advisories: [], note: `Lookup unavailable: ${error || "unexpected response"}. Not checked — no conclusion drawn.` });
        return;
      }
      const raw = (data.results[idx] && data.results[idx].vulns) || [];
      const advisories = dedupeAdvisories(raw.map(normalizeAdvisory));
      let status, note;
      if (item.version) {
        status = advisories.length ? ADVISORY_STATUS.KNOWN : ADVISORY_STATUS.NO_MATCH;
        note = advisories.length ? `Resolved version ${item.version} appears in affected ranges.` : `No advisory returned for resolved version ${item.version}; absence of matches is not proof of security.`;
      } else if (advisories.length) {
        if (item.hasConstraint) { status = ADVISORY_STATUS.POTENTIAL; note = `Declared range '${item.declared_range}' is not resolved to a single version; advisory range(s) may overlap — verify the resolved lockfile version.`; }
        else { status = ADVISORY_STATUS.UNRESOLVED; note = `Declared version could not be resolved (${item.declared_range || "no version constraint"}); package-level advisories exist — verify the resolved version.`; }
      } else {
        status = ADVISORY_STATUS.NO_MATCH;
        note = item.declared_range ? `Package-level query returned no advisories (declared range '${item.declared_range}' unresolved). Absence of matches is not proof of security.` : "No advisory returned; absence of matches is not proof of security.";
      }
      results.push({ ...item, status, advisories, note });
    });
  }
  return {
    lookedUpAt, results, queryCount,
    unavailable: failedBatches > 0 && failedBatches === Math.ceil(items.length / batchSize),
    partialFailure: failedBatches > 0 && failedBatches < Math.ceil(items.length / batchSize),
    note: failedBatches ? `${failedBatches} batch(es) could not be queried — those dependencies are NOT CHECKED.` : null,
    summary: summarize(results),
  };
}

export function summarize(results) {
  const count = (s) => results.filter((r) => r.status === s).length;
  const advisories = results.reduce((n, r) => n + (r.advisories ? r.advisories.length : 0), 0);
  return {
    depsChecked: results.length,
    knownAffected: count(ADVISORY_STATUS.KNOWN),
    potentiallyAffected: count(ADVISORY_STATUS.POTENTIAL),
    unresolved: count(ADVISORY_STATUS.UNRESOLVED),
    noKnownMatch: count(ADVISORY_STATUS.NO_MATCH),
    notChecked: count(ADVISORY_STATUS.NOT_CHECKED),
    advisories,
  };
}

/** Sanitized storage form (metadata only: names, versions, statuses, advisory ids/fixed links). */
export function sanitizeAdvisoryData(data) {
  if (!data) return null;
  return {
    lookedUpAt: data.lookedUpAt || null,
    summary: data.summary || summarize(data.results || []),
    results: (data.results || []).map((r) => ({
      name: r.name, version: r.version || null, declared_range: r.declared_range || null, status: r.status, note: r.note || "",
      advisories: (r.advisories || []).map((a) => ({ id: a.id, ids: a.ids, cve: a.cve, ghsa: a.ghsa, summary: a.summary, severity: a.severity, fixed: a.fixed, link: a.link })),
    })),
  };
}
