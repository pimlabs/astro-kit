# 1. A new site, from nothing to live

This guide takes a site from `astro-kit new` to a live domain with previews for work not yet on `main`. The site ships its own detailed procedure in `deploy/RUNBOOK-cloudflare-workers.md`, which says for every block where it runs (laptop, GitHub, Cloudflare dashboard). This page is the overview and the runbook has the detail. Its step numbers are quoted here so you can jump between the two.

If you have not installed the kit yet, see [Install](../../README.md#install).

## Before you run anything

Decide three things with the owner, out loud:

- **Which GitHub owner** will hold the repository.
- **Which Cloudflare account** will hold the Worker, and which login owns that account. A cached `wrangler` or `gh` login on your laptop is evidence about one login, not about the right account.
- **The canonical host**, `www.example.com` or `example.com`, and whether that host already has DNS or a site on it.

These are rows 5 to 8 of `docs/decisions.md` in the new site. You can leave the host empty and decide it later; see "Attach the hostname" below.

Pick the Worker name now, too. It defaults from the host: the first label, minus `www.`, plus `-website`, so `www.example.com` gives `example-website`. With no host it comes from the site name instead (`Acme Co` gives `acme-co-website`). Renaming it later creates a second Worker, so set it on purpose.

## Create the site

```sh
# on your laptop, in the folder that holds your projects
astro-kit new acme-website \
  --set site_name="Acme Co" \
  --set site_host=www.acme.com \
  --set worker_name=acme-website
```

In a terminal, `new` asks the core questions, one at a time. Enter takes the default shown in brackets. A bad value is rejected and the question is asked again:

```
site_host []: https://bad.com
  Hostname only, no scheme, path or spaces.
```

Add `--defaults` to skip the prompts. The other questions are never prompted; give them with `--set` (text is kept as typed, any other type is YAML, so a list looks like `--set 'analytics_providers=[ga4]'`). All questions, defaults and help text: [../reference/questions.md](../reference/questions.md).

The output:

```
astro-kit: created acme-website from astro-kit v0.14.0 (104 files, first commit made)

Next steps:
  cd acme-website
  bun install
  git add bun.lock && git commit -m "Add bun.lock"
  bun run dev

Cloudflare and GitHub setup: acme-website/deploy/RUNBOOK-cloudflare-workers.md
```

The version, name and file count above come from a test run and will differ for you. The count depends on your answers; every flag you turn off removes its files rather than leaving them empty. `new` runs `git init -b main` and commits everything as `Start from astro-kit vX.Y.Z`. The target directory must not exist, or must be empty.

Derived answers are stored in `.astro-kit.yml` at creation: `worker_name`, `route_mode` (`custom_domain` when a host is set, `none` otherwise) and `compatibility_date`. They do not recompute later.

## Run it locally

```sh
# in the site
bun install
git add bun.lock && git commit -m "Add bun.lock"
bun run dev
```

No `bun.lock` ships with the kit. CI installs with `--frozen-lockfile`, so the lockfile has to be committed before the first push.

Everything works with every environment variable empty: the contact form renders disabled, analytics ships nothing, and the canonical host is a placeholder until `site_host` is set.

The daily commands:

| command | what it does |
|---|---|
| `bun run dev` | dev server; the Keystatic admin at `/keystatic/` edits local files |
| `bun run check` | `astro check`, then every kit check that reads source files |
| `bun test` | unit tests |
| `bun run build` | static build into `dist/` |
| `bun run check:dist` | after a build: every kit check that reads `dist/` |
| `bun run preview:worker` | build, then Cloudflare's real asset router on `localhost:8787`, no login needed; see [troubleshooting](../troubleshooting.md#ci-and-deploy-without-a-trap-entry) if it stops on a compatibility date |
| `bun run doctor` | offline launch-readiness report |
| `bun run deploy:dry` | `wrangler deploy --dry-run`, no upload, no login |

There is no `deploy` script on purpose. Production deploys come from CI on `main`.

## A blog

Off by default. `astro-kit new ... --set use_blog=true` adds `/blog/` with articles, categories and tags, and a Content group in the admin to edit them.

- A new article is a draft. It is on the site once its status is Published and its date has come; with a date in the future it appears by itself, because the site then rebuilds daily (`daily_rebuild`).
- Archived takes an article off the site and keeps it in the admin. On a rebuilt site, read [the exception](../STARTER.md#blog-use_blog) before you archive an article of the old site.
- A category has a page of its own, `/blog/category/<slug>/`. A tag has none: it picks the related articles.
- An article without a photo shares the card of the home page.
- A site without Keystatic writes the files itself: `src/content/posts/<slug>.md` and `src/data/categories/<slug>.json`.

For a site that already exists, see [STARTER.md](../STARTER.md#9-turning-a-feature-on-or-off-after-new).

## WhatsApp buttons

Off by default. `astro-kit new ... --set use_whatsapp=true` adds a floating button on every page and a button on the contact page, each with its own prefilled message. The switch, the texts and the numbers are in the admin under Site-wide, WhatsApp button; a site without Keystatic edits `src/data/whatsapp.json`.

- A new site shows no button until it has a contact. A number starts with `+` and the country code.
- With one contact the button opens that chat. With several, one per branch, it opens a list of them.
- A branch's own page names its contact by id, `<Layout whatsappContact="north">`, and then opens that chat only. The number itself is never typed in a page, so a page cannot carry another branch's number.
- `<WhatsAppLink label="..." message="..." placement="..." />` puts one more button anywhere, with its own message.

`bun run doctor` names a contact the site cannot use. For a site that already exists, see [STARTER.md](../STARTER.md#9-turning-a-feature-on-or-off-after-new).

## Know what blocks launch

`bun run doctor` is offline and read-only. On a fresh site it reports what is left:

```
astro-kit doctor: v0.14.0, site .

BLOCKS LAUNCH
  FAIL  placeholder-copy        15 "Replace this" placeholder(s) in 6 file(s)
        src/content/pages/privacy.md: 1
        ...
  FAIL  legal-privacy           src/content/pages/privacy.md is still draft: true
        The owner supplies the text (decision 13); then set draft: false and a lastUpdated date.
  FAIL  legal-terms             src/content/pages/terms.md is still draft: true
        The owner supplies the text (decision 13); then set draft: false and a lastUpdated date.
  FAIL  secrets-flag            cloudflare_secrets_set is false, so CI skips deploys and previews
        Set the secrets (runbook step 8), then: astro-kit update --set cloudflare_secrets_set=true
  FAIL  origin                  no origin remote
        Create the GitHub repository and push (runbook step 1).
  FAIL  cloudflare-decision     the Cloudflare account is not settled (decision 6 is open)
        The owner names the account before the first deploy; then set the row to answered.

WARN
  WARN  contact-email           site settings have no contact email
        Set contact.email in src/data/site-settings.json or in the admin. The contact page then shows the form only.
  WARN  decisions               8 decision row(s) open, 3 partly answered
        1: What the site is: the organisation's real name, what it does, who the si
        ...

OK
  PASS  bun-version             bun 1.4.5 matches bun_version
  ...

SKIPPED (needs a login or the network)
  SKIP  github-secrets          do CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID exist: bun scripts/doctor.mjs --github
  SKIP  cloudflare-account      is the token bound to the account the owner named: runbook step 13
  SKIP  dns-and-headers         DNS, redirects and response headers on the real host: runbook step 7
  SKIP  dependency-advisories   known advisories in bun.lock: bun audit --audit-level=high (reads the npm registry)

6 block launch, 2 warn, 13 ok, 4 skipped
```

Exit code `0` means nothing blocks, `1` means something blocks, `2` means it could not run. Every blocker clears only by real work: replace the placeholder copy, publish the legal text (`draft: false` plus `lastUpdated`), add the remote, name the Cloudflare account in `docs/decisions.md`, flip the secrets flag. The four `SKIP` lines need a login or the network. `github-secrets` is answered by `bun run doctor --github`, which asks GitHub through `gh` for the names (never the values) of the Actions secrets on `origin`: run it before the first merge that is meant to publish. Two name the runbook step that does the check by hand (steps 13 and 7); the last names the command, `bun audit`, which only reads the npm registry. `bun run audit:deps` runs the same (a site made with `v0.8.0` or earlier calls it `audit`). It is not part of `bun run check`, because a site made on 4 December 2026 already reported six high advisories in packages that astro and wrangler pull in (sharp, undici, ws), and a blocking check would stop every site's work on another project's release. Dependabot (`.github/dependabot.yml`) opens the minor and patch bumps.

`ROADMAP.md` in the site has the full "Before launch" list.

## Go live

Follow the runbook in order. The short version:

1. **Push to GitHub** (step 1). Name the owner explicitly, because `gh` acts on whichever user is active:

   ```sh
   # in the site, on your laptop
   gh auth status
   gh repo create <owner>/<repo> --private --source . --remote origin --push
   ```

   The first push runs CI. While `cloudflare_secrets_set` is `false`, CI builds and runs every assert but skips the deploy with a notice. Red means the site is broken; green does not mean deployed.

2. **Create the Cloudflare API token** (step 2), in the dashboard, signed in as the account OWNER: an Account API token from scratch with two permissions, `Workers Scripts: Edit` on the account and `Workers Routes: Edit` on this site's domain. Not the "Edit Cloudflare Workers" template, which grants more. The runbook has the clicks. Read the Account ID from the dashboard, never from `wrangler whoami`. The pair has not been tried on a real account yet; if a deploy fails on permissions, compare the token with the runbook first.

3. **Deploy once by hand** (step 3). This creates the Worker; previews cannot upload until it exists.

   ```sh
   # in the site, on your laptop, on main
   export CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=...
   PUBLIC_SITE_URL=https://www.acme.com bun run build
   grep -o 'https://www.acme.com' dist/sitemap-0.xml | wc -l   # more than 0
   grep -rl 'example.invalid' dist/                             # nothing
   bunx wrangler deploy
   ```

4. **Verify on `workers.dev`** (step 4): `x-robots-tag: noindex` on `/`, a styled 404 with status 404, `/contact` answering 307 to `/contact/`, one year of `immutable` only on `/_astro/*`. The runbook has the `curl` list, and in the same step how to stay on `workers.dev` with CI deploys while the domain is not ready.

5. **Attach the hostname** (step 5). If you gave `site_host` at `new`, the route is already in `wrangler.jsonc`, so the hand deploy in 3 attaches it: do the DNS check below before that one. If not, set it through the kit, never in the dashboard:

   ```sh
   # in the site, on a branch
   astro-kit update --set site_host=www.acme.com --set route_mode=custom_domain
   ```

   First check the host's DNS records in the Cloudflare dashboard and export them: a `custom_domain` deploy may replace an existing record, and in CI it does not ask. That was read in wrangler's source; a deploy over an existing record has not been tested. Use `custom_domain` when the host has no DNS yet; Cloudflare creates the record and the certificate. Use `zone_route` when the host already has DNS you want to keep. Review the `wrangler.jsonc` diff, merge the PR, and deploy again by hand from the merged commit.

6. **Redirect the other host at the edge** (step 6), with a Cloudflare Redirect Rule, apex to www or the reverse. Never a second redirect in `_redirects`.

7. **Verify on the real host** (step 7): status 200, NO `x-robots-tag`, security headers present, the other host answering 301, the sitemap naming the host. Then submit the sitemap in Search Console.

8. **Hand deploys to CI** (step 8). Exactly two secrets and one variable:

   ```sh
   # in the site, on your laptop, gh acting as the repo owner
   gh secret set CLOUDFLARE_API_TOKEN --repo <owner>/<repo>
   gh secret set CLOUDFLARE_ACCOUNT_ID --repo <owner>/<repo>
   gh variable set PUBLIC_SITE_URL --repo <owner>/<repo> --body https://www.acme.com
   ```

   Check they landed with `bun run doctor --github`. Then flip the flag, so a missing token fails loudly instead of skipping quietly:

   ```sh
   # in the site, on a branch
   astro-kit update --set cloudflare_secrets_set=true
   git add -A && git commit -m "Cloudflare secrets are set"
   ```

   Merge it as a PR, then run the workflow once by hand (Actions, "Deploy to Cloudflare Workers", Run workflow, `main`). From then on every push to `main` deploys.

9. **Confirm previews** (step 9). See the next section.

10. **Optional features** (steps 10 to 12): Keystatic Cloud (`PUBLIC_KEYSTATIC_CLOUD_PROJECT` plus the allowed origin), Web3Forms (`PUBLIC_WEB3FORMS_KEY`), analytics (`PUBLIC_GA_MEASUREMENT_ID`, `PUBLIC_CLARITY_PROJECT_ID`). Each is an Actions variable set with `gh variable set`. An id left unset ships nothing: no script, no banner.

Rollback is step 14: Workers and Pages, the Worker, Deployments, Rollback, or `bunx wrangler rollback` with the token exported.

## Previews

Pull requests run no CI, and neither does a push to an ordinary branch: on a private repository every job bills at least a minute, so a run happens only for a build someone will see or ship. Once the first production deploy exists and `cloudflare_secrets_set` is `true`, a preview comes from a branch whose name starts with `preview/`:

- **One feature:** `git push origin feat/home-hero:preview/home-hero`. Push it the same way again to update the preview.
- **Several features at once:** a bundle branch that merges them, so each keeps its own PR. Several bundles can exist side by side, each with its own URL.

  ```sh
  git switch -c preview/spring main
  git merge --no-ff feat/home-hero feat/pricing
  git push -u origin preview/spring
  ```

- **Shipping a bundle:** once you approve it, its feature PRs merge to `main` one at a time, in the order the bundle merged them, and every other bundle merges `main` in (`git merge main`, then push). Nothing is force-pushed.
- **Cleaning up:** delete the shipped bundle's branch on GitHub (`git push origin --delete preview/spring`). The URL keeps serving the last version, because Cloudflare cannot delete an alias; it keeps the 1000 most recent ones per Worker.
- **A cloud session** opens its PR as today and pushes a `preview/` branch when you ask it to.
- **With Keystatic**, a branch made in the admin is named `content/<name>` and gets its own preview the same way, with no PR, at `https://content-<name>-<worker>.<account-subdomain>.workers.dev`. The Preview button of an entry links to it once the site knows the account's subdomain: `astro-kit update --set workers_subdomain=<account-subdomain>`. The URL works a few minutes after the branch's first save. Saving on `main` still deploys to production.

How it works:

- The workflow builds on the GitHub runner with analytics off, then uploads a version with `wrangler versions upload --preview-alias <alias>`. Nothing goes live.
- The alias is the branch name, lowercased, other characters turned into hyphens: `preview/home-hero` becomes `preview-home-hero`.
- The URL is `https://<alias>-<worker>.<account-subdomain>.workers.dev`. The workflow writes it into the run summary and sets it as a commit status named `preview: <alias>`, so it shows in the checks of a PR whose head is that commit. `gh pr checks`, or `gh api repos/<owner>/<repo>/commits/preview/spring/statuses` for a bundle, shows it from a terminal.

Things to know:

- Previews are `noindex` through a rule in `public/_headers`; Workers does not add that header by itself.
- They are unlisted, not private. Anyone with the link can open one.
- A form submitted from a preview is a real submission.
- The Keystatic admin cannot sign in on a preview, because the preview origin is not registered.
- The deploy job holds the Cloudflare secrets and starts only for `main`, a person's push to `preview/`, and a push to `content/` by a person or by Keystatic Cloud. Any other bot's push builds and stops. A push runs the pushed commit's own copy of the workflow, so this holds only while everyone who can push to the repository may be trusted with its secrets.
- A preview made before the first deploy, or while `cloudflare_secrets_set` is `false`, builds and skips the upload with a notice.

## Who edits what, after launch

| change | where | how |
|---|---|---|
| Contact page's opening text and search texts | admin, Contact page | Keystatic writes `src/data/contact-page.json` |
| header button text | admin, Header | Keystatic writes `src/data/header.json`; the link itself is in `src/lib/nav.ts` |
| organisation details, contact, social links, SEO defaults | admin, Settings | Keystatic writes `src/data/site-settings.json` |
| legal text | admin, Legal | `src/content/pages/privacy.md`, `terms.md` |
| analytics events on or off | admin, Settings, Analytics | `src/data/analytics.json` |
| pages, components, nav, route titles, UI strings, tokens, icons, `_redirects` | code | a PR in the site |
| an answer (host, flags, Worker settings) | `.astro-kit.yml` | `astro-kit update --set key=value`, see [03-update.md](03-update.md) |
| a managed file | the kit | fix it in the kit, see [04-kit-maintenance.md](04-kit-maintenance.md) |

In `bun run dev` the admin edits local files; in production it commits to the repository through Keystatic Cloud.
