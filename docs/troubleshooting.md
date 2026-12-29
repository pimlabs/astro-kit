# Troubleshooting

Two parts. The first lists every message the `astro-kit` command can print, what it means, and the fix. The second covers problems inside a site that build green and deploy green, with a pointer to the Check command in [../TRAPS.md](../TRAPS.md).

Every astro-kit error is printed as `astro-kit: <message>` and exits with code `1`. Exit code `2` is not an error: `update` finished and a file needs you.

## Command errors

### Any command

| message | meaning | fix |
|---|---|---|
| usage, then `unknown command 'frobnicate'` | a typo in the subcommand | `astro-kit help` lists them |
| `unknown option --exclude for 'update'`, then that command's help | a typo, or a flag that belongs to another command; nothing was done | `astro-kit <command> --help` lists the command's own flags |
| `--kit needs a value` (also `--set`, `--to`, `--exclude`, `--take`) | the flag was last on the line with nothing after it | give the value |
| `--push takes no value` (also `--defaults`, `--check-map`, `--per-image`, `--no-screens`, `--no-dismiss`) | a yes/no flag was given one, as in `--push=false` | leave the flag out to turn it off |
| `--set expects key=value, got 'foo'` | no `=` in a `--set` | `--set key=value` |
| `--set nope: no such question in this kit version` | the key is not in `kit.yml` of the version being used | spelling, or the question only exists in a newer version; see [reference/questions.md](reference/questions.md) |
| `language: "fr" is not one of "en", "id"` | a choice question got a value outside its list | use one of the listed values |
| `use_keystatic: expected true or false, got "maybe"` | a yes/no question got something else | `true`, `yes`, `y`, `1`, `on`, or `false`, `no`, `n`, `0`, `off` |
| `site_name: site_name is required.` | a required answer is empty | give it with `--set` |
| `site_name: Keep it on one line.` | the name holds a line break, which would break `wrangler.jsonc` | give the name on one line |
| `site_host: Hostname only, such as www.example.com: ...` (also `zone_name`) | the value is not a full hostname: it has `https://`, a path, a port, a space or quotes, or no dot, such as `null` | `--set site_host=www.example.com`; to leave it empty, `--set site_host=` |
| `site_description: Keep it to 160 characters or fewer.` | the description is too long; on `update`, the recorded answer dates from when 200 was allowed | shorten it; on `update`, add `--set site_description="..."` |
| any of the above, then `This answer is recorded in .astro-kit.yml. Nothing was changed; run update again with --set <name>="..."` | `update` only: the newer kit version refuses an answer the site recorded earlier | run the same `update` with every `--set` the message names, in one command, and values the rules allow |
| any of the above, then `.astro-kit.yml does not hold a valid answer for v1.0.0, the version it records. Put the value from before the edit back in that file, with the kit_version it had then ...` | `update` only: the answer was edited by hand; `--set` cannot replace it | put the old value and the `kit_version` from before the edit back in `.astro-kit.yml`, commit, then run `update` with `--set`. A new value written there by hand is taken for the old one, so the managed files keep the old one without a message |

With `--defaults` or `--set`, a failed check stops the command. In an interactive prompt the same message is indented under the question and the question is asked again.

### Finding the kit

| message | meaning | fix |
|---|---|---|
| `kit source is not a directory or git URL: /nonexistent` | `--kit` or `ASTRO_KIT_SRC` points nowhere | fix the path or URL, or drop it to use the default |
| `kit at <src> has no vX.Y.Z tag; run 'astro-kit release' in the kit first` | the kit repo has no release tag (on `adopt`: `kit at <src> has no vX.Y.Z tag`) | release the kit; untagged commits are invisible |
| `<src> at v1.0.0 has no kit.yml` | the tag exists, but the repo is not a kit | wrong `--kit` |
| `kit v1.0.0 has format 2, and this astro-kit (v0.9.0) reads up to format 1. Nothing was changed.` and the way to update | the command is older than the kit it reads | in the folder the message names, `git pull --ff-only` and `bun install`, then run the command again |
| `kit v1.0.0: format must be a whole number from 1, got ...` | a damaged `kit.yml` in that tag | fix `format` in the kit and release again |
| `cannot list tags of <url>: ...` | git could not reach or read the kit repo | check network and your GitHub access to `pimlabs/astro-kit` |
| `cannot fetch <tag> from <url>: ...` | the tag listing worked, the download did not | same as above; also check the tag exists on origin |
| `cannot export <tag> from <src>: ...` | `git archive` failed on a local kit path | check the local kit repo is healthy |

`astro-kit version` shows the version of the command and, on the `latest` line, which source is in use. Precedence: `--kit`, then the `kit_source` recorded in the site (inside a site), then `ASTRO_KIT_SRC`, then the `origin` of the kit clone the command runs from.

### `new`

| message | meaning | fix |
|---|---|---|
| `usage: astro-kit new <dir> [--set key=value] [--defaults] [--kit <path\|url>]` | no directory, or more than one | give exactly one directory |
| `target exists and is not empty: s1` | the directory has files, or is a file | pick a new name or an empty directory |
| `git does not know your name and email, and 'new' makes a commit. Nothing was written. ...` | `new` needs a git identity for its commit | run the two `git config --global` lines the message shows, then the same command again |
| `git commit ... failed in <dir>: ...`, then `The files of <dir> were removed again.` | git refused the first commit, for example because it could not sign it or a global hook failed | fix what git says, then run the same command again. If the message lists files that are still there, `new` did not write them or they changed since: move them away first |

With no terminal and no `--defaults`, `new` does not ask and does not fail: it silently takes every default. Pass `--set` for anything that matters.

### `adopt` and `update`

| message | meaning | fix |
|---|---|---|
| `not inside a git repo` | run outside a repository | `cd` into the site |
| `run this from the repo root: <path>` | run from a subdirectory | `cd` to the path shown |
| `working tree is not clean (untracked files count); commit or stash first` | uncommitted or untracked files | `git status`, then commit, stash, or ignore them |
| `.astro-kit.yml already exists; this repo is adopted, use 'astro-kit update'` | `adopt` on a site that already has the kit | use `update` |
| `.astro-kit.yml not found; this is not an astro-kit site (try 'astro-kit adopt')` | `update` on a repo without the kit | adopt it first ([guide/02-adopt.md](guide/02-adopt.md)) |
| `.astro-kit.yml has no valid kit_version` | the state file was edited by hand and broken | restore it from git: `git checkout -- .astro-kit.yml` |
| `kit at <src> has no tag v9.9.12, the version this site records` | the kit source does not have the site's version | wrong `--kit`, or that tag was never pushed; push it from the kit repo. The public repository has no tag up to `v0.13.0` |
| `kit at <src> has no tag v1.2.3` | `--to` names a tag that does not exist | `git ls-remote --tags <src>` to see the real ones |
| `usage: astro-kit update [--to vX.Y.Z] [--set key=value] [--kit <path\|url>]` | an extra word on the line | remove it; `update` takes no positional argument |
| `usage: astro-kit adopt [--exclude <path> ...] ...` | an extra word on the line | each path needs its own `--exclude` or `--take` |
| `--take refused, nothing was written:` followed by one line per path | adopt checked every `--take` first and found a path it cannot take safely; nothing was written | fix each listed path, then run adopt again |
| `<path>: no managed file the kit renders for these answers is at or under this path` | a typo, or the file belongs to a feature a question turned off | check [reference/files.md](reference/files.md) and the answers |
| `<path>: starter files only, and adopt never writes those` | `--take` named a starter file, such as `package.json` | merge the kit's version by hand if you want it; drop the `--take` |
| `<path>: the whole repo cannot be taken; name the files or directories` | `--take .` | name each file or directory to hand to the kit |
| `<path>: outside the repository` | the `--take` path climbs out of the repo root | give a path inside the repo |
| `<path>: covered by both --take and --exclude` | the two flags overlap on that file | keep one of them |
| `<path>: a symlink; replace it by hand` (or `not a regular file`) | the site has a symlink or a directory where the kit has a file | replace it with a regular file and commit, or drop the `--take` |
| `<path>: not tracked by git (ignored?), so the overwrite could not be undone` | the file exists but is ignored, so no commit holds it | commit it first, or drop the `--take` |
| `<path>: git tracks it as <Name>; rename it with git mv first` | the tracked name differs only in case, and the disk is case-insensitive | `git mv <Name> <path>`, commit, then adopt again |
| `<path>: marked skip-worktree or assume-unchanged, so git cannot restore your copy; clear the flag first` | the file carries a local edit that git status hides | `git update-index --no-skip-worktree <path>` (or `--no-assume-unchanged`), then commit or drop the edit |
| `git merge-file failed: ...` or `git <args> failed in <dir>: ...` | git itself failed | read the git message that follows |

Not errors, but often mistaken for one:

- `already on vX.Y.Z, the latest kit version`: nothing to do. After a conflicted update the recorded version has already moved, so resolve the markers instead of rerunning. Straight after such an update the tree is dirty, and the command stops earlier with `working tree is not clean`.
- `answers changed, still on vX.Y.Z` with `no file changes`: the `--set` took effect and no managed file depends on it.
- Exit code `2` with `CONFLICT` or `ATTENTION` lines: see [guide/03-update.md](guide/03-update.md#resolving-a-conflict).

### `release` (kit repo only)

| message | meaning | fix |
|---|---|---|
| `usage: astro-kit release <patch\|minor\|major>` | no bump, or an unknown one | pick one; see [guide/04-kit-maintenance.md](guide/04-kit-maintenance.md#which-bump-when) |
| `not the kit repo (kit.yml and bin/astro-kit not found in <root>)` | run in a site, or outside the kit | `cd` to the kit repo root |
| `working tree is not clean (untracked files count); commit or stash first` | uncommitted work in the kit | commit it through a PR first |
| `git does not know your name and email, and 'release' makes a commit. Nothing was written. ...` | `release` needs a git identity for its commit | run the two `git config --global` lines the message shows, then the same command again |
| `--push needs an origin remote` | `--push` in a clone with no `origin` | add the remote, or release without `--push` |
| `CHANGELOG.md not found` | the file is missing | restore it |
| `CHANGELOG.md has no '## Unreleased' section` | the heading is missing or misspelled | add `## Unreleased` above the newest release |
| `the '## Unreleased' section of CHANGELOG.md is empty; add a line first` | nothing to release | add a line describing the change |
| `tests failed; nothing was released` | `bun test ./test` failed | fix the tests; no commit or tag was made |
| `git push -q --atomic origin HEAD <tag> failed in <root>: ...` | `origin` refused the push, so it has neither the commit nor the tag; your clone has both | to push again: `git push --atomic origin HEAD <tag>`. To undo the release: `git tag -d <tag>`, then `git reset --keep HEAD~1` |

After a release without `--push`, sites cannot see it. The message says so and prints the `git push --atomic origin HEAD <tag>` to run.

## Problems inside a site

Every item below builds green and deploys green; the damage shows later. Each has an entry in [../TRAPS.md](../TRAPS.md) with the cause, the fix, and a **Check** command that runs from a site's root and prints the offending lines (empty output means clear). Start with `bun run doctor`, which runs several of these offline.

| you see | trap in TRAPS.md |
|---|---|
| deploy fails with `Authentication error [code: 10000]`, or lands in the wrong account | `deploy-token-wrong-scope` |
| "already has externally managed DNS records" when attaching the host, or the host's old DNS record is gone after a deploy | `custom-domain-existing-dns` |
| `astro check` fails with "The TypeScript module loaded does not expose the programmatic API" | `astro-check-toolchain` |
| a commit that only changed Markdown content never deployed | `paths-ignore-swallows-content` |
| a `_redirects` or `_headers` rule never applies, yet the deploy succeeded | `redirect-rule-ignored` |
| a preview on `*.workers.dev` shows up in search, or production has `noindex` | `preview-noindex-missing` |
| canonical tags or the sitemap carry the wrong host | `canonical-host-unverified` |
| assets under `/_astro/*` are downloaded again on every page | `cache-control-in-wildcard` |
| every internal link costs a 307 | `trailing-slash-drift` |
| social preview images 404 | `og-path-strip` |
| the Keystatic admin lists zero entries while the site shows them | `keystatic-extension-mismatch` |
| a save in the admin breaks the next production build | `schema-stricter-than-admin` |
| a hard reload on an admin page lands on the 404 | `keystatic-spa-fallback` |
| GA4 still receives hits after Reject | `consent-reject-still-sends` |
| previews report pageviews into production analytics | `preview-reports-to-production` |
| production ships without analytics after a green build | `analytics-env-not-in-build` |
| a manual workflow run on a branch put unmerged work live | `deploy-from-branch` |
| a future-dated entry did not go live on its day with `daily_rebuild` on | `publish-date-field-unlisted` |
| a Keystatic save has no preview URL | `keystatic-branch-unprefixed` |
| a page shows `{% table %}` as text, or an editor's heading fails the deploy | `keystatic-markdown-body` |
| a social icon opens a 404 on the site itself | `keystatic-url-without-scheme` |

When a trap is in a managed file, fix it in the kit so every site gets it ([guide/04-kit-maintenance.md](guide/04-kit-maintenance.md)). When it is in a starter file, fix it in the site.

### CI and deploy, without a trap entry

- **Green CI, nothing deployed.** While `cloudflare_secrets_set` is `false`, deploys and previews are skipped with a notice. `bun run doctor --github` says which secret is missing before you merge. Set the two secrets, then `astro-kit update --set cloudflare_secrets_set=true` and merge.
- **`Secret CLOUDFLARE_API_TOKEN is empty`.** The flag is `true` but the secret is missing in this repository. Set it with `gh secret set`.
- **`Refuse to deploy without a canonical host`.** `site_host` is empty. `astro-kit update --set site_host=<host> --set route_mode=<custom_domain|zone_route>`.
- **The build stops with `Invalid URL`.** The Actions variable `PUBLIC_SITE_URL` (or `SITE_URL`) holds a host without `https://`. Set it again with the scheme: `gh variable set PUBLIC_SITE_URL --repo <owner>/<repo> --body https://<host>`. Sites made after v0.11.0 accept the bare host.
- **CI fails at `bun install --frozen-lockfile`.** `bun.lock` was not committed, or is out of date. Run `bun install` and commit `bun.lock`.
- **No preview URL for a branch.** Only a push to `preview/<name>` and, with Keystatic, `content/<name>` uploads a preview; pull requests and other branches run no CI at all. A run that builds and skips the `deploy` job was started by a bot's push (other than Keystatic Cloud's on `content/`) or by a dispatch away from `main`: push the branch yourself, see `pr-code-beside-deploy-token` in TRAPS.md. A `deploy` job that skips the upload with a notice means the first production deploy has not happened yet or `cloudflare_secrets_set` is `false`. The URL is in the run summary and in a commit status named `preview: <alias>`. A Keystatic save that ran nothing went to a branch outside `content/`: see `keystatic-branch-unprefixed` in TRAPS.md.
- **A re-run of the `deploy` job fails at the artifact download.** The `dist` artifact is kept for one day, because artifact storage on a private repository is metered. Use "Re-run all jobs", which builds again.
- **`bun run preview:worker` stops with `This Worker requires compatibility date "<date>", but the newest date supported by this server binary is "<older date>"`.** The site's `compatibility_date` answer is newer than the workerd that its pinned `wrangler` ships. New sites default to a date the pinned `wrangler` supports, so this appears after someone bumps the date. Nothing is wrong with the site. For a local preview, run `bunx wrangler dev --compatibility-date <the newest date the message names>` after `bun run build`. Do not lower the answer to make it pass, because that changes the runtime the deployed Worker uses.
- **Keystatic sign-in fails on the live admin but works in `bun run dev`.** The live origin is not registered in Keystatic Cloud (runbook step 10).

## Intake commands and gates

`capture`, `audit`, `check-map` and `palette` run on your laptop and print `astro-kit: <message>`. Exit `1` is a precondition or usage error, exit `2` means they finished and something needs you. The gates (`scripts/check-spec.mjs`, `scripts/check-parity.mjs`) print `[check] what, what to do`, grouped as FAIL and REPORT.

### `capture`, `audit`, `palette`

| message | meaning | fix |
|---|---|---|
| `no headless Chromium for playwright-core 1.63.0. Install it once: bunx playwright-core install chromium-headless-shell` | no browser is installed for the pinned playwright-core, and `CHROME_PATH` is unset or names no file | run the command it prints, once, then retry; or point `CHROME_PATH` at an installed Chrome or Chromium |
| `<cwd> is not a site root (no .astro-kit.yml); run this from a site or pass --out <dir>` | cwd has no `.astro-kit.yml` and no `--out` was given | `cd` into the site, or pass `--out <dir>` |
| `capture takes at most 20 URLs, got <n>` | too many URLs on one line | split into runs |
| `unknown option --bogus for 'capture'`, then usage | a flag the command does not know | check the flags in [reference/cli.md](reference/cli.md) |
| `legacy_url is required for a rebuild.` | `intake=rebuild` without an origin | `--set legacy_url=https://www.example.com` |
| `Scheme and host only, no path and no trailing slash.` | `legacy_url` had a path or a trailing `/` | give `https://www.example.com` |
| `no URL (no legacy_url in .astro-kit.yml): pass it as an argument` | no argument and no `legacy_url` recorded | pass the URL, or `astro-kit update --set intake=rebuild --set legacy_url=...` |
| `cannot reach <origin>: <error>` | DNS, network or a block; `<error>` is the fetch error | open it in a normal browser first; do not raise the request rate |

Exit `2` from `audit` means the crawl stopped at `--max-pages` before the sitemaps were exhausted, a URL had no response or answered 5xx, or a URL a sitemap lists answered 4xx. Read the summary line for each count. A 404 reached only by a link is the old site's broken link: `MANIFEST.md` lists it and the exit stays 0. A path under `--exclude` is not fetched but keeps a `pending` row with decision `kit:excluded`. A capped crawl samples the whole site (`/`, then one page per directory, then the rest), but it is still a sample. Pages past the cap, from the sitemap or found only by a link, are listed with `fetched: false` and get a `pending` row with decision `kit:unfetched`, or `keep` with `kit:collection-sample` when a directory of 8 or more pages was sampled. Reach a skipped section with `--include <prefix>`; the second run keeps what the first fetched. While the crawl is truncated, the redirects, found-only-by-links and forms sections of `MANIFEST.md` say they are partial: an empty list there is not a finding.

If robots.txt disallows a path, `audit` records it as `disallowed` and does not fetch it. That is intended; ask the owner for a decision instead of working around it.

`audit` never overwrites your decisions. Re-running merges into `audit/url-map.md`: existing non-pending rows keep their action, target and decision, new paths arrive with their default (a fetched page keeps its path, an unfetched one is `pending`), and rows for URLs no longer seen are kept. If the file has a row that cannot be read, or two rows for one path, the command stops before the crawl and names the paths: correct those rows and run it again.

### Gates: what each check means

STRUCTURE findings always fail. APPROVAL and PARITY findings fail only with `--production`, which CI adds for a push to `main` once `route_mode` is not `none`. REPORT findings never fail.

`check-spec.mjs`:

| check | class | fix |
|---|---|---|
| `sitemap-parse` | STRUCTURE | `spec/sitemap.md` table or front matter is malformed; keep a backticked path starting with `/` in the first cell |
| `spec-files` | STRUCTURE | a page row has no `spec/content` file, or a file has no row; add the missing side |
| `front-matter` | STRUCTURE | bad `status`, or an approved file lacks name, date, sources or seo, or a source path does not exist |
| `drafts` | STRUCTURE | a `spec/drafts` file has no valid `target` or has status `approved` |
| `route-listed` | STRUCTURE | a built route is not in `spec/sitemap.md`; add it or remove the page |
| `approved` | APPROVAL | a built page, legal route, lab route, the sitemap or `_chrome` is not approved; the owner approves it, or the page is removed |
| `placeholder` | APPROVAL | "Replace this" is in built HTML; replace it with approved copy |
| `comment-leak` | APPROVAL | a spec comment or `unplaced` line reached `dist/`; the page is rendering the spec file raw. A `source:` or `role:` note, a line that is approved copy, and a line equal to a string in `src/data/site-settings.json` (the site name) are exempt |
| `draft-leak` | APPROVAL | a draft or unapproved line is in `dist/` |
| `seo` | APPROVAL | built `<title>` or description differs from the spec; copy the spec value, do not edit the spec to match. A string changed in the admin is `seo-edited` instead |
| `seo-edited` | REPORT | after the approval, an editor changed an approved title or description in the admin; nothing to fix, check that the new text is meant |
| `coverage` | REPORT | an approved route is not built yet |
| `verbatim` | REPORT | approved copy is missing from its own page, usually reworded |

`check-parity.mjs`:

| check | class | fix |
|---|---|---|
| `audit-present` | STRUCTURE | `audit/urls.json` or `audit/url-map.md` is missing or unreadable; run `astro-kit audit` |
| `map-rows` | STRUCTURE | a row breaks the grammar, or a `gone` row or a renaming `redirect` row cites a decision id that is not an answered row of `docs/decisions.md` (a missing id and an empty answer both fail) |
| `map-complete` | STRUCTURE | an audited URL has no row; re-run `astro-kit audit`, which merges |
| `redirect-chain` | STRUCTURE | a redirect target is itself a redirect source; point it at the final target |
| `splat-covers-legacy` | STRUCTURE | a wildcard rule matches a legacy path; write exact rules |
| `shadowed` | STRUCTURE | a redirect source is also a built page, so the page wins; remove one |
| `gone-served` | STRUCTURE | a `gone` path is built or redirected |
| `gone-redirected` | REPORT | a rule that the build adds to `dist/_redirects` sends a `gone` path on; the kit's own rules never do |
| `pending` | PARITY | rows still `pending`; decide each one |
| `unfetched` | PARITY | a `keep` or `redirect` row for a page the audit never fetched; fetch it with `astro-kit audit --include <prefix>`, or record an answered decision id |
| `audit-truncated` | PARITY | the audit crawl was truncated and pages outside a sampled collection are still unfetched; raise `--max-pages` or run `astro-kit audit --include <prefix>` |
| `redirect-rule` | PARITY | `public/_redirects` lacks an exact 301, in both slash forms; the script prints the lines to paste |
| `keep-built` | PARITY | a `keep` target is not built, and the build does not redirect it to a page. The message gives the reason: no redirect, for one of the two slash forms perhaps; a redirect to a page that is not built; a loop; a pattern rule; or a rule in `public/_redirects`, which needs the row changed to `redirect` or `gone` with a decision |
| `target-built` | PARITY | the same for a `redirect` target |
| `moved` | REPORT | an editor renamed or retired a mapped page, and the build redirects its URL to a page that is built, or to another site, which is not checked |
| `forms` | PARITY | an audited form has no `spec/features.md` row naming it in `replaces`, or the row says `dropped: <id>` with an id that is not an answered row of `docs/decisions.md` |
| `h1-title` | REPORT | built h1 or title differs from the audit; explain or fix it |
| `legacy-head` | PARITY | a file under `audit/live/` is missing, so the old head was not compared; commit it or re-run `astro-kit audit` |
| `verification` | PARITY | the new home page lacks an ownership code of the old site; add it to `SITE_VERIFICATION` in `src/lib/seo.ts`, or render the printed tag in the head of an older site |
| `large-icon` | PARITY | the old site linked an icon of 96px or more; link `/icon-192.png` with its size in the layout |
| `share-image` | PARITY | an old share image became a generated text card; pass the photo to `<Layout>`, with `shareImage()` from `src/lib/share-image.ts` where the site has it |
| `structured-data` | PARITY | JSON-LD the old page had is gone; add it with the `article` or `crumbs` prop of `<Layout>` where the site has them, or in `src/lib/schema.ts` (`ORGANIZATION_IMAGES` holds the logo and photo). An SEO plugin often labels every page `Article`: keep the label on real articles and waive the rest |
| `slash-301` | PARITY | a kept legacy path without a trailing slash has no exact 301 to its target, so it would answer a 307; paste the printed lines |
| `unmapped-route` | REPORT | a built route that no url-map row keeps or redirects to; fine for a new page, a defect for a page that replaces a legacy URL |

A loss the owner accepts in one of the last four head checks (`verification` to `structured-data`) is waived by an answered row of `docs/decisions.md` that says so in backticks: `dropped: <code>`, or `dropped: <what> <legacy path>` with the names as printed, such as `dropped: share-image /blog/*`.

Two situations that look like a bug and are not:

- **The gate is green on a preview branch and red on `main`.** That is by design. Previews report, and the launch commit turns the same checks into failures.
- **`--production` fails on a site whose `route_mode` is `none`.** Only the CI workflow adds the flag automatically; you asked for it by passing it.

### `check-map`

| symptom | meaning | fix |
|---|---|---|
| exit `2`, rows with `ok` no | a legacy URL does not answer as decided | read `audit/cutover-check.md`; fix the rule or the page and deploy again |
| a `keep` row shows a 307 | trailing-slash normalisation | the `slash-301` rule is missing or not honoured; add it, or accept the 307 in `docs/decisions.md`; the target must answer 200 |
| exit `2` with rows not checked | `--max-pages` or `--include` left rows without a result | check the rest in slices with `--include <prefix>`; earlier results are kept |
| a `pending` row | never passes | decide it in `audit/url-map.md`, then re-check |
