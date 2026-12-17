// H69–H72 — Drill Bit engine: AST rules (Lezer 1.1.22) + labelled lexical fallbacks,
// version-specific syntax features, Lazy Import Intelligence and Static Differential Analysis.
// Imported source is only parsed as text; nothing is executed and nothing is installed.
import { parsePython, walk, PARSER_INFO } from "./python-parser.mjs";
import { maskStringsAndComments } from "./static-rules.mjs";
import { RULES, REGISTRY_VERSION, REMOVED_MODULES, REMOVED_UNITTEST_ALIASES } from "./rule-registry.mjs";
import { VERSION_POLICY, compareVersions, versionAtLeast } from "./python-versions.mjs";

const PY2_LEXICAL = [
  { id: "BROWSER-PY2-PRINT-REDIRECT", re: /^\s*print\s*>>\s*\S/ },
  { id: "BROWSER-PY2-PRINT", re: /^\s*print\s+(?!\()(?!\s*$)\S/ },
  { id: "BROWSER-PY2-EXCEPT", re: /\bexcept\s+[\w.]+\s*,\s*\w+\s*:/ },
  { id: "BROWSER-PY2-RAISE", re: /\braise\s+[\w.]+\s*,\s*\S/ },
  { id: "BROWSER-PY2-NE", re: /<>/ },
  { id: "BROWSER-PY2-BACKTICK", re: /`[^`\n]+`/ },
];

export function metricsOf(text) {
  const bytes = new TextEncoder().encode(text).byteLength;
  const lines = text ? text.replace(/\r\n?/g, "\n").split("\n") : [];
  if (lines.at(-1) === "") lines.pop();
  let blank = 0, commentLike = 0, leadingTab = 0, maxLineLength = 0;
  for (const l of lines) {
    const t = l.trim();
    if (!t) blank++; else if (t.startsWith("#")) commentLike++;
    if (/^ *\t/.test(l)) leadingTab++;
    maxLineLength = Math.max(maxLineLength, l.length);
  }
  return { bytes, lines: lines.length, blank, commentLike, leadingTab, maxLineLength };
}

function lineRange(source, from, to) {
  const start = source.lastIndexOf("\n", from - 1) + 1;
  let end = source.indexOf("\n", Math.max(to - 1, from));
  if (end < 0) end = source.length; else end += 1;
  return [start, end];
}

function refString(node) { return (node ? `${node.name}@${node.from}-${node.to}` : ""); }

function makeFinding(ruleId, source, locate, node, extra = {}) {
  const rule = RULES[ruleId];
  if (!rule) return null;
  const from = node.from, to = node.to;
  const pos = locate(from);
  return {
    id: ruleId, rule: ruleId, title: rule.title, family: rule.family, spec: rule.spec, spec_url: rule.spec_url,
    kind: rule.kind, risk: rule.risk, group: rule.group, impact_area: rule.impact_area,
    detection: rule.detection, min_required_python: rule.min_required_python || null,
    transform_min_python: rule.transform_min_python || null,
    validation: rule.validation, limitations: rule.limitations,
    line: pos.line, column: pos.column, from, to,
    symbol: extra.symbol || null,
    current: (extra.current ?? source.slice(from, to)).trim().slice(0, 200),
    suggested: extra.suggested || rule.suggested,
    detail: extra.detail || "",
    symbol_info: extra.symbol_info || null,
    edits: Array.isArray(extra.edits) ? extra.edits.filter((e) => e && e.start >= 0) : [],
    ...(extra.extra || {}),
  };
}

// ---------- call/args helpers ----------
function calleeOf(call) { return call.children[0]; }
function argListOf(call) { return call.children.find((c) => c.name === "ArgList") || null; }
function parseArgGroups(argList, source) {
  if (!argList) return [];
  const groups = []; let cur = [];
  for (const ch of argList.children) {
    if (ch.name === "(" || ch.name === ")") continue;
    if (ch.name === ",") { if (cur.length) groups.push(cur); cur = []; continue; }
    cur.push(ch);
  }
  if (cur.length) groups.push(cur);
  return groups.map((g) => ({
    nodes: g, keyword: g.length >= 2 && g[0].name === "VariableName" && g[1].name === "AssignOp" ? source.slice(g[0].from, g[0].to) : null,
    from: g[0].from, to: g[g.length - 1].to, text: source.slice(g[0].from, g[g.length - 1].to),
    hasStar: g.some((n) => n.name === "**" || n.name === "*" || n.name === "SplatExpression" || n.name === "DictionarySplatExpression"),
  }));
}
function unquote(s) {
  const m = String(s).trim().match(/^[rRbBuUfF]*("""|'''|"|')([\s\S]*)\1$/);
  return m ? m[2] : null;
}

function collectImports(ast, source, locate) {
  const imports = [];
  walk(ast, (n, ancestors) => {
    if (n.name !== "ImportStatement") return;
    const raw = source.slice(n.from, n.to);
    const ancNames = ancestors.map((a) => a.name);
    const scope = ancNames.includes("FunctionDefinition") ? "function"
      : ancNames.includes("ClassDefinition") ? "class"
      : ancNames.includes("TryStatement") ? "try"
      : ancNames.some((x) => ["IfStatement", "ForStatement", "WhileStatement", "WithStatement"].includes(x)) ? "conditional"
      : "module";
    const entries = [];
    const mImport = raw.match(/^import\s+([\s\S]+)$/);
    if (mImport) {
      for (const part of mImport[1].split(",")) {
        const pm = part.trim().match(/^([\w.]+)(?:\s+as\s+(\w+))?$/);
        if (!pm) continue;
        entries.push({ module: pm[1], bound: pm[2] || pm[1].split(".")[0], kind: "import", importedName: null });
      }
    } else {
      const mFrom = raw.match(/^from\s+(\.*)([\w.]*)\s+import\s+([\s\S]+)$/);
      if (mFrom) {
        const dots = mFrom[1] || ""; const mod = mFrom[2] || "";
        const fullModule = dots + mod;
        const namesPart = mFrom[3].trim().replace(/^\(/, "").replace(/\)$/, "").trim();
        if (namesPart === "*") entries.push({ module: fullModule, bound: null, kind: "from-star", importedName: null });
        else for (const part of namesPart.split(",")) {
          const pm = part.trim().match(/^(\w+)(?:\s+as\s+(\w+))?$/);
          if (!pm) continue;
          entries.push({ module: fullModule, bound: pm[2] || pm[1], kind: "from", importedName: pm[1] });
        }
      }
    }
    const pos = locate(n.from);
    for (const e of entries) imports.push({ ...e, raw: raw.replace(/\s+/g, " ").trim().slice(0, 180), statement: raw, scope, line: pos.line, column: pos.column, from: n.from, to: n.to, ancestors });
  });
  return imports;
}

function moduleTop(module) {
  return String(module || "").replace(/^\.+/, "").split(".")[0];
}

/** Index of function definitions (with enclosing class when applicable) for function-level attribution. */
function buildFunctionIndex(ast, source) {
  const fns = [];
  walk(ast, (n, ancestors) => {
    if (n.name !== "FunctionDefinition") return;
    const nameNode = n.children.find((c) => c.name === "VariableName");
    if (!nameNode) return;
    const cls = [...ancestors].reverse().find((a) => a.name === "ClassDefinition");
    let className = null;
    if (cls) {
      const cn = cls.children.find((c) => c.name === "VariableName");
      if (cn) className = source.slice(cn.from, cn.to);
    }
    fns.push({ name: source.slice(nameNode.from, nameNode.to), className, from: n.from, to: n.to });
  });
  fns.sort((a, b) => a.from - b.from);
  return fns;
}
function functionNameAt(fns, offset) {
  let best = null;
  for (const f of fns) {
    if (offset >= f.from && offset < f.to && (!best || f.to - f.from <= best.to - best.from)) best = f;
  }
  return best;
}

/** True when the node is the declared name of a def/class/type statement (not a reference). */
function isDefinitionName(n, ancestors) {
  const p = ancestors[ancestors.length - 1];
  if (!p || !["FunctionDefinition", "ClassDefinition", "TypeDefinition"].includes(p.name)) return false;
  const firstVar = p.children.find((c) => c.name === "VariableName");
  return firstVar === n;
}

// ---------- AST rule implementations ----------
function runAstRules(ast, source, locate, imports, features) {
  const findings = [];
  const add = (id, node, extra) => { const f = makeFinding(id, source, locate, node, extra); if (f) findings.push(f); };

  // ---- UTF001 / UTF002: call expressions ----
  walk(ast, (n) => {
    if (n.name !== "CallExpression") return;
    const callee = calleeOf(n); if (!callee) return;
    const calleeText = source.slice(callee.from, callee.to).replace(/\s+/g, "");
    const argList = argListOf(n); if (!argList) return;
    const args = parseArgGroups(argList, source);
    if (calleeText === "open") {
      const hasEncoding = args.some((a) => a.keyword === "encoding");
      if (hasEncoding) return;
      const modeArg = args.length >= 2 ? args[1] : null;
      let binaryMode = false;
      if (modeArg && !modeArg.keyword) {
        const m = unquote(modeArg.text);
        if (m && /[b]/.test(m)) binaryMode = true;
      }
      if (binaryMode) return;
      const edits = [];
      if (!args.some((a) => a.hasStar)) {
        const insPos = argList.to - 1; // before ')'
        edits.push({ start: insPos, end: insPos, replacement: ", encoding='utf-8'" });
      }
      add("UTF001", n, { symbol: "open", symbol_info: { call: source.slice(n.from, n.to).trim().slice(0, 140) }, edits, detail: "Text-mode open() without explicit encoding depends on the locale (3.15 switches to UTF-8 mode by default; explicit is still safer).", extra: { transformation: "insert encoding='utf-8'" } });
    }
    if (callee.name === "MemberExpression" && args.length >= 1 && !args[0].keyword) {
      const prop = source.slice(callee.from, callee.to).trim().split(".").pop();
      if ((prop === "encode" || prop === "decode")) {
        const lit = unquote(args[0].text);
        if (lit && /^utf-?8$/i.test(lit)) {
          const edits = [];
          if (args.length === 1) edits.push({ start: args[0].from, end: args[0].to, replacement: "" });
          else edits.push({ start: args[0].from, end: args[1].from, replacement: "" });
          add("UTF002", n, { symbol: prop + "('utf-8')", edits, detail: `'${lit}' equals the default; removing the argument keeps behavior.`, extra: { transformation: "remove 'utf-8' argument" } });
        }
      }
    }
  });

  // ---- IMP002 wildcard imports & LAZY scope metadata come from collected imports ----
  for (const imp of imports) {
    if (imp.kind === "from-star") add("IMP002", { from: imp.from, to: imp.to }, { symbol: imp.module, current: imp.statement.trim().slice(0, 160) });
  }

  // ---- IMP001 duplicate identical top-level imports ----
  const seenImports = new Map();
  for (const imp of imports) {
    if (imp.scope !== "module" || imp.kind === "from-star") continue;
    // only direct module-level statements (not inside if/try/function)
    const norm = imp.statement.replace(/\s+/g, " ").trim();
    if (!seenImports.has(norm)) { seenImports.set(norm, imp); continue; }
    const first = seenImports.get(norm);
    if (first.from === imp.from) continue;
    const [ls, le] = lineRange(source, imp.from, imp.to);
    add("IMP001", { from: imp.from, to: imp.to }, {
      symbol: imp.entries || norm.slice(0, 60),
      detail: `Duplicate of the import at line ${first.line}.`,
      edits: [{ start: ls, end: le, replacement: "" }],
      extra: { transformation: "delete duplicate import line" },
    });
  }

  // ---- ITER001 / STR001 / GEN001 / COL001 / COL002 / BUI001 / BUI002 / GEN001 ----
  walk(ast, (n, ancestors) => {
    if (n.name !== "CallExpression") return;
    const callee = calleeOf(n); if (!callee) return;
    const calleeText = source.slice(callee.from, callee.to).replace(/\s+/g, "");
    const argList = argListOf(n); if (!argList) return;
    const args = parseArgGroups(argList, source);
    const firstArg = args[0] && !args[0].keyword ? args[0] : null;
    const firstArgNode = firstArg ? firstArg.nodes[0] : null;
    // ITER001: any([comp]) / all([comp])
    if ((calleeText === "any" || calleeText === "all") && firstArgNode && firstArgNode.name === "ArrayComprehensionExpression") {
      add("ITER001", n, {
        symbol: calleeText + "(list comprehension)",
        detail: `Converting the list comprehension lets ${calleeText}() short-circuit without building a list.`,
        edits: [
          { start: firstArgNode.from, end: firstArgNode.from + 1, replacement: "(" },
          { start: firstArgNode.to - 1, end: firstArgNode.to, replacement: ")" },
        ],
        extra: { transformation: "list comprehension -> generator expression" },
      });
    }
    // STR001: sep.join([comp])
    if (callee.name === "MemberExpression" && /\.join$/.test(source.slice(callee.from, callee.to).trim()) && firstArgNode && firstArgNode.name === "ArrayComprehensionExpression") {
      add("STR001", n, {
        symbol: "str.join(list comprehension)",
        detail: "Passing a generator expression avoids allocating an intermediate list.",
        edits: [
          { start: firstArgNode.from, end: firstArgNode.from + 1, replacement: "(" },
          { start: firstArgNode.to - 1, end: firstArgNode.to, replacement: ")" },
        ],
        extra: { transformation: "list comprehension -> generator expression" },
      });
    }
    // COL002: list(d.keys())
    if (calleeText === "list" && firstArgNode && firstArgNode.name === "CallExpression") {
      const innerCallee = calleeOf(firstArgNode);
      const innerText = innerCallee ? source.slice(innerCallee.from, innerCallee.to).trim() : "";
      if (/^[\w.]+\.keys$/.test(innerText) && parseArgGroups(argListOf(firstArgNode), source).length === 0) {
        const objText = source.slice(innerCallee.from, innerCallee.to).trim().slice(0, -5);
        add("COL002", firstArgNode, {
          symbol: "list(" + innerText + "())",
          detail: "list(d) iterates keys directly without creating the intermediate keys view call.",
          edits: [{ start: firstArgNode.from, end: firstArgNode.to, replacement: `list(${objText})` }],
          extra: { transformation: "list(d.keys()) -> list(d)" },
        });
      }
    }
  });

  // BinaryExpression rules
  walk(ast, (n) => {
    if (n.name !== "BinaryExpression") return;
    const opIdx = n.children.findIndex((c) => c.name === "CompareOp" || c.name === "ArithOp" || c.name === "in");
    if (opIdx < 0) return;
    const opNode = n.children[opIdx];
    const op = source.slice(opNode.from, opNode.to).trim();
    const left = n.children[opIdx - 1]; const right = n.children[opIdx + 1];
    if (!left || !right) return;
    // COL001: k in d.keys()
    if (op === "in" && right.name === "CallExpression") {
      const rc = calleeOf(right); const rtext = rc ? source.slice(rc.from, rc.to).trim() : "";
      if (/^[\w.]+\.keys$/.test(rtext) && parseArgGroups(argListOf(right), source).length === 0) {
        const objText = rtext.slice(0, -5);
        add("COL001", right, {
          symbol: "in " + rtext + "()",
          detail: "Dictionary membership works directly on the dict object.",
          edits: [{ start: right.from, end: right.to, replacement: objText }],
          extra: { transformation: "x in d.keys() -> x in d" },
        });
      }
    }
    // BUI001: == None / != None
    if ((op === "==" || op === "!=") && (left.name === "None" || right.name === "None")) {
      add("BUI001", n, {
        symbol: "comparison with None",
        detail: `Use '${op === "==" ? "is" : "is not"}' for None comparisons.`,
        edits: [{ start: opNode.from, end: opNode.to, replacement: op === "==" ? "is" : "is not" }],
        extra: { transformation: `'${op}' -> '${op === "==" ? "is" : "is not"}'` },
      });
    }
    // BUI002: type(x) == T
    if ((op === "==" || op === "!=") && left.name === "CallExpression") {
      const lc = calleeOf(left);
      const ltext = lc ? source.slice(lc.from, lc.to).trim() : "";
      const largs = parseArgGroups(argListOf(left), source);
      if (ltext === "type" && largs.length === 1 && !largs[0].keyword) {
        const tText = source.slice(right.from, right.to).trim();
        const argText = largs[0].text.trim();
        const replacement = `${op === "!=" ? "not " : ""}isinstance(${argText}, ${tText})`;
        add("BUI002", n, {
          symbol: "type(...) " + op + " " + tText,
          detail: "isinstance() also matches subclasses — review if exact type equality is required.",
          edits: [{ start: n.from, end: n.to, replacement }],
          extra: { transformation: `${source.slice(n.from, n.to).trim()} -> ${replacement}` },
        });
      }
    }
  });

  // BUI-like: calls with .has_key() (Python 2 legacy) & iteritems/keys/values & unittest aliases
  const LEGACY_METHODS = { iteritems: ["BROWSER-COMPAT-ITERITEMS", "items"], iterkeys: ["BROWSER-COMPAT-ITERKEYS", "keys"], itervalues: ["BROWSER-COMPAT-ITERVALUES", "values"] };
  walk(ast, (n, ancestors) => {
    if (n.name !== "MemberExpression") return;
    const txt = source.slice(n.from, n.to).trim();
    const propNode = n.children[n.children.length - 1];
    const prop = propNode ? source.slice(propNode.from, propNode.to).trim() : "";
    const parent = ancestors[ancestors.length - 1];
    const isCall = parent && parent.name === "CallExpression" && parent.children[0] === n;
    if (LEGACY_METHODS[prop] && isCall && propNode) {
      const [id, replacement] = LEGACY_METHODS[prop];
      add(id, n, {
        symbol: "." + prop + "()",
        detail: `Python 2 dict method; Python 3 uses .${replacement}() views. Review mutation during iteration.`,
        edits: [{ start: propNode.from, end: propNode.to, replacement }],
        extra: { transformation: `.${prop}() -> .${replacement}()` },
      });
    }
    if (prop === "has_key" && isCall) {
      add("BROWSER-PY2-HASKEY", n, { symbol: ".has_key()", detail: "Use 'key in mapping'.", });
    }
    if (REMOVED_UNITTEST_ALIASES.has(prop) && isCall) {
      add("LEG004", n, { symbol: "." + prop + "()", detail: `Removed unittest alias (removed in Python 3.12).` });
    }
    if ((prop === "utcnow" || prop === "utcfromtimestamp") && isCall) {
      add("DEP001", n, { symbol: "." + prop + "()", detail: "Deprecated in Python 3.12 (naive UTC); use datetime.now(timezone.utc)." });
    }
    if (prop === "import_module") {
      // handled in lazy analysis (dynamic imports)
    }
  });

  // VariableName legacy builtins (xrange/unicode/basestring/long)
  const boundInImports = new Set();
  for (const imp of imports) if (imp.bound) boundInImports.add(imp.bound);
  walk(ast, (n, ancestors) => {
    if (n.name !== "VariableName") return;
    const name = source.slice(n.from, n.to);
    if (!["xrange", "unicode", "basestring", "long"].includes(name)) return;
    if (boundInImports.has(name)) return; // imported from somewhere — not the Py2 builtin
    const parent = ancestors[ancestors.length - 1];
    const ancNames = ancestors.map((a) => a.name);
    if (isDefinitionName(n, ancestors)) return;
    if (parent && parent.name === "ParamList") return;
    if (parent && parent.name === "AssignStatement" && parent.children[0] === n) return; // local assignment target
    if (parent && parent.name === "MemberExpression" && parent.children[parent.children.length - 1] === n) return; // attribute name
    if (ancNames.includes("ImportStatement")) return;
    if (name === "xrange") add("BROWSER-COMPAT-XRANGE", n, { symbol: "xrange", edits: [{ start: n.from, end: n.to, replacement: "range" }], detail: "Python 2 builtin; Python 3 range() is lazy.", extra: { transformation: "xrange -> range" } });
    else if (name === "long") add("BROWSER-COMPAT-LONG", n, { symbol: "long", edits: [{ start: n.from, end: n.to, replacement: "int" }], detail: "Python 2 builtin; Python 3 int has arbitrary precision.", extra: { transformation: "long -> int" } });
    else if (name === "unicode") add("BROWSER-COMPAT-UNICODE", n, { symbol: "unicode", detail: "Python 2 builtin; use str and review decoding semantics." });
    else if (name === "basestring") add("BROWSER-COMPAT-BASESTRING", n, { symbol: "basestring", detail: "Python 2 builtin; use str or (str, bytes) explicitly." });
  });

  // Mutable defaults (ALLOC001) — inspect ParamList text per FunctionDefinition
  walk(ast, (n) => {
    if (n.name !== "FunctionDefinition") return;
    const paramList = n.children.find((c) => c.name === "ParamList");
    if (!paramList) return;
    const ptext = source.slice(paramList.from, paramList.to);
    const re = /([A-Za-z_]\w*)\s*=\s*(\[\s*\]|\{\s*\}|(?:set|list|dict)\s*\(\s*\))/g;
    let m;
    while ((m = re.exec(ptext))) {
      const off = paramList.from + m.index + m[0].indexOf("=");
      add("ALLOC001", { from: off, to: off + 1 }, { symbol: m[1], detail: `Default value ${m[2]} is created once and shared across calls.` });
    }
  });

  // ITER002: for i in range(len(x))
  walk(ast, (n) => {
    if (n.name !== "ForStatement") return;
    const text = source.slice(n.from, n.to);
    const head = text.split(":")[0];
    if (/^for\s+[\w,\s]+\s+in\s+range\s*\(\s*len\s*\(/.test(head.trim())) {
      add("ITER002", n, { symbol: "range(len(...))", detail: "Consider enumerate() if both index and value are needed." });
    }
  });

  // GEN001: list accumulator loop  (out = [] ... for ...: out.append(x))
  walk(ast, (n, ancestors) => {
    if (n.name !== "Body" && n.name !== "Script") return;
    const kids = n.children.filter((c) => !["\n"].includes(c.name));
    for (let i = 0; i < kids.length - 1; i++) {
      const a = kids[i];
      if (a.name !== "AssignStatement") continue;
      const at = source.slice(a.from, a.to).trim();
      const am = at.match(/^([A-Za-z_]\w*)\s*=\s*\[\s*\]$/);
      if (!am) continue;
      const name = am[1];
      for (let j = i + 1; j < Math.min(kids.length, i + 3); j++) {
        const b = kids[j];
        if (b.name !== "ForStatement") continue;
        const bt = source.slice(b.from, b.to);
        if (new RegExp(`^for\\b[\\s\\S]*?:\n?[\\s\\S]*?${name}\\.append\\s*\\(`).test(bt)) {
          add("GEN001", b, { symbol: name + ".append(...)", detail: `Loop accumulates into list '${name}' initialized on line ${locate(a.from).line}. Review comprehension/generator.` });
        }
      }
    }
  });

  // Import-based legacy removal rules (LEG001/LEG002/LEG003)
  for (const imp of imports) {
    if (imp.kind === "from-star" || imp.module.startsWith(".")) continue;
    const top = moduleTop(imp.module);
    if (!top) continue;
    if (top === "imp") add("LEG001", { from: imp.from, to: imp.to }, { symbol: imp.module, current: imp.statement.trim().slice(0, 160), detail: `Module '${top}' was removed in Python 3.12.` });
    else if (top === "distutils") add("LEG002", { from: imp.from, to: imp.to }, { symbol: imp.module, current: imp.statement.trim().slice(0, 160), detail: `Module '${top}' was removed in Python 3.12.` });
    else if (REMOVED_MODULES[top]) add("LEG003", { from: imp.from, to: imp.to }, { symbol: imp.module, current: imp.statement.trim().slice(0, 160), detail: `Module '${top}' was removed in Python ${REMOVED_MODULES[top]}.`, extra: { removed_in: REMOVED_MODULES[top], module: top } });
  }

  return findings;
}

function findPy2Lexical(source, locate) {
  const masked = maskStringsAndComments(source);
  const lines = masked.split("\n");
  const origLines = source.split("\n");
  const findings = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const redirect = PY2_LEXICAL[0].re.test(line);
    for (const d of PY2_LEXICAL) {
      if (d.id === "BROWSER-PY2-PRINT" && redirect) continue;
      const m = line.match(d.re);
      if (!m) continue;
      const offset = (source.split("\n").slice(0, i).join("\n") + (i > 0 ? "\n" : "")).length + m.index;
      const f = makeFinding(d.id, source, locate, { from: offset, to: offset + m[0].length }, { current: origLines[i].trim().slice(0, 140) });
      if (f) findings.push(f);
    }
  }
  return findings;
}

// ---------- Lazy Import Intelligence (H71) ----------
const MAX_LAZY_PROPOSALS_PER_FILE = 2;
const LAZY_PROPOSAL_POLICY = "up to 2 candidate diffs per production file; test/example/docs/benchmark paths are classified in the table but no checklist diff is proposed by default; additional single-scope candidates stay classified with proposed=false";
function analyzeLazyImports(ast, source, locate, imports, pre, features, filePath = "") {
  const entries = [];
  const pendingCandidates = [];
  const dynamicImports = [];
  // __lazy_modules__ lists at module scope
  const lazyModules = new Set();
  walk(ast, (n, ancestors) => {
    if (n.name !== "AssignStatement") return;
    if (ancestors.some((a) => a.name === "FunctionDefinition" || a.name === "ClassDefinition")) return;
    const t = source.slice(n.from, n.to);
    const m = t.match(/^__lazy_modules__\s*=\s*\[([\s\S]*?)\]/);
    if (m) for (const s of m[1].matchAll(/["']([^"']+)["']/g)) lazyModules.add(s[1]);
  });
  // dynamic imports
  walk(ast, (n) => {
    if (n.name !== "CallExpression") return;
    const callee = calleeOf(n);
    const ctext = callee ? source.slice(callee.from, callee.to).replace(/\s+/g, "") : "";
    if (ctext === "__import__" || /(^|\.)importlib\.import_module$/.test(ctext) || ctext === "import_module") {
      const pos = locate(n.from);
      dynamicImports.push({ line: pos.line, column: pos.column, expression: source.slice(n.from, n.to).replace(/\s+/g, " ").trim().slice(0, 160) });
    }
  });
  // references outside import statements
  const refs = [];
  walk(ast, (n, ancestors) => {
    if (n.name !== "VariableName") return;
    const ancNames = ancestors.map((a) => a.name);
    if (ancNames.includes("ImportStatement")) return;
    const parent = ancestors[ancestors.length - 1];
    if (isDefinitionName(n, ancestors)) return;
    if (parent && parent.name === "ParamList") return;
    if (parent && parent.name === "AssignStatement" && parent.children[0] === n && !ancNames.includes("FunctionDefinition")) return; // top-level assignment defines a global, not a reference
    const scopeNode = [...ancestors].reverse().find((a) => a.name === "FunctionDefinition" || a.name === "ClassDefinition");
    refs.push({ name: source.slice(n.from, n.to), inFunction: ancNames.includes("FunctionDefinition") || ancNames.includes("ClassDefinition"), scope: scopeNode ? scopeNode.from : null });
  });
  const lazyLines = new Set(pre.lazyImports.map((l) => l.line));
  const findings = [];
  for (const imp of imports) {
    const pos = { line: imp.line, column: imp.column };
    const base = { module: imp.module, line: pos.line, column: pos.column, from: imp.from, to: imp.to, statement: imp.statement.replace(/\s+/g, " ").trim().slice(0, 180) };
    if (imp.kind === "from-star") {
      entries.push({ ...base, kind: "eager", usage: "star-import", status: "review", note: "Wildcard import: cannot determine bound names; review manually." });
      continue;
    }
    if (imp.scope === "function" || imp.scope === "class") {
      entries.push({ ...base, kind: "function_deferred", usage: "deferred", status: "no_action", note: "Import already inside a function/class body — executed at call/definition time." });
      continue;
    }
    if (imp.scope === "try" || imp.scope === "conditional") {
      entries.push({ ...base, kind: "optional_import", usage: "guarded", status: "review", note: "Optional/conditional import — lazy loading would change failure timing and availability checks; not auto-transformed." });
      continue;
    }
    // module scope
    const allModules = [imp.module];
    if (lazyLines.has(imp.line)) {
      entries.push({ ...base, kind: "explicit_lazy", usage: "explicit", status: "no_action", note: "PEP 810 explicit lazy import (syntax requires Python 3.15)." });
      continue;
    }
    if (lazyModules.has(imp.module)) {
      entries.push({ ...base, kind: "lazy_modules_listed", usage: "compat_listed", status: "no_action", note: "Module is listed in __lazy_modules__: lazy on Python 3.15+, ignored (eager import) on older interpreters — compatibility-preserving." });
      continue;
    }
    const boundNames = [imp.bound].filter(Boolean);
    const boundRefs = refs.filter((r) => boundNames.includes(r.name));
    let usage, status, note;
    if (boundRefs.length === 0) { usage = "side_effect_or_unused"; status = "review"; note = "Imported name is never referenced outside the import: it may exist for side effects/registration or be unused. Not auto-transformed."; }
    else if (boundRefs.some((r) => !r.inFunction)) { usage = "initialization"; status = "no_action"; note = "Used at module top level (initialization): lazy loading could change startup semantics; no action suggested."; }
    else {
      usage = "function_only";
      const scopes = new Set(boundRefs.map((r) => r.scope ?? "fn"));
      if (scopes.size <= 1) {
        status = "candidate";
        note = "Only referenced inside a single function/class scope: deferred loading candidate. Importing a symbol still executes the module when first used; review side effects.";
      } else {
        status = "no_action";
        note = `Only referenced inside function/class bodies across ${scopes.size} scopes — shared dependency; no single-target lazy candidate proposed (lazy import remains possible but needs broader review).`;
      }
    }
    const entry = { ...base, kind: "eager", usage, status, note };
    entries.push(entry);
    // Strong candidates (single-scope function-only imports) are eligible for checklist proposals.
    // Side-effect/unused and multi-scope imports stay classified in the Lazy Import Intelligence table.
    if (status === "candidate") pendingCandidates.push({ imp, entry, note, boundNames, allModules });
  }
  // Bounded proposal list: production code paths only, up to 2 diffs per file in source order.
  // All single-scope candidates remain classified in the Lazy Import Intelligence table.
  const isProdPath = !/(^|\/)(tests?|examples?|docs?|benchmarks?)(\/|$)/i.test(String(filePath || ""));
  const ordered = pendingCandidates.slice().sort((a, b) => (a.entry.line - b.entry.line) || (a.entry.column - b.entry.column));
  const selected = isProdPath ? ordered.slice(0, MAX_LAZY_PROPOSALS_PER_FILE) : [];
  for (const cand of pendingCandidates) {
    const isSelected = selected.includes(cand);
    cand.entry.proposed = isSelected;
    if (!isSelected) {
      cand.entry.note = cand.note + (isProdPath
        ? ` Candidate not proposed as an individual checklist diff (per-file proposal cap: ${MAX_LAZY_PROPOSALS_PER_FILE}; still classified).`
        : " Test/example/docs/benchmark path: classified only; no lazy-import checklist diff proposed by default.");
    }
  }
  for (const { imp, note, boundNames, allModules } of selected) {
    const kwLen = imp.statement.trimStart().startsWith("from") ? 4 : 6;
    const kw = imp.statement.trimStart().startsWith("from") ? "from" : "import";
    let start = imp.from;
    while (start < imp.to && /\s/.test(source[start])) start++;
    const edits = [{ start, end: start + kwLen, replacement: `lazy ${kw}` }];
    const options = [
      { strategy: "explicit_lazy", title: "Python 3.15 explicit lazy import", min_python: "3.15", syntax: `lazy ${kw} ${imp.kind === "from" ? imp.module + " import …" : imp.module}`, note: "Requires Python 3.15+ (syntax blocker on older interpreters). Validated against CPython 3.15.0 in tests." },
      { strategy: "lazy_modules_compat", title: "Compatibility-preserving __lazy_modules__ list", min_python: "3.15", syntax: `__lazy_modules__ = [${allModules.map((m) => JSON.stringify(m)).join(", ")}]`, note: "Older interpreters ignore __lazy_modules__ (plain module variable) and import eagerly; Python 3.15 makes the listed module-scope imports lazy. No import syntax change." },
      { strategy: "function_level_deferred", title: "Function-level deferred import", min_python: "3.11", syntax: `def f():\n    ${imp.statement.trim().split("\n")[0]}`, note: "Move the import into the function(s) that use it — works on every matrix version; review repeated import lookup and error timing." },
    ];
    const f = makeFinding("LAZY001", source, locate, { from: imp.from, to: imp.to }, {
      symbol: imp.module || boundNames.join(", "),
      current: imp.statement.replace(/\s+/g, " ").trim().slice(0, 160),
      detail: note,
      edits,
      extra: { lazy_options: options, lazy_usage: "function_only", lazy_transform_note: "candidate diff shown is the Python 3.15 explicit lazy form; review semantics before applying." },
    });
    if (f) findings.push(f);
  }
  return { entries, dynamicImports, lazyModules: [...lazyModules], findings, candidateCount: pendingCandidates.length, proposedCount: selected.length, proposalCapPerFile: MAX_LAZY_PROPOSALS_PER_FILE, proposalPolicy: LAZY_PROPOSAL_POLICY };
}

// ---------- AST summary + static differential (H72) ----------
function summarizeAst(ast, source) {
  const fn = [], cls = [], typeAliases = [], imports = [];
  walk(ast, (n) => {
    if (n.name === "FunctionDefinition") {
      const nameNode = n.children.find((c) => c.name === "VariableName");
      const body = n.children.find((c) => c.name === "Body");
      const sig = source.slice(n.from, body ? body.from : n.to).replace(/\s+/g, " ").trim();
      fn.push({ name: nameNode ? source.slice(nameNode.from, nameNode.to) : "?", signature: sig.slice(0, 200) });
    } else if (n.name === "ClassDefinition") {
      const nameNode = n.children.find((c) => c.name === "VariableName");
      cls.push({ name: nameNode ? source.slice(nameNode.from, nameNode.to) : "?" });
    } else if (n.name === "TypeDefinition") {
      const nameNode = n.children.find((c) => c.name === "VariableName");
      typeAliases.push(nameNode ? source.slice(nameNode.from, nameNode.to) : "?");
    } else if (n.name === "ImportStatement") {
      imports.push(source.slice(n.from, n.to).replace(/\s+/g, " ").trim());
    }
  });
  let nodeCount = 0; walk(ast, () => { nodeCount++; });
  return { nodeCount, functions: fn, classes: cls, typeAliases, imports: [...new Set(imports)].sort() };
}
function syntaxMinVersion(features) {
  let min = "3.0";
  for (const f of features) if (compareVersions(f.minVersion, min) > 0) min = f.minVersion;
  return min;
}
function staticFileCompatibility(features, findings) {
  // per stable version: list of static OUT reasons
  const out = {};
  for (const v of VERSION_POLICY.stable_matrix) {
    const reasons = [];
    for (const f of features) if (compareVersions(f.minVersion, v) > 0) reasons.push(`syntax ${f.id} requires Python ${f.minVersion}`);
    for (const fd of findings) {
      const rule = RULES[fd.id] || {};
      if (fd.kind === "blocker") {
        if (rule.detection === "lexical") reasons.push(`${fd.id} Python 2 syntax (unsupported in Python 3)`);
        else if (rule.removed_in && versionAtLeast(v, rule.removed_in)) reasons.push(`${fd.id} removed in Python ${rule.removed_in}`);
      }
    }
    out[v] = { status: reasons.length ? "OUT" : "COMPATIBLE_STATIC", reasons: [...new Set(reasons)] };
  }
  return out;
}
async function sha256Hex(text) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}
function applyEdits(source, edits) {
  const sorted = edits.slice().sort((a, b) => b.start - a.start || b.end - a.end);
  let out = source;
  for (const e of sorted) out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
  return out;
}
function editsConflict(editsA, editsB) {
  return editsA.some((a) => editsB.some((b) => a.start < b.end && b.start < a.end || (a.start === b.start && a.end === b.end)));
}

async function computeDifferential(filePath, source, parse, findings) {
  const editable = findings.filter((f) => Array.isArray(f.edits) && f.edits.length > 0);
  if (!editable.length) return null;
  // conflict detection among findings
  const conflicts = [];
  for (let i = 0; i < editable.length; i++) for (let j = i + 1; j < editable.length; j++) {
    if (editsConflict(editable[i].edits, editable[j].edits)) conflicts.push({ file: filePath, findingIds: [editable[i].id, editable[j].id], locations: [editable[i].line, editable[j].line], description: `Overlapping candidate edits (${editable[i].id} line ${editable[i].line} / ${editable[j].id} line ${editable[j].line})` });
  }
  const origSummary = summarizeAst(parse.ast, source);
  const origCompat = staticFileCompatibility(parse.features, findings);
  const originalHash = await sha256Hex(source);
  if (conflicts.length) {
    return { status: "conflict", file: filePath, originalHash, candidateHash: null, conflicts: conflicts.map((c) => ({ ...c, file: filePath })), label: "STATIC DIFFERENTIAL ANALYSIS", changes: [], note: "Multiple candidate transformations affect the same source range — no combined candidate was generated; resolve conflicts by selecting one candidate." };
  }
  const candidateText = applyEdits(source, editable.flatMap((f) => f.edits));
  const candidateHash = await sha256Hex(candidateText);
  const candParse = parsePython(candidateText);
  if (candParse.errors.length > 0) {
    return { status: "candidate_parse_error", file: filePath, originalHash, candidateHash, conflicts: [], errors: candParse.errors.map((e) => ({ ...candParse.locate(e.from), to: e.to })), label: "STATIC DIFFERENTIAL ANALYSIS", changes: [], note: "Generated candidate is not syntactically valid — it is reported and not recommended." };
  }
  const candImports = collectImports(candParse.ast, candidateText, candParse.locate);
  const candFindings = [...runAstRules(candParse.ast, candidateText, candParse.locate, candImports, candParse.features), ...findPy2Lexical(candidateText, candParse.locate), ...analyzeLazyImports(candParse.ast, candidateText, candParse.locate, candImports, candParse.pre, candParse.features, filePath).findings];
  const candSummary = summarizeAst(candParse.ast, candidateText);
  const candCompat = staticFileCompatibility(candParse.features, candFindings);
  const changes = [];
  const importsAdded = candSummary.imports.filter((x) => !origSummary.imports.includes(x));
  const importsRemoved = origSummary.imports.filter((x) => !candSummary.imports.includes(x));
  if (importsAdded.length || importsRemoved.length) changes.push({ area: "imports", detail: `+${importsAdded.length}/-${importsRemoved.length} import statements changed (e.g. ${(importsAdded[0] || importsRemoved[0] || "").slice(0, 80)})` });
  const origFns = origSummary.functions.map((f) => f.signature).join("|");
  const candFns = candSummary.functions.map((f) => f.signature).join("|");
  const fnChanged = origSummary.functions.length !== candSummary.functions.length || origSummary.functions.some((f, i) => candSummary.functions[i] && (f.name !== candSummary.functions[i].name || f.signature !== candSummary.functions[i].signature));
  changes.push({ area: "public_signatures", detail: fnChanged ? "function/class/type names or signatures changed" : "no public function/class/type signature changes detected" });
  changes.push({ area: "ast_structure", detail: `nodes ${origSummary.nodeCount} → ${candSummary.nodeCount}; functions ${origSummary.functions.length} → ${candSummary.functions.length}; classes ${origSummary.classes.length} → ${candSummary.classes.length}; type aliases ${origSummary.typeAliases.length} → ${candSummary.typeAliases.length}` });
  const origFeat = new Set(parse.features.map((f) => f.id)); const candFeat = new Set(candParse.features.map((f) => f.id));
  const featAdded = [...candFeat].filter((x) => !origFeat.has(x)); const featRemoved = [...origFeat].filter((x) => !candFeat.has(x));
  if (featAdded.length || featRemoved.length) changes.push({ area: "syntax_features", detail: `added: ${featAdded.join(",") || "none"}; removed: ${featRemoved.join(",") || "none"}; required syntax: ${syntaxMinVersion(parse.features)} → ${syntaxMinVersion(candParse.features)}` });
  const findingsBefore = findings.reduce((m, f) => (m[f.id] = (m[f.id] || 0) + 1, m), {});
  const findingsAfter = candFindings.reduce((m, f) => (m[f.id] = (m[f.id] || 0) + 1, m), {});
  changes.push({ area: "rules", detail: `before: ${JSON.stringify(findingsBefore)}; after: ${JSON.stringify(findingsAfter)}` });
  const compatChanges = VERSION_POLICY.stable_matrix.filter((v) => origCompat[v].status !== candCompat[v].status).map((v) => ({ version: v, before: origCompat[v].status, after: candCompat[v].status, reasons: candCompat[v].reasons }));
  return {
    status: "candidate_generated", file: filePath, label: "STATIC DIFFERENTIAL ANALYSIS — compares original and candidate text without executing code; NOT functional regression testing",
    originalHash, candidateHash,
    syntax: { original: { ok: parse.errors.length === 0, required: syntaxMinVersion(parse.features), features: parse.features.map((f) => f.id) }, candidate: { ok: candParse.errors.length === 0, required: syntaxMinVersion(candParse.features), features: candParse.features.map((f) => f.id) } },
    summary: { original: { ...origSummary, functions: origSummary.functions.map((f) => f.name), imports: origSummary.imports.length }, candidate: { ...candSummary, functions: candSummary.functions.map((f) => f.name), imports: candSummary.imports.length } },
    compatibilityBefore: origCompat, compatibilityAfter: candCompat, compatibilityChanges: compatChanges,
    findingsBefore, findingsAfter, changes, conflicts: [],
    provenance: { file: filePath, appliedRules: [...new Set(editable.map((f) => f.id))], editCount: editable.reduce((n, f) => n + f.edits.length, 0) },
  };
}

// ---------- core analysis (sync) ----------
function extractNotebook(text) {
  let nb;
  try { nb = JSON.parse(text); } catch { return { ok: false, error: "Invalid notebook JSON" }; }
  const cells = Array.isArray(nb.cells) ? nb.cells : [];
  const code = cells.filter((c) => c && c.cell_type === "code");
  const source = code.map((c, i) => `# --- notebook cell ${i + 1} ---\n${Array.isArray(c.source) ? c.source.join("") : String(c.source ?? "")}\n`).join("\n");
  return { ok: true, source, extra: { notebookCells: cells.length, codeCells: code.length, kernel: (nb.metadata?.kernelspec?.name) || null, language: (nb.metadata?.language_info?.name) || null } };
}

export function analyzeCore({ path, text, kind = "python", skipDifferential = false }) {
  const origText = String(text ?? "");
  let source = origText, extra = {}, sourceKind = kind;
  if (kind === "notebook") {
    const nb = extractNotebook(origText);
    if (!nb.ok) return { ok: false, failureReason: "invalid_notebook", error: "Invalid notebook JSON (not parsed)", metrics: metricsOf(origText), parse: { ok: false, errors: [], features: [], parser: PARSER_INFO }, findings: [], imports: [], lazyAnalysis: { entries: [], dynamicImports: [], lazyModules: [] }, differential: null };
    source = nb.source; extra = nb.extra; sourceKind = "notebook-code-cells";
  }
  const parse = parsePython(source);
  const metrics = metricsOf(source);
  const base = { ok: true, path, kind: sourceKind, sourceBytes: new TextEncoder().encode(origText).byteLength, metrics, extra };
  if (parse.errors.length > 0) {
    const first = parse.errors[0];
    return { ...base, ok: false, failureReason: "parse_error", error: `Syntax error at line ${parse.locate(first.from).line}, column ${parse.locate(first.from).column} (Lezer grammar 1.1.22)`, parse: { ok: false, errors: parse.errors.map((e) => ({ ...parse.locate(e.from), to: e.to })), features: parse.features, recovery: parse.recovery || [], parser: PARSER_INFO }, findings: [], imports: [], lazyAnalysis: { entries: [], dynamicImports: [], lazyModules: [] }, differential: null };
  }
  const imports = collectImports(parse.ast, source, parse.locate);
  const astFindings = runAstRules(parse.ast, source, parse.locate, imports, parse.features);
  const py2Findings = findPy2Lexical(source, parse.locate);
  const lazy = analyzeLazyImports(parse.ast, source, parse.locate, imports, parse.pre, parse.features, path);
  const findings = [...astFindings, ...py2Findings, ...lazy.findings];
  // attach path & stable finding key; compute self-contained before/after line snippets for supported transforms
  const fnIndex = buildFunctionIndex(parse.ast, source);
  findings.forEach((f, i) => {
    f.path = path; f.key = `${path}#${f.id}#${f.line}#${f.column}#${i}`;
    const fn = functionNameAt(fnIndex, f.from);
    f.functionName = fn ? (fn.className ? `${fn.className}.${fn.name}` : fn.name) : null;
    if (Array.isArray(f.edits) && f.edits.length) {
      const min = Math.min(...f.edits.map((e) => e.start));
      const max = Math.max(...f.edits.map((e) => e.end));
      const ls = source.lastIndexOf("\n", Math.max(0, min - 1)) + 1;
      let le = source.indexOf("\n", Math.max(max, min));
      if (le < 0) le = source.length;
      let after = source.slice(ls, le);
      for (const e of f.edits.slice().sort((a, b) => b.start - a.start || b.end - a.end)) {
        const relFrom = Math.max(0, e.start - ls), relTo = Math.max(0, e.end - ls);
        after = after.slice(0, relFrom) + e.replacement + after.slice(relTo);
      }
      f.change_before = source.slice(ls, le);
      f.change_after = after;
      f.change_line = parse.locate(ls).line;
    }
  });
  // simple import list for DSM (module names + relative level)
  const dsmImports = [];
  for (const imp of imports) {
    if (imp.kind === "from-star") { dsmImports.push({ module: imp.module.replace(/^\.+/, "").split(".")[0], level: (imp.module.match(/^\.+/) || [""])[0].length, line: imp.line }); continue; }
    const dots = (imp.module.match(/^\.+/) || [""])[0].length;
    const mod = imp.module.replace(/^\.+/, "").split(".")[0];
    if (mod) dsmImports.push({ module: mod, level: dots, line: imp.line });
  }
  const result = {
    ...base,
    parse: { ok: true, errors: [], features: parse.features, recovery: parse.recovery || [], parser: PARSER_INFO },
    findings,
    imports: dsmImports,
    lazyAnalysis: { entries: lazy.entries, dynamicImports: lazy.dynamicImports, lazyModules: lazy.lazyModules, candidateCount: lazy.candidateCount, proposedCount: lazy.proposedCount, proposalPolicy: lazy.proposalPolicy },
    features: parse.features,
    astSummary: summarizeAst(parse.ast, source),
  };
  if (!skipDifferential) result._pendingDifferential = { path, source, parse, findings };
  return result;
}

/** Full async analysis incl. Static Differential Analysis (H72). */
export async function analyzeAdvanced({ path, text, kind = "python" }) {
  const res = analyzeCore({ path, text, kind });
  if (res.ok && res._pendingDifferential) {
    const { source, parse, findings } = res._pendingDifferential;
    delete res._pendingDifferential;
    try { res.differential = await computeDifferential(path, source, parse, findings); }
    catch (e) { res.differential = { status: "error", file: path, error: String(e.message || e), label: "STATIC DIFFERENTIAL ANALYSIS" }; }
  }
  delete res._pendingDifferential;
  return res;
}

/** Manifest rules (PKG001) — used by the pipeline for packaging metadata files. */
export function manifestFindings(path, manifest) {
  const findings = [];
  const lower = String(path).toLowerCase();
  if (lower.endsWith("pyproject.toml") && !manifest.requiresPython) {
    const rule = RULES.PKG001;
    findings.push({
      id: "PKG001", rule: "PKG001", key: `${path}#PKG001#1#1#0`, path, title: rule.title, family: rule.family, spec: rule.spec, spec_url: rule.spec_url,
      kind: rule.kind, risk: rule.risk, group: rule.group, impact_area: rule.impact_area, detection: "manifest", min_required_python: null, transform_min_python: null, functionName: null,
      validation: rule.validation, limitations: rule.limitations, line: 1, column: 1, from: 0, to: 0, symbol: "requires-python",
      current: "pyproject.toml without requires-python", suggested: rule.suggested, detail: "Declare requires-python so installers and tools enforce interpreter compatibility.", edits: [],
    });
  }
  return findings;
}

export { PARSER_INFO, REGISTRY_VERSION };
