# Changelog

What each astro-kit release changes, so a site can read it before `astro-kit update`. Only managed files ever reach an existing site; starter changes apply to sites created afterwards.

The releases up to v0.13.0 were made before this repository was public. They stay listed for the history, but their tags are not here, so `update` cannot start from one of them or go back to it.

## Unreleased

## v0.17.0 (2026-12-29)

- An editor can put ready-made blocks in the text of an article: a note, a card that leads to another article, and an invitation with the contact button.
  - They are under the + in the bar of the editor. The rules are managed, in the new `src/kit/article-sections.ts` and `src/kit/admin-sections.ts`; the blocks themselves are the site's own, in `keystatic/sections.ts` and `src/components/ArticleSection.astro`, so a site can add its own.
  - A block that points at an article that is not on the site is left out, and the build says so. The summary and the reading time of an article do not count them.
  - New sites with `use_blog` have them. **Existing sites with this blog, by hand and optional:** `update` brings the files in `src/kit/`. From a scratch `astro-kit new --set use_blog=true`, copy `keystatic/sections.ts` and `ArticleSection.astro`, `ArticleBody.astro` and `ContactBox.astro` from `src/components/`. Then add `components: articleSections` to the `body` field in `keystatic/groups/blog.ts`, `readAlso` to `UI.blog` in `src/lib/ui.ts`, use `<ArticleBody>` for `<Prose>` in `src/pages/blog/[slug].astro`, and take the `:not(:where(.article-section *))` parts of the new `Prose.astro`.
- New question `use_widgets`, off by default: an editor arranges the blocks of the footer in the admin, and with a blog also blocks beside every article (contact, related or newest articles, categories, a text).
  - Without it, the footer is code as before. It starts with the footer every site has, and with nothing beside the articles.
  - All of it is starter files, so **existing sites** get nothing at `update`; `docs/STARTER.md`, section 9, says what to copy.
- New question `use_bulk_edit`, off by default: an editor ticks articles in the list of the admin and gives them another status or category in one save.
  - It names every article and what happens to it before it saves, and can take each change back afterwards, until the tab closes. It changes one line in each file and nothing else, all of them in one commit or none. An article that somebody else has just changed is left as it is.
  - **Not yet proven with the real Keystatic Cloud**, only with a stand-in for it. Keystatic has no official way to save many entries, so the kit makes the calls Keystatic itself makes. They stand in one file, `src/kit/admin-files.ts`, and `check-admin.mjs` compares them with the installed version. Where Keystatic Cloud refuses, nothing is saved. Try it once on a `content/` branch.
  - **Existing sites with this blog and `withArticleList()`, optional:** `astro-kit update --set use_bulk_edit=true`, then call `allowBulkEdit()` from `./src/kit/admin-bulk-edit` at the end of `keystatic.config.ts`.
- New question `use_approval`, off by default: an article that an editor publishes reaches the site only after an approver saves it too.
  - It works once `keystatic/approvers.json` lists the e-mail addresses with which the approvers sign in to Keystatic Cloud. Empty, as it starts, holds back nothing.
  - An approver works in the admin alone: the dashboard counts what waits, the list filters it, and a button in the article makes it possible to save it as it is.
  - A new step in `deploy.yml` puts a held article back to its last approved version, or to Draft when there is none, in the checkout of that run only. The rest of the site is deployed as usual. A commit of a developer and a merged pull request are never held.
  - **Not yet proven with real saves of the real Keystatic Cloud.** Before you rely on it, let one editor and one approver save, and check that each commit names that person in `Co-authored-by`. `docs/STARTER.md` says what it does not cover.
  - **Existing sites with this blog, optional:** `docs/STARTER.md`, section 9, says what to add.
- The admin loads the kit's stylesheet first, so a rule of the site's own wins over an equally strong one of the kit. `src/kit/admin.css` styles classes that begin with `admin-`, which a site may use too, and it used to load last.
  - **Existing sites:** `update` moves the import in `src/pages/keystatic/[...params].astro` (managed). With a stylesheet of your own for the admin, look at the admin once afterwards: rules of yours that the kit's used to override now apply. A site that edited this page near its imports may get a conflict; keep the import of `admin.css` once, above all others.
- The old address of an article keeps working when an editor changes its slug, deletes it or archives it. It used to answer 404, and on a rebuilt site it could stop the next deploy.
  - After each build, `articleRedirects()` in the new `src/kit/article-redirects.mjs` (managed) adds rules to `dist/_redirects`: to the new address, or else to the category of the article, or else to the blog. The same goes for a category that was renamed or deleted. Your own rules in `public/_redirects` win, and an address that `audit/url-map.md` calls `gone` stays gone.
  - `check-parity.mjs` (managed, rebuild sites) reports a `gone` address that a build redirects (`gone-redirected`). It is only a report, so no site that passed fails now.
  - It reads changed slugs and deletions from git, so it also covers those of before the update.
  - It also adds `Cache-Control: public, max-age=0, must-revalidate` for the blog to `dist/_headers`, which its pages have anyway. A browser that kept a 301 would go in a circle once an editor takes a new slug back.
  - In the admin one save is one article. For a developer, an article or a category was renamed only when its title or its text stayed the same; anything else is a deletion and a new one.
  - New sites with `use_blog` have it. **Existing sites with this blog, by hand and recommended:** after `update`, import `articleRedirects` from `./src/kit/article-redirects.mjs` in `astro.config.mjs` and add `articleRedirects()` to `integrations`, with the address of the blog as its argument when that is not `/blog/`. Then look at the next build: it names every address it leaves out. The help under Slug and Status in `keystatic/groups/blog.ts` still says that old links stop working; take the new texts from a scratch `astro-kit new --set use_blog=true`.
- `scripts/check-admin.mjs` (managed) uses the Chrome that `CHROME_PATH` names when that file exists, as `capture` does. Before, it stopped where only that Chrome is installed.

## v0.16.0 (2026-12-28)

- The kit decides the version of Keystatic, because the admin holds parts of the kit's own that Keystatic does not promise a place for.
  - `.github/dependabot.yml` (managed) leaves `@keystatic/*` alone, **also when the update is a security fix**: that comes with a release of the kit, whose own Dependabot looks for one every weekday.
  - `scripts/check-keystatic-version.mjs` (new, managed) fails `bun run check` when `package.json` has another version than the one this release was tested with, and prints the command that sets it. It does not run in `deploy.yml`, so a save in the admin still goes live.
  - **Existing sites with Keystatic, by hand:** run `bun run check` after `update`. Where it asks for it, run the command it prints, now `bun add --exact @keystatic/astro@6.0.0 @keystatic/core@0.6.10`. To stay on another version on purpose, delete the check.
- `scripts/check-admin.mjs` (new, managed) opens every screen of the admin in a browser, uses each part the kit adds, and names the place on Keystatic's screen that is gone. The CI of the kit runs it, so a version of Keystatic that breaks the admin does not get into a release.
  - It opens an entry in a folder too, in a collection with `**` in its path.
  - New sites run it with `bun run check:admin`. In an existing site: `bun scripts/check-admin.mjs`, or add the script to `package.json`. It needs Playwright and says how to get it.
- A part of the kit that fails in the admin no longer takes the whole form with it. The outline, a heading or a character count goes away, a photo field falls back to Keystatic's own, and the dashboard says that its numbers could not be loaded.
  - `OwnPart` and `ownInput()` in the new `src/kit/admin-safe.ts` do this, also for parts of your own.
  - What the kit relies on in Keystatic's screen stands in one file, the new `src/kit/keystatic-screen.ts`.
- The list of articles in the admin has filters, a search in the titles, and a calendar (`withArticleList()` in the new `src/kit/admin-article-list.ts`, managed).
  - Keystatic's own list searches slugs only. Filter by status, category and tag; the filter stays in the address, so the way back from an article leads to the same list.
  - The calendar shows the articles by publish date, with the ones that have no date below the month.
  - An article that Keystatic cannot open is in the list too, under its slug.
  - The numbers on the front page of the admin lead to the list with that status, and a button there opens the calendar.
  - The photo library says in which articles a photo is used, with a link to each, and finds a photo by any of their titles.
  - New sites with `use_blog` have all of it. **Existing sites with this blog, by hand and optional:** put `withArticleList(...)` around `collection({ ... })` of `posts` in `keystatic/groups/blog.ts`, and copy `src/pages/admin-data/` from a scratch `astro-kit new --set use_blog=true` for the names of the categories and the use of a photo. Without these steps the admin works as before.
- `capture` and `audit` keep the full gap between two requests to a host, also when a busy machine holds one up just as it starts. The next one could follow too soon.

## v0.15.0 (2026-12-28)

- The admin of a site with `use_blog` shows how the site stands, and offers the photos that are on it.
  - The front page of the admin starts with the number of live, draft and scheduled articles, the newest ones and a button to write one (`src/kit/admin-dashboard.ts`, managed). It is a panel of our own above Keystatic's cards; take `showDashboard()` out of `keystatic.config.ts` for none.
  - The featured photo of an article can be chosen from the photos that are on the site already (`withLibrary()` in `src/kit/photo-library.ts`, managed). It is saved as a copy, like an upload, and a photo in several articles is offered once. Animations are left out. The build makes a copy and a small one of every photo, so it takes longer the first time.
  - Both read `/admin-data/`, which anyone can open. It names no draft, and its photos carry nothing of what the camera wrote into the upload.
  - New sites with `use_blog` have both. **Existing sites with this blog, by hand and optional:** `update` brings the files in `src/kit/`. Run `bun add --exact sharp@0.35.6`, copy `src/pages/admin-data/` from a scratch `astro-kit new --set use_blog=true`, export `imageAt` in `src/lib/articles.ts`, add `Disallow: /admin-data/` in `src/pages/robots.txt.ts`, then call `showDashboard()` at the end of `keystatic.config.ts` and put `withLibrary()` around the photo field in `keystatic/groups/blog.ts`.
- `astro-kit new` asks git for your name and email before it writes anything, and says how to set them. When a later step fails, such as a signed commit, it removes the files it wrote and nothing else, so the same command can run again. It used to leave a full folder that refused every retry. `release` checks the name and email first too.
- `astro-kit release --push` pushes the commit and the tag together or not at all. Where `main` is protected, the tag used to land alone, and sites could update to a release that was never merged.

## v0.14.0 (2026-12-27)

- New question `use_blog`, off by default: a blog at `/blog/` with a Draft, Published or Archived status, a publish date, categories with a page each, tags that pick the related articles, and the forms for them in the admin.
  - The rules are managed, in `src/kit/blog.ts`, `src/kit/admin-article.ts`, `src/kit/article-order.mjs` and `src/kit/unused-originals.mjs`. The pages, the reader and the form are starter files.
  - A new site with a blog has `daily_rebuild` on and dates its articles in the sitemap from their front matter.
  - **Existing sites:** nothing changes at `update`, apart from unused styles in `src/kit/admin.css`. To add the blog to one, see `docs/STARTER.md`, section 9.
  - New sites: `src/components/Prose.astro` styles Markdown for the legal pages and the articles. It replaces the styles inside `LegalLayout.astro`.
  - A photo in the text of an article comes in several sizes, so a phone does not download the full width.
  - **Existing sites with a blog of their own, optional:** a photo inside Markdown ships in one file, at its full width. To change that, set `image: { layout: 'constrained' }` in `astro.config.mjs` **and** give the `getImage()` call in `src/lib/share-image.ts`, and every other one that uses only `src`, `layout: 'none'`. Without the second step `check-dist-assets.mjs` fails the deploy. Then take the `sizes` line of the new `Prose.astro`.
- `photoName()` in `src/kit/photo.ts` (managed) gives every photo placed inside a text a file name of its own. Keystatic keeps the name of the file and overwrites without a question, so a `cover.jpg` in the text replaced the photo of a field that saves in the same folder.
  - Existing sites get the function at `update`. **By hand, in a site whose text editor has a photo button:** add `transformFilename: photoName` to its `image` options.
- The Preview button of the admin can open the preview of the branch an editor works on. It always opened the live site: the old text, or a 404 for a new entry.
  - New question `workers_subdomain`: the account's own name on workers.dev. It is empty unless `site_host` is a workers.dev address, and then the button says that the link is not set up.
  - `branchPreview()` in the new `src/kit/branch-preview.ts` (managed) makes the address. On `main` the button still opens the live page.
  - New sites use it. **Existing sites, by hand and optional:** in `keystatic/`, write `previewUrl: branchPreview('/blog/{slug}/')` for `previewUrl: '/blog/{slug}/'`, then `astro-kit update --set workers_subdomain=<account subdomain>`. Until then nothing changes.
- `sitemap-lastmod.mjs` (managed) finds the content file of an address with an accent or a space in it. Such a page had no `lastmod`.
- New sites install bun 1.4.5 in CI and in cloud sessions, instead of 1.4.0, where `Bun.spawnSync` can miss that its child has exited and then hangs.
  - **Existing sites keep the version they recorded.** Optional: install bun 1.4.5 on your machine, run `astro-kit update --set bun_version=1.4.5`, then `bun install` and commit both.

## v0.13.0 (2026-12-27)

- `lastmod_routes` takes a third key, `date`: the front matter field, or a list of them, that holds the real date of a page. Without it the date comes from git, and git dates every article of a migrated site to the day of the migration. The newest of the named fields that is not in the future counts, and a file with none of them gets no `lastmod`.
  - Existing sites get this in `scripts/sitemap-lastmod.mjs` (managed) at `update`. Their sitemap does not change until an answer uses the key.
  - **Optional, in a site whose articles carry their dates.** The command replaces the whole list, so repeat the routes that are already in `.astro-kit.yml`:

    ```sh
    astro-kit update --set 'lastmod_routes=[{route: "^/privacy-policy/$", file: src/content/pages/privacy.md}, {route: "^/terms/$", file: src/content/pages/terms.md}, {route: "^/articles/([^/]+)/$", file: "src/content/articles/$1.md", date: [updatedDate, publishDate]}]'
    ```

- `check-parity.mjs` (managed, rebuild sites) asks for less. It no longer reports a lost `FAQPage`, because Google stopped showing FAQ results in May 2026, nor an `Article` label on the old home page, which SEO plugins add to every page. No site that passed fails now.
- `check-spec.mjs` (managed, sites with `intake`) accepts a meta description that is the beginning of the approved text, ended with an ellipsis, when that text is over 160 characters. Text nobody approved still fails, and so does a cut title. An edit in the admin is recognised in its cut form too. Existing sites get this at `update`, and no site that passed fails now.
- New sites: a page passes what it is to `<Layout>`, and the head follows from it.
  - `article` sets the publication and change dates, the category and an `Article` node. The node takes its description and photo from the same values as the meta tags.
  - `crumbs` adds a `BreadcrumbList`, and the new `Breadcrumbs.astro` shows the same trail on the page.
  - `schema` adds any other JSON-LD node to the page's one graph.
  - `shareImage()` in the new `src/lib/share-image.ts` turns a photo into the share image, in place of the generated text card. An SVG or a GIF is skipped with a warning, because Astro refuses the first and stacks the frames of the second. A page without a photo and without a row in `ROUTE_SEO` shares the card of the home page.
  - A meta description over 160 characters is cut after a word, with an ellipsis, where it used to fail the deploy. The stored text stays as it is.
  - A date is published as a day, or as a time with its zone. Quote the time in the front matter to keep it: YAML turns an unquoted one into UTC, so only its day is used. **That can be the wrong day** when the unquoted time has a zone: `2026-01-31T06:00:00+07:00` is still 30 January in UTC and is published as `2026-01-30`. With quotes, or without a zone, the day is right.
  - An empty or `null` title, description or image falls back to the route's own, so the value of a cleared admin field can be passed as it is.
- **Existing sites, by hand and optional:** those are starter files, so `update` does not bring them. To take them, copy `src/lib/seo.ts`, `src/lib/seo.test.ts` (the old one fails with the new `seo.ts`), `src/lib/schema.ts`, `src/lib/schema.test.ts`, `src/lib/share-image.ts`, `src/components/Seo.astro` and `src/components/Breadcrumbs.astro` from a scratch `astro-kit new`, put your own `ROUTE_SEO`, `SITE_VERIFICATION`, `ORGANIZATION_IMAGES` and any other change back, and add `breadcrumbs` to `UI` in `src/lib/ui.ts`. `share-image.ts` also needs `colorTokenRgb` from `src/lib/tokens.ts`. The two legal rows call `legalSeo()`: keep that call and put your own title and description in it. That `seo.ts` also reads the Contact page's texts, so follow the steps for the admin forms below too.
- New sites: more of the site can be changed in the admin.
  - **Contact page** (`src/data/contact-page.json`): the opening text, and the title and description in search results. Emptying the opening text leaves the paragraph out. A title or description that another route in `ROUTE_SEO` already has gives way to a standard one, with a warning in the build, where it would have failed the deploy. A text shared with an article still fails, and on a live `intake` site the spec gate refuses the standard text, because nobody approved it.
  - **Header** (`src/data/header.json`): the text of the button. Emptying it brings back the standard text. The link stays in code.
  - The cookie banner stays in code: its text has to be true about what the site loads and about the choice it gives, and a form cannot check that.
- The admin has form helpers and menu icons, in managed files so that a fix reaches every site: `src/kit/admin-fields.ts`, `src/kit/admin-menu.ts` and `src/kit/admin.css`. Keystatic has no setting for any of them.
  - `section()` puts a heading in a form, `withLinks()` a row of links to its sections, `counted()` a character count under a text, and `pageLink()` a link to the page under a text field that holds a slug. None of them changes a stored value.
  - `keystatic/menu-icons.ts` picks a Lucide icon for each item of the menu. A site without the file has no icons.
  - New sites: Site settings has the links and the character counts, the Contact page the counts (its title with the site name that is added after it), and the Contact and legal pages a Preview button.
  - **Existing sites get the managed files at `update`.** What changes at once is the look of a form: a group of fields has a larger heading and a line above it. For the rest, copy `keystatic/menu-icons.ts` from a scratch `astro-kit new` and list the site's own items in it (it needs `@iconify-json/lucide`), and wrap the fields that want a count or links. A site that already has files of its own for this can drop them for these; if it had edited `src/pages/keystatic/[...params].astro` to load them, `update` may report a conflict there: take the kit's version.
  - **A site that already has its own `keystatic/menu-icons.ts`:** the kit's admin page prints the default export of that file, and without one the menu has no icons and the build says so. Keep your list of icons, and replace the code that turns it into a style with the kit's, so that the file ends like this. Then delete that code's own test, if the site has one.

    ```ts
    import { icons } from '@iconify-json/lucide';
    import { menuIconStyle } from '../src/kit/admin-menu';

    export default menuIconStyle(icons, {
      posts: 'newspaper',
      siteSettings: 'settings',
    });
    ```
- `check-parity.mjs` (managed, rebuild sites) no longer stops a deploy because an editor renamed or retired a page of the old site, when the build redirects its address to a page that is built. It follows the exact rules in `dist/_redirects`, which a site may add to during the build, and reports the page as `moved`.
  - It still fails, and now gives the reason, when the page has no redirect, for either slash form; when the redirect leads to a page of the site that is not built, runs in a loop or meets a pattern rule; and when the rule is in `public/_redirects`. A developer who retires a page there records it in `audit/url-map.md` with a decision.
  - A redirect to another site is accepted, and the report says that it was not checked.
  - Existing sites get this at `update`, with nothing to do. No site that passed fails now.
- `check-dist-seo.mjs` and `check-spec.mjs` (managed) read a description with a `>` in it. They took the `>` for the end of the tag and failed the deploy on an empty description. `check-spec.mjs` also recognises a page title changed in the admin when the site name holds ` - ` or ` | `. Existing sites get this at `update`, and no site that passed fails now.
- The Keystatic rule (managed) says how a page's search title and description go in the admin, and why the cookie banner does not.
- **Existing sites, by hand and optional:** the Contact page and Header forms are starter code, and they need the `seo.ts` of the item above, so do both together. From the same scratch site:
  1. Copy `src/data/contact-page.json`, `src/data/header.json`, `src/lib/editable-texts.ts` and `keystatic/groups/contact.ts`. Put the texts the site shows now in the two JSON files, the search title and description included, and commit that before an editor uses the forms. The search title goes in without the site name after it. The forms allow at most 300 characters for the opening text, 60 for the search title, 160 for the description and 24 for the button, and `check-keystatic-data.mjs` fails the deploy on a longer one: shorten the text, or raise the limit in the form.
  2. In `keystatic.config.ts`, add `contactSingletons`, and `contactPage` and `header` to the navigation. In `keystatic/groups/settings.ts`, add the `header` singleton.
  3. In `src/lib/seo.ts`, keep the `/contact/` row that stands below the table and leave the old one out. Add `contact.description` to `UI` in `src/lib/ui.ts`.
  4. In `src/lib/nav.ts`, use `HEADER.buttonLabel ?? UI.header.cta`. In `src/pages/contact.astro`, show `CONTACT_PAGE.lead`. A button elsewhere that should follow the header uses `HEADER_CTA.label`.
- `TRAPS.md`: `sitemap-lastmod-migration`, a sitemap that dates every article to the day of the migration.

## v0.12.0 (2026-12-27)

- `check-spec.mjs` (managed, sites with `intake`) no longer stops a deploy because an editor changed a Google title or description in the admin after the copy was approved. It reports the change as `seo-edited`. A string counts as edited only when one earlier commit has both the approved spec and the same text in that field, so approved copy that never reached the site, text that changed before the approval, a string written in code and a page that shows another page's description still fail once `route_mode` is on.
  - Existing sites get this at `update`, with nothing to do, and one new file, `scripts/spec-history.mjs`, that reads the git history. No site that passed fails now.
- Step 6 of the runbook (managed) gives a redirect that works when the canonical host has no `www`. It said to redirect `example.com` to `example.com`, which loops; it now starts from `www.example.com`. The check in step 7 asks the same host. **If you followed step 6 on such a site,** compare the rule in Cloudflare with the new text.
- `new`, `adopt` and `update` refuse a `site_name` with a line break in it. It ended the comment at the top of `wrangler.jsonc`, so the file could not be read, and the command still exited 0. Other text answers may still hold a line break.
- `site_host` and `zone_name` accept only a full hostname, such as `www.example.com`. `null`, `~`, quotes and a port were accepted and written into the route in `wrangler.jsonc`.
- **Can stop `update` in an existing site:** a site that recorded such an answer gets an error before anything is written. Run it again with every `--set` the error names, in one command. To empty the host, use `--set site_host= --set route_mode=none`. A host with accented letters, such as `café.example`, must now be given in its `xn--` form. A site with an ordinary name and host sees no change.
- When an answer edited by hand in `.astro-kit.yml` is not valid, the error from `update` now says to put the old value back, commit, and then change it with `--set`. It used to say to correct the file, and a new value written there left the managed files on the old one without a message.
  - **Check a site where that happened:** compare `site_host` in `.astro-kit.yml` with the route in `wrangler.jsonc`. If they differ, put the old value back in `.astro-kit.yml`, commit, and run `astro-kit update --set site_host=<new host>`. If the site was updated to a newer kit version after the edit, put the old `kit_version` back in the same commit, or `update` can refuse the old value. `git log -p -- .astro-kit.yml` shows both.
- `check-design.mjs` (managed) reads a new kind of line in the header of `global.css`, `@allow`: the only font weights, text colours, line heights and radii a page may use. Until now a page could take any weight, use the border colour for text or set its own line height, and nothing said so. Each kind is checked only when it has a line, so **no existing site changes at `update`**. New sites get all four.
  - **Optional, by hand in an existing site:** add these lines above the `@contrast` ones, one at a time, with the names the site means to use, and run `bun scripts/check-design.mjs`. No name after the kind means none. In a site whose `global.css` has no `@budget` or `@contrast` line yet, the first `@allow` line also turns on the rest of the check.

    ```css
     * @allow weight normal semibold
     * @allow text-color foreground muted accent accent-hover accent-foreground background danger
     * @allow line-height
     * @allow radius none control full
    ```

- The rule file `astro-tailwind.md` (managed) says which size, weight, colour and space belongs to which role, such as a card title, a caption or the gap between cards.
- The runbook (managed) has the GitHub settings for a site's repository, and how to deploy from CI to `workers.dev` while the domain is not ready.
- New sites: `AGENTS.md` says how branches and commits are named.
- New sites: `PUBLIC_SITE_URL` works without `https://`. The build used to stop with `Invalid URL`. An existing site sets the variable with the scheme.
- `TRAPS.md`: `asset-name-with-at-sign`, a stylesheet that Cloudflare redirects because its name holds an `@`.
- The Keystatic forms of a new site refuse what the site cannot show. All of it was accepted before; the first two failed the next deploy, the rest went live broken:
  - Unticking Draft on a legal page failed `check-dist-seo.mjs`, because the privacy, terms and home pages shared one description. The two legal pages now have their own, `UI.legal.privacyDescription` and `UI.legal.termsDescription` in `src/lib/ui.ts`.
  - A Heading 1 in a legal text gave the page a second `h1`. The editor no longer offers it, and `LegalLayout.astro` prints a pasted one as an `h2`. Nor does the editor offer a table, which showed as raw `{% table %}` text.
  - A social account needs a full address starting with `https://`: `instagram.com/acme` linked to a page of the site itself. The phone number takes digits, spaces and `+ - . ( )`, no words. The rules are in the new `src/lib/field-rules.ts`, and `src/lib/site-settings.ts` leaves out a value that breaks them, with a warning in the build.
  - The build warns when two WhatsApp contacts share an id.
- The Keystatic rule (managed) says how a field is guarded, form first and reader second, and what stays out of the admin. `check-dist-seo.mjs` (managed) names the file to edit when pages share a title or description; what it accepts has not changed.
- **Existing sites, by hand:** `astro-kit update` brings only the rule and the message, because the rest is starter code. At least give `/privacy-policy/` and `/terms/` their own `description` in `ROUTE_SEO` in `src/lib/seo.ts`: a site that still has the starter's lines fails its next deploy when an editor unticks Draft. For the forms, copy `src/lib/field-rules.ts` and the changes in `keystatic/groups/`, `src/lib/site-settings.ts` and `src/layouts/LegalLayout.astro` from a scratch `astro-kit new`. Clean the saved values first: a phone number the new rule refuses, or a social address without `https://`, in `src/data/site-settings.json` makes `check-keystatic-data.mjs` fail the deploy once the new form is in place, and a table in a legal text makes the admin refuse to open that page. Refused phone numbers are one with words in it, two numbers in one field, such as `021 555 0100 / 0101` (keep one), and one with a long dash between the digits instead of a hyphen (type a hyphen).
- New TRAPS entries `keystatic-markdown-body` and `keystatic-url-without-scheme`.

## v0.11.0 (2026-12-27)

- `deploy.yml` (managed) passes the answers `bun_version`, `ci_build_command`, `ci_checks_before_build`, `ci_checks_after_build` and `ci_paths_ignore` to CI as typed. The first four were written without quotes, so YAML read them first: `bun_version` `1.10` installed bun 1.1, a command lost everything from a space and `#` on, and one with a colon and a space made the whole workflow invalid. A `'` in an ignored path did the same.
  - Every site gets quotes around these values at its next update. With the default answers CI does exactly what it did. A site that edited one of these lines by hand gets a conflict there: put the value in the answer with `--set` and take the kit's line.
  - **Check after `update`:** read these answers in `.astro-kit.yml`. If one carries YAML syntax of its own to work around the old bug (a pair of quotes around the whole value, a `|` block, or `''` for a `'` in an ignored path), remove it: `astro-kit update --set ci_build_command='bun run build --note "a: b"'`. Those characters are now part of the answer, so the build fails with `command not found`, and `update` does not warn. Quotes that belong to the command stay.
  - `new`, `adopt` and `update` refuse an entry of the two `ci_checks` lists that YAML reads as a map, such as `[echo a: b]`. It used to reach CI as `[object Object]`. Put quotes around the command: `--set 'ci_checks_after_build=["echo a: b"]'`.
- `deploy.yml` (managed) compares each path in `critical_redirects` with the first column of the rules in `dist/_redirects`, as text. It used the path as a pattern before, so the check could be wrong both ways: `/blog/*` and `/a+b` were reported lost while their rule was there, and `/blog/*` passed when only a rule for `/blog` was left. A site with an empty `critical_redirects` sees no change.
  - **After `update`, the deploy can stop** with `dist/_redirects has lost the rule for ...` on a site whose check passed wrongly until now. Put the rule for that path back in `public/_redirects`, or take the path out of the answer if it no longer matters: `astro-kit update --set 'critical_redirects=[/old-page/]'` with the paths to keep.
  - An entry written as a pattern to get around the old check, such as `/blog/\*` or `/old-(a|b)/`, is now read as that exact text and reported as lost. Write each path as it stands in `public/_redirects`.
- `astro-kit audit`, `capture` and `check-map` keep the 500 ms between two requests to one host also when the computer is busy. A request that started late did not push the next one back, so the two could follow each other faster than that.

## v0.10.0 (2026-12-27)

- New sites: `AGENTS.md` and `README.md` no longer say that all of `scripts/` is managed. The kit owns the files it put there; a script the site adds, such as a content migration, is the site's own. Both are starter files, so an existing site corrects the sentence by hand if wanted.
- Documentation: the formats of the files under `spec/` and `audit/` have a page of their own, `docs/intake-formats.md`. `MANIFEST.md`, which `astro-kit audit` writes, names that page.
- New managed script `scripts/check.mjs` runs every check the site has: without a flag the ones that read source files, with `--dist` the ones that read the build. All of them run even when one fails, and the last line names the failures. Until now `package.json` listed the checks one by one, and `update` never touches that file, so a site from `v0.6.0` got three checks in CI that no local command ran.
  - **Optional, by hand in an existing site:** change these two lines in `package.json`, and keep any command of your own that is in them. After that, a new check arrives with `update`. Nothing breaks without the change, and the `check:` scripts and `gate` keep working.

    ```json
    "check": "astro check && bun scripts/check.mjs",
    "check:dist": "bun scripts/check.mjs --dist",
    ```

  - Without the edit, run `bun scripts/check.mjs`, and `bun scripts/check.mjs --dist` after a build. A site whose `check` never ran the design check may see new findings; they are the ones CI already reports.
- New sites: `bun run check` and `bun run check:dist` call that script. `check:dist` now also runs the spec gate, and the parity gate of a rebuild, and takes `-- --production`.
- `kit.yml` carries a format number, `format: 1`. When `new`, `adopt` or `update` meets a kit with a higher number than it can read, it exits 1 before it writes anything and says how to update the command. Before, a command older than the template could delete or misplace managed files and still exit 0. The releases up to v0.9.0 have no number and still work, also for a site that updates from them. The check only helps once the command itself is this version or newer, so refresh the checkout it runs from.
- `astro-kit version` prints the version of the command itself on its first line, with `+ unreleased changes` when its checkout is ahead of that release. The latest tag of the kit source, which used to be on that line, moved to a line of its own, `latest`. **Check a script** that reads the first line.
- `astro-kit audit` no longer loses a decision in `audit/url-map.md` when it runs again. A row without its `last seen` cell, which `check-parity.mjs` accepts, was skipped without a message, so a path decided as `gone` came back as `keep` without its decision id. The same happened to rows after a blank line in the table, after another table in the file, and with a `|` in the path, now written `\|`.
  - `audit` and `check-map` stop with an error, before any request, on a row they cannot read (fewer than five cells, a path without backticks, or a path in a code fence, a comment or a table with another header) and on a second row for the same path.
  - `check-parity.mjs` (managed, rebuild sites) reads rows by the same rule. New: a row whose path has no backticks fails `map-rows` instead of being ignored.
  - **Check an existing rebuild site:** if the audit ran more than once, compare the decisions with an earlier commit: `git log -p -- audit/url-map.md`.

## v0.9.0 (2026-12-27)

- The site settings form in Keystatic accepts a default page description of at most 160 characters instead of 200, the limit `check-dist-seo.mjs` enforces, so an editor can no longer save a text that fails the next deploy. The form is a starter file: `astro-kit update` does not change it in an existing site. Copy it by hand: in `keystatic/groups/settings.ts`, under `defaultDescription`, set `length: { max: 160 }` and change the 200 in the help text. If the saved description is longer than 160, shorten it first, or the admin refuses to open the settings.
- The `site_description` question has the same limit, 160 instead of 200, so `new` cannot create a site whose first deploy fails. An existing site whose `.astro-kit.yml` records a longer answer gets an error from `update` before anything is written: run it again with `--set site_description="..."`. The live description stays in `src/data/site-settings.json` and is not changed by this.
- When `update` stops because an answer recorded in `.astro-kit.yml` breaks a rule of the newer kit version, the error now names the way out, `--set <name>="..."`, for every question. When the recorded version refuses the answer too, after an edit by hand, it says to correct the file instead.
- `--set` keeps a text answer exactly as typed, in `new`, `adopt` and `update`. It was read as YAML, which damaged some answers without a word: `"Acme: we sell"` was recorded as `[object Object]`, text from a space and `#` on was dropped, and `site_name=007` became `7`. Lists, choices and true/false answers are still YAML.
  - **Check an existing site:** read the text answers in `.astro-kit.yml`. `update` cannot tell a damaged one from a real one and keeps it. Give a damaged one again with `astro-kit update --set <name>="..."`, then correct by hand the starter files written from it, such as `src/data/site-settings.json`.
  - **Breaking for scripts:** a second pair of quotes around a text, as in `--set 'site_name="Acme: Co"'`, is now part of the answer. Leave out the inner pair. `null` and `~` are text too and no longer empty an answer: `--set site_host=null` would record the host `null`. To empty one, use `--set site_host=`.
- The cutover proof is a command of its own: `astro-kit check-map`, with the same flags, output and exit codes. The old name, `astro-kit audit --check-map`, still works.
- New sites check their dependencies with `bun run audit:deps`; the script was called `audit`, the name of the command that crawls a legacy site. `package.json` is a starter file, so an existing site keeps `bun run audit`; rename the script by hand if wanted. The comment in the managed `dependabot.yml` now names `bun audit`, which works in both.

## v0.8.0 (2026-12-27)

What to do in an existing site after `astro-kit update`; the lines below have the details:

- **Can fail the next deploy:** only a rebuild site (`intake: rebuild`) that is in production, through the new head checks. Run `bun run build && bun run gate --production` before merging the update.
- **Can fail a script:** an `astro-kit` command with a flag that belongs to another command, or a value on `--push` or `--defaults`, now exits 1. `bun run doctor` exits 1 while the Cloudflare account decision is open.
- **Reports only:** the new design check, until `src/styles/global.css` has a `@contrast` or `@budget` line.
- **Not brought by the update, copy by hand if wanted:** the Astro 7.5.3 versions, `SITE_VERIFICATION`, `ORGANIZATION_IMAGES` and the 192px icon link, `photo()` in the Keystatic fields, the WhatsApp button, and the design scale.

All changes:

- `doctor --github` (managed) accepts an SSH alias such as `git@github.com-work:owner/repo.git` and `ssh.github.com` as `origin`, and no longer takes a host that only ends in `github.com` for GitHub.
- The runbook (managed) says to check that the old deploy token was saved before replacing it, and what to do when it was not: neither GitHub nor Cloudflare shows a token twice.
- `ROADMAP.md` of a new site puts the DNS check and export before the first deploy that attaches the hostname, and no longer says that a merge publishes nothing while the Cloudflare account decision is open. It is a starter file: an existing site follows runbook steps 3 and 5.
- `check-parity.mjs` (managed, rebuild sites) compares the head of the built pages with `audit/live/`. New PARITY checks: `verification` (an ownership code such as `google-site-verification` missing from the new home page), `share-image` (an old share image that became a generated text card), `structured-data` (a lost logo, photo, publish time, UTC offset or rich result type), `large-icon`, and `legacy-head` (a missing `audit/live/` file). Only what the old site had is asked for. An answered row of `docs/decisions.md` waives a loss with `dropped: <what> <legacy path>` in backticks, or `dropped: <code>` for an ownership code. A rebuild site already in production can fail its next deploy after the update: run `bun run build && bun run gate --production` first. Without `--production` the gate only reports these losses and exits 0. New TRAPS entry `legacy-head-dropped`.
- `audit` records ownership meta tags as `verification` on each page of `urls.json`, and `MANIFEST.md` lists them under Ownership codes.
- New sites get `SITE_VERIFICATION` in `src/lib/seo.ts`, `ORGANIZATION_IMAGES` (logo and photo) in `src/lib/schema.ts`, and a link to `/icon-192.png` in the layout. These are starter files, so an existing site adds them by hand, together with the code that prints them: the `SITE_VERIFICATION` line in `src/components/Seo.astro`, and the `logo` and `image` lines in `src/lib/schema.ts`. A scratch `astro-kit new` has all of them.
- The runbook (managed) now asks for a deploy token with two permissions, `Workers Scripts: Edit` on the account and `Workers Routes: Edit` on the site's domain, instead of the "Edit Cloudflare Workers" template, which also grants KV, R2, tail logs and account and user reads. It lists the exact clicks for an account API token and how to swap the token on a live site. The pair comes from Cloudflare's documentation and wrangler's own calls and has not been tried on a real account yet: replace a token with the steps under runbook step 2, which keep the old one until a deploy is green.
- New managed rule `.claude/rules/deploy-guide.md`, loaded in every Claude session of a site: deploy questions are answered with the runbook's steps as written, never from memory.
- Doctor (managed) has a new blocking check, `cloudflare-decision`: the row about the Cloudflare account in `docs/decisions.md` must be answered. An open or partly answered row was one line inside the `decisions` warning; a live site that never answered it now gets exit 1, until the row holds the account and its status is `answered`. No workflow runs doctor, so this blocks no deploy.
- The runbook, the Workers rule and the comment in `wrangler.jsonc` (all managed) said that `custom_domain` refuses a hostname with an existing DNS record. It may replace the record instead: outside an interactive terminal wrangler 4.177.0 asks Cloudflare to override it, without a prompt. Runbook step 5 now lists what to check and save first, and step 3 says when the first deploy already attaches the hostname. Read in wrangler's source and Cloudflare's documentation, not tried on a real zone.
- `bun run doctor --github` lists the names of the Actions secrets on `origin` through `gh` and fails when `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` is missing, or when the list cannot be read. Run it before the first merge that is meant to publish. It never prints a value, and doctor without the flag stays offline.
- New sites pin Astro 7.5.3 instead of 7.3.8, with `@astrojs/sitemap` 3.7.8, `@astrojs/check` 0.9.12, `astro-og-canvas` 0.13.3, `@keystatic/core` 0.6.10 and `wrangler` 4.177.0. `package.json` is a starter file, so `astro-kit update` does not change an existing site; its weekly Dependabot pull request offers minor and patch versions, or raise them by hand, run `bun install` and commit `bun.lock`. No managed file changed for the new Astro, and the managed files still build on 7.3.8.
- New sites with Keystatic or the contact form pin `@astrojs/react` 7.1.11 instead of 6.0.4, a major. It removes the `babel` option of `react()`, which the starter never used, and needs Astro 7.4.9 or newer. An existing site stays on its version, and Dependabot does not offer the major. To raise it by hand, raise `astro` first; if `astro.config.mjs` calls `react({ babel: ... })`, move those plugins to `@rolldown/plugin-babel` under `vite.plugins`.
- The comment in the managed `dependabot.yml` no longer says that a major of `astro` or `wrangler` arrives through `astro-kit update`. Only `deploy.yml` does; `package.json` belongs to the site.
- New sites require Node 22.23.4 or newer (was 22.12.0). Astro raised its own minimum in 7.4.2 for a Node security release, and its CLI stops with `Node.js v<version> is not supported by Astro!` on an older one. Check `node --version` on the laptop before raising `astro` in an existing site.
- In a new site, `bun run audit` reports 2 high advisories instead of 8. The ones in `sharp`, `undici` and `ws` are gone. The two left are in `domutils` 3.2.2, reached through `svgo`, which has no release on the fixed `domutils` 4 yet; it only processes the site's own SVG files at build time.
- Breaking for scripts: `new`, `adopt`, `update`, `release` and `version` refuse a flag that belongs to another command, with exit code 1 and before doing anything. `update --exclude public/_headers` used to exit 0 and exclude nothing. If a script now fails with `unknown option`, remove that flag: it never had an effect.
- Breaking for scripts: `--push` and `--defaults` refuse a value, as the yes/no flags of `capture`, `audit` and `palette` already did. `release --push=false` used to push. To turn one off, leave it out.
- `<command> --help` and `<command> -h` print that command's help and exit 0. Every command used to refuse them.
- `capture`, `audit` and `palette` print an error as `astro-kit: <message>` instead of a stack trace. The exit code stays 1.
- New page `docs/public-api.md`: what a site may rely on, what is internal, and which release a change to each part needs. Before `v1.0.0` a breaking change ships as a minor release, as it did in `v0.6.0` and `v0.7.0`.
- New page `docs/why-astro-kit.md`: the problem the kit solves, who it is for, how it compares with `create astro`, GitHub templates and Copier, and when not to use it. The README opens with a short version. Docs only: nothing changes in a site.
- New generated reference pages: `cli.md` (commands, flags, exit codes, environment variables), `site-api.md` (what a site uses from its managed files, and what they read from it) and `starter.md` (what a new site starts with). `questions.md` gains the rule each answer must meet, and `files.md` now lists the files `intake` brings, which it left out. The kit's tests fail when something public has no description. Nothing changes in a site.
- The kit is now under the MIT license (`LICENSE`, `license` in `package.json`). Files that an `astro-kit` command writes into a site are released from its notice condition: a site may use them under any terms. The README has the wording and the one exception, the Geist font. No command writes `LICENSE` into a site.
- New managed field `photo()` in `src/kit/photo-field.ts` (with Keystatic): `fields.image()` with the same options and stored value, which shrinks a photo over 1 MB in the editor's browser before the save, to a long edge of at most 2400 px. It lowercases the extension, converts formats browsers cannot show or refuses them with a reason, says so in the form, and blocks a save until the photo is ready. Nothing changes until a field uses it: in an existing site replace `fields.image(` with `photo(` in `keystatic/`, which is starter code. Images inside a Markdoc body are not covered.
- The managed Keystatic rule gains a Photos section, and the image rule asks for `caseSensitive: false` on image globs, since `*.jpg` skips `IMG_0001.JPG`. New TRAPS entries `keystatic-heavy-save` and `uppercase-image-extension`; the `keystatic-array-beside-image` check now also sees `photo()`.
- New question `use_whatsapp` (bool, core, default `false`). When `true`, a new site gets a floating WhatsApp button and one on the contact page, each with its own prefilled message, plus a `whatsapp` singleton in the admin that holds the on/off switch, the texts and the contacts. One contact opens directly, several open a list, and a page names its own with `<Layout whatsappContact="id">`. The pages, components and admin form are starter files: an existing site that sets it to `true` gets only the new `whatsapp` check in doctor and adds the rest by hand (`docs/STARTER.md` section 10). New TRAPS entry `whatsapp-number-in-page`.
- New managed script `scripts/check-design.mjs`: holds `src/` to the scale declared in `src/styles/global.css` (off-scale spacing, colour literals, arbitrary lengths, utilities whose token does not exist) and computes the contrast of declared colour pairs and of `bg-x text-y` in one class string. `deploy.yml` runs it before the build. A site whose `global.css` has no `@contrast` or `@budget` line, which is every site made before this release, gets a report and never a failure; the managed rule `.claude/rules/astro-tailwind.md` says how to turn it on. Text over a photo is not covered. New TRAPS entry `off-scale-utility`.
- The managed rule `.claude/rules/astro-tailwind.md` now covers paragraph spacing and text over a photo.
- New sites: `global.css` replaces Tailwind's open-ended spacing with 13 steps in multiples of 4px plus `space-y-paragraph`, and declares token budgets (`@budget spacing 15`, `text 7`, `color 18`) and 13 contrast pairs. `bun run check` includes `check:design`.

## v0.7.0 (2026-12-04)

- New managed script `scripts/check-dist-assets.mjs`: fails when `dist/` ships an image that no page, stylesheet, script, web manifest or sitemap references (a raw original copied next to its optimised version, an eager glob, an OG card no page links). `deploy.yml` runs it after the build. New TRAPS entry `dist-orphan-image`.
- New managed script `scripts/check-dist-seo.mjs`: on every indexable page, exactly one non-empty title, a description of at most 160 characters, an absolute canonical ending in a slash, `og:title`, `og:description`, `og:image` and an `og:url` equal to the canonical, and exactly one h1; titles and descriptions unique; the sitemap lists exactly the indexable pages. Noindex pages are skipped. `deploy.yml` runs it after the build. New TRAPS entry `seo-head-drift`. A site whose pages share a title, or whose sitemap is filtered differently from its robots tags, fails its next deploy after the update: fix the page, or mark it `noindex`.
- New managed rule `.claude/rules/image-pipeline.md`: images in `src/assets/`, never a property read on an image module outside the pipeline, `width` with `widths`, eager globs for lookup only, fixed logo widths, one eager LCP image.
- The managed `dependabot.yml` now also updates the `bun` ecosystem (`package.json` and `bun.lock`), minor and patch only, grouped. Doctor lists a new skipped check, `dependency-advisories`. New sites get `bun run audit` and `bun run check:dist`; `audit` is not part of `bun run check`.
- `update` no longer reads or writes through a symlink or a directory at a managed path: it skips it with an ATTENTION line and exits 2, where a directory used to crash it with `EISDIR` and a symlink had the kit's change merged into the file it pointed at. New TRAPS entry `managed-path-through-symlink`.
- `adopt` and `update` refuse a managed path under a symlinked directory instead of writing outside the repository. `adopt` checks every parent directory before its first write, so a file where the kit needs a directory (`.github` as a file) refuses with a message and writes nothing, instead of a stack trace after a partial write.
- A managed path outside a sparse-checkout cone is kept by `adopt` and left alone by `update`, instead of being written by `adopt` or recorded as deleted by `update`.
- `adopt` and `update` name every file they create that the site's `.gitignore` covers, since `git add -A` would never commit it. New TRAPS entry `managed-file-ignored`.
- `audit` exits 2 only for a truncated crawl, a URL with no response, a 5xx, or a 4xx that a sitemap or robots.txt lists. A 404 reached only by a link is still listed under Broken links in `MANIFEST.md`, and the exit stays 0.
- `audit --exclude <prefix>` skips fetching the prefix but keeps its paths: each is in `urls.json` with `excluded: true` and gets a `pending` row in `url-map.md` with decision `kit:excluded`. Before, excluded paths disappeared from the map, so `check-parity.mjs` could not notice a legacy URL nobody decided. New TRAPS entry `audit-excluded-path-unmapped`.
- `audit --check-map` accepts `--include <prefix>`, so a map larger than `--max-pages` can be checked in slices. A row outside the slice keeps its earlier result while its action and target are unchanged; `cutover-check.md` gains a `checked on` column.
- `audit` records tracker ids (GA4 and UA, GTM, Meta Pixel, Hotjar, Clarity) in `urls.json` `trackers[].ids`, and the names of the cookies each host set in `cookies` (never the values). `MANIFEST.md` shows both.
- `MANIFEST.md` gains Pages that need a look (empty title, no h1, JS-only pagination, inputs outside a form) and Primary navigation (the menu labels of `/`). `urls.json` pages carry `jsPagination` and `widgets`, the file carries `nav`. New TRAPS entry `audit-js-pagination`.
- Identical forms across pages are grouped by action, method and fields: `urls.json` forms carry `group`, `MANIFEST.md` shows one row per group, and a `spec/features.md` row naming the group in `replaces` covers every page for the parity `forms` check.
- `audit/pages/` decodes Cloudflare-protected email addresses back to the address instead of `[email protected]`, never crawls `/cdn-cgi/`, and drops banner and decorative images. New TRAPS entry `cf-email-in-copy`.
- `capture` reads the body type from the first paragraph when the body's own size is under 12px (a 62.5% root), with a note in `capture.json`. It also detects an open modal after scrolling, clicks its close control or presses Escape (not with `--no-dismiss`), and records `modal` per width in `capture.json`.
- `palette --per-image` writes one palette per image, named after it, for a moodboard that mixes sites.
- `check-spec.mjs` (managed) has a new REPORT check, `sourced`: in a review or approved spec file, a copy line or SEO string that does not occur in the `spec/sources/` lines it cites. New TRAPS entry `spec-seo-unsourced`.
- `check-parity.mjs` (managed): `slash-307` (REPORT) is replaced by `slash-301` (PARITY), which asks for an exact `/path /path/ 301` for each kept unslashed legacy path and prints the lines in the paste block. The rule is verified under `wrangler dev` only; check one path on the first real deploy. New REPORT check `unmapped-route`: a built route that no url-map row keeps or redirects to.
- Intake sites drop `/lab/` prototype routes from the sitemap (`astro.config.mjs`, starter: an existing site adds the filter line by hand). New TRAPS entry `lab-route-in-sitemap`.
- The Keystatic rule (managed) now sets how the admin sidebar is grouped: by what an editor comes to change, as `Content`, `People`, `Media`, `Pages` and `Site-wide`, after Nielsen's usability heuristics. A settings singleton holds what one place on the site shows and is split per place past about fifteen fields. New sites get `Pages` and `Site-wide` in `keystatic.config.ts` instead of `Legal` and `Settings`; an existing site renames its groups by hand, since the config is a starter file.
- New TRAPS entry `keystatic-array-beside-image`: a Keystatic Cloud save of an entry with a `fields.array` beside an image, a file or a body can silently drop those fields (Keystatic issue #1627). The Keystatic rule forbids that combination.
- `capture`, `palette` and `audit --capture` launch the Chrome or Chromium that `CHROME_PATH` names when that file exists, instead of playwright-core's own download. A Claude Code cloud image sets it, so intake runs there without `bunx playwright-core install`. With `CHROME_PATH` unset, or naming no file, nothing changes.

## v0.6.0 (2026-11-11)

- Previews come from `preview/<name>` branches instead of pull requests, so a run happens only for a build someone will see or ship. `deploy.yml` no longer runs on `pull_request`, and a push to any other branch runs nothing: opening or updating a pull request costs no Actions minute. A push to `preview/**` builds, runs every assert and uploads a version under an alias made from the branch name (`preview/home-hero` becomes `preview-home-hero`), so several previews keep separate stable URLs side by side and none reaches production. The URL is in the run summary and in a commit status named `preview: <alias>`, which a pull request whose head is that commit lists among its checks. One feature is `git push origin feat/x:preview/x`; several are a bundle branch that merges them with `git merge --no-ff`. `.claude/rules/cloudflare-workers.md` covers bundles, shipping one to `main` without a force-push, and cleaning up. `ci_paths_ignore` applies to preview branches as it does to `main`. Production deploy on a push to `main` is unchanged.
- The deploy job starts for `main` (a push, the schedule, a dispatch), for a person's push to `preview/`, and, with Keystatic, for a push to `content/` by a person or by Keystatic Cloud (`keystatic-cloud[bot]`). Any other bot's push, any other branch, and a dispatch anywhere but `main` build and stop. The analytics off switch and `cancel-in-progress` now follow the ref: on for every branch but `main`.
- With `use_keystatic`, `deploy.yml` also runs on `content/**`, and new sites get `branchPrefix: 'content/'` in `keystatic.config.ts`, so a branch made in the admin gets its own preview at `https://content-<name>-<worker>.<subdomain>.workers.dev` with no pull request. New TRAPS entry `keystatic-branch-unprefixed`.
- With `daily_rebuild`, the scheduled run first checks whether anything is due, before the cache restore and before `bun install`. A new managed script, `scripts/publish-due.mjs`, looks for a date between the last successful run on `main` and now in the fields `publish_date_fields` lists. A day with nothing due ends after that one step with a notice. A check that cannot decide builds anyway, with a warning. The schedule stays at 01:17 UTC. New question `publish_date_fields` (list, default `[publishDate]`, asked only with `daily_rebuild`). New TRAPS entry `publish-date-field-unlisted`.
- Removed: the questions `untrusted_pr_branches` and `untrusted_pr_previews`, the managed workflow `.github/workflows/preview-untrusted.yml`, and the TRAPS entry `preview-trusts-untrusted-artifact`. With no pull request runs there is no untrusted pull request build to gate or to preview. TRAPS entry `preview-comment-url` is now `preview-url-pinned`.

Migrating a site:

- `astro-kit update` drops the two removed answers from `.astro-kit.yml` and deletes `preview-untrusted.yml` when it is unedited.
- To see a change before `main`, push its branch to `preview/<name>`. A pull request shows no preview of its own any more.
- A cloud session opens its pull request as before and pushes a `preview/` branch when the owner asks. If GitHub records that push as a bot's, the run builds and stops with no preview; push the branch yourself instead.
- With Keystatic, add `branchPrefix: 'content/'` to the cloud storage in `keystatic.config.ts` by hand: it is a starter file. Branches made before the change keep their names and get no preview.
- With `daily_rebuild`, set `publish_date_fields` to every field the site publishes by before merging the update, for example `astro-kit update --set 'publish_date_fields=[publishDate, startDate]'`. A field missing from the list never triggers a build.

## v0.5.1 (2026-11-10)

- `palette` no longer waits forever when headless Chromium stops answering. The in-page deadline added in v0.3.0 never fires when the page's main thread is stuck, so each image now also has a wait on the kit's side, and the run ends with `cannot decode <file>: the browser did not answer within 35 s`. `palette`, `capture` and `audit` also stop waiting for the browser to close after 5 s and kill its whole process group, with a line saying so.
- The kit's own tests no longer await `expect(promise).rejects`. In bun 1.4 it runs a nested event loop that stalls about 1 s per hop while a browser is open (oven-sh/bun#45020) and that the test timeout cannot stop (oven-sh/bun#45714). That turned a 0.3 s palette check into 6 s locally and held a CI run until its 15-minute cap. `test/docs.test.ts` fails when the pattern comes back.

## v0.5.0 (2026-11-09)

- New question `untrusted_pr_previews` (bool, default `false`). When `true`, the pull requests the deploy job refuses get a preview after all, from a new managed workflow `.github/workflows/preview-untrusted.yml`. GitHub runs it from the default branch when a deploy run completes, so it never runs the pull request's code: it checks out main, installs main's lockfile, and reads the untrusted build's `dist/` artifact as data. It previews a run only when that run's own `deploy` job was skipped and its `build` passed, and takes the pull request number from the event. The alias is `untrusted--pr-<number>`; branch aliases collapse repeated hyphens, so neither kind can take over the other, and the version carries a tag and a "Never deploy" message. Before main is checked out, it refuses a tree holding anything that is not a plain file or directory (a symlink would let wrangler upload a runner file, the token included, as a public asset), a file name with a control character (it could forge a workflow command in the log) or a `_worker.js`. It drops `.assetsignore`, writes the `workers.dev` noindex rule as the first rule of `_headers`, refuses a `_headers` that detaches `X-Robots-Tag` anywhere on a line, and refuses a build that carries a production analytics id. Forks still get no preview. It starts working once the update is merged to `main`. Set it with `astro-kit update --set untrusted_pr_previews=true`.
- With `untrusted_pr_previews: true`, `deploy.yml` uploads the `dist` artifact for every pull request from the repository, untrusted ones included, still kept for one day, and the untrusted-run notice says where the preview comes from. Every pull request run also starts the preview job, which stops after its first step for trusted runs: the `workflow_run` event does not say who opened the pull request, so the job cannot be skipped earlier without missing some untrusted runs. On a private repository that is a billed runner minute per run. With the default `false`, nothing changes. New TRAPS entry `preview-trusts-untrusted-artifact`.

## v0.4.1 (2026-11-09)

- New sites pin Astro 7.3.8 instead of 7.3.2. 7.3.6 fixes two dev server failures: content edits stopped reaching `astro dev` after a config-triggered restart, with no error, and the dependency scan failed on an `.astro` file holding a literal `<script` in frontmatter or a template expression, which `src/kit/Analytics.astro` does in a comment. `package.json` is a starter file, so `astro-kit update` does not change an existing site; raise `astro` there by hand. New TRAPS entry `dev-content-stale-after-restart`.

## v0.4.0 (2026-10-16)

- `deploy.yml` runs in two jobs, and the split is the security boundary. `build` installs, builds and runs every assert for every push and pull request, and references no Cloudflare secret. `deploy` takes `dist/` from it as an artifact and holds the secrets. Its job-level `if` never starts it for a fork, for a pull request opened by a bot (any GitHub App, Dependabot included), for a run a bot's push triggered, or for a head branch listed in `untrusted_pr_branches`. The gate is read from the pull request's own copy of `deploy.yml`, so it holds only against authors who cannot change `.github/workflows/`. Before, the Cloudflare steps were skipped by step conditions inside the one job that also ran the pull request's install scripts and build. A secret a job references is in that runner's memory from the first step, so code in such a pull request could read `CLOUDFLARE_API_TOKEN`. Such a run now shows a notice explaining why it has no preview.
- New question `untrusted_pr_branches` (list, default empty): head branch prefixes whose pull requests never start the deploy job. List the branches an automated agent pushes. The sender check sees only the event at hand, so a person opening, reopening or updating a pull request from such a branch is trusted unless the branch is listed. Set it with `astro-kit update --set 'untrusted_pr_branches=[agent/]'`.
- Dependabot pull requests no longer fail at "Assert the Cloudflare credentials are set" on sites with `cloudflare_secrets_set: true`. GitHub gives Dependabot runs no Actions secrets, and the deploy job now skips them.
- A `workflow_dispatch` on a branch other than `main` builds and stops. It no longer runs the credentials check, which held the token after building unmerged code.
- The pull request check list shows `build` and `deploy` instead of one `deploy`. The build job's token is read-only; only the deploy job can comment. A run that deploys installs dependencies twice, once per job. New TRAPS entry `pr-code-beside-deploy-token`.

## v0.3.0 (2026-10-10)

- `astro-kit adopt --take <path>` writes the kit's version over an existing file, or over the managed files under a directory, so later updates merge it cleanly instead of conflicting on the whole file. Adopt checks every `--take` before writing anything and refuses a path that reaches no managed file, only starter files, an `--exclude`d file, a symlink, a file git does not track, or one marked `skip-worktree` or `assume-unchanged`, so `git restore` can always bring the site's version back. It replaces the `git rm` and commit that the adopt guide used to ask for.
- `adopt` now marks each kept file as the same as or different from the kit's version, and no longer writes through a symlink, dangling or not, at a managed path.
- Intake layer. Two new questions, `intake` (`none`, `new`, `rebuild`; default `none`, so existing sites gain no gates) and `legacy_url` (rebuild only). The `route_mode` default is `none` when intake is on.
- New commands `astro-kit capture`, `astro-kit audit` (with `--check-map` as the cutover proof) and `astro-kit palette`. They run on the laptop in headless Chromium, never become site dependencies, and crawl politely (2 requests in flight, 500 ms apart, robots.txt honoured, no forms).
- New starter folders `spec/` (when intake is on) and `audit/` (rebuild): sitemap, per-page copy with statuses, drafts, design tokens, features, questions.
- New managed files `scripts/check-spec.mjs`, `scripts/check-parity.mjs` and `.claude/rules/intake.md`, and an intake group in `scripts/doctor.mjs`. `deploy.yml` runs the gates; they report until `route_mode` is set and fail from the launch commit on.
- Guides `docs/guide/06-intake-new-site.md` and `docs/guide/07-rebuild.md`, and the astro-kit skill follows both procedures.
- Usage documentation: a rewritten README, five guides under `docs/guide/` (new site, adopt, update, kit maintenance, Claude Code), `docs/troubleshooting.md`, and `docs/reference/` generated from `kit.yml` by `bun run docs`, with a test that fails when it is stale.
- `compatibility_date` defaults to `2026-09-01`, a date the pinned `wrangler` supports. With the old default, `bun run preview:worker` failed to start on every new site. Existing sites keep their recorded answer.
- The site's `docs/decisions.md` now says a session records an answer only when the owner gave it, matching the astro-kit skill.
- Audit crawl order. A capped crawl samples the whole site (`/`, then one page per directory, collections held to 3 samples, pages the last run skipped first) instead of the first sitemap lines, a link-only page past the cap gets a row, and a re-run or an `--include` run keeps what an earlier run fetched. An unfetched page is `pending` with `kit:unfetched`, or `keep` with `kit:collection-sample` inside a sampled collection.
- Parity gate. New checks `unfetched` and `audit-truncated`; decision ids in `url-map.md` and in `dropped:` cells must be answered rows of `docs/decisions.md`; the paste block says where in `public/_redirects` it goes. The spec gate no longer reports the site name or a `source:` note in a comment as a leak.
- Audit forms and manifest. An input without a `name` is named from `wire:model`, `x-model`, `v-model` or its id, each form records its submit `handler`, and a truncated crawl marks the redirects, link-only and forms sections as partial. Design capture includes one collection entry and replaces a failed page with the next candidate.
- `capture` clicks a reject button before an accept button, survives a click that navigates, and leaves no empty directory for a host that failed.

## v0.2.3 (2026-10-08)

- `deploy.yml` moves `actions/checkout` from v5.1.0 to v7.0.1, pinned to its commit SHA, and the kit's CI moves with it. v6 keeps persisted git credentials in a separate file and v7 refuses to check out fork pull requests under `pull_request_target` and `workflow_run`; neither workflow uses those triggers or runs git commands that need the credentials after checkout, so a site's deploy behaves as before.

## v0.2.2 (2026-10-08)

- The site's `.github/dependabot.yml` ignores major versions of GitHub Actions. `deploy.yml` is managed by the kit, so a major upgrade is decided once here and reaches every site through `astro-kit update`; a Dependabot pull request in a site would edit the managed file and make that site differ from the kit. Minor and patch SHA bumps still arrive weekly. The kit repo's own Dependabot config keeps major versions, so major releases still surface here.

## v0.2.1 (2026-10-08)

- Every GitHub Action in `deploy.yml` is pinned to a full commit SHA, with the release tag as a comment (`actions/checkout` v5.1.0, `oven-sh/setup-bun` v2.2.0, `actions/cache` v6.1.0, `cloudflare/wrangler-action` v4.1.3). A tag can be moved to other code, and the deploy job holds `CLOUDFLARE_API_TOKEN`. The SHAs are the commits the major tags pointed at, so behaviour is unchanged. The kit's own CI is pinned the same way.
- New managed file `.github/dependabot.yml`: a weekly, grouped pull request that moves those SHAs forward. The kit repo has the same file.
- Starter `package.json` pins `wrangler` 4.147.0 (was 4.126.0). With 4.126.0, `versions upload --preview-alias` calls `/accounts/<id>/workers/subdomain` and a scoped API token gets `Authentication error [code: 10000]`, so pull request previews never upload. Existing sites change their own `package.json` and lockfile: `bun add -d --exact wrangler@4.147.0`.

## v0.2.0 (2026-09-30)

- The kit lives at `github.com/pimlabs/astro-kit`. With no `--kit` and no `ASTRO_KIT_SRC`, sites now record the kit repo's `origin` URL instead of a laptop path, so `update` works from any machine that can read the repo.
- `release --push` publishes the release commit and tag to origin. Without it, `release` warns that sites cannot see the new tag yet.
- CI for the kit: engine tests, then a site generated from the commit in three variants must install, check, test and build.

## v0.1.2 (2026-09-30)

- `--exclude <dir>` now covers every file under the directory, on `adopt` and on later `update` runs. Before, only an exact file path matched, so `--exclude src/kit` still created `src/kit/*`.

## v0.1.1 (2026-09-30)

- `new` prints the site path absolute when it sits outside the current directory, and adds the step to commit `bun.lock` before the first push.

## v0.1.0 (2026-09-30)

First release.

Kit:

- bun CLI with `new`, `adopt`, `update` (per-file three-way merge through `git merge-file`, exit 2 when a file needs attention) and `release`.
- `kit.yml` holds every question; eight are asked interactively (`site_name`, `site_description`, `site_host`, `language`, `use_keystatic`, `use_web3forms`, `use_analytics`, `use_claude_cloud`), the rest take defaults unless `--set`.
- `TRAPS.md`: 35 silent traps from the site lineage, each with a Check command.
- `skill/SKILL.md`: the Claude Code skill for using the kit.

Managed files (kept current by `update`):

- `public/_headers`: security headers with `frame-ancestors 'none'`, a year of `immutable` on `/_astro/*`, one day on `public_cache_paths`, Keystatic noindex, `workers.dev` noindex, and a site-specific section at the end.
- `wrangler.jsonc`: assets-only Worker, `auto-trailing-slash`, `404-page`, route per `route_mode`.
- `.github/workflows/deploy.yml`: build and `dist/` asserts, production deploy from `main` only, pull request previews with a branch alias passed through `env:`, noindex and no analytics on previews.
- `scripts/`: analytics event check, Keystatic data check, git-based sitemap lastmod.
- `src/kit/`: consent-gated analytics and the Keystatic admin app.
- `.claude/rules/`: Cloudflare Workers, Astro and Tailwind, URL shape, plus analytics, Keystatic and forms rules when their flags are on.

Starter (written once by `new`):

- Astro static, Tailwind v4, astro-icon, Keystatic cloud mode with site settings and editable legal pages, Web3Forms contact page, consent banner, SEO head with canonical and JSON-LD, OG images, sitemap, robots.txt, llms.txt, 404, English or Indonesian UI strings.
- `bun run check`, `bun test`, and a read-only `bun run doctor` for launch readiness.
- `deploy/` runbook for Cloudflare and GitHub first deploy, and a Claude Code cloud-session hook with its setup script.
