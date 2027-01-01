# Arena maintenance mode (Coming soon)

> Current production state (2027-01-01): the deploy workflow does **not**
> pass `--maintenance`; the complete Arena is published. This document
> describes the reversible pause mode, available on demand.

While the Arena is paused, the GitHub Pages workflow stages **only** the
Coming soon page:

- `index.html` and an identical `404.html`
- `.nojekyll`

The full application sources remain intact in this repository. The switch is
explicit staging in `scripts/stage_pages.py`:

```bash
# Maintenance artifact (what the deploy workflow builds)
python scripts/stage_pages.py /path/to/new-output --maintenance

# Normal full Arena artifact (local development / tests)
python scripts/stage_pages.py /path/to/new-output
```

## Reopening (not executed as part of the pause)

Reopen by reverting the single maintenance commit on `main`, then redeploy:

```bash
git revert <maintenance-commit-sha>
git push origin main   # requires explicit authorization
```

Equivalently, remove `--maintenance` from the staging step in
`.github/workflows/pages.yml`. Do not reopen until the Arena review branch
is approved and tested locally (see the cases pilot branch).
