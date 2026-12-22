// Presentation policy only. Never reads scans, evidence, repository data or credentials.
export const LIQUI_VERSION = "0.8.0";
export const MAX_VISIBLE_SURFACES = 32;
export const MAX_REFRACTING_SURFACES = 4;
export const MODES = Object.freeze(["auto", "frost", "solid"]);
export const SURFACES = [
  "header.site-header", ".module-switch", ".submit-card", ".panel", ".card",
  ".stat-card", ".forge-stage", ".forge-findings", ".poker-table", ".seat",
  ".verdict-panel", ".result-card", ".isum-card", ".history-card", ".note-box",
  "details.faq", "details.tech-details", ".demo-panel", ".roadmap .q",
  ".topic-card", ".issue-step", ".cov-card", ".publish-panel", ".precision-card",
].join(",");

export function normalizedMode(value) { return MODES.includes(value) ? value : "auto"; }
export function effectiveMode(mode, { transparency = false, contrast = false, motion = false } = {}) {
  if (transparency || contrast) return "solid";
  if (motion && normalizedMode(mode) === "auto") return "frost";
  return normalizedMode(mode);
}
export function materialFor({ mode, nested, area, refracting = 0 }) {
  if (mode === "solid") return "clear";
  if (mode === "frost" || nested || area > 750_000 || refracting >= MAX_REFRACTING_SURFACES) return "frost";
  return "auto";
}
