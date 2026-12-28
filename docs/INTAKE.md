# Intake: how approved content reaches a site

Why the intake layer is built the way it is: its principles, the two paths, the
commands and the gates. The file formats are in
[intake-formats.md](intake-formats.md), the walk-throughs in guides
[06](guide/06-intake-new-site.md) and [07](guide/07-rebuild.md).

Intake is everything that happens before a page is worth building, and the
gates that keep unapproved text off production afterwards. It covers two paths:

| path | the owner brings | the site ends up with |
|---|---|---|
| **new** | a content narrative, visual references (images, moodboards, screenshots), reference websites from the same field | an approved structure (`spec/sitemap.md`), approved page specs (`spec/content/`), measured design directions (`spec/design.md`), and a build that ships only approved content |
| **rebuild** | a live site on WordPress, Statamic or anything else | a full inventory of the live site (`audit/`), a redirect map in which no indexed URL is lost (`audit/url-map.md`), parity gates, and the live content moved into page specs or Keystatic entries |

It generalises what three earlier sites proved, and only what they share. A new
site gave spec/ as the source of truth, approval in front matter, drafts kept
apart, measured reference tokens and the dist leak checks. A rebuild gave the
preflight capture into `audit/`, computed styles at 390 and 1440, corrections
measured rather than remembered, URLs kept identical and forms read from the
captured HTML. A WordPress migration gave indexed URLs kept or 301'd exactly in
`public/_redirects`, legacy sitemap paths redirected, detail-page H1s verified
against the live site, and the never-invent rule with gaps reported to the owner.

---

## 1. Principles

1. **Never invent content.** Every sentence in `spec/content/` quotes the
   narrative, the audit, or a named owner answer, and says which. A fact with
   no source becomes a row in `spec/questions.md`, never a plausible sentence.
   Drafting on the owner's request is allowed, and drafted text lives in
   `spec/drafts/` until a human moves it.
2. **Approval lives in one place.** A route's approval is the `status` field in
   the front matter of its own spec file, and nowhere else. `approved` means a
   named human read it.
3. **Measured, not guessed.** A design token, a URL, a form field or an H1 comes
   from a file the kit captured, and names that file. A screenshot is for
   looking; a value comes from a computed style.
4. **Heavy tooling lives in the kit, never in a site.** Playwright, HTML
   parsing and image decoding are kit dependencies used by `astro-kit capture`,
   `audit` and `palette` on the laptop. A site gains no dependency from intake.
   What the commands write is committed, so a cloud session reads it with no
   network and no browser.
5. **Proposed never applies itself.** Nothing the kit measures is written into
   `src/styles/global.css`, `src/data/` or `public/_redirects`. A human, or an
   agent acting on a recorded approval, applies it.
6. **Gates are small and never weakened to pass.** Two managed scripts with no
   dependencies. A failing gate is fixed at the cause, never by editing the
   gate, and never by writing a redirect or a status to make a line go green.
7. **Strict when it is public.** The gates report on every build and fail only
   when a build is headed for the real hostname. Branch previews are where the
   owner reads drafts, so drafts must be able to render there.

---

## 2. The flow

```
                 NEW                                         REBUILD
  narrative   references   reference sites             live site (legacy_url)
      |            |              |                             |
  spec/sources  astro-kit       astro-kit                  astro-kit audit
                palette         capture                         |
      |            \              /                  audit/urls.json, live/, pages/,
      |          spec/references/<host>/             design/, MANIFEST.md, url-map.md
      |                   |                                     |
      +------> spec/sitemap.md  (approved structure) <----------+  keep / redirect / gone
      +------> spec/content/<route>.md  draft -> review -> approved  <-- audit/pages/*.md
               spec/design.md   PROPOSED -> prototypes (lab routes) -> approved -> global.css by hand
               spec/features.md, spec/questions.md
                          |
          pages read approved copy (src/data, Keystatic, src/content)
                          |
   bun run check   ->  check:spec  (+ check:parity)        source only, before the build
   bun run build   ->  bun run gate                        over dist/, report or --production
                          |
   preview/ branch: report, drafts visible   main with route_mode != none: strict, blocks deploy
```

The launch step is the one that turns the gates strict: `astro-kit update --set
route_mode=...`. For a rebuild that is also the cutover, so the cutover itself
cannot deploy until parity passes.

---

## 3. Questions

The questions `intake` and `legacy_url` are in
[reference/questions.md](reference/questions.md). Two choices need a reason:

- **`intake` defaults to `none`.** `update` gives an unanswered new question its
  default, so an existing site must not grow gates it never asked for. The skill
  and the guides pass `--set intake=new` or `--set intake=rebuild` explicitly.
- **`route_mode` defaults to `none` while intake is on**, even when `site_host` is
  set. The first deploys go to the Worker's `workers.dev` name (noindex by
  `_headers`), so previews exist while copy is still in review, and for a rebuild
  the live domain keeps serving the old site. Launch, or cutover, is the explicit
  `astro-kit update --set route_mode=custom_domain` (or `zone_route` when the
  hostname already has a record).

---

## 4. Site files

`spec/` and `audit/` are starter files: `new` writes the skeletons once, and they
belong to the site. The two gate scripts and `.claude/rules/intake.md` are managed.
[reference/files.md](reference/files.md) lists every path and the answer that
brings it. None of them carries a template tag; only the directory or file name is
conditional.

**Where approved copy goes at runtime.** Pages never read `spec/` directly. An
approved spec is transferred verbatim into the place the site already reads:
a Keystatic singleton JSON under `src/data/`, a collection entry under
`src/content/`, or, for strings no editor will change, the page itself. After
launch the Keystatic entry is the live copy and editors change it there; the
spec stays as the record of what was approved. Reading `spec/content/`
in place through a glob loader is deliberately not offered: with
Keystatic on, two runtime sources for one string would drift. The gates work on
`dist/` and do not care where a page read its text.

---

## 5. Commands

`capture`, `audit`, `check-map` and `palette` run from the kit, never from a site.
Their flags and exit codes are in [reference/cli.md](reference/cli.md).

Shared behaviour:

- **Argument parsing.** Each subcommand parses its own arguments in
  `src/intake/args.ts`, apart from the engine's flags.
  Unknown options are a usage error. `<command> --help` prints the command's
  part of `astro-kit help`.
- **Where it writes.** With no `--out`, the current directory must be a site
  root (holds `.astro-kit.yml`), and output goes to the defaults below.
  Outside a site, `--out` is required. Nothing outside the output directory is
  written, and nothing is ever committed.
- **Browser.** `playwright-core`, not `playwright`, because it never downloads a
  browser on install. It runs with `chromium.launch({ headless: true })`,
  always headless, never a browser MCP tool. When `CHROME_PATH` names an
  existing file, that executable is launched instead of playwright-core's own
  download, as in a Claude Code cloud image. When no browser is installed the
  command exits 1 with: `astro-kit: no headless Chromium for playwright-core
  1.63.0. Install it once: bunx playwright-core install chromium-headless-shell`.
  Viewports use device scale factor 1 so one image pixel is one CSS pixel. Every
  browser and page is closed in a `finally`.
- **Politeness, per host, not configurable downward.** At most 2 requests in
  flight, at least 500 ms between request starts, `redirect: 'manual'` so a
  redirect is recorded rather than followed, 30 s timeout, a `User-Agent` of
  `astro-kit/<version> (+site rebuild inventory)`, `robots.txt` Disallow rules
  honoured for `*` and for that agent. Never submits a form, never follows a
  link whose path matches `/(wp-admin|wp-login|admin|login|logout|signin|signout|cart|checkout|account)(/|$|\.)`
  or whose query contains `logout`, `action=` or `replytocom`.
- **Output.** Progress lines prefixed `astro-kit: `, one final summary line.
- **Exit codes.** 0 done; 1 usage or precondition error (no browser, not a
  site, unreachable origin); 2 finished with attention items (for `audit`: a
  truncated crawl, a URL with no response, a 5xx, a 4xx listed by a sitemap or
  robots.txt; for `check-map`: a mismatch or
  unchecked row). A 4xx reached only by a
  link is the live site's broken link: MANIFEST.md lists it, and it is no reason
  to exit 2. Matches `update`'s meaning of 2.

### 5.1 `astro-kit capture`

Measures reference pages. Up to 20 URLs per run; pages of one host are visited
one at a time with the politeness gap, at most two hosts at once.

What it writes: [Capture files](intake-formats.md#capture-files).

Before each screenshot the page is scrolled to the bottom in steps (lazy images
and scroll reveals load), then back to the top, then fonts are awaited. A
full-page screenshot resizes the viewport, and sites listening for `resize` can
move a slider mid-capture; the README says so.
Unless `--no-dismiss`, one banner button is clicked so the screenshot is not
covered, and the choice is recorded in `capture.json` with its `kind`. A capture
must not grant a third party's tracking consent, so a reject-like button
(`/^(reject all|reject|decline|necessary only|only necessary|deny|tolak)$/i`)
inside an element whose id or class matches `/cookie|consent|gdpr|banner/i` wins;
an accept-like button (`/^(accept|accept all|agree|allow all|ok|got it|terima|setuju)$/i`)
in such an element is clicked only when the banner has no reject button. If the
click navigates, the capture waits for the new page and measures again
(up to twice more) instead of failing. After the scroll, an **open modal** is
looked for before measuring and the screenshot: an open `dialog`, an
`aria-modal` or dialog role, or a modal or popup class covering a quarter of the
viewport, or any fixed element covering most of it. Unless `--no-dismiss`, its
close control (aria-label or text close, tutup, x, no thanks) is clicked, else
Escape is pressed. `capture.json` records `modal` per width as
`{ selector, closed }`, and a modal still open adds a note that the screenshot
shows it. Nothing else on the page is hidden or restyled. `--no-dismiss`
clicks nothing at all, and still reports the modal.

**Body size guard.** A root of 62.5% leaves an unstyled body at 10px while every
paragraph sets its own size. When the body's computed size is under 12px, the
`body` type is read from the first visible paragraph instead, and a note in
`capture.json` gives both sizes. A host where every URL fails leaves no directory behind.

### 5.2 `astro-kit audit` and `astro-kit check-map`

**Inventory mode.** `<url>` defaults to `legacy_url` from `.astro-kit.yml`;
`--out` defaults to `audit/`. `--max-pages` (default 300) caps page fetches; a
Claude session running under the 60-page rule passes `--max-pages 60`.
`--capture` (default 6, 0 disables) is how many pages also get the `capture`
treatment into `audit/design/`: `/` first, then the most wordy page of the
largest collection (its typography is not the landing page's), then the
shallowest path of each distinct first segment. A page whose capture fails is
replaced by the next candidate, so `--capture n` yields n pages whenever n exist;
the summary line says `captured k of n`. `--include` restricts discovery to path
prefixes. `--exclude` skips fetching a prefix but keeps its paths: each is
inventoried with `excluded: true` and gets a `pending` url-map row with
`kit:excluded`, because a legacy URL left out of the map would be lost at cutover.
An excluded page does not make the crawl truncated.

Order of work:

1. Fetch `robots.txt`; seeds are `/`, its `Sitemap:` lines, then the first that
   answers 200 of `/sitemap.xml`, `/sitemap_index.xml`, `/wp-sitemap.xml`.
   Sitemap indexes are followed; every `<loc>` on the origin becomes a URL with
   `sources: ['sitemap:<file>']` and its `lastmod`.
2. Sample the whole site under the cap, not the first lines of the sitemap.
   The pick order is: `/`; then paths the previous `urls.json` recorded as
   `fetched: false`; then round-robin over crawl groups (the parent directory of
   a path, a top-level page being a group of its own), shallowest groups first, so
   every group gives its first member before any gives a second. A group of 8 or
   more pages is a collection and is held to 3 samples until every other path has
   been fetched. Same-origin links found on fetched pages (nav, footer, in-page)
   join the same order, so a page only a link reaches competes at the front and
   not behind the whole sitemap. Pages beyond the cap are still inventoried,
   `fetched: false`, whether the sitemap or a link found them.
   A re-run does not erase an earlier run: a page fetched before that this run
   did not fetch, and every row outside an `--include` prefix, are carried over
   from the previous `urls.json` unchanged.
3. For each fetched HTML page: `live/<slug>.html`, `pages/<slug>.md`, and the
   `AuditUrl` fields. Document links are inventoried without fetching.
4. The URL-shape probe: for up to 10 fetched pages, one manual-redirect GET of
   the other slash form.
5. `--capture` pages through the capture module into `design/`.
6. Write `urls.json`, `MANIFEST.md`, `sitemaps/`, `robots.txt`, and merge
   [url-map.md](intake-formats.md#auditurl-mapmd).

Exit 2 when the crawl was truncated (a page left unfetched that was not
excluded), a URL had no response, answered 5xx, or a sitemap-listed URL answered
4xx; the summary line names each. A link-only 404 is reported, not an exit 2. To
reach a section a capped crawl skipped, run again with `--include <prefix>`.

**Check-map mode**, the cutover proof. Reads `audit/url-map.md` and requests
each row's `legacy` path against `<origin>` (default `https://<site_host>`),
manual redirects, same politeness, capped by `--max-pages` (default 300).
`--include <prefix>` checks only the rows under it, so a map larger than the cap
is checked in slices: a row outside the slice keeps its result from an earlier
run while its action and target are unchanged, dated in the last column. Writes
`audit/cutover-check.md`, a table `| legacy | action | expected | got | ok | checked on |`,
and exits 2 on any mismatch or any row with no result yet. Expected:

| action | ok when |
|---|---|
| `keep` | 200; or a 301, 307 or 308 whose location is exactly `target`, and `target` answers 200 |
| `redirect` | 301 whose location resolves to `target` |
| `gone` | 404 or 410 |
| `pending` | never ok |

### 5.3 `astro-kit palette`

Proposes colour candidates from images: moodboards, screenshots, a logo.
Default output `spec/references/palette/`; `--name` defaults to the image's
basename, or `moodboard` for several; `--colors` defaults to 8. `--per-image`
writes one palette per image, named after it, instead of pooling them: for a
moodboard that mixes several sites. It does not combine with `--name`.

Images are decoded in the same headless Chromium (PNG, JPEG, WebP, AVIF, GIF,
SVG; the kit has no image library), downscaled to at most 256 px on the long
side, pixels with alpha under 0.5 dropped, each image weighted equally. Colours
are clustered with k-means in OKLab, seeded deterministically (k-means++ with a
fixed seed, so the same images always give the same palette), then clusters
closer than deltaE(OK) 0.02 are merged.

What it writes: [Palette files](intake-formats.md#palette-files).

---

## 6. Gates (site, managed)

Both scripts are plain ESM run by bun, import nothing but `node:` modules,
`Bun.YAML` and (spec gate only) `src/lib/build-config.mjs`, and stay small:
**`check-spec.mjs` at most 350 lines, `check-parity.mjs` at most 300.** The spec
gate also imports `spec-history.mjs`, which only reads the git history. They are
the minimal generalisable subset of a much larger script from an earlier site: route
coverage, the comment, draft and unplaced leak checks, and the SEO title check,
plus a placeholder check and a status check. Its phase table, ast-grep
dependency rule, hex-literal and arbitrary-value bans, image origin, OG and
analytics checks are not carried: the kit's CI, `astro check` and doctor cover
the last three, and the first ones are one site's architecture.

Every finding falls in one of three classes:

| class | without `--production` | with `--production` |
|---|---|---|
| STRUCTURE | fails | fails |
| APPROVAL / PARITY | reported, exit 0 | fails |
| REPORT | reported | reported |

Output: one line per finding, `[<check>] <what> <what to do>`, grouped under
`FAIL` and `REPORT`, then a count line. When `GITHUB_STEP_SUMMARY` is set, the
same report is appended there as Markdown. Exit 0 or 1.

### 6.1 `scripts/check-spec.mjs [--dist] [--production]`

Without `--dist` it reads only `spec/` (runs before the build). With `--dist` it
also reads `dist/` (after the build) and `dist/keystatic/` is always skipped.

| check | class | rule |
|---|---|---|
| `sitemap-parse` | STRUCTURE | `spec/sitemap.md` exists and parses; routes normalised and unique; kind valid; dynamic segments only on `collection` |
| `spec-files` | STRUCTURE | every `page` row has its spec file; every non-`_` file under `spec/content/` maps to a `page` row |
| `front-matter` | STRUCTURE | YAML parses; `status` is draft, review or approved; an approved file has `approvedBy`, an `approvedOn` date, at least one `source`, `seo.title` and `seo.description`; every path source exists; every `owner:` source carries a date |
| `drafts` | STRUCTURE | every file under `spec/drafts/` (except README) has a `target` that exists and a status of draft or review |
| `route-listed` (dist) | STRUCTURE | every built HTML route (`dist/**/index.html`, `dist/404.html` as `/404/`) matches a sitemap row |
| `approved` (dist) | APPROVAL | a built `page` route whose spec is not approved; a built `legal` route listed by `draftRoutes()`; any built `lab` route; `sitemap.md` not approved; `_chrome.md` not approved |
| `placeholder` (dist) | APPROVAL | `Replace this` anywhere in built HTML text |
| `comment-leak` (dist) | APPROVAL | a line of 20+ characters from any HTML comment or any `## unplaced` block under `spec/content/` appears in built HTML text, unless the line is a `source:`, `role:` or `<word>: ` note, is the same line as approved copy (including approved `_chrome.md`), or equals a string value of `src/data/site-settings.json` (the site name in a comment is also in the header and footer); or a raw `<!--` comment in built HTML other than Astro's `<!--$`, `<!--/$` and `astro:` markers |
| `draft-leak` (dist) | APPROVAL | a copy line of 20+ characters from `spec/drafts/`, or from a non-approved file under `spec/content/`, appears in built HTML text, unless the same line also exists in an approved file |
| `seo` (dist) | APPROVAL | for each built approved `page` route, `<title>` equals `seo.title` and the meta description equals `seo.description` or, when that is over 160 characters, at least 80 characters of its beginning ended with an ellipsis. A difference that `seo-edited` explains is not a finding here |
| `seo-edited` (dist) | REPORT | the string differs, the site has `keystatic.config.ts`, and one field of one file under `src/data/` or `src/content/` holds the built string now (a description also in that cut form), and in one earlier commit it held the approved string while the spec was already `approved` with that same string. So the text changed after its approval. Copy that never reached the site, text that changed before the approval, a string in code, or a page showing another page's string has no such field and stays under `seo`. The two halves of a `<page> \| <site name>` title are judged apart. Needs the full git history, which `deploy.yml` checks out and `scripts/spec-history.mjs` reads once per run, in two git processes for any number of pages. Still refused under `seo`, although an editor may cause them: a renamed site whose name holds ` - ` or ` \| `, a content file renamed after the edit, an SEO field emptied so the page shows a default, and a description the site's own code cuts short in another way |
| `coverage` (dist) | REPORT | approved `page` routes with no built page |
| `verbatim` (dist) | REPORT | per built approved route, how many of its copy lines are not found verbatim in its own page (drift after launch is expected; before launch it means paraphrase) |
| `sourced` | REPORT | in a `review` or `approved` file that cites `spec/sources/` lines (in `source:` or in a block's `source:` comment; `#L12`, `#L12-L40`, or no range for the whole file), a copy line of 20+ characters, `seo.title` or `seo.description` that does not occur in the union of the cited lines. A title may add the site name after a ` \| `, ` - ` or dash separator. A file that cites no `spec/sources/` line is not checked |

Text matching, the same on both sides so a quote does not defeat it: HTML is
reduced to text by dropping `script`, `style`, `template` and `noscript`,
replacing tags with a space and decoding entities; Markdown lines lose list
markers, emphasis markers, backticks and link syntax (`[text](url)` becomes
`text`, `![alt](file)` becomes `alt`). Both sides then fold curly quotes to
straight, an ellipsis to `...`, and every dash to `-`, and collapse whitespace.
The folding matters because Astro's Markdown applies smartypants by default.

### 6.2 `scripts/check-parity.mjs [--dist] [--production]` (rebuild only)

Reads `audit/urls.json`, `audit/url-map.md`, `public/_redirects`,
`spec/features.md`, and with `--dist`, `dist/`.

`_redirects` is parsed as Cloudflare does: first match wins, `#` comments and
blank lines skipped, fields `source destination [status]`, status defaulting to
302, placeholders `:name` and a trailing `*` making a rule non-exact.

| check | class | rule |
|---|---|---|
| `audit-present` | STRUCTURE | both audit files exist and parse |
| `map-rows` | STRUCTURE | valid action; `redirect` and `keep` have a normalised `target`; no duplicate `legacy`; a `gone` row, and a `redirect` row whose decision is not `kit:...`, cite the id of a row of `docs/decisions.md` that exists and has a non-empty answer cell (`24` or `D24`; an id that is missing or unanswered fails) |
| `map-complete` | STRUCTURE | every `urls.json` entry of kind page, redirect, sitemap, or a linked document or feed has a row. The fix message says to re-run `astro-kit audit`, which merges |
| `redirect-chain` | STRUCTURE | a `redirect` target is itself a redirect source in `_redirects` |
| `splat-covers-legacy` | STRUCTURE | a non-exact `_redirects` rule other than the Keystatic fallback matches an audited legacy path |
| `pending` | PARITY | any `pending` row |
| `unfetched` | PARITY | a `keep` or `redirect` row whose `urls.json` page entry has `fetched: false`, whose decision is not `kit:collection-sample`, and whose decision cell cites no answered decision id. The audit never read that page, so its forms and redirects are unknown. Fix: `astro-kit audit --include <prefix>`, or record a decision id |
| `audit-truncated` | PARITY | `crawl.truncated` is true and any page entry is still unfetched without the `kit:collection-sample` marker on its row. A decision id does not clear this one: only fetching the page, or a sampled collection, does |
| `redirect-rule` | PARITY | a `redirect` row with no exact rule from `legacy` to `target` with status 301; for a page path, the other slash form is required too |
| `shadowed` (dist) | STRUCTURE | a `_redirects` source that is also a built page: a Workers redirect rule shadows the static asset at that path, so the page never serves |
| `gone-served` (dist) | STRUCTURE | a `gone` path that is built or redirected |
| `gone-redirected` (dist) | REPORT | a `gone` path that only the build redirects, in `dist/_redirects` |
| `keep-built` (dist) | PARITY | a `keep` row whose `target` is not in `dist/` (`<target>index.html` for a page, the file itself otherwise), and that the build does not redirect to a page. That takes an exact 3xx rule in `dist/_redirects` that is not in `public/_redirects`: retiring a page there is a developer's change and takes a decision in the map. The rules are followed to their end, which must be a built page; a loop, a pattern rule or a rewrite on the way fails. The other slash form must end at a page too. The host of the audited site and the canonical host of the new home page, with or without `www.`, count as this site. A page of another site is accepted and not checked |
| `target-built` (dist) | PARITY | a `redirect` row whose `target` is not in `dist/`, with the same exception |
| `moved` (dist) | REPORT | a mapped target that is not built, but that the build redirects, by the rules of `keep-built`, with where it ends |
| `forms` (dist) | PARITY | an audited form on a `keep` or `redirect` row has no `spec/features.md` forms row naming it in `replaces` (`<legacy>#<index>`, its `group` from urls.json, which covers every identical form, or `dropped: <id>`). `<id>` must be an answered row of `docs/decisions.md`; a `dropped:` naming an id that does not exist counts as undocumented. No live feature is lost silently |
| `h1-title` (dist) | REPORT | for `keep` rows, built `<h1>` and `<title>` against the audited ones, listed where they differ |
| `legacy-head` (dist) | PARITY | an audited page names an `audit/live/` file that is not there, so its head cannot be compared |
| `verification` (dist) | PARITY | an ownership meta tag on any page of `audit/live/` (`google-site-verification`, `msvalidate.01`, any name containing `verif`) is not on the built home page with the same content. An old site with none never fails |
| `large-icon` (dist) | PARITY | an old page links a `rel="icon"` of 96px or more, or an SVG, and the built home page does not |
| `share-image` (dist) | PARITY | a compared page had an `og:image`, and the built one has none or a generated card under `/open-graph/` |
| `structured-data` (dist) | PARITY | JSON-LD on a compared page lost its article type, a rich result type (breadcrumb, course, event, job, product, recipe, video; not FAQ, which Google no longer shows), the photo, `datePublished` or its UTC offset on one of those (`Article.image`, `Article.datePublished`, `Article.datePublished-zone`), or the organisation's photo (`Organization.image`); or an old page had a `logo` and the built home page has none. A breadcrumb or an article label on the old home page is not asked back |
| `slash-301` | PARITY | a `keep` row whose legacy path has no trailing slash has no exact `legacy target 301` rule, so `html_handling` would answer a 307. The missing lines join the paste block. Verified under `wrangler dev` only; section 10 |
| `unmapped-route` (dist) | REPORT | a built route (`dist/**/index.html`, not `/keystatic/`) that is neither the target of a `keep` nor of a `redirect` row. A new page is fine; one that replaces a legacy URL needs its row to point at it |

The four head checks after `legacy-head` compare with the old site only, so nothing it never had is asked for.
A kept page is compared with its target, and so is a page redirected to a new
path unless several old pages were merged into it. Facts are compared per type,
so the organisation's photo never stands in for an article's. An answered row of
[docs/decisions.md](intake-formats.md#docsdecisionsmd) can waive a loss.

When `redirect-rule` fails, the script prints the missing rules as one block
headed `Paste above the Keystatic block in public/_redirects (it must stay
last):`, exact rules, both forms, aligned like the starter's example. The starter
`_redirects` has no retired-URL section: rules go under its header comment, above
the Keystatic block when Keystatic is on, which stays last because first match wins.

---

## 7. Wiring

### 7.1 package.json (starter)

| script | command | when |
|---|---|---|
| `check:spec` | `bun scripts/check-spec.mjs` | intake != none |
| `check:parity` | `bun scripts/check-parity.mjs` | intake == rebuild |
| `gate` | new: `bun scripts/check-spec.mjs --dist`. rebuild: `f() { s=0; bun scripts/check-spec.mjs --dist "$@" \|\| s=1; bun scripts/check-parity.mjs --dist "$@" \|\| s=1; return $s; }; f`, so both gates report and `bun run gate -- --production` reaches both | intake != none |

`check` is `astro check`, then `scripts/check.mjs` (managed), which runs the design, data,
event, spec and parity checks the site has, in that order. `gate` needs a built
`dist/`; the local loop is `bun run build && bun run gate`, and
`bun run gate -- --production` rehearses launch. No dependency is added.

### 7.2 deploy.yml (managed)

Two named steps before the build, after the Keystatic data step, when intake is
on (the second only for a rebuild):

```yaml
      # Spec integrity: statuses, approvals with a name and a date, sources that
      # exist. Runs before the build because a broken spec is not worth building.
      - name: Assert the spec is well formed
        run: bun scripts/check-spec.mjs

      - name: Assert the redirect map is complete
        run: bun scripts/check-parity.mjs
```

Two named steps after the `ci_checks_after_build` loop and before the canonical
host assert. With `route_mode` `none` they are rendered without the production
switch, so they report on every run until launch; the comment says so. With a
route, `--production` is passed on a push to `main` only:

```yaml
      - name: Assert only approved content ships
        run: bun scripts/check-spec.mjs --dist ${{ github.ref == 'refs/heads/main' && '--production' || '' }}

      - name: Assert no legacy URL is lost
        run: bun scripts/check-parity.mjs --dist ${{ github.ref == 'refs/heads/main' && '--production' || '' }}
```

They run whatever `cloudflare_secrets_set` says: a gate is a build check, not a
deploy step. Existing sites switching intake on through `update` get these
steps without touching their starter `package.json`.

### 7.3 doctor.mjs (managed)

An `intake` group when `.astro-kit.yml` says intake is on. Offline, like the rest.

| level | reports |
|---|---|
| BLOCKS LAUNCH | `sitemap.md` not approved; count of `page` routes not approved, by status; open `spec/questions.md` rows whose `blocks` is `launch`; (rebuild) `audit/urls.json` missing; `pending` rows in `url-map.md` |
| WARN | files still in `spec/drafts/`; `proposed` rows left in `spec/design.md`; (rebuild) `capturedAt` older than 30 days ("re-run astro-kit audit before cutover"); url-map rows not seen in the latest audit; `route_mode: none` ("not launched" on a new site, "cutover not done" on a rebuild) |
| OK | counts of approved routes and answered questions |

### 7.4 .claude/rules/intake.md (managed)

`paths:` `spec/**`, `audit/**`, `public/_redirects`, `src/data/**`,
`src/content/**`, `src/pages/**`, `src/styles/global.css`. Content, briefly:
never invent; the source rule; only a
human sets `approved`; drafts stay in `drafts/`; proposed tokens are not applied
without an approved row; generated audit files are regenerated, never edited;
redirects are exact, both forms, never a splat, never a placeholder for an
unbuilt page; the gates are never weakened; which command re-creates which file.

### 7.5 Starter documents

`docs/decisions.md` has these rows when intake is on: `Intake path` (prefilled
from `intake`); `Who approves copy, by name`; `Launch: which route_mode, when`.
For a rebuild also: `Legacy host` (prefilled from `legacy_url`), `Content source:
the CMS's own export or the scraped HTML` (default: the export when
available), `Content freeze before cutover`, and `Legacy URL shape:
kept unslashed paths answer a 307 to the slashed form` (default: an exact 301
per kept unslashed path, which `check-parity.mjs` requires; the 307 is accepted
as the fallback until the 301 is verified on a real deploy). `AGENTS.md` has a hard rule (never invent; spec approval
is the owner's) and the gate commands in "before claiming done".
`ROADMAP.md` has the intake checklist of section 8. `README.md`
lists `spec/` and `audit/` under where things live.

---

## 8. Workflows

### New site

1. **Start from how the owner works.** One open question about a concrete
   recent case ("the last time someone asked what you do, what did you say?").
   No form, no verdict, until they have described it in their own words.
2. **Create the site on the intake path.**
   `astro-kit new <dir> --set intake=new --set site_name=... [--set site_host=...]`.
   `route_mode` stays `none`, so nothing reaches the real hostname yet. Work on a
   `feat/intake` branch from here.
3. **Collect the sources.** The narrative into `spec/sources/` (Markdown plus
   the original); visual references into `spec/references/moodboard/` with one
   README row each in the owner's words; reference sites into `design.md`
   Sources, each with what the owner likes about it.
4. **Measure.** `astro-kit capture <url>...` for each reference site (the home
   page plus one or two inner pages), and `astro-kit palette
   spec/references/moodboard/*` for the images. Commit what they wrote.
5. **Propose the structure.** Draft `spec/sitemap.md` from the narrative: every
   route with its kind, purpose and sections, the narrative lines cited in
   `source`. Every structural unknown becomes a `spec/questions.md` row. The
   owner approves the structure; `sitemap.md` gets `approved`.
6. **Write page specs.** Copy `_TEMPLATE.md` per `page` route. Copy is quoted
   verbatim from `spec/sources/` with a source per block. A gap stays an empty
   section and becomes a question. Only on the owner's request, drafted copy goes
   to `spec/drafts/` with what it rests on. Finished specs move to `review`.
7. **Design directions.** Turn the measurements into two or three directions in
   `design.md`, every row `proposed` with its source. Build each as a `lab`
   route (`/lab/a/`, listed in `sitemap.md` as `lab`) whose page overrides the
   `--color-*` and `--font-*` variables on its own wrapper element, so
   `global.css` is not touched. Hand over one preview link per direction and let
   the owner choose by looking. Record the choice in Choices agreed, mark the
   chosen rows `approved`, then copy them into `global.css` with source comments.
   Lab routes never reach production: the gate fails on them there, and an
   intake site's sitemap filter drops `/lab/` routes, so a lab page built by
   mistake is never listed.
8. **Owner review.** On a branch preview (drafts render there, the gate
   reports them). The owner approves file by file; `approvedBy` and `approvedOn`
   are written down, drafts are moved section by section.
9. **Build from approved copy.** Transfer approved text verbatim into
   Keystatic entries, `src/data/`, `src/content/` or the page. `seo.title` and
   `seo.description` come from the spec. Features from `features.md` only.
10. **Gates.** `bun run check`, `bun run build && bun run gate` locally; CI runs
    the same on every preview branch and reports. `bun run doctor` for the launch list.
11. **Launch.** When every built route is approved and nothing leaks
    (`bun run gate -- --production` is clean), run `astro-kit update --set
    route_mode=custom_domain` on a branch (or `zone_route` if the hostname has a
    record). From that commit on, a push to `main` fails on anything unapproved.

### Rebuild

1. **Create the site on the rebuild path.**
   `astro-kit new <dir> --set intake=rebuild --set legacy_url=https://www.example.com --set site_host=www.example.com`.
   `route_mode` stays `none`: the live domain keeps serving the old site.
2. **Audit.** `astro-kit audit` in the site (it reads `legacy_url`). Commit
   `audit/`. Read `MANIFEST.md` with the owner: URLs found only by links, legacy
   redirects, forms that post to the site's own backend, trackers, ownership
   codes, the URL shape.
   Write what the evidence changes into `audit/findings.md`, each finding with
   its evidence file; where it contradicts anything written earlier, the measured
   file wins.
3. **Decide the content source.** The CMS's own export (WordPress WXR, Statamic
   flat files) goes into `content-source/` and beats scraped HTML; the scraped
   `audit/pages/` is the fallback. Record it in `docs/decisions.md`.
4. **Decide every URL.** In `audit/url-map.md`, turn every `pending` row into
   `keep`, `redirect` or `gone`. Never rename a route by default; a rename is a
   `redirect` with a decision id. The legacy sitemap paths already default to
   `/sitemap-index.xml`. Write the exact rules into `public/_redirects` (both
   forms); `bun run check:parity` prints any that are missing.
5. **Structure.** `spec/sitemap.md` from the `keep` targets plus any new routes;
   `source` is `audit/url-map.md`. Collections (posts, dictionary entries) get a
   `collection` row. The owner approves.
6. **Content.** For each kept page, copy `audit/pages/<slug>.md` to
   `spec/content/<route>.md`; the copy is the live text, verbatim, fix nothing on
   the way through (list what looks wrong in `ROADMAP.md`). Status `review`; the
   owner approves. Collection entries move with a committed, re-runnable
   site-specific script under `scripts/` that reads `content-source/`, writes
   `src/content/` and `src/assets/`, fetches nothing, and writes a word-count
   sampling report. Images are copied, never hotlinked.
7. **Forms and features.** Every audited form gets a `features.md` row naming it
   in `replaces`: rebuilt on Web3Forms, replaced, or dropped with a decision. A
   form that posts to the site's own backend is a server-side write; say so to
   the owner before choosing email delivery.
8. **Design.** `audit/design/` is the parity baseline and the first Sources row.
   Carry it as approved tokens for a like-for-like rebuild, or run new-site steps
   4 and 7 for a redesign.
9. **Build and gate.** As new-site steps 9 and 10, plus `check:parity`. Review
   the `h1-title` report against the audit: an unexplained difference is a
   defect. The same gate compares ownership codes, icon, share images and
   JSON-LD with `audit/live/`; run it from the first built pages on.
10. **Pre-cutover.** Agree a content freeze. Re-run `astro-kit audit` (new URLs
    arrive with their default: a fetched page keeps its path, an unfetched one
    is `pending`), re-run the migration, and prove the redirect rules
    locally with `bun run preview:worker` and `curl -sI`. The apex-to-www or
    old-domain move is an edge Redirect Rule in Cloudflare, not a `_redirects`
    line.
11. **Cutover.** `astro-kit update --set route_mode=zone_route` (the hostname
    already has a record) on a branch. The gates are strict on that merge, so a
    lost URL blocks the cutover itself. After it deploys, run
    `astro-kit check-map` and commit `audit/cutover-check.md`; exit 0 is the proof.

---

## 9. Turning intake on later

`astro-kit update --set intake=new` (or `rebuild` with `legacy_url`) adds the
managed gate scripts, the rule and the CI steps. The starter `spec/` and
`audit/` skeletons are not written by `update`; copy them from a scratch
`astro-kit new /tmp/x --defaults --set intake=...`, then add the scripts from
section 7.1 by hand. An adopted site with live copy starts every
existing route at `approved` with `source: owner: <name>, <date>, live site at
adoption`, so the gate protects new work without re-approving the past.

---

## 10. Not established, and deliberately left out

To prove before relying on it:

- Whether an explicit `/kept-path /kept-path/ 301` rule is accepted beside
  `html_handling: auto-trailing-slash` on a real deploy, or rejected as a loop
  the way the Keystatic splat was. It worked under `wrangler dev`, and
  `slash-301` already requires it. **Left to verify on one real deploy**: if it
  fails there, `slash-301` goes back to a REPORT.
- That `route_mode: none` keeps `workers_dev` serving, so the pre-launch deploy
  and its previews exist.
- How robust the `capture` consent heuristic is across real banners; it only
  ever clicks, and records what it clicked.

Left out on purpose:

- Unslashed URL shape (`build.format: 'file'`) as a kit option. It touches six
  places in the starter (`url-shape.md`) and one earlier site needed it.
- A spec reader in the site, for the reason in section 4.
- A generic content migrator into collections. Selectors differ per site; the
  kit supplies `audit/pages/` and the rules, the site writes its script.
- Visual parity by eye, Lighthouse, real form delivery and DNS. A session that
  cannot verify these says so in its pull request.
- Crawling behind a login, submitting forms, and anything past the politeness
  limits.

---

## 11. Known gaps after the pilots

Found by the first two pilots. None of them let a gate pass when it
should fail. Twelve are fixed, with the test that proves each; one is
partly fixed and needs a real deploy (`ROADMAP.md`, T4).

| gap | state | test |
|---|---|---|
| `check-spec.mjs` did not verify that copy lines and SEO fields occur in the cited `spec/sources/` lines; two SEO offset errors passed a pilot | fixed: `sourced` REPORT (6.1) | `sourced: a copy line or SEO string missing from the cited spec/sources lines is reported, never failed` |
| Unslashed legacy paths are answered with a 307 by `html_handling` | partly fixed: `slash-301` PARITY and the paste-block lines (6.2). The rule worked under `wrangler dev`; verifying it on one real deploy is left (section 10) | `slash-301: a kept unslashed path has no 301 to its slashed form`, `slash-301 prints the missing unslashed rules in the paste block` |
| The audit did not extract tracker ids or per-host Set-Cookie names | fixed: `trackers[].ids`, `cookies` in `urls.json` | `tracker ids`, `flags, groups and ids reach urls.json and MANIFEST.md` |
| MANIFEST.md did not flag an empty title or h1, JS-only pagination, the primary nav labels, or widgets outside a form | fixed: Pages that need a look, Primary navigation in `MANIFEST.md` | `page flags`, `flags, groups and ids reach urls.json and MANIFEST.md` |
| `audit` exited 2 on link-only 404s | fixed: only a truncated crawl, no response, 5xx and sitemap-listed 4xx (5.2) | `audit attention items (exit 2)` |
| `audit --exclude` dropped paths from url-map | fixed: skips the fetch, keeps a `kit:excluded` row (5.2) | `--exclude skips fetching but keeps the path in urls.json and url-map.md` |
| Identical forms each needed their own features.md row | fixed: `group` by action, method and fields (6.2 `forms`) | `flags, groups and ids reach urls.json and MANIFEST.md` |
| `audit/pages` kept Cloudflare-obfuscated emails and banner images | fixed: emails decoded, banner images dropped | `audit/pages content` |
| `check-parity.mjs` did not report built routes that are neither a keep nor a redirect target | fixed: `unmapped-route` REPORT (6.2) | `unmapped-route reports a built route no url-map row keeps or redirects to` |
| `palette` pooled every image | fixed: `--per-image` (5.3) | `--per-image writes one palette per image, named after it` |
| `capture` read the body size from a root under 12px, and did not detect an open modal | fixed: body size guard and modal detection (5.1) | `a root under 12px: the body size comes from the first paragraph`, `an open modal is detected before the screenshot` |
| `/lab/*` prototype routes were not filtered out of the sitemap | fixed: the sitemap filter of an intake site (section 8, new site, step 7) | `an intake site keeps /lab/ prototype routes out of the sitemap` |
| `audit --check-map` had no `--include`, so a capped check could not be complete | fixed: slices add up across runs (5.2) | `--include checks a slice, and slices add up to a complete check` |
