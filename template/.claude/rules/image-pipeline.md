---
paths:
  - "src/**/*.astro"
  - "src/**/*.ts"
  - "src/assets/**"
  - "public/**"
  - "astro.config.mjs"
---

# Images: what reaches dist/

Read this before adding an image, an `<Image>` or `<Picture>`, a `getImage`
call, an image glob, or anything under `public/`. Managed by astro-kit.

Every trap below shipped silently on a site in this lineage: the page looked
right and the build was green, while dist/ carried the full-size originals. On
one site, fixing them took dist/ from 50 MB to 31 MB. `deploy.yml` now runs
`scripts/check-dist-assets.mjs`, which fails on any image in dist/ that nothing
references, so most of these surface as a red build instead of quiet bytes.

---

## Images live in `src/assets/`, not `public/`

A file in `public/` is copied as is: no resizing, no modern format, no
fingerprint, one day of cache. Only files whose URL must never change belong
there (favicons, the web manifest icons). Point a Keystatic `fields.image`
`directory` into `src/assets/` for the same reason; `keystatic.md` covers how
its `publicPath` must match.

## Reading a property of an image module copies the original

`import hero from '../assets/hero.jpg'` gives a module. Passing it to
`<Image>`, `<Picture>` or `getImage` is fine. Reading `hero.src`, `hero.width`
or spreading it anywhere else marks the original as used, and Astro copies the
full-size file into `dist/_astro/` next to the optimised versions. Pass the
module itself; let the pipeline read it.

## `widths` without `width` emits a source-resolution fallback

`<Image widths={[400, 800]} sizes="...">` with no `width` writes the `src`
fallback at the source's own resolution, often the largest file in the set.
Always give `width` (the largest size the layout shows) with `widths`. A
`getImage` call for a lightbox needs the same cap.

## Photos inside Markdown need `image.layout`, and it reaches `getImage`

Markdown cannot ask for sizes, so a photo in a text ships in one file, at its full
width. `image: { layout: 'constrained' }` in `astro.config.mjs` gives it a `srcset`,
and a site made with the blog has it. The setting counts for every image that names no
layout. A `getImage` call then writes all sizes too, and when only its `src` is used,
`check-dist-assets.mjs` fails on the rest: give that call `layout: 'none'`.

## Eager globs ship every match

`import.meta.glob('../assets/team/*', { eager: true })` imports every file,
and a module read anywhere (see above) copies every original. Use the glob for
lookup only, and render each match through `<Image>`. Dedupe by module
identity, not by path string: two paths can resolve to one module.

## Globs ignore the case of the extension

Cameras and phones name files `IMG_0001.JPG`, and `*.{jpg,jpeg}` does not match
that: the photo is missing from the page with no error. Write
`import.meta.glob('../assets/team/*.{jpg,jpeg,png,webp,avif}', { eager: true, caseSensitive: false })`.
The option exists in the Vite that Astro 7 installs. Code that compares an
extension by hand lowercases it first. TRAPS.md `uppercase-image-extension`.

## Logos and icons get a fixed pixel width and `sizes`

A logo slot without a fixed `width` and a matching `sizes` lets the browser
pick the widest candidate, so a 120-pixel logo downloads at 1600.

## Only the real LCP image is eager

`loading="eager"` and `fetchpriority="high"` belong on the one image that is
the largest contentful paint of the page, usually the hero. Everything else
stays lazy. A second eager image competes with the first and with the
preloaded fonts.

## Open Graph cards follow the same table as the pages

`src/pages/open-graph/[...route].ts` draws one card per key of `ROUTE_SEO`, and
`Seo.astro` emits `og:image` from the same table. A card generated for a route
no page links shows up in `check-dist-assets` as an orphan.

## Checks

```bash
bun run build && bun scripts/check-dist-assets.mjs   # every image in dist/ is referenced
du -sh dist/_astro                                   # compare before and after an image change
```
