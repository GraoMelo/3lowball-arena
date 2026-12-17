// Lowball Score Engine (SPEC-004 formula v1.0) — JavaScript port.
// MUST stay equivalent to src/lowball/scoring/engine.py; shared vectors in
// assets/data/score-vectors.json are verified by tests/viewer.test.mjs.

export const FORMULA_VERSION = "1.0";
export const DEFAULT_PROFILE = {
  profile_id: "default-v1",
  formula_version: "1.0",
  required_interpreters: ["3.12", "3.13", "3.14", "3.15"],
  reference_attempts: 20,
  reference_patch_lines: 200,
  full_improvement_percent: 50.0,
  noise_threshold_percent: 3.0,
  min_samples: 3,
};

function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clip(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function computeScore(packet, profile = DEFAULT_PROFILE) {
  const prof = profile;
  const functional = (packet && packet.functional_validation) || {};
  const funcStatus = typeof functional.status === "string" ? functional.status : "untested";

  if (funcStatus === "failed") {
    return {
      status: "OUT",
      score: null,
      components: { functional_validation: { status: "failed", points: 0 } },
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: ["functional validation failed"],
    };
  }

  const metrics = (packet && packet.metrics) || {};
  const uncertainty = (packet && packet.uncertainty) || {};
  const baseline = num(metrics.baseline_median_ms);
  const candidate = num(metrics.candidate_median_ms);
  let improvement = num(metrics.improvement_percent);
  if (improvement === null && baseline !== null && candidate !== null && baseline > 0) {
    improvement = ((baseline - candidate) / baseline) * 100;
  }
  const noise = num(uncertainty.relative_noise_percent);
  const samples = metrics.samples;
  const ruleCategory = (packet && packet.rule_category) || "none";

  if (baseline === null || candidate === null) {
    if (["op", "mixed", "compatibility"].includes(ruleCategory)) {
      return {
        status: "CANDIDATE",
        score: null,
        components: { note: "static optimization candidate; dynamic validation required for a competitive score" },
        formula_version: prof.formula_version,
        profile_id: prof.profile_id,
        reasons: ["no measured baseline/candidate (static candidate only)"],
      };
    }
    return {
      status: "UNSCORED",
      score: null,
      components: {},
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: ["required metrics missing: baseline/candidate medians"],
    };
  }

  if (!Number.isInteger(samples) || samples < prof.min_samples) {
    return {
      status: "INCONCLUSIVE",
      score: null,
      components: {},
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: [`insufficient samples (${samples} < ${prof.min_samples})`],
    };
  }
  if (noise === null) {
    return {
      status: "UNSCORED",
      score: null,
      components: {},
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: ["required metric missing: relative_noise_percent"],
    };
  }
  if (noise > prof.noise_threshold_percent) {
    return {
      status: "INCONCLUSIVE",
      score: null,
      components: {},
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: [`relative noise ${noise.toFixed(2)}% exceeds threshold ${prof.noise_threshold_percent}%`],
    };
  }
  if (improvement === null) {
    return {
      status: "UNSCORED",
      score: null,
      components: {},
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: ["required metric missing: improvement_percent"],
    };
  }
  if (funcStatus !== "passed") {
    return {
      status: "UNSCORED",
      score: null,
      components: {},
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: [`required metric missing: functional validation passed (status=${funcStatus})`],
    };
  }

  const memBase = num(metrics.memory_baseline_bytes);
  const memCand = num(metrics.memory_candidate_bytes);
  const compat = packet.compatibility || {};
  const validatedRequired = compat.validated_interpreters;
  const budget = packet.budget || {};
  const attempts = budget.attempts;
  const patch = packet.patch_reduction || {};
  const reducedLines = patch.reduced_changed_lines;
  const originalLines = patch.original_changed_lines;

  const missing = [];
  if (memBase === null || memCand === null) missing.push("memory_baseline_bytes/memory_candidate_bytes");
  if (!Array.isArray(validatedRequired)) missing.push("compatibility.validated_interpreters");
  if (!Number.isInteger(attempts) || attempts <= 0) missing.push("budget.attempts");
  if (!Number.isInteger(reducedLines)) missing.push("patch_reduction.reduced_changed_lines");
  if (missing.length > 0) {
    return {
      status: "UNSCORED",
      score: null,
      components: { missing_required_metrics: missing },
      formula_version: prof.formula_version,
      profile_id: prof.profile_id,
      reasons: missing.map((m) => `required metric missing: ${m}`),
    };
  }

  const conservativePerf = Math.max(0, improvement - noise);
  const perfPoints = 40 * clip(conservativePerf / prof.full_improvement_percent, 0, 1);
  const memImprovement = memBase > 0 ? ((memBase - memCand) / memBase) * 100 : 0;
  const conservativeMem = Math.max(0, memImprovement - noise);
  const memPoints = 20 * clip(conservativeMem / prof.full_improvement_percent, 0, 1);

  const required = prof.required_interpreters;
  const validated = [...new Set(validatedRequired.filter((v) => required.includes(v)))];
  const compatPoints = required.length > 0 ? 15 * (validated.length / required.length) : 0;

  const efficiencyRatio = clip(prof.reference_attempts / Math.max(1, attempts), 0, 1);
  const efficiencyPoints = 15 * efficiencyRatio;

  let patchRatio;
  if (Number.isInteger(originalLines) && reducedLines > originalLines) {
    patchRatio = 0;
  } else {
    patchRatio = clip(1 - reducedLines / prof.reference_patch_lines, 0, 1);
  }
  const patchPoints = 10 * patchRatio;

  const round3 = (x) => Math.round(x * 1000) / 1000;
  const components = {
    performance: {
      points: round3(perfPoints), max: 40,
      improvement_percent: round3(improvement),
      conservative_percent: round3(conservativePerf),
    },
    memory: {
      points: round3(memPoints), max: 20,
      improvement_percent: round3(memImprovement),
      conservative_percent: round3(conservativeMem),
    },
    compatibility: {
      points: round3(compatPoints), max: 15,
      validated: [...validated].sort(),
      required: [...required],
    },
    experimental_efficiency: {
      points: round3(efficiencyPoints), max: 15,
      attempts, reference_attempts: prof.reference_attempts,
    },
    minimal_patch: {
      points: round3(patchPoints), max: 10,
      reduced_changed_lines: reducedLines,
      reference_patch_lines: prof.reference_patch_lines,
    },
  };
  const total = round3(clip(perfPoints + memPoints + compatPoints + efficiencyPoints + patchPoints, 0, 100));
  return {
    status: "COMPLETE",
    score: total,
    components,
    formula_version: prof.formula_version,
    profile_id: prof.profile_id,
    reasons: ["score recomputed from validated evidence"],
  };
}
