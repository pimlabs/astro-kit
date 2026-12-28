---
paths:
  - "src/pages/**"
  - "src/lib/seo.ts"
  - "src/lib/nav.ts"
  - "src/lib/build-config.mjs"
  - "astro.config.mjs"
  - "public/_redirects"
---

# URL shape

Read this before touching a route, a redirect, the sitemap, or anything under
`src/lib/seo.ts`. Managed by astro-kit.

The starter uses Astro's `directory` format with a trailing slash on every
route. That is a choice made once, and six places assume it.

---

## The shape

```js
// astro.config.mjs: set neither option
build: { inlineStylesheets: 'auto' },
```

```jsonc
// wrangler.jsonc
"html_handling": "auto-trailing-slash"
```

`src/pages/contact.astro` builds to `dist/contact/index.html`, and
`auto-trailing-slash` serves it at `/contact/`. The unslashed form answers a
307 to the slashed one, which is not configurable. Every internal link, canonical
tag and sitemap entry therefore uses the slashed form and a crawler rarely meets
the other.

## Where the slash is assumed

Nothing errors when one of these drifts. Each fails quietly.

| place | what assumes a trailing slash |
|---|---|
| `src/lib/seo.ts` `normalizePath()` | its return adds the slash |
| `src/lib/seo.ts` `ROUTE_SEO` keys | written `'/contact/'` |
| `src/lib/seo.ts` `ogImageKey()` and `generatedOgImagePath()` | strip both slashes with an explicit `replace(/^\/|\/$/g, '')` |
| `src/pages/open-graph/[...route].ts` | calls `ogImageKey()`, so it is the exact inverse by construction |
| `src/lib/nav.ts` | every `href` ends in `/` or is `/#id` |
| `lastmod_routes` in `.astro-kit.yml` | route regexes anchored as `^/privacy-policy/$` |

**The OG key is the one that fails quietly.** A slice that drops one character
from each end turns `/contact/` into `contact`, which is right, and `/contact`
into `contac`, which builds clean and produces an image path that 404s. Use the
`replace` form, and change `ogImageKey()` rather than the route file when the
convention changes.

## A route is declared in five places

Only one of them fails loudly when they disagree.

| place | behaviour when out of step |
|---|---|
| the file in `src/pages/` | **fails loudly**: no file, no page |
| `ROUTE_SEO` in `src/lib/seo.ts` | silent: the page renders with the site default title and gets no OG card of its own |
| the sitemap `filter` in `astro.config.mjs` | silent: a page is listed that should not be, or omitted |
| `src/lib/nav.ts` | silent: the header links to nothing, or omits a real page |
| `public/_redirects` | silent, and worst after launch: an old URL 404s with search equity attached |

`bun run build` then `grep -c "<loc>" dist/sitemap-0.xml` is the cheap check
that the sitemap and the pages agree.

## The sitemap filter

```js
filter: (page) => { /* pathname tests, not string endsWith */ }
```

`@astrojs/sitemap` hands `filter` the URL in this build's directory shape,
`https://<host>/404/`. A predicate written `endsWith('/404')` never matches it.
The starter's filter tests the parsed pathname with or without the slash, drops
`/404`, drops `/keystatic` when the admin is on, and drops every route
`draftRoutes()` reports (legal pages still marked `draft: true`).

## `lastmod`

Only a route backed by exactly one content file gets a date, read from git
(`lastmod_routes`). A page assembled from several files gets none: no date beats
a wrong one, and Google ignores the field once it finds it unreliable. CI needs
`fetch-depth: 0`; a shallow clone gives every file the same date.

An article that carries its own dates needs `date` on its route, or a migrated
site dates every old article to the day of the migration:

```yaml
- route: ^/articles/([^/]+)/$
  file: src/content/articles/$1.md
  date: [updatedDate, publishDate]
```

The newest of the fields that is not in the future counts. A file with none of
them gets no date, never git's. Change the answer with `astro-kit update --set`; it replaces the whole list.

## Renaming a route after launch

Before launch, rename freely. After launch, every rename is an exact 301 in
`public/_redirects`, written in the same commit, because from that day someone
may have linked to the old path. Write the slashed and the unslashed form, and
never a splat.

Articles and categories are the exception where `astro.config.mjs` calls
`articleRedirects()`: after a build it writes the rules of a renamed, deleted or
archived one to `dist/_redirects`. A rule in `public/_redirects` wins over it.

## Going unslashed

Legitimate, and it costs an inversion of every row in the table above, all of
them silent. Do it in one commit, and prove it before building pages:

```sh
bun run build && bunx wrangler dev
curl -sI http://localhost:8787/contact/   # expect 200
curl -sI http://localhost:8787/contact    # expect a redirect to /contact/
```

`bun run preview:worker` runs the same check against Cloudflare's real asset
router. A parent route beside one of its own children is part of the proof.
