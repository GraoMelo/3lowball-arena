// Browser static pre-screen: string/comment-aware lexical detection (NOT the Core
// Drill Bit AST engine). Mirrors a small subset of Core catalog patterns; candidate
// transforms are textual suggestions that REQUIRE dynamic validation in the Core.
export function maskStringsAndComments(text) {
  const out = text.split("");
  const mask = (i) => { if (out[i] !== "\n") out[i] = " "; };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "#") { while (i < text.length && text[i] !== "\n") { mask(i); i++; } continue; }
    if (ch === '"' || ch === "'") {
      // Keep delimiters visible (needed for syntax regexes like raise x, 'y'), mask content only.
      const triple = text.slice(i, i + 3) === ch.repeat(3);
      const raw = i > 0 && /[rR]/.test(text[i - 1]);
      const qlen = triple ? 3 : 1;
      i += qlen; // delimiters stay visible
      while (i < text.length) {
        if (!raw && text[i] === "\\") { i += 2; continue; } // escaped char: both stay visible
        if (text.startsWith(ch.repeat(qlen), i)) { i += qlen; break; }
        if (!triple && text[i] === "\n") break;
        mask(i); i++;
      }
      continue;
    }
    i++;
  }
  return out.join("");
}

const RENAMES = [
  { from: /\bxrange(?=\s*\()/, to: "range", rule: "BROWSER-COMPAT-XRANGE", risk: "LOW", note: "xrange is lazy range in Py3; range() is lazy too — verify any len()/index assumptions." },
  { from: /\bunicode(?=\s*\()/, to: "str", rule: "BROWSER-COMPAT-UNICODE", risk: "MEDIUM", note: "unicode()→str() changes decoding behavior; validate encoding semantics." },
  { from: /\bbasestring\b/, to: "str", rule: "BROWSER-COMPAT-BASESTRING", risk: "MEDIUM", note: "isinstance(x, basestring) → str narrows accepted types (bytes excluded); review logic." },
  { from: /\blong(?=\s*\()/, to: "int", rule: "BROWSER-COMPAT-LONG", risk: "MEDIUM", note: "long()→int(): Py3 int is arbitrary precision; check overflow-sensitive code paths." },
  { from: /\.iteritems(?=\s*\(\))/, to: ".items", rule: "BROWSER-COMPAT-ITERITEMS", risk: "LOW", note: "iteritems()→items(): views vs iterators — mutation during iteration differs." },
  { from: /\.iterkeys(?=\s*\(\))/, to: ".keys", rule: "BROWSER-COMPAT-ITERKEYS", risk: "LOW", note: "iterkeys()→keys() view semantics; review mutation during iteration." },
  { from: /\.itervalues(?=\s*\(\))/, to: ".values", rule: "BROWSER-COMPAT-ITERVALUES", risk: "LOW", note: "itervalues()→values() view semantics; review mutation during iteration." },
];

const DETECTIONS = [
  { re: /^\s*print\s+(?!\()(?!\s*$)\S/, rule: "BROWSER-PY2-PRINT", title: "Python 2 print statement (syntax error in Py3)", risk: "HIGH" },
  { re: /^\s*print\s*>>\s*\S/, rule: "BROWSER-PY2-PRINT-REDIRECT", title: "print >> redirection syntax (removed in Py3)", risk: "HIGH" },
  { re: /\bexcept\s+[\w.]+\s*,\s*\w+\s*:/, rule: "BROWSER-PY2-EXCEPT", title: "except X, name: syntax (use 'except X as name:')", risk: "HIGH" },
  { re: /\braise\s+[\w.]+\s*,\s*\S/, rule: "BROWSER-PY2-RAISE", title: "raise X, msg syntax (removed in Py3)", risk: "HIGH" },
  { re: /<>/, rule: "BROWSER-PY2-NE", title: "'<>' operator (use '!=')", risk: "HIGH" },
  { re: /`[^`\n]+`/, rule: "BROWSER-PY2-BACKTICK", title: "backtick repr syntax (removed in Py3)", risk: "HIGH" },
  { re: /\.has_key\s*\(/, rule: "BROWSER-PY2-HASKEY", title: "dict.has_key() (use 'key in dict')", risk: "MEDIUM" },
  { re: /^\s*from\s+[\w.]+\s+import\s+\*/, rule: "BROWSER-STAR-IMPORT", title: "Wildcard import (explicit names preferred)", risk: "LOW" },
  { re: /^\s*def\s+\w+\s*\([^)]*=\s*(\[\s*\]|\{\s*\}|set\s*\(|list\s*\(|dict\s*\()/, rule: "BROWSER-MUTABLE-DEFAULT", title: "Mutable default argument (shared across calls)", risk: "MEDIUM" },
];

export function extractImports(masked) {
  const imports = [];
  masked.split("\n").forEach((line, idx) => {
    let m = line.match(/^\s*import\s+(.+)$/);
    if (m) {
      for (const part of m[1].split(",")) {
        const mod = part.trim().split(/\s+as\s+/)[0].trim().split(/\s+/)[0];
        if (mod) imports.push({ module: mod, level: 0, line: idx + 1 });
      }
      return;
    }
    m = line.match(/^(\s*)from\s+(\.+)([\w.]*)\s+import\s+/);
    if (m) imports.push({ module: (m[3] || "").split(".")[0], level: m[2].length, line: idx + 1 });
  });
  return imports;
}

export function analyzeSource(text) {
  if (typeof text !== "string") throw new Error("Expected text");
  const masked = maskStringsAndComments(text);
  const originalLines = text.split("\n");
  const maskedLines = masked.split("\n");
  const findings = [];
  const editsByLine = new Map(); // lineIdx -> [{col, len, to, rule}]
  const push = (f) => { if (findings.length < 200) findings.push(f); };

  // Syntax-style detections run on MASKED lines (strings/comments hidden). RAISE is the
  // exception: it needs quote delimiters visible, so it also runs on ORIGINAL lines.
  const raiseRe = DETECTIONS.find((d) => d.rule === "BROWSER-PY2-RAISE").re;
  maskedLines.forEach((line, idx) => {
    for (const d of DETECTIONS) {
      if (d.rule === "BROWSER-PY2-RAISE") continue;
      const m = line.match(d.re);
      if (m) push({ rule: d.rule, title: d.title, kind: "detection", risk: d.risk, line: idx + 1, column: (m.index ?? 0) + 1, excerpt: (originalLines[idx] || "").trim().slice(0, 120) });
    }
    const m = line.match(raiseRe);
    if (m) {
      const orig = originalLines[idx] || "";
      const origM = orig.match(raiseRe);
      if (origM) push({ rule: "BROWSER-PY2-RAISE", title: DETECTIONS.find((d) => d.rule === "BROWSER-PY2-RAISE").title, kind: "detection", risk: "HIGH", line: idx + 1, column: (origM.index ?? 0) + 1, excerpt: orig.trim().slice(0, 120) });
    }
  });

  // Name-level candidates and open() checks run on masked lines (strings/comments hidden).
  maskedLines.forEach((line, idx) => {
    let om;
    const openRe = /\bopen\s*\(/g;
    while ((om = openRe.exec(line)) !== null) {
      const rest = line.slice(om.index);
      const closeIdx = rest.indexOf(")");
      const segment = closeIdx >= 0 ? rest.slice(0, closeIdx + 1) : rest;
      if (!/\bencoding\s*=/.test(segment) && !/['"]\s*(rb|wb|ab|x)/.test(segment)) {
        push({ rule: "UTF001", title: "open() without encoding (locale-dependent default; Core Drill Bit candidate)", kind: "candidate", risk: "LOW", line: idx + 1, column: om.index + 1, excerpt: (originalLines[idx] || "").trim().slice(0, 120), suggestion: "add encoding='utf-8' for text mode" });
      }
    }
    for (const r of RENAMES) {
      let m;
      const re = new RegExp(r.from.source, "g");
      while ((m = re.exec(line)) !== null) {
        push({ rule: r.rule, title: `Legacy name '${m[0]}' (browser candidate → '${r.to}')`, kind: "candidate", risk: r.risk, line: idx + 1, column: m.index + 1, excerpt: (originalLines[idx] || "").trim().slice(0, 120), suggestion: r.note });
        if (!editsByLine.has(idx)) editsByLine.set(idx, []);
        editsByLine.get(idx).push({ col: m.index, len: m[0].length, to: r.to });
      }
    }
  });

  let candidateText = null;
  const candidateEdits = [];
  if (editsByLine.size) {
    const outLines = [...originalLines];
    for (const [idx, edits] of [...editsByLine.entries()].sort((a, b) => a[0] - b[0])) {
      let after = outLines[idx];
      for (const e of [...edits].sort((a, b) => b.col - a.col)) after = after.slice(0, e.col) + e.to + after.slice(e.col + e.len);
      candidateEdits.push({ line: idx + 1, before: originalLines[idx], after });
      outLines[idx] = after;
    }
    candidateText = outLines.join("\n");
  }
  return { findings, imports: extractImports(masked), candidateText, candidateEdits };
}
