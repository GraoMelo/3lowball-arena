// Issue Exporter — static SVG graphics (task 02).
// Generated from validated counts only. No scripts, external resources or tracking.

const ESC = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SUIT_COLORS = {
  clubs: "#269E65",
  diamonds: "#347FE0",
  hearts: "#E34F59",
  spades: "#D1D5DB",
};

export function topicBadgeColor(ruleId) {
  switch (ruleId) {
    case "DB315-001": return SUIT_COLORS.clubs;
    case "DB315-002": return SUIT_COLORS.diamonds;
    case "DB315-003": return SUIT_COLORS.hearts;
    default: return SUIT_COLORS.spades;
  }
}

// Compact horizontal bar chart as self-contained SVG. Returns SVG string.
export function coverageChartSVG(coverage, topics, dark = false) {
  const bg = dark ? "#10151E" : "#ffffff";
  const fg = dark ? "#f3f6fc" : "#10151e";
  const muted = dark ? "#a5b2c5" : "#6b7788";
  const border = dark ? "#374151" : "#c7d2de";

  const width = 760;
  const height = 140 + topics.filter((t) => t.occurrences > 0).length * 64;
  const pad = 40;
  const maxOcc = Math.max(1, ...topics.map((t) => t.occurrences));
  const barHeight = 30;
  const gap = 18;

  let y = pad;
  const lines = [`3lowball Drill Bit — Python 3.15 static review coverage`];

  const bars = topics.filter((t) => t.occurrences > 0);
  for (const t of bars) {
    const pct = Math.round((t.occurrences / maxOcc) * 100);
    const color = topicBadgeColor(t.id);
    lines.push(`${ESC(t.id)} ${ESC(t.slug)}: ${t.occurrences} locations / ${t.files} files`);
  }
  if (bars.length === 0) lines.push("No review findings in this packet.");

  const svgLines = [];
  svgLines.push(`<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="chart-title chart-desc" viewBox="0 0 ${width} ${height}">`);
  svgLines.push(`<title id="chart-title">Python 3.15 static review coverage</title>`);
  svgLines.push(`<desc id="chart-desc">${ESC(lines.join(" | "))}</desc>`);
  svgLines.push(`<rect width="${width}" height="${height}" fill="${bg}"/>`);

  // Title text
  svgLines.push(`<text x="${pad}" y="${pad - 8}" fill="${fg}" font-size="16" font-family="system-ui, sans-serif" font-weight="700">3lowball Drill Bit — Python 3.15 static review</text>`);

  // Coverage summary
  const elig = coverage.eligible ?? 0;
  const anal = coverage.analyzed ?? 0;
  const skip = coverage.skipped ?? 0;
  svgLines.push(`<text x="${pad}" y="${pad + 16}" fill="${muted}" font-size="13" font-family="system-ui, sans-serif">Coverage: ${anal} / ${elig} analyzed${skip > 0 ? `, ${skip} skipped` : ""}. Counts are review locations, not measured gains.</text>`);

  let yy = pad + 44;
  for (const t of bars) {
    const pct = Math.round((t.occurrences / maxOcc) * 100);
    const barW = Math.max(40, (t.occurrences / maxOcc) * (width - pad * 2 - 130));
    const color = topicBadgeColor(t.id);
    svgLines.push(`<rect x="${pad}" y="${yy}" width="${barW}" height="${barHeight}" fill="${color}" rx="3"/>`);
    svgLines.push(`<text x="${pad}" y="${yy - 6}" fill="${fg}" font-size="12" font-family="system-ui, sans-serif">${ESC(t.id)}</text>`);
    svgLines.push(`<text x="${pad + 110}" y="${yy - 6}" fill="${muted}" font-size="12" font-family="system-ui, sans-serif">${ESC(t.slug)}</text>`);
    svgLines.push(`<text x="${pad + barW + 8}" y="${yy + barHeight / 2 + 4}" fill="${fg}" font-size="12" font-family="system-ui, sans-serif" font-weight="700">${t.occurrences}</text>`);
    svgLines.push(`<text x="${pad}" y="${yy + barHeight + 14}" fill="${muted}" font-size="11" font-family="system-ui, sans-serif">${t.files} files · ${t.occurrences} locations</text>`);
    yy += 64;
  }

  if (bars.length === 0) {
    svgLines.push(`<text x="${pad}" y="${yy}" fill="${muted}" font-size="13" font-family="system-ui, sans-serif">No review findings in this packet.</text>`);
  }

  svgLines.push(`<text x="${pad}" y="${height - 12}" fill="${muted}" font-size="11" font-family="system-ui, sans-serif">Text equivalent above. Static SVG — no scripts, external resources or tracking.</text>`);
  svgLines.push("</svg>");
  return svgLines.join("\n");
}

// Minimal accessible text signature for issues.
export function issueSignature(branded = true) {
  return branded ? "\nPEP 810 · Generated locally with 3lowball Drill Bit" : "\nPEP 810 · Generated locally";
}
