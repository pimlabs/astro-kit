# src/kit/

Managed by astro-kit. Everything in this folder is kept current by
`astro-kit update`, so a fix made once in the kit reaches this site as a
reviewable diff. Do not edit these files by hand: the next update merges your
edit against the kit's change, and a clash leaves conflict markers.

## What lives here

| file | what it is | present when |
|---|---|---|
| `analytics.ts`, `analytics.test.ts` | Build-time resolution of analytics ids, suppressions and consent constants | analytics is on |
| `Analytics.astro` | Head bootstrap, consent seam, provider loaders | analytics is on |
| `photo-field.ts`, `photo.ts` | `photo()`, the Keystatic image field that shrinks a photo in the browser before the save | Keystatic is on |
| `admin-fields.ts`, `admin.css` | Form helpers for the admin: section headings, links to them, a character counter, a link to the page | Keystatic is on |
| `admin-dashboard.ts`, `photo-library.ts`, `admin-data.ts` | The numbers on the front page of the admin, the button that offers photos of the site, and what both read | The blog and Keystatic are on |
| `admin-article-list.ts`, `article-reader.ts`, `article-rows.ts` | The filters, the search and the calendar above the list of articles, how they know the articles, and the rules they go by | The blog and Keystatic are on |
| `article-redirects.mjs` | Keeps the old address of a renamed, deleted or archived article working, in `dist/_redirects` | The blog is on |
| `article-sections.ts` | The ready-made blocks in the text of an article: how they are stored and found again | The blog is on |
| `admin-sections.ts` | `articleSection()`, such a block in the editor | The blog and Keystatic are on |
| `approval.ts`, `admin-approval.ts` | Holds back articles that no approver has saved, before the build; the button of the approver in the form | `use_approval` is on |
| `admin-bulk-edit.ts`, `bulk-save.ts`, `admin-files.ts` | Another status or category for many articles in one save; the last one holds every call to Keystatic's server | `use_bulk_edit` is on |
| `admin-panel.ts` | Puts the front page numbers and the filters on Keystatic's screen, and takes them away | The blog and Keystatic are on |
| `keystatic-screen.ts`, `admin-safe.ts` | The places on Keystatic's screen that the kit relies on, and what keeps a failing part of ours from taking the admin down | Keystatic is on |
| `admin-menu.ts` | `menuIconStyle()`, the icons of the admin menu that `keystatic/menu-icons.ts` picks | Keystatic is on |
| `KeystaticApp.ts`, `keystatic-api.ts` | Admin page glue and the dev-only local storage API | Keystatic is on |

A flag that is off leaves no file behind, so the table above describes the
full set, not what this site has.

## Changing behaviour

1. **Through an answer.** Per-site differences are answers in `.astro-kit.yml`.
   Change one with `astro-kit update --set key=value`.
2. **Through a kit release.** If the code itself is wrong for every site, fix it
   in the kit repository and update. Site code in `src/lib/`, `src/components/`
   and `src/layouts/` is yours and imports from here, never the other way round.

## Opting out

A site that already has its own analytics or admin glue can adopt the kit
without this folder: `astro-kit adopt --exclude src/kit`. An excluded path is
never written or updated.
