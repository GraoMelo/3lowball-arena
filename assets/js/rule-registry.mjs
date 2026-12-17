// H69 — Versioned Drill Bit rule registry (locally cached; no network). Aligned with the Core
// rules/catalog.json snapshot 2026-12-16.bundled.1 where portable; browser additions are marked.
// Every rule declares: unique id, family, spec reference, detection mechanism, limitations,
// validation requirements, risk, group/impact area and whether a candidate transform is supported.
export const REGISTRY_VERSION = "2026-12-17.drillbit.1";
export const CORE_SNAPSHOT = "2026-12-16.bundled.1";
export const PARSER_INFO = Object.freeze({
  name: "@lezer/python",
  version: "1.1.22",
  bundled: ["@lezer/lr 1.4.14", "@lezer/common 1.5.7", "@lezer/highlight 1.2.5"],
  license: "MIT",
  grammar_note: "Lezer error-tolerant Python grammar 1.1.22. Same-length span-preserving preprocessors: PEP 810 lazy import/from, PEP 750 t-strings (strict code-only mask prevents escape false positives), bare-yield recovery, with-as tuple recovery, and match-case pattern recovery when an initial parse fails. Validated against CPython 3.15.0 locally for lazy imports/t-strings. Not a CPython compile oracle; match-case patterns handled by fallback recovery are not analyzed internally.",
});
export const RULES = Object.freeze({
  // ---- Core-aligned: UTF / Import / Iterator / String / Collection / Precision / Legacy / Allocation ----
  UTF001: {
    id: "UTF001", core: true, family: "UTF-8", title: "Add explicit encoding to text open()",
    spec: "Python docs: open() default encoding is locale-dependent (UTF-8 mode default from 3.15)", spec_url: "https://docs.python.org/3/library/functions.html#open",
    kind: "candidate", risk: "LOW", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Pass encoding='utf-8' explicitly for text-mode open().",
    limitations: "Only calls named open() are detected; openers wrapped in helpers or opened with **kwargs are skipped. Binary modes are excluded.",
  },
  UTF002: {
    id: "UTF002", core: true, family: "UTF-8", title: "Remove redundant UTF-8 encode/decode argument",
    spec: "Python docs: str.encode()/bytes.decode() default to 'utf-8'", spec_url: "https://docs.python.org/3/library/stdtypes.html#str.encode",
    kind: "candidate", risk: "LOW", group: "maintainability", impact_area: "Maintainability", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Drop the redundant 'utf-8' argument — it equals the default.",
    limitations: "Only literal 'utf-8'/'utf8' first argument on .encode()/.decode() calls is detected.",
  },
  IMP001: {
    id: "IMP001", core: true, family: "Import", title: "Remove duplicate identical import",
    spec: "Python language reference: import statements", spec_url: "https://docs.python.org/3/reference/simple_stmts.html#import",
    kind: "candidate", risk: "LOW", group: "maintainability", impact_area: "Maintainability", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Delete the repeated top-level import statement.",
    limitations: "Only identical top-level import statements are compared; imports under try/except or conditionals are not removed.",
  },
  IMP002: {
    id: "IMP002", core: true, family: "Import", title: "Wildcard import requires review",
    spec: "PEP 8: imports should be explicit", spec_url: "https://peps.python.org/pep-0008/#imports",
    kind: "review", risk: "MEDIUM", group: "maintainability", impact_area: "Maintainability", detection: "ast", transform: false, min_required_python: null,
    validation: ["semantic_review"], suggested: "Replace 'from x import *' with explicit names.",
    limitations: "Automatic replacement is not generated because used symbols must be resolved first.",
  },
  ITER001: {
    id: "ITER001", core: true, family: "Iterator/Generator", title: "Use generator expression with any()/all()",
    spec: "Python docs: any()/all() short-circuit on iterables", spec_url: "https://docs.python.org/3/library/functions.html#any",
    kind: "candidate", risk: "LOW", group: "cpu", impact_area: "CPU efficiency", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Drop the list comprehension brackets so any()/all() can short-circuit.",
    limitations: "Only inline list comprehensions directly passed to any()/all() are converted.",
  },
  STR001: {
    id: "STR001", core: true, family: "String/Binary", title: "Use generator expression in str.join()",
    spec: "Python docs: str.join() accepts any iterable", spec_url: "https://docs.python.org/3/library/stdtypes.html#str.join",
    kind: "candidate", risk: "LOW", group: "memory", impact_area: "Memory efficiency", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Pass a generator expression to join() instead of a list comprehension.",
    limitations: "Only inline list comprehensions directly passed to .join() are converted.",
  },
  GEN001: {
    id: "GEN001", core: true, family: "Iterator/Generator", title: "Accumulator-loop generator candidate",
    spec: "Python docs: generator expressions", spec_url: "https://docs.python.org/3/reference/expressions.html#generator-expressions",
    kind: "review", risk: "MEDIUM", group: "cpu", impact_area: "CPU efficiency", detection: "ast", transform: false, min_required_python: null,
    validation: ["tests", "semantic_review"], suggested: "Review whether the accumulator loop can become a comprehension/generator expression.",
    limitations: "Heuristic: detects list initialized to [] followed by a for-loop that only appends; side effects and ordering must be reviewed.",
  },
  COL001: {
    id: "COL001", core: true, family: "Collection", title: "Membership directly on dict instead of dict.keys()",
    spec: "Python docs: dict.keys() views and membership", spec_url: "https://docs.python.org/3/library/stdtypes.html#dict.keys",
    kind: "candidate", risk: "LOW", group: "cpu", impact_area: "CPU efficiency", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Use 'key in d' rather than 'key in d.keys()'.",
    limitations: "Assumes a built-in dict-like mapping; custom classes overriding keys() need review.",
  },
  COL002: {
    id: "COL002", core: true, family: "Collection", title: "Remove redundant list(d.keys()) copy",
    spec: "Python docs: list() accepts any iterable", spec_url: "https://docs.python.org/3/library/stdtypes.html#list",
    kind: "candidate", risk: "LOW", group: "memory", impact_area: "Memory efficiency", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Use list(d) instead of list(d.keys()).",
    limitations: "Only direct list(d.keys()) calls with literal .keys() are detected.",
  },
  BUI001: {
    id: "BUI001", core: true, family: "Precision", title: "Use 'is None' / 'is not None'",
    spec: "PEP 8: comparisons to singletons should use 'is'", spec_url: "https://peps.python.org/pep-0008/#programming-recommendations",
    kind: "candidate", risk: "LOW", group: "reliability", impact_area: "Reliability", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests"], suggested: "Compare to None with 'is' / 'is not'.",
    limitations: "Only direct binary comparisons ('==' / '!=') with one side the None literal.",
  },
  BUI002: {
    id: "BUI002", core: true, family: "Precision", title: "Replace type(x) == T with isinstance(x, T) candidate",
    spec: "Python docs: isinstance()", spec_url: "https://docs.python.org/3/library/functions.html#isinstance",
    kind: "candidate", risk: "MEDIUM", group: "reliability", impact_area: "Reliability", detection: "ast", transform: true, min_required_python: null,
    validation: ["tests", "semantic_review"], suggested: "Consider isinstance(x, T) — note isinstance also accepts subclasses, while type(x) == T does not.",
    limitations: "Not semantically identical for exact-type checks; requires review.",
  },
  LEG001: {
    id: "LEG001", core: true, family: "Legacy", title: "Removed 'imp' module",
    spec: "Python 3.12 removed the imp module (use importlib)", spec_url: "https://docs.python.org/3/whatsnew/3.12.html#removed",
    kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: false, min_required_python: null, removed_in: "3.12",
    validation: ["tests"], suggested: "Migrate to importlib (importlib.util / importlib.machinery).",
    limitations: "Import-based detection; dynamic __import__('imp') is not resolved.",
  },
  LEG002: {
    id: "LEG002", core: true, family: "Legacy", title: "Removed 'distutils' module",
    spec: "Python 3.12 removed distutils (use setuptools/packaging)", spec_url: "https://docs.python.org/3/whatsnew/3.12.html#removed",
    kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Dependency modernization", detection: "ast", transform: false, min_required_python: null, removed_in: "3.12",
    validation: ["tests"], suggested: "Replace distutils with setuptools or modern packaging metadata (pyproject.toml).",
    limitations: "Import-based detection; vendored/forked distutils shims need manual verification.",
  },
  ALLOC001: {
    id: "ALLOC001", core: true, family: "Immutable/Allocation", title: "Mutable default argument",
    spec: "Python FAQ: mutable default arguments are shared across calls", spec_url: "https://docs.python.org/3/faq/programming.html#why-are-default-values-shared-between-objects",
    kind: "review", risk: "MEDIUM", group: "reliability", impact_area: "Reliability", detection: "ast", transform: false, min_required_python: null,
    validation: ["tests", "semantic_review"], suggested: "Use a default of None and create the mutable object inside the function.",
    limitations: "Only literal [], {}, set(), list(), dict() defaults in function parameters are detected.",
  },
  LAZY001: {
    id: "LAZY001", core: true, family: "Lazy imports", title: "Lazy import candidate (explicit semantic review)",
    spec: "PEP 810 — Explicit lazy imports (Python 3.15) and __lazy_modules__ compatibility mechanism", spec_url: "https://peps.python.org/pep-0810/",
    kind: "review", risk: "MEDIUM", group: "startup", impact_area: "Startup latency", detection: "ast", transform: true, transform_min_python: "3.15", min_required_python: "3.15",
    validation: ["tests", "semantic_review"], suggested: "Review deferring this import: (1) Python 3.15 explicit 'lazy import' (2) compatibility-preserving __lazy_modules__ list (ignored by older interpreters) (3) function-level deferred import.",
    limitations: "Static usage heuristic. Importing a single symbol still executes the module when first used; side effects, registration, monkey patching and error timing must be reviewed. Never auto-applied.",
  },
  // ---- Browser additions ----
  ITER002: {
    id: "ITER002", core: false, family: "Iterator/Generator", title: "Consider enumerate() instead of range(len(...))",
    spec: "Python docs: enumerate()", spec_url: "https://docs.python.org/3/library/functions.html#enumerate",
    kind: "review", risk: "LOW", group: "maintainability", impact_area: "Maintainability", detection: "ast", transform: false, min_required_python: null,
    validation: ["semantic_review"], suggested: "Review using enumerate(sequence) instead of range(len(sequence)).",
    limitations: "Flags any for-loop over range(len(x)); some loops legitimately need only indices.",
  },
  LEG003: {
    id: "LEG003", core: false, family: "Legacy", title: "Removed standard-library module",
    spec: "PEP 594 and Python 3.12/3.13 removals", spec_url: "https://peps.python.org/pep-0594/",
    kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: false, min_required_python: null,
    validation: ["tests"], suggested: "Replace the removed module with a maintained third-party library or supported stdlib equivalent.",
    limitations: "Top-level import names from a curated removal table (3.12: smtpd, asyncore, asynchat; 3.13: PEP 594 modules); dynamic imports are not resolved.",
  },
  LEG004: {
    id: "LEG004", core: false, family: "Legacy", title: "Removed unittest.TestCase assertion alias",
    spec: "Python 3.12 removed deprecated unittest aliases", spec_url: "https://docs.python.org/3/whatsnew/3.12.html#removed",
    kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: false, min_required_python: null, removed_in: "3.12",
    validation: ["tests"], suggested: "Use the standard assertEqual/assertNotEqual/assertRaisesRegex/... names.",
    limitations: "Detects calls to the removed method names on any object; assumes a TestCase receiver.",
  },
  DEP001: {
    id: "DEP001", core: false, family: "Deprecated API", title: "datetime.utcnow()/utcfromtimestamp() deprecated",
    spec: "Python 3.12 deprecated datetime.utcnow() and utcfromtimestamp() (naive UTC)", spec_url: "https://docs.python.org/3/library/datetime.html#datetime.datetime.utcnow",
    kind: "review", risk: "MEDIUM", group: "maintainability", impact_area: "Reliability", detection: "ast", transform: false, min_required_python: null,
    validation: ["semantic_review"], suggested: "Use datetime.now(timezone.utc); naive UTC values change when migrating.",
    limitations: "Method-name based detection; receiver type is not resolved.",
  },
  PKG001: {
    id: "PKG001", core: false, family: "Packaging metadata", title: "pyproject.toml declares no requires-python",
    spec: "PEP 621 / packaging metadata: requires-python", spec_url: "https://packaging.python.org/en/latest/specifications/pyproject-toml/",
    kind: "review", risk: "LOW", group: "dependency", impact_area: "Dependency modernization", detection: "manifest", transform: false, min_required_python: null,
    validation: ["tests"], suggested: "Declare requires-python so installers enforce interpreter compatibility.",
    limitations: "Checks presence of a requires-python key in pyproject.toml only.",
  },
  // ---- Legacy names / Python 2 syntax (lexical fallbacks labelled heuristic) ----
  "BROWSER-PY2-PRINT": { id: "BROWSER-PY2-PRINT", core: false, family: "Legacy", title: "Python 2 print statement (syntax error in Python 3)", spec: "Python 3 porting: print function", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#print-is-a-function", kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "lexical", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Rewrite as a print() function call.", limitations: "Lexical heuristic (string/comment-aware); no AST available for Python 2 statement syntax." },
  "BROWSER-PY2-PRINT-REDIRECT": { id: "BROWSER-PY2-PRINT-REDIRECT", core: false, family: "Legacy", title: "print >> redirection syntax", spec: "Python 3 porting", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#print-is-a-function", kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "lexical", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use print(..., file=target).", limitations: "Lexical heuristic." },
  "BROWSER-PY2-EXCEPT": { id: "BROWSER-PY2-EXCEPT", core: false, family: "Legacy", title: "except X, name syntax", spec: "Python 3 porting: except syntax", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#pep-3110-exception-handling-changes", kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "lexical", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use 'except X as name:'.", limitations: "Lexical heuristic." },
  "BROWSER-PY2-RAISE": { id: "BROWSER-PY2-RAISE", core: false, family: "Legacy", title: "raise X, msg syntax", spec: "Python 3 porting: raise syntax", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#pep-3109-raising-exceptions-in-your-own-code", kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "lexical", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use 'raise X(msg)' or 'raise X from cause'.", limitations: "Lexical heuristic." },
  "BROWSER-PY2-NE": { id: "BROWSER-PY2-NE", core: false, family: "Legacy", title: "'<>' operator (removed in Python 3)", spec: "Python 3 porting", spec_url: "https://docs.python.org/3/whatsnew/3.0.html", kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "lexical", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use '!='.", limitations: "Lexical heuristic." },
  "BROWSER-PY2-BACKTICK": { id: "BROWSER-PY2-BACKTICK", core: false, family: "Legacy", title: "Backtick repr syntax (removed in Python 3)", spec: "Python 3 porting", spec_url: "https://docs.python.org/3/whatsnew/3.0.html", kind: "blocker", risk: "HIGH", group: "compatibility", impact_area: "Compatibility", detection: "lexical", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use repr(x).", limitations: "Lexical heuristic." },
  "BROWSER-PY2-HASKEY": { id: "BROWSER-PY2-HASKEY", core: false, family: "Legacy", title: "dict.has_key() (removed in Python 3)", spec: "Python 3 porting: has_key removal", spec_url: "https://docs.python.org/3/whatsnew/3.0.html", kind: "review", risk: "MEDIUM", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use 'key in d'.", limitations: "Method-name based detection on any object." },
  "BROWSER-COMPAT-XRANGE": { id: "BROWSER-COMPAT-XRANGE", core: false, family: "Legacy", title: "Legacy xrange() name (Python 2 builtin)", spec: "Python 3 porting: range is lazy", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#views-and-iterators-instead-of-lists", kind: "candidate", risk: "LOW", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: true, min_required_python: null, validation: ["tests", "semantic_review"], suggested: "Replace xrange with range (both lazy in Python 3).", limitations: "Assumes xrange is the Python 2 builtin, not a project-defined symbol." },
  "BROWSER-COMPAT-UNICODE": { id: "BROWSER-COMPAT-UNICODE", core: false, family: "Legacy", title: "Legacy unicode() name (Python 2 builtin)", spec: "Python 3 porting", spec_url: "https://docs.python.org/3/whatsnew/3.0.html", kind: "review", risk: "MEDIUM", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Replace with str(); review decoding/encoding semantics.", limitations: "Name-based heuristic; unicode may be project-defined." },
  "BROWSER-COMPAT-BASESTRING": { id: "BROWSER-COMPAT-BASESTRING", core: false, family: "Legacy", title: "Legacy basestring name (Python 2 builtin)", spec: "Python 3 porting", spec_url: "https://docs.python.org/3/whatsnew/3.0.html", kind: "review", risk: "MEDIUM", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: false, min_required_python: null, validation: ["semantic_review"], suggested: "Use str or (str, bytes) explicitly; semantics differ.", limitations: "Name-based heuristic." },
  "BROWSER-COMPAT-LONG": { id: "BROWSER-COMPAT-LONG", core: false, family: "Legacy", title: "Legacy long() name (Python 2 builtin)", spec: "Python 3 porting: int is arbitrary precision", spec_url: "https://docs.python.org/3/whatsnew/3.0.html", kind: "candidate", risk: "LOW", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: true, min_required_python: null, validation: ["tests"], suggested: "Replace long() with int().", limitations: "Assumes long is the Python 2 builtin." },
  "BROWSER-COMPAT-ITERITEMS": { id: "BROWSER-COMPAT-ITERITEMS", core: false, family: "Legacy", title: "Legacy .iteritems() method (Python 2)", spec: "Python 3 porting: dict views", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#views-and-iterators-instead-of-lists", kind: "candidate", risk: "LOW", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: true, min_required_python: null, validation: ["tests", "semantic_review"], suggested: "Replace .iteritems() with .items(); review mutation during iteration.", limitations: "Method-name heuristic on any receiver." },
  "BROWSER-COMPAT-ITERKEYS": { id: "BROWSER-COMPAT-ITERKEYS", core: false, family: "Legacy", title: "Legacy .iterkeys() method (Python 2)", spec: "Python 3 porting: dict views", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#views-and-iterators-instead-of-lists", kind: "candidate", risk: "LOW", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: true, min_required_python: null, validation: ["tests", "semantic_review"], suggested: "Replace .iterkeys() with .keys(); review mutation during iteration.", limitations: "Method-name heuristic on any receiver." },
  "BROWSER-COMPAT-ITERVALUES": { id: "BROWSER-COMPAT-ITERVALUES", core: false, family: "Legacy", title: "Legacy .itervalues() method (Python 2)", spec: "Python 3 porting: dict views", spec_url: "https://docs.python.org/3/whatsnew/3.0.html#views-and-iterators-instead-of-lists", kind: "candidate", risk: "LOW", group: "compatibility", impact_area: "Compatibility", detection: "ast", transform: true, min_required_python: null, validation: ["tests", "semantic_review"], suggested: "Replace .itervalues() with .values(); review mutation during iteration.", limitations: "Method-name heuristic on any receiver." },
});
export const RULE_LIST = Object.freeze(Object.values(RULES));
export function ruleById(id) { return RULES[id] || null; }
// Removed stdlib module tables (top-level import names). Conservative, documented in LEG003 limitations.
export const REMOVED_MODULES = Object.freeze({
  "smtpd": "3.12", "asyncore": "3.12", "asynchat": "3.12",
  "aifc": "3.13", "audioop": "3.13", "cgi": "3.13", "cgitb": "3.13", "chunk": "3.13", "crypt": "3.13", "imghdr": "3.13",
  "mailcap": "3.13", "msilib": "3.13", "nis": "3.13", "nntplib": "3.13", "ossaudiodev": "3.13", "pipes": "3.13", "sndhdr": "3.13",
  "spwd": "3.13", "sunau": "3.13", "telnetlib": "3.13", "uu": "3.13", "xdrlib": "3.13", "lib2to3": "3.13",
});
export const REMOVED_UNITTEST_ALIASES = Object.freeze(new Set([
  "assertEquals", "assertNotEquals", "assertAlmostEquals", "assertNotAlmostEquals", "assertRegexpMatches",
  "assertNotRegexpMatches", "assertRaisesRegexp", "failUnless", "failIf", "failUnlessEqual", "failIfEqual",
  "failUnlessAlmostEqual", "failIfAlmostEqual", "failUnlessRaises",
]));
export const FILTER_GROUPS = Object.freeze([
  { id: "all", label: "All" },
  { id: "safe", label: "Safe candidates" },
  { id: "review", label: "Review required" },
  { id: "blocker", label: "Compatibility blockers" },
  { id: "experimental", label: "Experimental opportunities" },
]);
