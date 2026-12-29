# The starter: what a new site contains, and why

The starter is the smallest runnable site that carries everything the sites
before the kit learned, and nothing specific to one site. `astro-kit new` renders
it; after that the site owns it.

This page holds the reasons. The lists are generated from the code and are not
repeated here: every [file](reference/files.md), every
[question](reference/questions.md), the [components, helpers, scripts and
tokens](reference/starter.md), and [what managed files and the site expect of each
other](reference/site-api.md).

---

## 1. Principles

1. **Runs on the first command.** `bun install && bun run dev` works with every
   environment variable empty. Each feature degrades on its own: no key means a
   disabled form with a message, no analytics id means zero analytics bytes, no
   canonical host means a placeholder origin and a refused production deploy.
2. **Never invents a fact.** Every string a real organisation would have to
   supply (what it does, its address, its legal text) ships as an obvious
   placeholder that starts with the words `Replace this`. `bun run doctor`
   greps for that marker. Placeholder instructions are English whatever the
   site language, because they are addressed to the builder, not the visitor.
3. **Every trap in TRAPS.md is closed by construction** in the files that
   carry it, not by a note.
4. **One source per fact.** A value used in two places is exported once and
   imported, never retyped. Section 4 names the one source for each.
5. **Managed code is small and generic; starter code is where sites differ.**
   A file is managed only when a fix to it should reach every site and a site
   has no reason to edit it.
6. **Features are flags, and a flag that is off leaves no file behind.** A
   conditional file uses a conditional name, so it is absent, not empty.

---

## 2. Two layers

Every file under `template/` is in exactly one layer.

| layer | written by | kept current by | who edits it |
|---|---|---|---|
| STARTER | `new` only | nobody | the site |
| MANAGED | `new`, `adopt`, `update` | `update` (three-way merge) | the kit; a site changes it through answers |

The `starter:` globs in `kit.yml` decide. They are matched against the RENDERED,
site-relative path, after the name is rendered and `.jinja` is dropped, with `*`
not crossing `/`, `**` crossing any depth, and dotfiles matched. Everything under
`template/` that no starter glob matches is managed.

Managed code that a site imports lives in `src/kit/`, so a reader can tell it from
the site's own code by its folder, and `adopt` can be told `--exclude src/kit` on a
site that already has its own analytics and admin glue. `scripts/` has no such
border: the kit owns the files it put there, and a script the site adds is the
site's.

---

## 3. Why these defaults

| question | default | why |
|---|---|---|
| `use_keystatic` | `true` | Keystatic is on unless turned off, the owner's decision |
| `cloudflare_secrets_set` | `false` | A new repository has no secrets; with `true` its first push fails red on credentials. The runbook flips it once the secrets exist |
| `lastmod_routes` | the two legal pages | They are the only starter routes backed by exactly one content file. Articles that carry their own dates add `date` |
| `ci_checks_before_build` | `astro check` and `bun test` | The starter ships unit tests that lock the blank-id and OG-key traps. A site adopted with no tests must pass `--set 'ci_checks_before_build=["bunx --bun astro check"]'` |
| `public_cache_paths` | images, icons, the manifest and `/open-graph/*` | They are hand-placed or generated, not fingerprinted |
| `route_mode` | `none` unless `site_host` is set and `intake` is `none` | An intake site must not attach its hostname before the copy is approved; the launch commit sets it |
| `use_web3forms` | `true` | It also gates the contact form island: one flag, not two that must agree |
| `worker_name` | from the host or `site_name`, slugified | A name with characters outside `[a-z0-9 -]` still gives a default that passes validation |

---

## 4. How the pieces fit

Declarations are in [reference/starter.md](reference/starter.md); this section says
what they do not.

### Shared values

`src/lib/build-config.mjs` is plain ESM with JSDoc types, so `astro.config.mjs` can
import it before Vite exists and `src/` can import it too. `site` comes from
`<env_prefix>SITE_URL`, or from `FALLBACK_SITE_URL`, which is `https://<site_host>`
or `https://example.invalid`.

`src/lib/ui.ts` is rendered in one language and imports nothing. Every string is a
real, generic UI string written naturally in the chosen language. `formatDate` works in UTC, so it never shifts a day.

### Site settings

`src/data/site-settings.json` always has every key. The reader is permissive in what
it parses and strict in what it exports: text is trimmed, empty optional fields are
`undefined`, `legalName` falls back to `name`, `name` and `seo.*` fall back to
literals rendered from the answers, `phone` must look like a number, `postal` is present only when street, locality
and country are all filled, and `social` keeps only entries with a full web
address and a known platform. The admin form imports the same two rules from
`src/lib/field-rules.ts`, and the build warns about a value it leaves out. Importing it must not touch `astro:*`, because unit tests import it through
`seo.ts`. The file, its reader and the legal Markdown exist with `use_keystatic` off
too: the site reads them as plain files either way.

`src/lib/social.ts`, `src/lib/field-rules.ts` and `src/lib/whatsapp-link.ts` import nothing, so the admin bundle
can import them without pulling in the site.

### Texts an editor may change

`src/lib/editable-texts.ts` reads `src/data/header.json` and
`src/data/contact-page.json`, parsed and trimmed like the site settings. An emptied
header button shows `UI.header.cta`, and an emptied opening text leaves the paragraph
out. The button's link is code: a label cannot break navigation, an address can. The
home page's two buttons take the same label.

`editableSeo()` in `src/lib/seo.ts` builds the `ROUTE_SEO` row of the Contact page, so
`llms.txt` and the share card follow the admin too. A title or description that
another row already has gives way to the standard one, or to one with the path or title
added when that is taken too, with a build warning, because
`check-dist-seo.mjs` fails on two pages that share one and a form cannot compare pages.
The rows of the two legal pages are compared with the home page's texts the same way. Any other
row is used as written, so a noindex page may share the home description. Articles are not in the
table, so a text shared with one still fails the deploy. So does the standard text once an
`intake` site is live: `check-spec.mjs` refuses it, because nobody approved it.
A page the site adds does the same: its own singleton, then
`ROUTE_SEO['/services/'] = editableSeo('/services/', { title: [saved.title, 'Services'], description: [saved.description, '...'] }, ROUTE_SEO)`.

Not in the admin: the search texts of the two legal pages, because nobody tunes those
for search, and the cookie banner. Its text has to be true about what the site loads
and about the choice it gives, and a form can check neither.

### Blog (`use_blog`)

What decides whether an article is on the site is managed, in `src/kit/blog.ts`, so a
fix reaches every site. What a site changes is starter: the reader, the pages and the
form.

- An article is live when its status is `published` and its date has come, in the time
  zone `TIME_ZONE` of `src/lib/ui.ts`. `daily_rebuild` is on by default with a blog,
  because without it an article dated in the future waits for the next push.
- An editor's mistake does not fail a deploy, with the one exception below. An article without
  a date is left out with a warning, so is a category that does not exist, and two pages with the same search title or
  description get different ones, because `check-dist-seo.mjs` refuses twins.
- Categories live under `/blog/category/`, so an article can never take the address of one.
- The photo of a draft is removed from `dist/` (`src/kit/unused-originals.mjs`).
- A photo in the text gets several sizes from `image.layout` in `astro.config.mjs`, and
  `Prose.astro` tells the browser how wide the text is. `shareImage()` opts out: it uses one file.
- Drafts are built in dev and in the preview of a `content/` branch only, archived articles nowhere.
- A slug is lowercase letters and digits, with one hyphen or underscore between words (`SLUG`).
  The form refuses any other: a `?` or a `#` breaks every link to the page, and two addresses that
  differ in a capital are two pages. A file made by hand with another name is left out with a
  warning, and on a site with the admin `check-keystatic-data.mjs` fails and names it. An article
  of an old site whose address breaks the rule gets a new slug and a redirect from the old address.
- The address of an article keeps working when an editor changes its slug, deletes it or archives it.
  After each build `src/kit/article-redirects.mjs` adds exact rules to `dist/_redirects`: to the new
  address, or else to the category, or else to the blog. The rule of an archived article is a 302,
  because it may come back; the others are 301. Changed slugs and deletions come from git, so the
  build needs the full history, which `deploy.yml` fetches. On a rebuilt site `check-parity.mjs`
  accepts such an address as `moved`.
  - A rule in `public/_redirects` wins, an address that `audit/url-map.md` calls `gone` stays gone, and an
    address that has a page gets no rule. What is left out for another reason stands in the build log as a warning.
  - With `use_approval`, the older addresses lead to the slug that is on the site while a new one waits,
    with a 302.
  - Outside the admin, an article or a category counts as renamed only when its text or its title stayed
    the same. A developer who replaces `event-2025.md` with a similar `event-2026.md` has deleted one and
    added another, although `git log` shows a rename. In the admin, one save is always one article.
  - The build also adds a rule for the whole blog to `dist/_headers`, so that a browser asks again each
    time. It would keep a 301 for good otherwise, and go in a circle once an editor takes a new slug back.
    A blog at `/` gets no such rule.
  - An article counts as on the site from its `publishDate`, and once it was approved or the list of approvers
    was emptied. Before that it takes no address from another one.
  - When several articles had one address, the last one that was on the site there decides. After a
    `git pull` that was pushed to `main`, git no longer tells for sure which one that was. The same with
    `use_approval` when both of them wait at once.
  - An article set back to Draft gets none: its addresses answer 404 until it is published or deleted, and the
    build log names them.
  - Not covered: the later pages of a list (`/blog/page/3/`), and a slug changed outside the admin together
    with the title. That is a deletion, so write the rule in `public/_redirects`.
  - `astro dev` and `bun run preview` do not read the rules. `bun run preview:worker` does.
- The admin lists the newest article first from a list of slugs in its bundle, which anyone can
  download. It names only articles that are on the site.

- A ready-made block in the text (a note, a card to another article, an invitation) is one tag without
  children in the Markdown, such as `<ReadAlso post="first-steps" />`. Markdown leaves it alone, and
  `ArticleBody.astro` puts a component in its place, so the site needs no MDX. A new block goes into
  `keystatic/sections.ts` and `src/components/ArticleSection.astro`. Before a block is taken away,
  remove its tags from the articles, or the admin refuses to open them.

### Many articles at once (`use_bulk_edit`)

Off by default, because Keystatic has no official way to save many entries and this has only been
tried against a stand-in for Keystatic Cloud. The kit makes the calls that Keystatic itself makes, with
the login of the editor, all of them in `src/kit/admin-files.ts`. `check-admin.mjs` compares them with
the installed package, so a version of Keystatic that changes them does not get into a release. The
save replaces the lines `status` and `category` and leaves every other byte. It reads each file again
first, and leaves an article that changed since the list was opened.

No check sees a change on Keystatic's server. Then a save is refused, or its outcome is unclear and the
editor is told to look at the list first. It also needs the branch among the first 100 of the repository.

### Approval before an article is live (`use_approval`)

Off by default, and still off when it is on but `keystatic/approvers.json` lists nobody. Keystatic
Cloud has no roles, and GitHub cannot protect `main` in every plan, so the site itself decides. Keystatic
Cloud commits as `keystatic-cloud[bot]` and names the person in `Co-authored-by`. Before the
build, `src/kit/approval.ts` reads that along the first parents of `main`. An article last saved by
somebody who is not on the list goes back to its last approved version, with its photos and its slug,
or to Draft when there is none. Only the checkout of that run changes, and an editor cannot stop a deploy.

- There is no status for it: an editor chooses Published, and the article waits.
- The button in the form decides nothing. It stores a time, because Keystatic saves only what changed. Who made the commit decides.
- An old save is judged by the list of its own time, so a new list takes nothing off the site. Emptying the list releases all that waits, for good.
- An article that an editor took down and published again exactly as it was approved needs no second approval. Changed in any way, also by Keystatic, which rewrites an imported file at its first save, its approved version is on the site until an approver saves it. What an approver took down stays down.
- A commit that is not by Keystatic Cloud counts as approved, and so does a merged pull request with everything in it. That needs a merge commit: a squash or rebase may keep the bot as author, and is then held.
- So does the merge that `git pull` makes when a developer has commits of their own: pushed to `main`, it approves all that waits, and nothing says so. Developers use `git pull --rebase`, or only pull requests.
- Not covered: a deleted article, Draft and Archived (they only take something down), and everything that is not an article. It stops a mistake, not somebody with technical knowledge who wants past it.
- `/admin-data/dashboard.json` tells the admin what waits, as of the last build. Anyone can open it, so it holds a hash of each slug and never the slug.
- `use_bulk_edit` does not offer an article that waited at the last build. It does offer drafts, and an article that an editor saved since: an approver who changes those approves their text, and the question says so.
- The preview of a `content/` branch shows text nobody approved. That is what it is for, but anyone with its address can read it.

Not proven yet with a site on the real Keystatic Cloud. Six hundred of its public commits, from 51
repositories, all had this author and exactly one name. Check first that the commit of an editor
without a GitHub account names that editor, with the address of the login. A save that names nobody is held; if it names somebody
else, the list cannot tell people apart.

### Widgets (`use_widgets`)

Off by default: a small site changes its footer once, in code. On, `src/data/widgets.json` holds the
blocks of the footer and, with a blog, the ones beside an article. `src/lib/widgets.ts` fills them and
leaves out a block with nothing to show. The site name, the social links and the legal line are no
blocks, because every page needs them. A site that puts the related articles beside the text no
longer shows them under it.

### WhatsApp (`use_whatsapp`)

`src/data/whatsapp.json` is the only place a number lives, and the kit seeds none.
Contacts without a name or a usable number are dropped. A page says whose it is with
`<Layout whatsappContact="<contact id>">` or `<WhatsAppLink contact="<contact id>">`.
With one contact, or a matching id, a button is a direct link; otherwise it lists
every contact by name. An id that matches nothing, or two contacts, logs a build
warning and lists every contact. It never opens another contact's chat.

### SEO, structured data and navigation

`/` uses the default title from site settings; every other route is
`<route title> | <site name>`; an explicit `title` is used as given. The description
falls back to the default one. A `noindex` page emits no canonical and no `og:url`.

Every page carries one JSON-LD `@graph`: Organization everywhere, WebSite on `/`
only, with no SearchAction. No logo or image appears until `ORGANIZATION_IMAGES`
names a file, and nothing is emitted for an empty field.

A page says what it is through props of `<Layout>`, and `resolveSeo` settles the
title, description, image and dates once, so the meta tags and the JSON-LD cannot
disagree:

```astro
<Layout
  title={`${post.title} | ${SITE_NAME}`}
  description={post.description}
  crumbs={crumbs}
  article={{ headline: post.title, publishedDate: post.publishDate, modifiedDate: post.updatedDate }}
  {...await shareImage(post.cover, post.coverAlt)}
>
```

- An empty or `null` title, description or image counts as not given, so a cleared
  admin field falls back to the route's own value.
- A date is a day, or a time with its zone. A time without a zone keeps its day,
  because Google reads it in its crawler's zone. A bad date is left out. To publish
  the time, quote it in the front matter with its zone, such as
  `"2026-01-31T08:00:00+07:00"`: YAML turns an unquoted time into UTC and drops the
  zone, so of a `Date` only the day is used. That can be the wrong day when the
  unquoted time has a zone: in Jakarta (`+07:00`), anything from 00:00 to 06:59 is
  published as the day before. With quotes, or without a zone, the day is right.
- A generated card never becomes the `image` of an `Article`: Google asks for a
  picture of the subject, not of the title.
- A page outside `ROUTE_SEO` without a photo shares the card of the home page. An SVG
  or a GIF counts as no photo, because Astro refuses the first and stacks the frames of
  the second. Show an SVG from a collection on the page with `<img src={cover.src}>`:
  `<Image>` ships a copy next to the original, and `check-dist-assets.mjs` then fails
  on the original.
- A description over 160 characters is cut after a word, with an ellipsis, in the head
  only. It never ends at a full stop, which may belong to an abbreviation. `check-spec.mjs`
  accepts the cut form of an approved text.
- `Article` and `BreadcrumbList` have builders because Google still uses them
  (checked 27 December 2026). FAQ results ended in May 2026, so there is no FAQ
  builder. Any other type goes in through `schema`. A business with a public address
  adds its `LocalBusiness` subtype that way.
- There is no `noindex, follow` for the later pages of a list. Google asks for each
  page to be indexed under its own canonical, which is what a page gets by default; it
  needs its own title and description.

Every `href` in `nav.ts` ends in `/` or is `/#id`. The event check reads
`track: 'cta_click'` written as a property, so keep that exact spelling.

### Layout

Head order: charset, viewport, icons and manifest, `theme-color` (the literal value
of `--color-background`), generator, `<Seo />`, then `<Analytics />`. Body: a skip link
to `#main` as the first focusable element, header, main, footer, then the consent
banner. The banner is never in `<head>`.

### Legal pages

`privacy` and `terms` are entries of the `pages` collection, whose schema is
permissive. They start with `draft: true` and a placeholder body. A draft renders
`noindex` with a notice, and `draftRoutes()` leaves it out of the sitemap and
`llms.txt`. An editor publishes one by unticking Draft, so each has a description of
its own from the start, and its editor offers no Heading 1, table or image. The layout prints a pasted Heading 1
as an `h2`. The search title comes from `ROUTE_SEO`, the visible heading from the
entry.

### Keystatic (`use_keystatic`)

Storage is local under `astro dev` and Keystatic Cloud everywhere else. The official
`@keystatic/astro` integration is never added: `astro.config.mjs` mounts the local
storage API only under `astro dev`, and the admin route is a page of the static build.
`public/_redirects` therefore ends with the two lines that send deep admin URLs to
`/keystatic/`, last because the first match wins.

What Keystatic has no setting for (headings and links in a form, a character count, icons in
the menu) is in managed files under `src/kit/`, so one fix after a Keystatic update reaches every
site. Only the choice of icons is a starter file, `keystatic/menu-icons.ts`.

Those parts hang on places in Keystatic's screen that it does not promise, so three things keep
an update of Keystatic from breaking an admin:

- The kit decides the version. Dependabot skips `@keystatic/*`, and `check-keystatic-version.mjs`
  asks a site for the version of its kit release. A security fix therefore waits for a release too.
- The places stand in one file, `keystatic-screen.ts`. `check-admin.mjs` opens every screen in the
  kit's CI, uses each part, and names the place that is gone. Keystatic's own API is not wrapped:
  a layer over it would be a second API to keep up, for a change of CMS that may never come.
- Each part stands inside `admin-safe.ts`, so one that fails leaves Keystatic's own screen working.

Every optional field that has a pattern starts it with `^$|`, so an empty value
saves. The default description stops at 160 characters, the limit in
`check-dist-seo.mjs`. Group modules are never given an explicit return type.

No label or description in the admin config may contain `googletagmanager`,
`clarity.ms`, `connect.facebook.net` or `__<event_prefix>Consent`: the admin bundle
ships in `dist/`, and CI greps `dist/` for those strings on a build with no ids.

### Analytics (`use_analytics`)

An id that is set, after trimming, is the on switch. `<env_prefix>ANALYTICS_OFF`, and
`astro dev` without `<env_prefix>ANALYTICS_DEV`, return no providers before any id
resolves. `hasAnyProvider` is the one gate: `Analytics.astro` and the banner both read
it and render nothing without a provider.

Consent Mode v2 denies all four signals before any Google script is requested. The
GA4 and GTM loaders are injected only while the stored decision is not `denied`;
Clarity and Meta Pixel load only on grant. Grant updates `analytics_storage` alone, in
the one `grantConsent()` that both the banner and the restore of a stored record call.
`track()` returns unless consent is granted, or when the event is switched off in
`src/data/analytics.json`. In the banner, Accept and Reject are equal in size, it is
not a modal, and Reject carries no `data-track`.

`data-track` attributes are emitted whether or not analytics is on: without the
listener they do nothing, and turning analytics on later then needs no edit to the
header, the footer or the home page.

### Contact form (`use_web3forms`)

With no access key the form renders disabled with a message and never fetches. A
filled honeypot reports success without sending, and the first invalid field receives
focus. On success the form dispatches `<event_prefix>:track` as a literal string,
because `src/kit/analytics.ts` must never enter a client bundle. `contact.astro` reads
the key and passes it as a prop, so the island works with either `env_prefix`.

### Design tokens

`global.css` clears Tailwind's colour, text, radius, shadow, spacing and container
scales with `initial` and declares only its own, so a step outside the list generates
no CSS. Every colour is a six-digit hex literal, because the Open Graph route parses
them. Values are neutral: no brand, one light mode. No component holds a hex literal or
an arbitrary value.

The header of `global.css` also carries `@budget` lines (most tokens per kind),
`@contrast` lines (pairs and their minimum ratio) and `@allow` lines (the only weights,
text colours, line heights and radii a page may use, each kind checked only when listed). `scripts/check-design.mjs` checks
`src/` against them. It fails only when `global.css` has one of those lines, so a site
made before the check gets a report and exit 0.

### Doctor

`bun run doctor` is read-only and offline by default: it never calls `wrangler`, and
calls `gh` only with `--github`, to list the names of the Actions secrets on `origin`.
A list it cannot read is a failure, never a pass. The Cloudflare account row in
`docs/decisions.md` blocks launch on its own until it is answered. The TRAPS checks
that apply to starter files are ported to it, because `update` cannot fix those files.

### Site documents

`AGENTS.md` carries the hard rules, what is managed and what is the site's, and the
commands to run before claiming done. `docs/decisions.md` is one table of the
questions every site has to answer, prefilled from the answers where the kit knows
them, each with a default to use while it is open.

---

## 5. Conventions for template authors

- **Rendering.** Only files ending in `.jinja` are rendered. Name a file
  `.jinja` only when it contains a template tag. Inside one, any literal `[[`,
  `[%` or `[#` breaks rendering: wrap that span in `[% raw %]...[% endraw %]`.
- **Answers inside code.** Interpolate every free-text answer with `| dump`,
  which yields a quoted string valid in JSON, TypeScript and YAML:
  `name: [[ site_name | dump ]]`. Never hand-quote an answer.
- **Conditional files** use a conditional name. A
  conditional block inside a file uses `[%- if x %]` so a false branch leaves
  no blank lines.
- **Answers that are off are undefined.** `event_prefix` and
  `analytics_providers` exist only when `use_analytics`; guard every use.
- **A new check** goes into `scripts/check.mjs` and `deploy.yml`. `check` and
  `check:dist` in `package.json`, a starter file, call that managed script, so
  the check reaches existing sites too.
- **Placeholders** begin with `Replace this`, state what should go there, and
  never name a fact.
- **URL shape.** Directory format, every internal `href` ends in `/` (or is
  `/#id`), and every route key in `ROUTE_SEO` is normalised.
- **Comments** flag a silent trap or say what a non-obvious block is for, in a
  line or two. Keep trap comments, leave out history.
- **No emoji, no em dash, no en dash** in any file.
- **English on disk**, except the `id` branch of user-facing strings.
- **Tests** import pure modules only; nothing a test imports may import
  `astro:*` at the top level.

---

## 6. Dependencies

Every version in `package.json` is an exact pin, taken from a set that passes CI's
five starter builds. `astro` and the integrations follow the latest stable release; a
major is decided on its own. `engines.node` is the minimum of the pinned `astro`. No
`bun.lock` ships: the first `bun install` writes it, and it must be committed, because
CI installs with `--frozen-lockfile`.

TypeScript stays on 6.x: `@astrojs/check` 0.9 fails on 7 with an error that reads like
a broken install. React is a dependency only with `use_keystatic` or `use_web3forms`.

There is deliberately no `deploy` script: production deploys come from CI on `main`,
and `.claude/settings.json` denies `wrangler deploy`.

The sitemap drops `/keystatic`, `/404` and every draft route.
`build.inlineStylesheets` stays `'auto'`. There is no `fonts` block: the starter ships
the system stack.

---

## 7. Preview and deploy, end to end

| where | command or trigger | what it proves |
|---|---|---|
| laptop or cloud session | `bun run dev` | Pages render; Keystatic admin at `/keystatic/` writes local files |
| laptop or cloud session | `bun run build && bun run preview` | The static build, fast, without Cloudflare's router |
| laptop or cloud session | `bun run preview:worker` | Cloudflare's real asset router on `localhost:8787`: `_headers`, `_redirects`, 404 status, trailing-slash 307. Local only, needs no login |
| push to `preview/<name>` | `deploy.yml` uploads a version with a branch alias | A stable `*.workers.dev` URL in the run summary and a commit status, `noindex`, analytics off, canonical still production |
| `main` | `deploy.yml` deploys | Production, only when `site_host` is set and the secrets exist |

Previews need `cloudflare_secrets_set: true` and a Worker that exists, so the
first deploy from `main` comes before the first preview. The runbook walks
through that order.

---

## 8. Claude Code cloud sessions (`use_claude_cloud`)

A cloud session clones the repository and has nothing else: no laptop files, no
`.env`, no cached logins. The starter makes it self-sufficient.

- `.claude/settings.json` registers a `SessionStart` hook,
  `bash "$CLAUDE_PROJECT_DIR/scripts/claude-cloud-setup.sh"`.
- The script exits 0 immediately unless `CLAUDE_CODE_REMOTE` is `true`, so it
  costs nothing locally. In a cloud session it installs bun at `bun_version`
  through npm when missing or different (the npm registry is reachable under
  the default network policy), appends its bin directory to `PATH` through
  `$CLAUDE_ENV_FILE`, runs `bun install --frozen-lockfile` (falling back to
  `bun install` with a warning when no lockfile exists), copies `.env.example`
  to `.env` when absent, and prints one summary line. A failure prints its
  cause on stderr and exits non-zero; it never blocks the session.
- A cloud session opens its PR as today and, when the owner asks, pushes the
  commit to a `preview/` branch; the preview URL is a commit status on it
  (`gh pr checks`). A pull request alone runs no CI. Rendering a page
  inside the session uses curl against `bun run preview`, or a Playwright script
  with `chromium.launch({ headless: true })` when Playwright is installed.
- `docs/claude-cloud.md` covers creating the environment, the network policy,
  installing the Claude GitHub App on the repository owner, why no real
  analytics id belongs in the environment, and what cannot work there (the
  Keystatic Cloud login, anything needing the owner's accounts).
- `.claude/settings.json` denies, in every session: `wrangler login`,
  `wrangler whoami`, `wrangler deploy` (except `--dry-run`),
  `wrangler versions upload|deploy`, `wrangler secret`, `gh secret`,
  `git push` to `main`, force pushes, `git reset --hard`, `rm -rf`. It sets
  `attribution.commit` and `attribution.pr` to empty strings.

---

## 9. Turning a feature on or off after `new`

`astro-kit update --set <flag>=<value>` adds or removes the MANAGED files for
that flag. Starter files are the site's and are never touched, so the wiring
they need is manual, and small by design:

| flag on later | managed files added | starter edits you make |
|---|---|---|
| `use_analytics` | `src/kit/analytics*`, `src/kit/Analytics.astro`, check script, rule | Add `<Analytics />` and `<ConsentBanner />` to Layout, copy the catalogue, JSON and banner from a fresh `astro-kit new` |
| `use_keystatic` | admin route, `src/kit/Keystatic*`, check script, rule | Add deps, the dev API integration, `keystatic.config.ts`, `keystatic/`, the `_redirects` lines |
| `use_web3forms` | forms rule | Add the island, `forms.ts`, React, and the form block in `contact.astro` |
| `use_whatsapp` | none, only the doctor check | Copy `src/data/whatsapp.json`, `src/lib/whatsapp*.ts` and `src/components/WhatsApp*.astro` from a scratch `astro-kit new --set use_whatsapp=true`, then the lines that name WhatsApp in Layout, `contact.astro`, `ui.ts`, `Button.astro` (`popovertarget`), the Keystatic config and the event catalogue |
| `use_blog` | `src/kit/blog.ts`, `src/kit/article-sections.ts`, `src/kit/article-redirects.mjs`, `src/kit/unused-originals.mjs`; with the admin also `src/kit/admin-article.ts`, `admin-sections.ts`, `admin-dashboard.ts`, `admin-article-list.ts`, `article-reader.ts`, `article-rows.ts`, `admin-panel.ts`, `photo-library.ts`, `admin-data.ts` and `article-order.mjs` | First bring `seo.ts`, `schema.ts`, `share-image.ts`, `Seo.astro`, `Breadcrumbs.astro` and the `crumbs` prop of Layout up to v0.13.0, as its entry in the CHANGELOG says: the blog reads `editableSeo`, `metaDescription` and `machineDate` from them. In a `share-image.ts` of v0.13.0, also add `layout: 'none'` to its `getImage()` call: the blog's `image.layout` reaches it, and `check-dist-assets.mjs` then fails on the extra files. Then copy `src/lib/articles.ts`, `src/pages/blog/`, `src/pages/admin-data/`, `src/components/Article*.astro`, `ContactBox.astro`, `Prose.astro`, `keystatic/sections.ts` and `keystatic/groups/blog.ts` from a scratch `astro-kit new --set use_blog=true`, then the lines that name the blog in `content.config.ts`, `seo.ts`, `nav.ts`, `ui.ts`, `robots.txt.ts`, `astro.config.mjs`, the Keystatic config and its menu icons. Set `daily_rebuild` and add the `/blog/` line to `lastmod_routes` yourself: recorded answers do not change |
| `use_approval` | `src/kit/approval.ts`, `admin-approval.ts`, the step in `deploy.yml` | Make `keystatic/approvers.json` with `{ "approvers": [] }`. In `keystatic/groups/blog.ts` import `approval` from `../../src/kit/admin-approval` and add `approvedAt: approval(),` under `status`. Copy `src/pages/admin-data/dashboard.json.ts` from a scratch `astro-kit new --set use_blog=true --set use_approval=true`. The list and the dashboard need `withArticleList()` and `showDashboard()`. Then add the addresses to the list. To turn it off for a while, empty the list. To remove it, first take `approval` out of `keystatic/groups/blog.ts` (the import and the field) put the `dashboard.json.ts` of a scratch site without `use_approval` in place of yours, and delete the `approvedAt:` lines in `src/content/posts/`, which the admin otherwise refuses. Then `astro-kit update --set use_approval=false`, and delete `keystatic/approvers.json` |
| `use_bulk_edit` | `src/kit/admin-bulk-edit.ts`, `bulk-save.ts`, `admin-files.ts` | Import `allowBulkEdit` from `./src/kit/admin-bulk-edit` in `keystatic.config.ts` and call it at the end. The list of articles needs `withArticleList()` |
| `use_widgets` | none | From a scratch `astro-kit new` with the same answers and `--set use_widgets=true`, copy `src/data/widgets.json`, `src/lib/widgets.ts`, `keystatic/groups/widgets.ts`, and `Footer.astro`, `FooterBlock.astro` and `ContactDetails.astro` from `src/components/`; with a blog also `ArticleSidebar.astro`, `ContactBox.astro` and the lines about `blocks` in `src/pages/blog/[slug].astro`. Add `latest` to `UI.blog` with a blog, then the lines that name the widgets in the Keystatic config and its menu icons |
| `use_claude_cloud` | setup script, cloud guide | Add the `SessionStart` hook to `.claude/settings.json` |
| `intake` | both gate scripts, `intake.md` rule, the CI steps in `deploy.yml` | Copy `spec/` (and `audit/` for a rebuild) from a scratch `astro-kit new --set intake=...`, add the `check:spec`, `check:parity` and `gate` scripts, see [INTAKE.md](INTAKE.md#9-turning-intake-on-later) |

Turning the blog off again (`use_blog=false`) removes the managed files and nothing else, and the
build then fails on their imports. Remove by hand what the row above adds, starting with
`articleOrder`, `articleRedirects` and `unusedOriginals` in `astro.config.mjs`. `daily_rebuild: true` and the `/blog/`
line of `lastmod_routes` stay in `.astro-kit.yml` until you set them back. Every article address
stops working, so add redirects.

`data-track` attributes are already in place, so analytics needs no markup
change beyond the two components.

---

## 10. Deliberately left out

Portfolio, people or any other site-specific content model; brand
colours, fonts and marks; motion; lab and prototype pages; a homepage
singleton (add per-page singletons per site, following
`.claude/rules/keystatic.md`); Partytown; a dark mode; a `deploy` script.
