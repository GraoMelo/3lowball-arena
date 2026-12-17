# Vendored Python parser — @lezer/python (MIT)

Local, pinned, statically bundled Python grammar used by Drill Bit (H69). No network is used at
runtime and no WASM/eval is required (the bundle is plain ES2020 JavaScript), so the existing CSP
does not need `wasm-unsafe-eval`.

| Package | Version | License | File |
|---|---|---|---|
| `@lezer/python` | 1.1.22 | MIT | `LICENSE-python.txt` |
| `@lezer/lr` | 1.4.14 | MIT | `LICENSE-lr.txt` |
| `@lezer/common` | 1.5.7 | MIT | `LICENSE-common.txt` |
| `@lezer/highlight` | 1.2.5 | MIT | `LICENSE-highlight.txt` |

Bundle: `python-parser.mjs` — 90,002 bytes, SHA-256
`0f6d0b8a627a9d02c9a3798949c2c22b4a010c0064ec48b9c6725d63ed85e747`.

Exports only `parser` from `@lezer/python`. Built locally from npm packages with:

```
npm i @lezer/python@1.1.22 esbuild
echo 'export { parser } from "@lezer/python";' > entry.mjs
npx esbuild entry.mjs --bundle --format=esm --minify --target=es2020 --outfile=python-parser.mjs
```

The wrapper `assets/js/python-parser.mjs` adds same-length, span-preserving preprocessors
(PEP 810 lazy imports, PEP 750 t-strings, bare-yield / with-as tuple / match-case fallback recovery)
and records these limitations in `PARSER_INFO`. The grammar is error-tolerant and is **not** a
CPython compile oracle; runtime compatibility remains untested in the browser.
