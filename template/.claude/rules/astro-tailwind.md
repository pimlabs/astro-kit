---
paths:
  - "src/**/*.astro"
  - "src/styles/**"
  - "src/layouts/**"
  - "astro.config.mjs"
---

# Astro and Tailwind mechanics

Read this before writing any component, any style, or the `fonts` block.
Managed by astro-kit.

Every measurement below was taken on a site in this lineage running this exact
stack. It is evidence about the mechanism, not about this site's pages.
Re-measure here before quoting a number as ours.

---

## `<Font>` must render, or every visitor gets system-ui

The `fonts` config in `astro.config.mjs` downloads and fingerprints the woff2
files at build time. **The `@font-face` rules and the CSS variables only exist
once `<Font>` renders in the layout.** Without it every visitor silently gets
system-ui, with no build error and no console warning.

So the layout renders one `<Font>` per family, and `global.css` documents the
same precondition next to the `--font-*` tokens. Two files, one rule, because
whichever one a future reader opens has to carry it.

```astro
<Font cssVariable="--font-heading" preload />
<Font cssVariable="--font-body" preload />
```

## Preload every family

Measured with two families and the stylesheet already inlined:

| preloaded | home FCP | home CLS | second route FCP |
|---|---|---|---|
| both | 851ms | 0 | 1248ms |
| neither | 1674ms | 0.014 | 2031ms |
| one only | 1507ms | 0 | 1891ms |

The CLS in the "neither" row came from one label wrapping to two lines in the
fallback face and unwrapping when the real face arrived, moving everything below
it by 15px. Preloading removes the swap, so it removes the reflow.

The trade is real and does not disappear: preloaded faces compete with images on
the critical path. **The lever is fewer font files, not fewer preloads.** A
design that asks for three families is worth questioning before any code exists.

## Declare only the weights a style actually uses

**Before declaring another weight, grep for it.** The only legitimate sources
are the `font-weight` lines and `--text-*--font-weight` tokens in `global.css`, and
the weight utilities in components. An `@allow weight` line there names every weight
a page may use, so change that line and the declared files together.

A family with no variable font expands one declared range into seven separate
static faces. With four weights declared instead of two, the layouts preloaded
five files totalling 240KB and LCP rose to 2452ms. Every declared weight is a
file; every preloaded weight is a request on the critical path. A weight that is
declared and used by nothing still downloads on every build and reports nothing.

## `inlineStylesheets` stays `'auto'`

`'always'` was tried and lost. Two runs each, quiet machine, mobile,
`astro preview`:

| | home LCP | second route Perf | second route LCP |
|---|---|---|---|
| `always` | 1.9s | 96 | 2.7s |
| `auto` | 1.7s | 97 | 2.6s |

`'auto'` wins or ties on every figure and keeps cross-navigation caching. Under
`'always'` the compiled CSS measured 40.8KB on average, re-sent in full on every
page, so a three-page visit downloaded about 122KB of CSS instead of 41KB once.

**A measurement on one route says nothing about another.** Re-measure before
changing this.

## Head order

```
1  <meta charset>
2  <meta viewport>
3  icons: /favicon.ico (any), /icon-96.png, /apple-touch-icon.png (180),
   manifest listing /icon-192.png and /icon-512.png
4  <meta theme-color>
5  <meta generator>
6  <Font> per family, preload
7  <Seo />
8  inline scripts that must run before first paint
9  <Analytics />            scripts only
```

Two placements carry a reason:

- **`/favicon.ico` must exist at that exact path** whatever the markup says,
  because browsers request it by convention. It carries 16, 32 and 48 in one
  file. Leaving Astro's default there is how a starter logo reaches a production
  tab. `/apple-touch-icon.png` at the root is likewise the path iOS requests.
- **The consent banner renders after the footer, never in `<head>`.** It is a
  div and a button, which are not valid children of `<head>`. A parser meeting
  them there closes the head implicitly and re-inserts them at the very top of
  `<body>`, ahead of the skip link.

Any inline script that sets a class on `<html>` runs in `<head>`, after `<Seo>`.
Moved to the end of `<body>` instead, the content paints first and then jumps.

## Tokens live in exactly one place

Every colour, font family, font size and spacing step is a `@theme` token in
`src/styles/global.css`, written next to the design source it came from.
Tailwind v4 is CSS-first: there is no `tailwind.config.js`.

No hex literal and no arbitrary value appears in a component: no hex colour in
brackets, no `mt-[13px]`. A value a component needs that the design
source does not hold is a gap to raise, not a token to invent; a guessed token is
the one mistake every later page inherits.

`bun scripts/check-design.mjs` enforces this, and CI runs it before the build. It
fails only once `global.css` has a `@contrast`, `@budget` or `@allow` line; before that it
prints what it would reject and passes. Spacing is held to the steps once
`global.css` clears Tailwind's own (`--spacing: initial; --spacing-*: initial;`). Four things to know:

- **A utility whose token does not exist generates no CSS and no warning.** With
  the namespaces cleared, `mt-7`, `text-sm` and `rounded-lg` do nothing.
- **`@budget` and `@contrast` lines in the `global.css` header are read by the
  check.** Add a `@contrast` line for every new text and ground pair. The check
  finds a pair by itself only when `bg-x` and `text-y` share one class string.
- **`@allow` lines list the only names of a kind a page may use**: `weight`,
  `text-color`, `line-height` and `radius`, in a class and in a style block. No name
  means none: with `@allow line-height` the line height comes with the text size. A
  kind without a line is not checked. Adding a name is a design decision, so write
  down its role with it.
- **Fix the value first.** A line that must break a rule, such as a brand mark's
  own colour, carries a `design-ok: <reason>` comment on it or on the line above.

### An existing site that wants the scale

Run the check and read the report. Add the `--spacing-*` steps, `@budget`, `@contrast`
and `@allow` lines to `global.css` on a branch, one kind of `@allow` at a time, then fix what fails and compare the
pages before and after: a class that is off the new scale stops working at once.

## Choose by role, not by eye

The same role looks the same on every page. Pick the role first, then the token that
carries it. The names are the starter's; a site with its own tokens writes its own
table next to them and keeps the principles.

| role | size | weight | colour |
|---|---|---|---|
| page h1 | `display` | from the h1 to h6 rule in `global.css` | inherited |
| h2 of a band | `heading` | the same | inherited |
| card title, h3 | `title` | the same | inherited |
| introduction under an h1 | `lead` | normal | `muted` or inherited |
| running text, menu, buttons, form fields | `body` | normal | inherited |
| date, caption, label, breadcrumb, legal line | `small` | normal | `muted` |
| link in text | inherited | inherited | `accent`, and underlined |
| form error | `small` | normal | `danger` |

- **Weight marks one thing per group.** A strong weight outside a heading is for the one
  item a visitor came for. Two strong items next to each other cancel out.
- **The link colour is for links.** Text in it that is no link reads as broken, and in a
  breadcrumb the links carry it while the current page is plain.
- **A border colour is never a text colour.** It owes 3:1, text owes 4.5:1. An opacity on
  a text colour hides the same mistake.
- **A fluid size needs no `md:` or `lg:`.** The step grows by itself.
- **Line height follows the size**: about 1.5 to 1.65 for running text, 1.1 to 1.3 for
  headings. It belongs to the `--text-*` token, not to a class on the page.

Space shows what belongs together: the gap inside a group is smaller than the gap around
it. From small to large, with the starter's steps:

| between | steps |
|---|---|
| an icon and its text, a label and its field | 1 to 2 |
| the parts of a card | 2 to 4 |
| a heading and its text | 4 |
| paragraphs | `paragraph` |
| cards, and the padding inside one | 5 to 6 |
| the text of a band and the content under it | 8 to 12 |
| two bands | the `space` prop of `Section`, never a margin on the page |

A main control is at least 44px high. The starter's is 48px (`h-12`).

## Paragraph spacing

Paragraphs need visibly more room between them than the lines inside them, or
the text reads as one block. Put `space-y-paragraph` on the parent of running
text instead of choosing an `mt-*` per paragraph. A site without the
`--spacing-paragraph` token uses one spacing step of at least 1rem everywhere.

## Text over a photo

**The design check does not cover this: a photo has no token to compute from.**
A menu or headline that reads well on one photo disappears on the next, and the
editor can swap the photo at any time.

- Put a solid ground behind the text (`bg-background`), or a uniform scrim between
  the photo and the text: `bg-foreground/60` under `text-background`. With the
  starter's tokens that is 4.6:1 even on a pure white photo. At 50% it is 3.4:1.
  Recompute after changing either colour.
- A gradient scrim holds only where it is opaque enough. Text that wraps onto one
  more line on a phone can leave it.
- A header that starts transparent over a hero needs the scrim in that state too,
  the open mobile menu included.
- Look at it with the lightest and the busiest photo the site has, at phone and
  laptop width.

`max-w-prose` is already claimed by Tailwind at 65ch and cannot be overridden,
so a reading-measure utility needs another name, such as `max-w-text`.

## Astro scoped styles outrank Tailwind utilities

An Astro scoped rule compiles to `.x[data-astro-cid-xxxx]`, one class plus one
attribute, so its specificity is (0,2,0). A Tailwind utility is one class,
(0,1,0). **The scoped rule wins on the same element**, and nothing warns about
it. This has already cost a layout once: a scoped `margin: 0` on a list zeroed
the `mt-12` on the same element and sat it flush against the heading above. A
utility that appears to do nothing usually means a scoped rule in the same
component already sets that property. Tailwind's preflight already resets list
margins, so the scoped reset was never needed.

## Section and Container

Copy the prop shape, not the values. Tones, the spacing scale and widths come
from the site's design source.

```ts
// Section.astro
interface Props extends HTMLAttributes<'section'> {
  id: string;                    // required, lowercase kebab-case English
  width?: ContainerWidth;        // passed through to Container
  tone?: SectionTone;
  space?: SectionSpace;
  containerClass?: string;       // classes for the inner Container, not the band
}

// Container.astro
interface Props extends HTMLAttributes<'div'> {
  width?: ContainerWidth;
  as?: string;                   // wrapper tag, defaults to div
}
```

- **`id` is required on `Section`.** A band with no id cannot be linked to, and
  a page whose sections have no names is harder to review against its copy.
- **A tone is named for what it is, not for what it might become.** A dark band
  is called `ink` rather than `accent`, because it is never the accent colour and
  an accurate name beats a flexible one.
