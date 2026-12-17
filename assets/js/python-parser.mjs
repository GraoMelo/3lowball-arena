// H69 — Python parser wrapper around the locally vendored @lezer/python 1.1.22 bundle.
// Provides: same-length, span-preserving preprocessors (validated against CPython 3.15.0 locally):
//   • PEP 810 lazy imports (`lazy import` / `lazy from`)
//   • PEP 750 t-strings (t/T prefix -> f/f unchanged length; scan uses strict code-only mask)
//   • parser-recovery shims for Lezer 1.1.22 grammar gaps: bare `yield` (no value) -> `...  `,
//     `with ... as (a, b):` target tuple -> single identifier, and (only when an initial parse fails)
//     match-case pattern lines -> wildcard `_` placeholder of identical length.
// All shims preserve line/column offsets so finding locations stay exact. No network, no eval.
import { parser } from "../vendor/lezer/python-parser.mjs";
import { PARSER_INFO } from "./rule-registry.mjs";

export { PARSER_INFO };

/** Strict code-only mask: masks comments and ALL string content (including escape sequences),
 * keeping only quote delimiters visible. Used by preprocessors so string literals can never be
 * mistaken for syntax (e.g. '\t' must not look like a t-string prefix). */
function maskForPreprocess(text) {
  const out = text.split("");
  const mask = (i) => { if (out[i] !== "\n") out[i] = " "; };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "#") { while (i < text.length && text[i] !== "\n") { mask(i); i++; } continue; }
    if (ch === '"' || ch === "'") {
      const triple = text.slice(i, i + 3) === ch.repeat(3);
      const qlen = triple ? 3 : 1;
      i += qlen; // opening delimiter stays visible
      while (i < text.length) {
        if (text[i] === "\\") {
          mask(i); i++;
          if (i < text.length) { if (text[i] === "\n") i++; else { mask(i); i++; } }
          continue;
        }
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

/** Same-length preprocessing so all offsets/columns stay identical to the original source. */
export function preprocessPython(source) {
  const masked = maskForPreprocess(source);
  const srcLines = source.split("\n");
  const maskLines = masked.split("\n");
  const lazyImports = [];
  const tstrings = [];
  const outLines = srcLines.map((line, idx) => {
    const mline = maskLines[idx] ?? "";
    const reps = [];
    // PEP 810: lazy import <mods> | lazy from <mod> import <names>
    // "lazy import" (11) -> "import" + 5 spaces ; "lazy from" (9) -> "from" + 5 spaces
    const lazyRe = /(^|;[ \t]*)([ \t]*)lazy[ \t]+(import|from)(?=[ \t])/g;
    let m;
    while ((m = lazyRe.exec(mline))) {
      const segStart = m.index + m[1].length + m[2].length;
      const segEnd = m.index + m[0].length;
      const kw = m[3];
      const segLen = segEnd - segStart;
      reps.push({ start: segStart, end: segEnd, rep: kw + " ".repeat(segLen - kw.length), lazy: { line: idx + 1, column: segStart + 1, keyword: kw } });
    }
    // PEP 750: t-strings t"..." / tr"..." / rt"..." -> f-string prefix (same length)
    const tRe = /(^|[^A-Za-z0-9_])((?:[rRbBuUfF]*))[tT](?=["'])/g;
    let tm;
    while ((tm = tRe.exec(mline))) {
      const tpos = tm.index + tm[1].length + tm[2].length;
      reps.push({ start: tpos, end: tpos + 1, rep: "f", tstring: { line: idx + 1, column: tpos + 1 } });
    }
    // Lezer 1.1.22 gap: bare `yield` (no value) is rejected. Replace the keyword with `...` + 2 spaces
    // (valid expression statement, identical length). `yield from`/`yield value` are untouched.
    const yieldRe = /\byield(?=[ \t]*(?:;|$))/g;
    let ym;
    while ((ym = yieldRe.exec(mline))) {
      reps.push({ start: ym.index, end: ym.index + 5, rep: "...  " });
    }
    // Lezer 1.1.22 gap: `with ... as (a, b):` tuple target rejected. Replace `as (a, b)` with `as ` + identifier padding.
    const withRe = /\bas([ \t]+)\(([^()\n]*)\)(?=[ \t]*:)/g;
    let wm;
    while ((wm = withRe.exec(mline))) {
      reps.push({ start: wm.index, end: wm.index + wm[0].length, rep: "as " + "_".repeat(Math.max(1, wm[0].length - 3)) });
    }
    if (!reps.length) return line;
    reps.sort((a, b) => b.start - a.start);
    let out = line;
    for (const r of reps) {
      out = out.slice(0, r.start) + r.rep + out.slice(r.end);
      if (r.lazy) lazyImports.push(r.lazy);
      if (r.tstring) tstrings.push(r.tstring);
    }
    return out;
  });
  lazyImports.sort((a, b) => a.line - b.line || a.column - b.column);
  tstrings.sort((a, b) => a.line - b.line || a.column - b.column);
  return { code: outLines.join("\n"), lazyImports, tstrings };
}

export function makeLocator(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") starts.push(i + 1);
  return (offset) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return { line: lo + 1, column: offset - starts[lo] + 1 };
  };
}

function convert(node, errors) {
  const out = { name: node.type.name, from: node.from, to: node.to, isError: !!node.type.isError || node.type.name === "⚠", children: [] };
  if (out.isError) errors.push({ from: node.from, to: node.to });
  for (let c = node.firstChild; c; c = c.nextSibling) out.children.push(convert(c, errors));
  return out;
}

/** Depth-first traversal. Returning false from fn skips children. Ancestors is an array (root→parent). */
export function walk(node, fn, ancestors = []) {
  if (fn(node, ancestors) === false) return;
  for (const c of node.children) walk(c, fn, ancestors.concat(node));
}

export function findAll(ast, name) {
  const out = [];
  walk(ast, (n, anc) => { if (n.name === name) out.push({ node: n, ancestors: anc }); });
  return out;
}

function detectFormatStringPep701(text) {
  const m = text.match(/^[rRbBuUfF]*("""|'''|"|')/);
  if (!m) return false;
  const q = m[1];
  const body = text.slice(m[0].length, text.length - q.length);
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    // Escaped {{ / }} only apply in literal text (outside replacement fields). Inside a replacement
    // field, consecutive `}}` may close a nested format-spec brace plus the replacement field itself.
    if (depth === 0 && ch === "{" && body[i + 1] === "{") { i++; continue; }
    if (depth === 0 && ch === "}" && body[i + 1] === "}") { i++; continue; }
    if (ch === "{") { depth++; continue; }
    if (ch === "}") { if (depth > 0) depth--; continue; }
    if (depth > 0 && (ch === q[0] || ch === "\\")) return true; // same quote or backslash inside replacement field
  }
  return false;
}

export function detectFeatures(ast, source, pre, locate) {
  const features = [];
  const push = (id, label, minVersion, from, to, detail = "") => features.push({ id, label, minVersion, from, to, ...locate(from), detail });
  walk(ast, (n) => {
    if (n.name === "MatchStatement") push("match", "match statement (structural pattern matching)", "3.10", n.from, n.to);
    if (n.name === "TypeDefinition") push("pep695-type-alias", "PEP 695 type alias / type parameters", "3.12", n.from, n.to);
    else if (n.name === "TypeParamList") push("pep695-type-params", "PEP 695 generic type parameters", "3.12", n.from, n.to);
    if (n.name === "FormatString" && detectFormatStringPep701(source.slice(n.from, n.to))) {
      push("pep701-fstring", "PEP 701 f-string syntax (nested same quotes / backslash in expression)", "3.12", n.from, n.to);
    }
  });
  const masked = maskForPreprocess(source);
  const starRe = /except[ \t]*\*/g; let m;
  while ((m = starRe.exec(masked))) push("pep654-except-star", "except* exception groups (PEP 654)", "3.11", m.index, m.index + m[0].length);
  const lineStart = (line, column) => {
    const parts = source.split("\n");
    let off = 0; for (let i = 0; i < line - 1; i++) off += parts[i].length + 1;
    return off + (column - 1);
  };
  for (const t of pre.tstrings) {
    const off = lineStart(t.line, t.column);
    push("pep750-tstring", "PEP 750 template string (t-string)", "3.14", off, off + 1, "detected by prefix preprocessor (Lezer grammar has no native t-string rule)");
  }
  for (const l of pre.lazyImports) {
    const off = lineStart(l.line, l.column);
    push("pep810-lazy-import", "PEP 810 explicit lazy import (`lazy import`/`lazy from`)", "3.15", off, off + 4, "detected by prefix preprocessor and validated against CPython 3.15.0");
  }
  const seen = new Set();
  return features.filter((f) => { const k = f.id + "@" + f.from; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.from - b.from);
}

/** Fallback recovery for Lezer 1.1.22: replace match-case pattern lines with wildcard `_` of identical length. */
function recoverCasePatterns(code) {
  const masked = maskForPreprocess(code);
  const srcLines = code.split("\n");
  const maskLines = masked.split("\n");
  let changed = false;
  const out = srcLines.map((line, idx) => {
    const mline = maskLines[idx] ?? "";
    const m = mline.match(/^([ \t]*)case([ \t]+)(\S.*?)([ \t]*:)[ \t]*$/);
    if (!m) return line;
    const patStart = m[1].length + 4 + m[2].length;
    const colonIdx = mline.length - m[0].length + m[0].lastIndexOf(":");
    const patLen = colonIdx - patStart;
    if (patLen <= 0) return line;
    changed = true;
    return line.slice(0, patStart) + "_" + " ".repeat(patLen - 1) + line.slice(colonIdx);
  });
  return { changed, code: out.join("\n") };
}

/** Parse Python source: returns AST, errors, version-specific syntax features and preprocessing info. */
export function parsePython(source) {
  const pre = preprocessPython(source);
  let usedCode = pre.code;
  let tree = parser.parse(usedCode);
  let errors = [];
  let ast = convert(tree.topNode, errors);
  const recovery = [];
  if (errors.length > 0) {
    const rec = recoverCasePatterns(usedCode);
    if (rec.changed) {
      const t2 = parser.parse(rec.code);
      const e2 = [];
      const a2 = convert(t2.topNode, e2);
      if (e2.length < errors.length) {
        usedCode = rec.code; tree = t2; errors = e2; ast = a2;
        recovery.push("match-case-pattern-recovery");
      }
    }
  }
  const locate = makeLocator(source);
  // Feature detection uses the original source for FormatString slices; AST spans are offset-preserving.
  const features = detectFeatures(ast, source, pre, locate);
  return { ast, errors, features, pre, usedCode, recovery, locate, info: PARSER_INFO };
}
