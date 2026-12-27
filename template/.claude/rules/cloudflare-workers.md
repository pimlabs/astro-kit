---
paths:
  - "wrangler.jsonc"
  - "public/_headers"
  - "public/_redirects"
  - ".github/workflows/**"
  - "astro.config.mjs"
---

# Cloudflare Workers, headers, redirects and CI

Read this before touching `wrangler.jsonc`, `public/_headers`,
`public/_redirects`, or `.github/workflows/`.

Managed by astro-kit, like `wrangler.jsonc`, `public/_headers` and
`deploy.yml`. A per-site difference in those is an answer in `.astro-kit.yml`
(`astro-kit update --set key=value`), not a hand edit, because answers never
conflict on update and hand edits do. `_redirects` belongs to the site.

Every trap below failed silently on a site in this lineage. Nothing errored,
and the damage showed up days later or never.

---

## Never put `Cache-Control` in the `/*` block of `_headers`

Matching rules are CONCATENATED, not overridden. Measured, not assumed: a
`Cache-Control` in `/*` made `/_astro/*` answer with

```
Cache-Control: public, max-age=0, s-maxage=3600, ..., public, max-age=31536000, immutable
```

A browser reads the FIRST `max-age` it finds, so every fingerprinted asset
silently dropped from a year of caching to zero. Nothing errors, the page looks
fine, and the site re-downloads its CSS, JS and fonts on every navigation.

HTML needs no `Cache-Control` rule at all. Workers partitions its asset cache by
version, so a deploy already starts from a cold cache. The default HTML response
is `public, max-age=0, must-revalidate`.

- `/_astro/*` gets a year of `immutable`: the filename changes whenever the
  contents do, so it can never serve a stale file.
- Hand-placed files under `public/` get one day (`public_cache_paths`). Their
  URL survives a replacement, and a year of `immutable` is how a starter
  favicon and a retired share image stayed in visitors' browsers long after
  the files were replaced.
- A site's own rules go below the marker at the end of `_headers`, each path in
  its own block.

## Workers does not add `noindex` to `*.workers.dev`

Cloudflare Pages does. Workers does not. Without this rule every preview is a
fully crawlable duplicate of the site, competing with the canonical host.

```
https://:version.:subdomain.workers.dev/*
  X-Robots-Tag: noindex
```

The pattern matches a two-label subdomain of `workers.dev`, so it cannot match
the production hostname. A pattern that names the Worker literally in place of
`:version` misses production's own `<name>.<subdomain>.workers.dev`, which has
nothing before the name to match. Verify after the first deploy:

```bash
curl -sI https://<preview>.workers.dev/ | grep -i x-robots-tag   # expect noindex
curl -sI https://<canonical host>/      | grep -i x-robots-tag   # expect none
```

## `not_found_handling` is `"404-page"`, never `"single-page-application"`

The default is `"none"`, which returns a bare Cloudflare error page and loses the
styled 404 the build emits. `"single-page-application"` answers 200 for every
unknown path, which tells crawlers that every typo is a real page.

`html_handling: "auto-trailing-slash"` answers **307**, not 301, for the
unslashed form, and has no status option. Every internal link and sitemap URL
carries the trailing slash, so a crawler rarely meets the unslashed form.

## A self-referential redirect is rejected, and the deploy still succeeds

This is the trap that hides best, because nothing fails:

```
Found 1 invalid redirect rule: Infinite loop detected in this rule and has been ignored.
```

The loop is real: `html_handling` normalises `/index` and `.html` out of a URL,
so a rewrite target folds back onto its own source pattern, and a splat matches
zero characters, so a destination can match its own source. That is why a
Keystatic admin's SPA fallback is two placeholder rules, never
`/keystatic/* /keystatic/index.html 200`:

```
/keystatic/:section           /keystatic/                  200
/keystatic/:section/*         /keystatic/                  200
```

**Read `wrangler dev`'s rule count on boot.** It prints valid and invalid
separately, and that line is the only place the rejection appears.

- **Exact rules, never a splat, for retired paths.** An exact match cannot catch
  a future slug that merely looks similar; a splat turns a clean 404 into a
  redirect to a different clean 404, which is worse for a crawler.
- **First match wins**, so a catch-all rule stays last.
- A retired path with real search equity goes in `critical_redirects`, and CI
  fails the day it disappears.

## The production hostname lives in config, not in a dashboard click

A domain attached by clicking is recorded nowhere, cannot be reviewed in a pull
request, and has to be redone by hand if the Worker is ever recreated. The
dashboard path for it has already moved once. `route_mode` picks the shape:

| `route_mode` | when | what it writes |
|---|---|---|
| `custom_domain` | the hostname has no DNS record, or it can be deleted | `{ "pattern": "<host>", "custom_domain": true }` |
| `zone_route` | the hostname already has a record pointing at an old origin | `{ "pattern": "<host>/*", "zone_name": "<zone>" }` |
| `none` | the domain is undecided | no `routes` at all, never a placeholder |

**`custom_domain` on a hostname that already has a DNS record may replace that
record.** Without an interactive terminal, so in CI, wrangler 4.177.0 asks
Cloudflare to override the record and never prompts. A deploy has also been seen to
refuse: `already has externally managed DNS records ... [code: 100117]`. Rely on
neither: runbook step 5 says what to check and save before the merge.
Deleting the record first means a gap in which the host resolves nowhere. A
zone route intercepts requests before they reach the origin, so the record can
keep pointing at the old host and the cutover has no gap; rollback is deleting
the route. The flip side: while that record still points at the old origin,
removing the route silently serves the old copy instead of erroring. Keep the
old origin in sync until it is retired, then switch to `custom_domain`.

**Only the canonical host goes here.** An apex-to-www redirect happens at the
edge through a Cloudflare Redirect Rule. A second redirect at the origin, under
a redirecting edge, is how loops get built.

## CI asserts what a browser cannot show you

`deploy.yml` asserts against `dist/` before deploying:

- the canonical host reached the sitemap (a wrong one looks normal in a browser);
- `_headers` and `_redirects` shipped, with the `workers.dev` noindex rule (the
  rule line and its header, not the word `workers.dev`, which the comments also
  contain), the Keystatic fallback when there is an admin, and every
  `critical_redirects` rule;
- Cloudflare accepts both files: `wrangler dev` boots in CI and the step fails on
  any `invalid ... rule` line. This needs `wrangler` in `devDependencies`;
- no analytics variable NAME reached a rendered page, a configured id did, and a
  preview build carries no production id.

Each failure prints what to do, not just that it failed. A CI error a developer
cannot act on is a CI error that gets ignored.

`site_host` empty means the build carries a placeholder origin, so production
refuses to deploy. `cloudflare_secrets_set: false` makes the deploy and preview
steps skip with a notice instead of failing while no token exists; a green run
then means a working build, not a working deployment.

## Previews come from `preview/` branches, not pull requests

Every job bills a whole minute, so a run happens only for a build someone
will see or ship. Pull requests run nothing, and neither does a push to a
feature branch. Four kinds of run exist:

| run | what it does |
|---|---|
| push to `main`, or a dispatch on `main` | builds, asserts, deploys to production |
| the daily schedule, when `daily_rebuild` is on | the same, but only on a day a publish date arrives |
| push to `preview/<name>` | builds, asserts, uploads a preview with a stable URL |
| push to `content/<name>`, with Keystatic | the same; Keystatic Cloud makes these branches |

- **One feature:** `git push origin feat/x:preview/x`. Push the feature again
  the same way to update the preview.
- **Several features in one preview:** a bundle branch that merges them, never
  a rebase, so each feature keeps its own commits and PR:

  ```bash
  git switch -c preview/spring main
  git merge --no-ff feat/hero feat/pricing
  git push -u origin preview/spring
  ```

  Several bundles can exist at once; each has its own URL.
- **Shipping a bundle:** once the owner approves it, its feature PRs merge to
  `main` one at a time, in the order the bundle merged them. Every other
  bundle then runs `git merge main` and pushes. Nothing is force-pushed.
- **Cleaning up:** delete the shipped bundle's branch on GitHub, with the
  owner's yes (`git push origin --delete preview/spring`). Its preview URL
  keeps serving the last version: Cloudflare has no command that deletes an
  alias, and keeps the 1000 most recent ones per Worker.
- **A Keystatic branch:** `keystatic.config.ts` sets `branchPrefix: 'content/'`,
  so a branch made in the admin is `content/<name>` and its preview is
  `https://content-<name>-<worker>.<subdomain>.workers.dev`, a few minutes
  after the first save. That pattern is all an editor needs; the branch's
  latest commit on GitHub carries the same link as its `preview: content-<name>`
  status. `keystatic.config.ts` is a starter file, so a site created before
  the prefix existed adds it by hand.

How the alias is made:

- `versions upload --preview-alias <alias>` uploads without making the version
  live, and the alias gives it a stable URL that follows the branch. The alias
  is the branch name as a DNS label: lowercased, everything outside `[a-z0-9-]`
  becomes a hyphen, so `preview/home-hero` becomes `preview-home-hero` and
  `content/new-post` becomes `content-new-post`. Alias plus `-` plus the worker
  name must fit in 63 characters, so the alias is cut to fit and `worker_name`
  stays at 40 characters or fewer. It needs the Worker to exist, so the first
  deploy comes first.
- The branch name reaches the alias step through `env`, never inlined in the
  script: a git ref may contain quotes, `$` and backticks, and inlining
  `${{ github.ref_name }}` is script injection on the runner.
- The URL goes into the run summary and onto the commit as a status named
  `preview: <alias>`, with the URL as its link, so it shows in the checks of
  any pull request whose head is that commit. **It is the alias URL, not the
  first URL:** wrangler prints a versioned URL first, which dies on the next
  commit.

Who may deploy:

- `deploy.yml` has two jobs. `build` runs the commit's own code and every
  assert, and references no Cloudflare secret. `deploy` holds the secrets and
  ships the `dist/` that `build` uploaded. `deploy` starts for `main` (a push,
  the schedule, a dispatch), a person's push to `preview/`, and a push to
  `content/` by a person or by Keystatic Cloud (`keystatic-cloud[bot]`). Any
  other bot's push, any other branch, and a dispatch anywhere but `main` build
  and stop.
- The gate must stay at job level: a secret a job references is in its
  runner's memory from the first step, so a step `if:` keeps nothing away from
  an install script.
- A push runs the pushed commit's own copy of the workflow, so the gate holds
  only while everyone who can push to the repository may be trusted with its
  secrets. A cloud agent opens its pull request as before and pushes to
  `preview/` when the owner asks; until then its pull request runs nothing.

What a preview leaves out:

- The analytics off switch is set on every branch but `main`, so a preview
  never reports into the owner's real property.
- `cancel-in-progress` is true for every branch but `main`: a newer push to the
  same preview stops the older run, and production never stops halfway.

Production deploys only from `main`: `workflow_dispatch` can target any branch
carrying the workflow, and a dispatch from a feature branch must never put
unmerged work on the production Worker.

## Previews are unlisted, not private

Version URLs are publicly reachable by anyone who has the link. `noindex` keeps
them out of search and nothing else. Cloudflare Access is the protection if a
preview must stay confidential. Keystatic admin sign-in does not work on a
preview, because the origin is not registered with Keystatic.

If the site has a Web3Forms contact form: **a form submitted from a preview is
a real submission.** The preview build receives the real form key, so the
message reaches the real inbox. Blanking the key on previews is only safe once
the form renders a sane disabled state.

## Secrets and variables

Secrets are exactly two: `CLOUDFLARE_API_TOKEN`, with `Workers Scripts: Edit` on
the account and `Workers Routes: Edit` on this site's domain and nothing else
(runbook step 2), and `CLOUDFLARE_ACCOUNT_ID`. `bun scripts/doctor.mjs --github`
says whether both exist, by name. A token that exists with other permissions, such as
`Cache Purge:Edit` only, passes the "is it set" check and still cannot deploy.

Public ids go in Actions **variables**, not secrets, so they stay readable in the
UI and in a log. A masked value that was never secret only makes debugging
harder.

**The account id comes from the owner, never from `wrangler whoami`.** A cached
CLI login renews itself silently and will create a Worker in whichever account
it happens to hold. Issue the CI token while signed in as the account's owner
rather than a member, so a later change to the member's access cannot quietly
break a deploy. A token is also bound to the account chosen when it was
created; one issued from the wrong dashboard fails with
`Authentication error [code: 10000]`, which reads like a permissions problem
and is not one.

## Two CI traps worth restating

- **`fetch-depth: 0`**, because `lastmod` reads git history. A depth-1 clone
  dates every page to the deploy day.
- **Never `paths-ignore: '**.md'`.** The `**` crosses directories, so it swallows
  every Markdown entry under `src/content/` and a content-only commit produces no
  run at all. Anchor it as `'*.md'`. The kit's `ci_paths_ignore` rejects it.
