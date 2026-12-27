# Intake file formats

The files under `spec/` and `audit/` in a site, and what the intake commands write. A site made with `intake: new` has `spec/`; one made with `intake: rebuild` has `audit/` as well. The gates read these files and a rerun of a command merges into them, so they are part of [the public API](public-api.md).

[INTAKE.md](INTAKE.md) says why intake works this way and what each gate checks. The guides walk through it: [06](guide/06-intake-new-site.md) for a new site, [07](guide/07-rebuild.md) for a rebuild.

| files | written by | read by |
|---|---|---|
| [`spec/`](#spec) | people and agents; only a human approves | `check-spec.mjs`, `doctor.mjs`, and `check-parity.mjs` for `features.md` |
| [`audit/`](#audit) | `astro-kit audit`, except `README.md`, `findings.md` and the deciding cells of `url-map.md` | `check-parity.mjs`, `doctor.mjs`, `astro-kit check-map` |
| [`docs/decisions.md`](#docsdecisionsmd) | the owner's answers | `check-parity.mjs`, `doctor.mjs` |
| [`spec/references/`](#capture-files) | `astro-kit capture` and `astro-kit palette` | people and agents |

## spec/

`spec/README.md` in a site carries the rules of the folder: the three statuses, where approval lives, and what never renders.

### spec/sitemap.md

```markdown
---
status: draft          # draft | review | approved. Approval of the STRUCTURE: which routes exist.
approvedBy: ""
approvedOn: ""
source: []             # e.g. [spec/sources/narrative.md#L1-L40] or [audit/url-map.md]
---

# Sitemap

| route | kind | purpose | sections, never copy |
|---|---|---|---|
| `/` | page | Home | hero, closing-cta |
| `/contact/` | page | Contact details and the form | hero, form |
| `/privacy-policy/` | legal | Privacy policy | |
| `/terms/` | legal | Terms | |
| `/404/` | system | Not found, noindex | |
```

Grammar, binding for `check-spec.mjs` and `doctor.mjs`:

- A row is any table line whose first cell is a backticked path starting with
  `/`. Everything else in the file is prose.
- `route` is normalised to a leading and trailing slash (`/` stays `/`). Dynamic
  segments use Astro's syntax: `[slug]` matches one segment, `[...path]` any
  depth. Only `collection` rows may contain them.
- `kind` is one of:

| kind | approval comes from | built on production |
|---|---|---|
| `page` | `spec/content/<route>.md` front matter | only when approved |
| `collection` | each entry's own publish flag (`draft` in its schema); the pattern row itself needs no spec file | yes |
| `legal` | the legal content file: approved when `draftRoutes()` from `src/lib/build-config.mjs` does not list the route | only when approved |
| `system` | nothing: `/404/` and generic UI strings | yes |
| `lab` | nothing: design prototypes, see [workflows](INTAKE.md#new-site), step 7 | **never** |

- The spec path of a `page` row is derived, never typed: `/` is
  `spec/content/index.md`, `/about/` is `spec/content/about.md`, `/a/b/` is
  `spec/content/a/b.md`. A file whose name starts with `_` is never a route.
- The sections column describes a page to the people planning it. A build that
  turns "Programs" into three written programme cards has invented content.

### `spec/content/<route>.md`

```markdown
---
status: draft          # draft | review | approved
approvedBy: ""         # a named person; required when approved
approvedOn: ""         # YYYY-MM-DD; required when approved
source: []             # required when approved, at least one entry, see "Sources"
seo:
  title: ""            # the full <title> as shipped; required when approved
  description: ""      # required when approved
---

<!--
Notes for whoever builds the page. Never rendered.
-->

## hero

<!-- headline. source: spec/sources/narrative.md#L12 -->
Plan it once. Build it well. Keep it running.

<!-- cta, leads to /contact/ -->
- Talk to us

## unplaced

<!-- approved copy with no section yet; never rendered -->
```

Body grammar:

- One `##` heading per section, in page order. The heading text is the section
  id in lowercase kebab-case English and is never rendered.
- Everything outside an HTML comment is copy and renders verbatim. A comment
  directly above a block names its role in the source's own word (headline,
  subheadline, content, cta) and may carry `source:` for that block.
- A section with no copy under its heading renders nothing, and the build
  reports it as a gap. It is never a place to fill.
- `## unplaced` holds approved copy the source did not assign to a section. It
  never renders; a human moves each block into a section.
- Images are referenced by filename under `spec/assets/`, and alt text is copy.

**Statuses.** `draft`: being written. `review`: complete and in front of the
owner, usually on a branch preview. `approved`: a named human read it,
with a date. Only a human, or an agent writing down an approval the owner gave
in words, sets `approved`; the agent then records the owner as `approvedBy` and
the channel in `source`.

**Sources.** Each `source` entry is one of:

| form | example | the gate checks |
|---|---|---|
| a repo path, optionally with lines | `spec/sources/narrative.md#L12-L40`, `audit/pages/about-us.md` | the path exists |
| an owner answer | `owner: <name>, 2026-09-30, <channel>` | the prefix `owner:` and a date |

A rebuild page quotes `audit/pages/<slug>.md`. A new-site page quotes
`spec/sources/`. A line the owner dictated in chat is `owner:`.

### spec/drafts/

Copy an agent drafted at the owner's request, for sections the sources left
empty. It mirrors the `content/` path it targets and is never read by a build.

```yaml
---
status: draft          # draft | review. Never approved: approved copy lives in content/.
target: spec/content/about.md
draftedBy: ""          # e.g. Claude, at the request of <name>
draftedOn: ""          # YYYY-MM-DD
---
```

Each drafted section ends with a comment listing what it rests on (source
paths with lines) and what is still to confirm with the owner. To approve one,
move the section verbatim into its target, comments included, set the target's
`approvedBy` and `approvedOn`, and delete it from `drafts/`. Real people,
figures, prices, clients, legal text and collection entries are never drafted.

### spec/design.md

Sections, in order:

1. **Sources.** One row per reference: `| reference | what to take from it, in the owner's words | captured |`.
   The last cell points at `spec/references/<host>/` or `spec/references/moodboard/<file>`.
   A rebuild's first row is the live site itself, `audit/design/`.
2. **Directions.** Two or three named directions (A, B, C), each a short
   paragraph and the token rows it changes. Each direction gets a lab route
   ([workflows, new site](INTAKE.md#new-site), step 7).
3. **Tokens.** One table per group (colour, typography, spacing and radius,
   breakpoints, motion), columns fixed:

   ```
   | token | value | source | status | used for |
   ```

   `status` is `proposed`, `approved` or `rejected`. `source` names the
   measured file and the value in it (`spec/references/reference.example/index.tokens.json, h1 font-size 56px at 1440`)
   or the derivation (`derived: ink at 14% over white`). A value with no source
   is a guess, and the row says `guess` so it cannot pass as measured.
4. **Choices agreed.** A dated log of what the owner chose and between what.

The kit never edits this file. `astro-kit capture` and `astro-kit palette` print
ready-made rows with `status: proposed`; a human or agent pastes them. Approved
rows are copied into `src/styles/global.css` by hand, each with a one-line
comment naming its source row.

### spec/features.md

Four tables. The forms table is also read by
`check-parity.mjs`, so its columns are fixed:

```
| form | route | fields | required | delivers to | file inputs | replaces |
```

`route` is the normalised new route. `replaces` is empty on a new site; on a
rebuild it names the audited form it replaces as `<legacy path>#<form index>`
(`/kontak#0`), or `dropped: <decision id>`.

### spec/questions.md

```
| id | question | raised by | blocks | status | answer | answered by, on |
|---|---|---|---|---|---|---|
| Q1 | How many branches are open today? | spec/content/index.md, hero | launch | open | | |
```

`status` is `open`, `answered` or `n/a`. `blocks` is `launch`, a route, or
`nothing`. `raised by` names the spec file and section whose gap produced it.
Site-wide decisions (domain, account, CMS) stay in `docs/decisions.md`; this file
holds content gaps.

### spec/sources/, spec/references/, spec/assets/

- `sources/`: the owner's narrative as Markdown (converted with pandoc,
  markitdown or by hand), the original kept beside it. Cited by line, so the
  converted text is never reflowed after the first commit.
- `references/<host>/`: written by `astro-kit capture`, see [Capture files](#capture-files).
  `references/moodboard/`: images the owner supplied, one README row each
  (file, from whom, what they said they like about it).
  `references/palette/`: written by `astro-kit palette`, see [Palette files](#palette-files).
- `assets/`: logo, favicon source, photos. One README row each:
  `| file | what | source | licence | status |`. A photograph with an
  uncleared licence says so in `licence`.

## audit/

Everything here is written by `astro-kit audit` except `README.md`,
`findings.md` and the `action`, `target` and `decision` cells of `url-map.md`.
Generated files are never edited by hand: re-run the command. The audit is
committed so a cloud session can read the live site with no network.

```
audit/
  urls.json          the inventory
  MANIFEST.md        the inventory as tables for humans
  url-map.md         legacy path -> action -> target (rows merged, never overwritten)
  robots.txt         the live robots.txt, verbatim
  sitemaps/          every sitemap XML the crawl read, verbatim
  live/<slug>.html   raw HTML of every fetched page
  pages/<slug>.md    the page's main content, already in spec/content format
  design/            the same files `astro-kit capture` writes, for the live site's key pages
  cutover-check.md   written by `astro-kit check-map`
  findings.md        human findings, each backed by a file above
  README.md          what each file is and when to re-run
```

`<slug>` mirrors the path: `/` is `index`, `/partners/north` is `partners/north`
(nested directories), a trailing slash is dropped, and a path ending in
`.html`, `.php` or similar keeps its name with the extension replaced
(`/about.php` is `about.php.html` under `live/`).

### audit/urls.json

```ts
interface AuditFile {
  origin: string;                 // 'https://www.example.com'
  capturedAt: string;             // ISO timestamp
  kitVersion: string;             // the kit tag that ran
  crawl: {
    maxPages: number; fetched: number; truncated: boolean;
    seeds: string[];              // '/', robots Sitemap lines, sitemap paths tried
    userAgent: string;
  };
  urlShape: {                     // measured on up to 10 fetched pages
    canonical: 'slashed' | 'unslashed' | 'mixed';
    other: 'redirect' | 'same-200' | 'error' | 'unknown';   // what the other form answers
    samples: { path: string; status: number; location: string | null }[];
  };
  trackers: { host: string; kind: 'ga4' | 'gtm' | 'clarity' | 'meta_pixel' | 'other';
              ids?: string[];     // G-, UA-, GTM-, Meta Pixel, Hotjar and Clarity ids found in the pages
              pages: number }[];
  cookies: { host: string; name: string; pages: number }[];   // Set-Cookie names per responding host, never values
  nav: { label: string; href: string }[];                     // primary navigation of `/`: header nav, else the first nav
  urls: AuditUrl[];               // sorted by path
}

interface AuditUrl {
  path: string;                   // exactly as the live site spells it, query string excluded
  kind: 'page' | 'redirect' | 'file' | 'sitemap' | 'feed' | 'error' | 'disallowed' | 'query';
  status: number | null;          // null when not fetched
  location: string | null;        // for 3xx, as sent (absolute or relative)
  contentType: string | null;
  fetched: boolean;               // false for pages past maxPages (sitemap-listed or link-only), files, disallowed, query
  excluded?: boolean;             // under an --exclude prefix: inventoried, never fetched
  sources: string[];              // 'seed', 'sitemap:<file>', 'link:<from path>' (first 5)
  lastmod: string | null;         // from the sitemap when listed
  // present only for fetched HTML pages:
  title?: string;
  description?: string;
  canonical?: string | null;
  robots?: string | null;         // meta robots
  lang?: string | null;
  hreflang?: { lang: string; href: string }[];
  og?: { title?: string; description?: string; image?: string };
  jsonLdTypes?: string[];
  verification?: { name: string; content: string }[];   // google-site-verification, msvalidate.01 and any other *verif* meta
  h1?: string[];                  // every h1, trimmed text
  headings?: { level: number; text: string }[];   // h1 to h6 in document order
  forms?: AuditForm[];
  wordCount?: number;             // of the main content
  jsPagination?: boolean;         // a pager or load-more control with no real link (not a slider's bullets)
  widgets?: string[];             // inputs, selects and textareas outside every form: '<tag>[type=<t>] <name>'
  html?: string;                  // 'live/<slug>.html'
  text?: string;                  // 'pages/<slug>.md'
}

interface AuditForm {
  index: number;                  // position on the page, 0-based; '<path>#<index>' names it
  id: string | null;
  action: string;                 // resolved absolute URL; the page URL when absent
  method: 'get' | 'post';
  enctype: string;                // 'application/x-www-form-urlencoded' when absent
  postsTo: 'same-origin' | 'third-party' | 'none';
  postsToHost: string | null;
  fields: {
    name: string; type: string;   // input type, 'select', 'textarea'
    required: boolean;
    label: string | null;         // <label for>, wrapping label, aria-label, then placeholder
    // name: the name attribute; without one, wire:model*, x-model*, v-model*, then id (Livewire and JS forms)
    options?: string[];           // select, radio and checkbox groups
    nameFrom?: 'wire:model' | 'x-model' | 'v-model' | 'id';   // only when the input has no name attribute
  }[];                            // hidden fields: name and type only, value never stored (tokens, nonces)
  handler: 'native' | 'livewire' | 'js';   // livewire: wire:submit*; js: onsubmit, @submit, x-on:submit, v-on:submit
  purpose: 'search' | 'newsletter' | 'contact' | 'login' | 'unknown';   // heuristic, for the MANIFEST only
  group: string;                  // '<path>#<index>' of the first page (by path) with the same action, method and fields
}
```

### audit/MANIFEST.md

Generated, for humans. Sections: the crawl line (origin, date, fetched,
truncated or not); counts by kind and status; the measured URL shape, stated in
one sentence with its consequence under the kit ([Legacy URL shape](#legacy-url-shape)); a page table `| status | path | title | h1 | forms | words |`;
redirects `| path | status | location |`; **forms that need a decision**, every
form whose `postsTo` is `same-origin` (a server-side write a static site cannot
perform: a partner registration, for example), that has a file input, or
whose `handler` is not `native` (`submits through JS; the action attribute is not
where data goes`);
trackers found, with their ids, none of which the rebuild carries without consent;
ownership codes (`| name | content | on |`, the meta tags of `verification`, with a
reminder that file, DNS and analytics methods cannot be seen); the cookie names
each host set; URLs found only by links and absent from every
sitemap; broken links (4xx and 5xx reached by a link); URLs not visited, with
`--exclude` paths as kind `excluded`.

**Pages that need a look** lists every fetched page with an empty title, no h1,
JS-only pagination (later pages reachable only through script, so the crawl may
have missed them) or interactive widgets outside a form (a calculator or a filter
the forms list does not show). **Primary navigation** lists the menu labels of
`/` in order. Forms are grouped: identical forms (the same action, method and
field names and types; an absent action counts as the page itself) are one row,
named by `group`, with the number of pages and the first five paths. One
`spec/features.md` row naming the group in `replaces` covers every page
(the `forms` check in [INTAKE.md](INTAKE.md#62-scriptscheck-paritymjs---dist---production-rebuild-only)).

On a truncated crawl (`crawl.truncated`), the redirects, found-only-by-links,
ownership-codes and forms-that-need-a-decision sections open with `_partial: <n> inventoried URLs
were not fetched, so this list is incomplete. See url-map.md rows with decision
kit:unfetched._` and an empty list reads `_none among the <fetched> fetched
pages_`, never a bare `_none_`. A list from a partial crawl says nothing about
the pages that were not fetched.

### audit/url-map.md

The one plan for every legacy URL. `astro-kit audit` writes the rows; a human
decides the `action`, `target` and `decision` cells.

```markdown
# URL map

| legacy | status | action | target | decision | last seen |
|---|---|---|---|---|---|
| `/` | 200 | keep | `/` | | 2026-09-30 |
| `/about-us` | 200 | keep | `/about-us/` | | 2026-09-30 |
| `/portofolio/acme` | 200 | redirect | `/portfolio/acme/` | D14 | 2026-09-30 |
| `/sitemap_index.xml` | 200 | redirect | `/sitemap-index.xml` | kit:sitemap | 2026-09-30 |
| `/goals` | 301 | redirect | `/goals/2030/` | kit:legacy-301 | 2026-09-30 |
| `/files/profile.pdf` | - | pending | | | 2026-09-30 |
| `/old-campaign` | 200 | gone | | D15 | 2026-09-30 |
```

Grammar, binding for `astro-kit audit` and `check-parity.mjs`:

- A row is a table line whose first cell is a backticked path, with at least the
  first five cells; `last seen` may be missing, and the next audit fills it in.
  Rows count wherever they stand in the file, also after a blank line. A line
  whose first cell is a path but which has fewer cells, or no backticks, is an
  error in both readers, never skipped. A `|` inside a cell is written `\|`.
- `astro-kit audit` and `astro-kit check-map` also refuse what they would
  otherwise have to guess about: any other line in the map table, and a path row
  in a code fence, an HTML comment or a table with another header.
- `legacy` is the path exactly as audited, one row per path. `status` is the
  audited HTTP status, or `-` when not fetched. `last seen` is the date of the
  latest audit that listed the path.
- `action` is one of:

| action | meaning | parity requires |
|---|---|---|
| `keep` | the page lives on at `target` | `target` is built |
| `redirect` | an exact 301 in `public/_redirects` from `legacy` to `target` | the rule exists, is 301, `target` is built |
| `gone` | deliberately not carried over; answers 404 | not built, not redirected, `decision` names a row in `docs/decisions.md` |
| `pending` | not decided | fails on production |

- `target` is a normalised new path: a page path with a trailing slash, or a
  file path with an extension (`/sitemap-index.xml`, `/files/profile.pdf`).
- `decision` names who or what decided: a `docs/decisions.md` row id, or a
  `kit:<reason>` for a default the kit applied. A human replacing a default
  writes the decision id.

**Defaults the audit writes for a new row** (never for an existing one):

| audited as | default |
|---|---|
| HTML page, 200, lowercase ASCII path | `keep`, target is the path with a trailing slash |
| HTML page whose path ends in `.html`, `.htm`, `.php`, `.asp` or `.aspx` | `redirect` to the path without the extension, slashed, `kit:extension` |
| HTML page with uppercase or non-ASCII characters in the path | `pending`: renaming it is a decision |
| same-origin 3xx whose location maps to a `keep` row | `redirect` to that row's target, `kit:legacy-301` |
| other 3xx | `pending` |
| sitemap XML (any path the crawl read as a sitemap) | `redirect` to `/sitemap-index.xml`, `kit:sitemap` |
| page not fetched (past `--max-pages`), in a directory of 8 or more pages where at least one sibling was fetched with a 200 | `keep`, `kit:collection-sample`: the fetched siblings stand for it; `status` is `-` |
| page under an `--exclude` prefix (never fetched, on purpose) | `pending`, `kit:excluded`; `status` is `-` |
| any other page not fetched (sitemap-listed or found only by a link) | `pending`, `kit:unfetched`; `status` is `-`. Its forms and redirects are unknown, so keep is not a default |
| document file linked from a page (pdf, doc, docx, xls, xlsx, ppt, pptx, zip) | `pending`: keep means copying it into `public/` at the same path |
| feed (`/feed/`, `*.rss`, `*.atom`) | `pending` |
| 4xx and 5xx, disallowed, query-string URLs, images | no row; listed in MANIFEST.md only |

A directory is the parent of the path (`/blog/a/` is in `blog`); a top-level page
such as `/goals` is a group of its own, so a flat set of structural pages is never
mistaken for a collection. A `kit:unfetched` row is recomputed on the next run, so
fetching the page turns it into an ordinary `keep`.

**Merge on re-run.** Rows are matched by `legacy`. An existing row keeps its
`action`, `target` and `decision`, except a `pending` row, which is recomputed.
`status` and `last seen` are refreshed for every path the new crawl saw. A new
path is appended with its default. A path the new crawl did not see keeps its
row and its old `last seen`, so it stays visible. Rows are sorted by `legacy`.
Prose outside the table is preserved, and rows found in a second table move into
the first. A row that cannot be read, or a second row for the same path, stops
`audit` before it crawls and `check-map` before it requests anything: skipping
the row would bring the path back with its default and lose the decision.

#### Legacy URL shape

The kit builds directory format with a trailing slash
(`.claude/rules/url-shape.md`). A kept legacy path without the slash is
answered by Cloudflare's `html_handling` with a **307** to the slashed form, not
a 301, and that is not configurable. An exact `/path /path/ 301` rule in
`public/_redirects` answers first; `check-parity.mjs` requires one per kept
unslashed path (`slash-301`, PARITY) and prints the lines in its paste block.
The rule worked under `wrangler dev`; **it has not yet been verified on a real
deploy** ([INTAKE.md, section 10](INTAKE.md#10-not-established-and-deliberately-left-out)). Until it is, `docs/decisions.md` row 21 still records the
307 as the fallback the owner accepts. A site that must keep unslashed URLs exactly, with
`build.format: 'file'`, is not supported; the same section says why.

### `audit/pages/<slug>.md`

The page's main content in the spec/content format, so moving it into
`spec/content/<route>.md` is a copy and a review, never a retype.

```markdown
---
status: draft
source:
  - audit/live/about-us.html
seo:
  title: "<the live <title>, verbatim>"
  description: "<the live meta description, verbatim>"
---

<!-- captured from https://www.example.com/about-us on 2026-09-30 -->

## hero

<!-- h1 -->
About Us

## our-story

<!-- h2 -->
Our Story

Paragraph text as Markdown, verbatim.
```

Main content is the first of `main`, `[role=main]`, `article`, or `body` with
`header`, `nav`, `footer`, `aside`, `form`, `script`, `style` and `noscript`
removed. Cloudflare email protection (`[email protected]` with a `data-cfemail`
payload) is decoded back to the address a reader sees, and an anchor to
`/cdn-cgi/l/email-protection` becomes `mailto:`; no `/cdn-cgi/` path is ever a
crawl candidate. Banner images are dropped: an image with an explicit empty
`alt`, a banner file name, or inside an element whose id or class names a
banner, slider or carousel. Converted with turndown (GFM tables kept). Sections split at every
`h2`; everything before the first `h2` goes under `## hero`. Section ids are
the kebab-case of the `h2` text (ASCII-folded, deduplicated with `-2`), and
the heading text itself is kept as a line under a `<!-- h2 -->` comment. Forms
are not included; they live in `urls.json`.

### audit/cutover-check.md

Written by `astro-kit check-map`: one row per checked row of `url-map.md`. A row
that was not checked, because of `--max-pages` or `--include`, is absent, and the
line above the table counts them. The cutover is proven only when that line says
`All rows pass.`

| column | holds |
|---|---|
| `legacy`, `action` | copied from `url-map.md` |
| `expected` | what the action asks for, see the table in [INTAKE.md](INTAKE.md#52-astro-kit-audit-and-astro-kit-check-map) |
| `got` | what the origin answered |
| `ok` | `yes` when the two agree, `NO` when they do not |
| `checked on` | the date of the run that asked. A row outside an `--include` slice keeps its earlier result and date while its action and target are unchanged |

## docs/decisions.md

A table whose rows start `| <number> | question | status | answer |`. Other files cite a row by its number, as `24` or `D24`, and a citation counts only while that row exists and its answer cell is not empty.

An answered row can waive a head tag the rebuild loses, with `dropped:` in backticks: `dropped: <code>`, or `dropped: <what> <legacy path>` as the finding prints it (`dropped: logo /`). A final `*` covers a prefix (`dropped: share-image /blog/*`).

## Capture files

Written by `astro-kit capture`, and by `astro-kit audit` into `audit/design/`.

Default output: `spec/references/<host>/`, `<host>` being the hostname without
a leading `www.`. Per page (`<page>` is `index` for `/`, otherwise path
segments joined with `--`):

| file | what |
|---|---|
| `<page>@<width>.jpg` | full-page screenshot, JPEG quality 80, one per width (skipped with `--no-screens`) |
| `<page>.tokens.json` | the measurements below, both widths in one file |
| `tokens.md` | regenerated from every `*.tokens.json` in the host directory: palette, fonts, type scale, spacing, radius, outline and meta tables, then ready-to-paste `design.md` rows with `status` `proposed` |
| `capture.json` | provenance, appended per run: URL, time, browser version, user agent, viewport, what was dismissed |

`<page>.tokens.json`:

```ts
interface TokensFile {
  url: string; host: string; path: string; capturedAt: string; browser: string;
  widths: Record<string, WidthTokens>;   // keys '390', '1440'
}
interface WidthTokens {
  meta: { title: string; description: string | null; canonical: string | null; lang: string | null;
          themeColor: string | null; ogImage: string | null; generator: string | null };
  outline: { level: number; text: string }[];                 // h1 to h6 in order
  background: string;                                          // body, resolved through transparent ancestors, hex
  colors: { hex: string; alpha: number; count: number;
            props: ('color' | 'background-color' | 'border-color')[];
            samples: string[];                                 // up to 4 short selectors
            contrastOnBackground: number }[];                  // sorted by count; fully transparent ignored
  fonts: { family: string; weights: number[]; count: number;
           source: 'google' | 'self-hosted' | 'system' | 'unknown'; href: string | null }[];
  type: Record<'body' | 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'small' | 'button',
               { family: string; size: number; lineHeight: number | null; weight: number;
                 letterSpacing: number | null; color: string } | null>;   // px, first visible match
  typeScale: { size: number; count: number }[];                // font-size of text-bearing elements
  spacing: { containerMaxWidth: { value: number; count: number }[];
             sectionPaddingY: { value: number; count: number }[];   // full-width blocks, px
             gap: { value: number; count: number }[] };
  radius: { value: string; count: number }[];
  buttons: { text: string; background: string; color: string; radius: string;
             paddingY: number; paddingX: number; fontSize: number; fontWeight: number }[];  // up to 5
  links: { color: string; decoration: string };
}
```

## Palette files

Written by `astro-kit palette`, by default into `spec/references/palette/`.

| file | what |
|---|---|
| `<name>.palette.json` | the data below |
| `<name>.palette.md` | swatch table (hex, share, OKLCH, contrast on white and on black, role), contrast pairs, and ready-to-paste `design.md` rows with `status` `proposed` |
| `<name>.swatch.png` | the swatches drawn as an image, so a visual choice is offered with a picture |

```ts
interface PaletteFile {
  name: string; createdAt: string;
  images: { file: string; width: number; height: number; sampled: number }[];
  colors: { hex: string; share: number;                 // 0..1 across all images
            oklch: { l: number; c: number; h: number };
            contrast: { white: number; black: number };
            perImage: Record<string, number>;            // file -> share
            role: 'background-candidate' | 'ink-candidate' | 'accent-candidate' | null }[];
  pairs: { fg: string; bg: string; ratio: number; passes: 'AA' | 'AA-large' | 'none' }[];
}
```

Roles are candidates only: the lightest colour with a share over 15 percent,
the darkest, and the highest-chroma colour whose contrast on the background
candidate is at least 3:1.
