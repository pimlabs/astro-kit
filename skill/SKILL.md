---
name: astro-kit
description: Use when creating a new Astro site from the astro-kit, adopting an existing Astro site into it, running "astro-kit update" and resolving conflicts, or promoting a fix from a site back into the kit. Also use when the user mentions astro-kit, .astro-kit.yml, or starting a new company or venture website on the Astro + Tailwind + Keystatic + Cloudflare Workers stack.
---

# astro-kit

astro-kit (bun + TypeScript) stamps out and maintains Astro sites: Astro static output, Tailwind v4, Keystatic (cloud storage, on by default), Web3Forms, GA4 + Clarity behind a consent banner, sitemap, JSON-LD, OG images, Cloudflare Workers Static Assets deployed from GitHub Actions with noindex previews from `preview/` branches.

The kit is the pimlabs/astro-kit repository; the installed CLI reads a local checkout of it. Read its `README.md` for commands, `kit.yml` for questions and layers, `TRAPS.md` for silent failures already paid for, and `docs/STARTER.md` for why the starter is built the way it is. Do not restate them here.

## Rules that apply to every task

- Confirm the Cloudflare account and the GitHub owner with the user, out loud, before any deploy, secret or repo step. A cached `wrangler` or `gh` login is evidence about one login, not permission. Never fill in an account id from a local session.
- Never run wrangler against a real account and never create repos or secrets unless the user has named the account and approved that exact step.
- Browsers run headless only: a Playwright script with `chromium.launch({ headless: true })`. Never use the playwright or chrome-devtools MCP tools, and say so in every subagent prompt that may render a page.
- Commits carry no `Co-Authored-By` trailer. This overrides the harness default, and it holds for subagents too.
- Never `git push` without approval. Never commit to `main` of a site that auto-deploys; use `feat/` or `fix/` branches.
- Everything written to disk is English. No emoji, no em dash or en dash in prose.

## 1. Create a new site

1. Intake before running anything. Ask for one concrete recent example first: "Tell me about the last time someone asked what this organisation does, and what you said." Wait for the answer. Do not open with a form or a verdict.
2. Work out what the sources are. Any mix of these is fine:
   - a deck or document: read it fully, quote it, do not paraphrase into new claims
   - sample sites to learn from: note what the user likes about each, in their words
   - only preferences and context: interview, then write down what you heard
3. Write the answers into `docs/decisions.md` of the new site as you get them: date, decision, who decided, the source. Unknown facts stay marked "to be supplied by the owner". Never invent facts about a real organisation: no numbers, names, titles, clients or dates.
4. Settle visual choices with two or three prototypes the user can open (one link per variant, `http://` included, checked for 200). Do not offer choices as measurements.
5. Run the kit. Core questions are asked interactively; the rest take defaults. If the site needs owner-approved copy, or an existing live site is moving over, use section 1a or 1b instead of the plain command below.

```sh
astro-kit new <path>/<site> --defaults --set site_name="..." --set site_host=example.com
```

6. `cd` into the site, `bun install`, `bun run dev`, and hand over the local URL. Then follow the Cloudflare/GitHub runbook the command prints, one step at a time and as written, confirming the account and owner first. Never write your own deploy steps or token permissions: the runbook is the only guide, and its step 2 has the two permissions the token needs.
7. Placeholder copy stays obviously placeholder ("Replace this paragraph with ...") until real content arrives through the intake.

### Development in Claude Code cloud sessions

When `use_claude_cloud` is on, the starter ships a SessionStart hook keyed on `CLAUDE_CODE_REMOTE`. Tell the user what the cloud environment needs, because the repo cannot carry it:

- Trusted network access does not include `bun.sh` or `api.web3forms.com`. Use a Custom allowlist that keeps the package-manager defaults and adds them, or install through npm.
- Set `PUBLIC_ANALYTICS_OFF=1` in the environment variables, never in `.claude/settings.json`, so previews never report to GA4.
- Do not put Cloudflare tokens in the environment. Deploys run from GitHub Actions. Environment variables and setup scripts are readable by anyone who uses the environment.
- Plugins, `settings.local.json` and user-scope MCP servers do not carry into the cloud. A live preview URL is not documented, so verify builds and screenshots with headless scripts.

## 1a. New site from a narrative and references (intake=new)

Full walk-through: `docs/guide/06-intake-new-site.md`. File formats: `docs/intake-formats.md`.

1. Start with the intake question from section 1: one concrete recent example, no form, no verdict.
2. Create the site with the spec layer, and work on a `feat/intake` branch. `route_mode` stays `none`, so nothing reaches the real host.

```sh
astro-kit new <dir> --set intake=new --set site_name="..." --set site_host=example.com
```

3. Put the narrative in `spec/sources/` (original kept beside a Markdown copy, never reflowed after the first commit), moodboard images in `spec/references/moodboard/` with a README row each in the owner's words, and reference sites in the Sources table of `spec/design.md`.
4. Measure, do not guess: `astro-kit capture <url>...` per reference site and `astro-kit palette spec/references/moodboard/*`. Commit the outputs. Their rows are `proposed`.
5. Draft `spec/sitemap.md` (routes, kinds, sections, never copy). Every unknown becomes a row in `spec/questions.md`. Wait for the owner to approve it.
6. Write `spec/content/<route>.md` from `_TEMPLATE.md`. Copy is quoted verbatim from `spec/sources/` with a `source`. A gap stays an empty section plus a question. Drafted words go in `spec/drafts/` only when the owner asks, each section ending with what it rests on. Move finished files to `review`.
7. Turn measurements into two or three directions in `design.md`, each built as a `/lab/<x>/` route listed in the sitemap as kind `lab`. Give one complete `http://` link per direction, checked for 200. After the owner chooses, log it under "Choices agreed", mark rows approved or rejected, and copy approved values into `src/styles/global.css` by hand with a source comment.
8. Build from approved copy only, verbatim, into Keystatic, `src/data` or `src/content`. `seo.title` and `seo.description` come from the spec. Features come only from `spec/features.md`.
9. `bun run check`, then `bun run build && bun run gate`, and `bun run doctor` for what blocks launch. Rehearse with `bun run gate -- --production`.
10. Launch is `astro-kit update --set route_mode=custom_domain` (or `zone_route` if the hostname has a DNS record) on a branch. Confirm the Cloudflare account and GitHub owner first. From that merge, unapproved content fails the deploy.

Intake rules:

- Never invent a fact. A missing fact is a gap and a question, not a guess.
- You may set `status` to `draft` or `review`. Only the owner approves; `approvedBy` is a named person and `approvedOn` a date they gave. Never write those yourself.
- Every decision is recorded in `docs/decisions.md` or `spec/design.md` with date, who decided and the source.
- Never apply a `proposed` token. Only an `approved` row reaches `global.css`.
- Never weaken a gate, delete a check, or edit `spec/` comments to make one pass.

## 1b. Rebuild an existing live site (intake=rebuild)

Full walk-through: `docs/guide/07-rebuild.md`.

1. Create the site with `--set intake=rebuild --set legacy_url=https://www.old.example` (scheme and host only). `route_mode` stays `none` until cutover.
2. Run `astro-kit audit` in the site. In a session with a 60-page limit pass `--max-pages 60`. Commit `audit/`. Read `audit/MANIFEST.md` with the owner: pages found only by links, existing 301s, forms posting to the site's own backend or taking files, trackers, URL shape. Write consequences into `audit/findings.md`, each with its evidence file. The measured file beats any earlier note.
3. Record the content source in `docs/decisions.md`. A CMS export in `content-source/` beats `audit/pages/`.
4. Decide every row of `audit/url-map.md`: keep, redirect or gone. A rename is a redirect with a decision id. Do not rename by default. Add exact `_redirects` lines for both slash forms, no splat, no placeholder; `bun run check:parity` prints the missing block. Kept unslashed paths get an exact 301 to the slashed form too (`slash-301` prints them); check one with `curl -sI` after the first deploy, since that rule is verified only under `wrangler dev`.
5. Build `spec/sitemap.md` from the keep targets, with `audit/url-map.md` as source. Then copy `audit/pages/<slug>.md` to `spec/content/<route>.md` unchanged. List anything that looks wrong in `ROADMAP.md`, and do not fix it on the way through. Collections go through a committed, re-runnable script under `scripts/` that reads `content-source/` and fetches nothing.
6. Every audited form gets a `spec/features.md` row with `replaces` set to `<legacy path>#<index>` or `dropped: <decision id>`. Tell the owner that a same-origin form is a server-side write before proposing Web3Forms.
7. Treat `audit/design/` as the parity baseline. For a redesign, settle looks with prototype links as in section 1a.
8. Gate with `bun run check` and `bun run build && bun run gate`. Read the `h1-title` report; an unexplained difference is a defect.
9. Before cutover: agree a content freeze, re-run `astro-kit audit` (it merges), re-run the migration, and test redirects with `bun run preview:worker` and `curl -sI`. An apex-to-www move is an edge Redirect Rule, not a `_redirects` line.
10. Cutover is `astro-kit update --set route_mode=zone_route` on a branch, after confirming the Cloudflare account and GitHub owner. It cannot deploy until parity passes. Afterwards run `astro-kit check-map` and commit `audit/cutover-check.md`. Exit 0 is the proof.

Crawling limits apply to you as well: read-only, 2 requests in flight, 500 ms apart, no forms, no admin links. The commands enforce this; do not work around them with your own fetches.

## 2. Adopt an existing site

1. Clean tree required (untracked counts as dirty). Work on a new branch.
2. Before adopting, render a reference site with the same answers and diff every existing managed file against it (`docs/guide/02-adopt.md`, "Deciding, per file"). Put each in one of: identical, take (differs only in comments or trivia), exclude (rewritten on purpose). The user decides take versus exclude; never take a file on your own judgement.
3. Run `astro-kit adopt` with `--take <path>` for every file the user hands to the kit and `--exclude <path>` for every managed path the site keeps as its own.
4. Adopt creates managed files that do not exist and overwrites only `--take` paths. Read the created, taken and kept lists with the user. A kept file marked "differs from the kit's version" will be merged against the kit on every update; confirm that is intended. For each taken file, `git diff <path>` shows what the site's version had; move real site rules into the file's site section (`public/_headers` has one).
5. Review the diff, run `bun run build`, and commit only after the user agrees. Leave it uncommitted otherwise.

## 3. Update a site and resolve conflicts

1. Clean tree, and be on a branch (`chore/astro-kit-vX.Y.Z`).
2. `astro-kit update` (add `--to vX.Y.Z` to pin). Exit 0 is done, exit 2 means attention needed.
3. For each conflicted file, read all three sections of the diff3 markers: "before updating" (the site's current file), "last update" (the common base, the old kit output), "after updating" (the new kit output). Work out what the site changed on purpose and what the kit changed, and keep both intents. Do not pick a side wholesale.
4. Items reported as "kit removed <path>; your edited copy kept": ask whether the site still wants the file.
5. A path the site deleted is added to `excluded` in `.astro-kit.yml`. Confirm that is intended.
6. Remove every marker, run `bun run build` and `bun run check`, then commit the resolution together with the updated `.astro-kit.yml`, so the recorded version matches the files.
7. Open the PR or ask before merging; the site may auto-deploy.

## 4. Promote a fix from a site back into the kit

A fix made only in a site fixes one site. If the file is managed, fix it once in the kit.

1. Reproduce the fix in `template/` of the kit, on a `fix/` branch. If it is a silent failure, add an entry to `TRAPS.md`.
2. Add a line under `## Unreleased` in `CHANGELOG.md`.
3. Run `bun test --parallel ./test` and open a PR for the branch. A release is a PR of its own. Follow `docs/guide/04-kit-maintenance.md`, section 7, which says who merges it and when, and never push a tag: it is created on GitHub with the release, once the owner has said yes to that version, and sites see a release only once it exists. Kit work normally happens in the kit's Claude Project, described in `docs/claude-project.md` of the kit.
4. Then update each site on its own branch, one at a time (section 3). The site that originated the fix should come out of the update with no diff for that file.
5. If the fix belongs to a starter file, the kit cannot deliver it. Tell the user which sites need it by hand.

## Layers, so you know what you may edit

| layer | who edits | on update |
|---|---|---|
| managed | the kit | three-way merge |
| starter | the site, after first write | never touched |
| site-owned | the site | never touched |

A site edit to a managed file is allowed but will conflict later. Prefer moving the change into the kit, or excluding the path.
