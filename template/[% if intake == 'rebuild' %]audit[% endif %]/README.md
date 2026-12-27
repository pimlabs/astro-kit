# audit/

The inventory of the live site this one replaces, and the plan for every URL on
it. It is committed so a session with no network and no browser can read the
old site.

| file | what | written by |
|---|---|---|
| `urls.json` | Every URL found, with status, redirects, titles, headings, forms and the URL shape | `astro-kit audit` |
| `MANIFEST.md` | The same inventory as tables for a human: forms that need a decision, trackers, URLs found only by links, broken links | `astro-kit audit` |
| `url-map.md` | One row per legacy URL: keep, redirect, gone or pending | rows by `astro-kit audit`, decisions by a person |
| `robots.txt`, `sitemaps/` | The live robots.txt and every sitemap the crawl read, verbatim | `astro-kit audit` |
| `live/<slug>.html` | Raw HTML of every fetched page | `astro-kit audit` |
| `pages/<slug>.md` | The main content of each page, already in `spec/content` format | `astro-kit audit` |
| `design/` | Screenshots and measured styles of the key pages: the parity baseline | `astro-kit audit` |
| `cutover-check.md` | The proof after cutover that no indexed URL was lost | `astro-kit check-map` |
| `findings.md` | What a person found in the evidence above | by hand |

## Rules

- Generated files are never edited by hand. Re-run the command instead.
- In `url-map.md` only the `action`, `target` and `decision` cells are human.
  Prose outside the table is kept.
- `astro-kit audit` re-run merges: a row with a decision keeps it, a new URL
  arrives as `pending` or with its default, a URL the new crawl did not see
  stays visible with its old `last seen`.
- Re-run the audit before cutover, after the content freeze is agreed.

```sh
astro-kit audit                  # inventory the legacy_url from .astro-kit.yml
astro-kit check-map              # after cutover: prove the map against the live host
bun run check:parity             # the redirect map against public/_redirects
bun run build && bun run gate    # and against dist/
```
