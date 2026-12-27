# 7. Rebuilding an existing site

Use this path when a live website (WordPress, Elementor, anything) moves onto this stack: Astro, Keystatic and Cloudflare Workers. Everything the old site has indexed or offers must either come across, redirect, or be dropped on purpose. The kit inventories the old site, records a decision for every URL, and makes the cutover commit fail until nothing is lost.

If the site is already an Astro site, use [02-adopt.md](02-adopt.md). If there is no old site, use [06-intake-new-site.md](06-intake-new-site.md). Every file format is in [../intake-formats.md](../intake-formats.md), and the reasons and gates are in [../INTAKE.md](../INTAKE.md).

## What you get

```
live site  ->  astro-kit audit  ->  audit/  (urls, pages, forms, design, url-map)
                                        |
            keep / redirect / gone decided per URL
                                        |
spec/content (copy moved verbatim)  +  public/_redirects  ->  gates  ->  cutover  ->  check-map
```

## Rules for the whole path

- The measured file wins. If a note written earlier disagrees with `audit/urls.json`, the file is right and the note gets corrected.
- Never rename a URL by default. A rename is a redirect and needs a decision id in `docs/decisions.md`.
- Copy moves across verbatim. If something looks wrong, list it in `ROADMAP.md` and leave it alone.
- Never invent facts, and only a human approves.
- The crawler is polite and cannot be made rougher: at most 2 requests in flight, 500 ms between requests, robots.txt honoured, no forms submitted, no admin or logout paths.
- Any browser runs headless.

## Step 1. Create the site

```sh
# on your laptop
astro-kit new ~/Developer/Project/<site> --set intake=rebuild \
  --set legacy_url=https://www.example.com \
  --set site_name="Example" --set site_host=www.example.com
cd ~/Developer/Project/<site>
git switch -c feat/rebuild
```

`legacy_url` is the origin only, with scheme and host and no path. `route_mode` stays `none`, so the old site keeps serving the real domain and main deploys only to `workers.dev` (noindex).

## Step 2. Audit the live site

```sh
# on your laptop, in the site folder
bunx playwright-core install chromium-headless-shell   # once
astro-kit audit
```

It reads `legacy_url` and writes to `audit/`. The default cap is 300 pages. A Claude session that must stay under a 60-page limit passes it explicitly:

```sh
# on your laptop, in the site folder
astro-kit audit --max-pages 60
```

On a large site a capped crawl is partial, and it exits 2 to say so. The cap is spent on a sample of the whole site: `/`, then one page from each directory, shallowest first, with a directory of 8 or more pages (posts, dictionary entries) held to 3 samples until every other page has been fetched. It is still a sample. The pages it did not fetch are listed in `urls.json` with `fetched: false`, and their forms and redirects are unknown.

To reach a section the first run skipped, run again with a prefix. The second run fetches what the first one did not, and keeps what it already had:

```sh
# on your laptop, in the site folder
astro-kit audit --max-pages 60 --include /partners
```

What lands in `audit/`:

| file | holds |
|---|---|
| `urls.json` | every URL found, its status, redirects, titles, headings, forms, trackers |
| `MANIFEST.md` | the human summary of the crawl |
| `url-map.md` | one row per legacy URL, where you record the decision |
| `pages/<slug>.md` | each page's main content already in spec format |
| `live/<slug>.html` | the raw HTML as fetched |
| `design/` | screenshots and measured tokens for up to `--capture` pages (default 6): `/`, one entry of the largest collection, then one page per section |

Exit code 2 means the crawl was cut short or some URLs errored. Read the summary line before going on, including `design captured k of n`, and open `design/capture.json` to see which pages were measured and what the browser did with the cookie banner (it clicks reject when the banner offers it, accept only when there is no reject). Commit the output.

Read `MANIFEST.md` with the owner, looking for:

- pages that only links reach and no sitemap lists
- redirects the old site already has
- forms that post to the site's own backend, or that take file uploads
- trackers
- ownership codes for Search Console and similar services. Copy every one into `SITE_VERIFICATION` in `src/lib/seo.ts` now, and ask the owner which other methods Search Console lists: an HTML file goes in `public/`, a DNS record must survive any DNS move, and a Google Analytics or Tag Manager method ends when that tag is dropped
- the measured URL shape (trailing slash or not)

Write what the evidence changes into `audit/findings.md`, each finding with the file that shows it.

## Step 3. Decide where content comes from

Record it in `docs/decisions.md`. The old system's own export (a WordPress export file, flat files) is better than scraped HTML. Put it in `content-source/`. `audit/pages/` is the fallback.

## Step 4. Decide every URL

Open `audit/url-map.md`. The audit already filled in a default for every row, and only the pending ones need you:

| audited as | default |
|---|---|
| a page it fetched, 200 | `keep` the same path, with the trailing slash |
| a page it did not fetch, in a directory of 8 or more pages that it sampled | `keep`, decision `kit:collection-sample` |
| any other page it did not fetch | `pending`, decision `kit:unfetched` |
| a sitemap file | `redirect` to `/sitemap-index.xml` |
| a page that redirects inside the site | `redirect` to where it lands, decision `kit:legacy-301` |
| a document (pdf, doc, xls, zip) or a feed | `pending` |

A page with an uppercase or non-ASCII path is `pending` too, because renaming it is a decision. Turn every pending row into:

| action | meaning | needs |
|---|---|---|
| keep | the same path exists on the new site | a target |
| redirect | permanent 301 to a new path | a target and a decision id |
| gone | the page is dropped | a decision id |

A decision id is the id of a row in `docs/decisions.md` that exists and has an answer. The gate checks both. An id that is missing, or a row with an empty answer, fails.

A `kit:unfetched` row means the audit never read that page. Prefer fetching it (`astro-kit audit --include <prefix>`) over deciding blind, because its forms and its own redirects are unknown until it is read.

Then make the redirects real. Exact rules, both with and without the trailing slash, no wildcard, go in `public/_redirects`. The parity check prints the missing lines as one block headed "Paste above the Keystatic block in public/_redirects (it must stay last):". The starter file has no retired-URL section, so add the rules under its header comment and above the Keystatic block, which stays last because the first match wins:

```sh
# in the site folder
bun run check:parity
```

Kept paths that the old site served without a trailing slash would answer a 307 on this stack. `check:parity` asks for an exact 301 for each (`slash-301`) and prints the lines to paste. That rule has worked under `wrangler dev` but not yet been verified on a real deploy, so check one such path with `curl -sI` after the first deploy, and keep `docs/decisions.md` row 21 as the fallback the owner accepts.

## Step 5. Structure

Build `spec/sitemap.md` from the keep targets plus any new routes, with `audit/url-map.md` as the source. A collection such as posts gets a collection row. The owner approves it.

The starter ships its own `/contact/`, `/privacy-policy/` and `/terms/`. When the old site has a counterpart at another path (`/kontak`, `/kebijakan-privasi`, `/syarat-ketentuan`), delete the starter's row, page and spec file, or the new site ships both. That means the `/contact/` row in `spec/sitemap.md` and `spec/content/contact.md`, the two `LEGAL_PAGES` entries in `src/lib/build-config.mjs`, and the matching `lastmod_routes` entries in `.astro-kit.yml`. Point them at the legacy routes instead.

## Step 6. Content

For each kept page, copy `audit/pages/<slug>.md` to `spec/content/<route>.md`. It already has the live title and description. Keep the text as it is. Set `status: review`, and the owner approves it. A route with no file under `audit/pages/` (a page the audit did not fetch, or one you are adding) starts from `spec/content/_TEMPLATE.md`.

For collections (posts, glossary entries), write one committed, re-runnable script under `scripts/`. It reads `content-source/`, writes `src/content` and `src/assets`, fetches nothing, and prints a word-count sample so a truncated import is visible. Images are copied in, never linked from the old host.

## Step 7. Forms and features

Every form the audit found needs a row in `spec/features.md` whose `replaces` column is `<legacy path>#<form index>`, or `dropped: <decision id>`. A form that posts to the old site's own server is a server-side write. Tell the owner that before choosing Web3Forms email delivery as the replacement.

## Step 8. Design

`audit/design/` is the measured baseline of the old look. Add it as the first Sources row in `spec/design.md`. For a like-for-like rebuild, carry the measured tokens as approved rows. For a redesign, follow steps 3 and 6 of [06-intake-new-site.md](06-intake-new-site.md), where prototypes shown as links settle the choice.

## Step 9. Build and gate

```sh
# in the site folder
bun run check
bun run build && bun run gate
```

Read the `h1-title` report against the audit. A difference nobody can explain is a defect.

The gate also compares the head of each kept page with `audit/live/`: ownership codes, a large icon, the share image and the structured data. Run it as soon as the first pages build, not at the end. A loss the owner accepts goes into an answered row of `docs/decisions.md` with `dropped:` in backticks, such as `dropped: share-image /blog/*`. See [../troubleshooting.md](../troubleshooting.md).

## Step 10. Before cutover

1. Agree a content freeze with the owner.
2. Run `astro-kit audit` again. It merges: your decisions stay, and new URLs arrive with their default (a fetched page keeps its path, an unfetched one is `pending`).
3. Run the content migration script again.
4. Prove the redirects locally, no Cloudflare account needed:

```sh
# on your laptop, in the site folder
bun run build && bun run preview:worker
# in a second terminal
curl -sI http://127.0.0.1:8787/old-path
```

5. Moving the apex to www, or an old domain to a new one, is a Redirect Rule at the Cloudflare edge. It does not go in `_redirects`.

## Step 11. Cutover

Cutover is the commit that sets `route_mode`. The gates become strict on that same merge, so a pending row, a missing rule, an unbuilt keep target or an undocumented form blocks the cutover itself.

```sh
# in the site folder, on a branch
astro-kit update --set route_mode=zone_route
```

Use `zone_route` when the hostname already has a DNS record. The command then asks for `zone_name`, the Cloudflare zone the route lives in, usually the apex domain (`example.com` for `www.example.com`). Pass it up front with `--set zone_name=example.com` to avoid the prompt. `--production` applies only to pushes to `main`, so a preview from a `preview/` branch stays report-only and only the merge is strict. Confirm the Cloudflare account and GitHub owner with the owner first. After it deploys, prove nothing was lost:

```sh
# on your laptop, in the site folder
astro-kit check-map
git add audit/cutover-check.md && git commit -m "Record cutover check"
```

Exit 0 is the proof: every legacy URL answers as decided. Exit 2 lists the ones that do not, in `audit/cutover-check.md`.

To roll back, use the route rollback in the deploy runbook.

## Related

- What each check means: [../troubleshooting.md](../troubleshooting.md)
- Driving this with Claude Code: [05-claude-code.md](05-claude-code.md)
