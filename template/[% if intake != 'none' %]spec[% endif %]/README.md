# spec/

The record of what this site is allowed to say. Nothing here is a page: a page
reads its text from `src/data/`, Keystatic or `src/content/`, and approved copy
is moved there verbatim. What `spec/` decides is which copy is approved, and
`bun run gate` fails a build headed for production when a page carries anything
that is not.

| path | holds |
|---|---|
| `sitemap.md` | Every route, its kind and purpose, and the sections a page will have. Never copy |
| `content/<route>.md` | One file per `page` route: front matter with the status, then the copy section by section |
| `content/_chrome.md` | Strings shared by every page: statement, tagline, header CTA, nav labels |
| `content/_TEMPLATE.md` | The format to copy for a new page. Never a route |
| `drafts/` | Copy an agent drafted at the owner's request, kept apart until a human moves it |
| `design.md` | Reference sources, directions, and the design tokens with their status |
| `features.md` | Forms, interactive pieces, collections and embeds the site must have |
| `questions.md` | Content gaps that need an owner answer |
| `sources/` | The owner's narrative as Markdown, with the original beside it |
| `references/` | Captured reference sites, the moodboard, and extracted palettes |
| `assets/` | Logo and photos, each with its source and licence |

## The three statuses

- `draft`: being written.
- `review`: complete and in front of the owner, usually on a branch preview.
- `approved`: a named person read it. `approvedBy` holds the name and
  `approvedOn` the date, and both are required.

Approval lives in one place: the `status` field in the front matter of the
file it concerns. `sitemap.md` approves the structure (which routes exist), each
file in `content/` approves that page's copy. A draft is treated like a missing
file on production.

## Rules

- **Never invent content.** Every sentence in `content/` comes from a source and
  says which one: a repo path with lines (`spec/sources/narrative.md#L12-L40`,
  `audit/pages/about-us.md`) or an owner answer (`owner: <name>, <date>, <channel>`).
  A fact with no source becomes a row in `questions.md`, and the section stays empty.
- **Only a human sets `approved`.** An agent may write down an approval the
  owner gave in words, recording the owner as `approvedBy` and the channel in `source`.
- The sections column of `sitemap.md` and every HTML comment are notes for
  builders. They are never copy and never render.
- `## unplaced` in a content file holds approved copy with no section yet. It
  never renders.
- Approved copy moves into `src/data/`, Keystatic or `src/content/` verbatim.
  After launch the Keystatic entry is the live copy and this file stays as the
  record of what was approved.
- Nothing the kit measures (`astro-kit capture`, `palette`, `audit`) applies
  itself. A `proposed` design token or a `pending` redirect becomes real only
  when a human approves it.

## Gates

```sh
bun run check:spec              # spec/ well formed, before the build
bun run build && bun run gate   # dist/ carries only approved content
bun run gate -- --production    # rehearse launch: approval findings fail too
bun run doctor                  # what still blocks launch
```

The gates report on every build and fail only when the build is headed for the
real hostname, which starts when `route_mode` stops being `none`.
