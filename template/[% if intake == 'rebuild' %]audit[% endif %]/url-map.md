# URL map

The one plan for every legacy URL. `astro-kit audit` writes and refreshes the
rows. A person decides the `action`, `target` and `decision` cells.

- `keep`: the page lives on at `target`. `bun run gate` requires `target` to be built.
- `redirect`: an exact 301 in `public/_redirects` from `legacy` to `target`.
  The rule must exist and `target` must be built.
- `gone`: deliberately not carried over, answers 404. It must not be built or
  redirected, and `decision` names a row in `docs/decisions.md`.
- `pending`: not decided yet. A pending row fails production.

`target` is a normalised new path: a page path with a trailing slash, or a file
path with an extension. `decision` is a `docs/decisions.md` id, or `kit:<reason>`
for a default the audit applied. A person replacing a default writes the id.

| legacy | status | action | target | decision | last seen |
|---|---|---|---|---|---|
