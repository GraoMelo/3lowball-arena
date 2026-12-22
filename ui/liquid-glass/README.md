# 3lowball Liquid Glass build

Actual `@liqui-design/glass` surfaces, bundled with React and hosted from
`assets/vendor/liqui/`. No runtime CDN. Only decorative layers belong to React;
existing controls and analysis/export engines retain their native behavior.

## Build

From this directory, with Node 22+ and npm:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
```

Installation downloads the locked dependencies. Building and local analysis do
not need a network connection. Commit the source, lockfile, generated bundle,
license notices and provenance together. CI reproduces the bundle and rejects
differences. `.gitattributes` keeps hashed files LF on every platform.

From the repository root, run the integrity gate and each `tests/*.test.mjs`:

```sh
node tests/liquid-glass.test.mjs
```

## Real-browser checks

Chrome must already be installed; this command does not download browsers.
Stage the site into a **new directory outside the repository**:

```sh
python scripts/stage_pages.py /absolute/new/staging-directory
```

Set `GLASS_EVIDENCE_DIR` to a directory outside the repository, then run from
this directory:

```sh
node smoke.mjs /absolute/new/staging-directory
```

The test starts/stops a loopback-only server, blocks outbound traffic and records
screenshots, downloads and a JSON result. It exercises desktop/phone routing,
keyboard controls, the mobile menu, material preferences, real local analysis and
share export. Reduced transparency and absent browser capabilities use explicitly
injected signals; they do not certify Safari, Firefox or physical devices.
