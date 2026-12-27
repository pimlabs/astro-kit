# Features

What the site must do beyond showing text. Every row is a decision the owner
made, so a row with nothing behind it stays out.

## Forms

The columns are fixed: `bun run gate` reads this table.

`route` is the new route. `replaces` is empty on a new site. On a rebuild it
names the audited form the row replaces as `<legacy path>#<form index>` (for
example `/kontak#0`, the numbers are in `audit/MANIFEST.md`). The same form on
many pages (a footer newsletter) is one group in `audit/MANIFEST.md`, named after
its first page; naming that group covers every page. A form that is not
carried over is written `dropped: <decision id> (<legacy path>#<form index>)`,
with the decision recorded in `docs/decisions.md`.

| form | route | fields | required | delivers to | file inputs | replaces |
|---|---|---|---|---|---|---|

## Interactive pieces

Filters, calculators, sliders, maps: anything that needs script on the page.

| piece | route | behaviour | replaces |
|---|---|---|---|

## Collections

Repeating content with its own pages, such as posts or team members.

| collection | route pattern | fields | how many at launch | source |
|---|---|---|---|---|

## Embeds

Third-party content the page loads, each of which needs a consent decision.

| embed | route | provider | consent needed |
|---|---|---|---|
