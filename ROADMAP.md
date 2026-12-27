# Roadmap

What is left, and what it waits on. What each release changed is in `CHANGELOG.md`, with the work that
is not released yet under `Unreleased`.

## Not tested yet

Tests and CI cover the command and the sites it generates. These parts need a real account, domain or
site, and nobody has seen them work there. Read this before you rely on one of them.

| id | what | what is known | tested when |
|---|---|---|---|
| T1 | A deploy with `custom_domain` to a host that already has a DNS record | In CI, wrangler asks Cloudflare to override the record, without a prompt: read in the source of 4.147.0 and 4.177.0, never tried on a zone. The guides and the runbook say to export the record first. | A CI deploy to a test host that has a record has been run and its result is in `TRAPS.md` under `custom-domain-existing-dns`. If the record was replaced, `deploy.yml` stops before that unless the site opted in. |
| T2 | A second live site | One site made with `new` is in production on its `workers.dev` address and has taken later kit versions through `update`. No launch on a site's own domain, through `custom_domain` or `zone_route`, is confirmed yet, nor is a live site that came in through `adopt`. | A second site has been through `new` or `adopt`, a production deploy on its own domain, and one later `update` that was merged and deployed. |
| T3 | The deploy token with two permissions (runbook step 2) | The pair comes from Cloudflare's documentation and the calls wrangler makes. | A new token with only these two has created a Worker and attached a domain. |
| T4 | The 301 for an address without its last slash, on a rebuilt site (`slash-301`) | Works under `wrangler dev`. | `curl -sI` on one such path of a real deploy answers 301. If it answers 307, `slash-301` goes back to a report. |
| T5 | `bun run doctor --github` | Tested against a stand-in for `gh`. | It has listed the secrets of a real repository. |
| T6 | `photo()` through Keystatic Cloud | Tested with local storage: it shrinks a photo in the editor's browser before the save. Never tried with a save through Keystatic Cloud. | A photo over 1 MB has been saved through Keystatic Cloud on a live site, and the file in the commit is the smaller one. |
| T7 | The GitHub settings commands of the runbook (step 1) | Never run on a real repository. | They have been run on a real repository, and its settings match the runbook. |

## Next

| item | waits on | notes |
|---|---|---|
| Install through npm | a decision | `"private": true` in `package.json` blocks publishing until then. |
| `new` without a git identity | nothing | It fails at its first commit and leaves a full folder, so a retry is refused. Check for the identity before writing anything. |
| Guides 06 and 07 from real use | nothing | Collect what the intake runs on real projects found, and revise both guides. |
| A driver for the whole life of a site | a decision | A proposal, never accepted: commands that say which stage a site is in and run the next step, speed budgets, and generators from an approved spec. None of it is built. |

## Ideas not yet triaged

Nothing here is decided. Where part of an idea already exists in `template/` or `TRAPS.md`, only the
rest is listed.

| idea | layer |
|---|---|
| `check-dist-seo.mjs`: non-empty `alt`, a trailing slash on every internal link, and every `#anchor` resolves, read from `dist/` | managed |
| A CI check that `dist/` never grants `ad_storage`, `ad_user_data` or `ad_personalization`; the TRAPS entry exists | managed |
| `check-analytics-events`: every enabled provider has somewhere to send an event, not only a matching catalogue | managed |
| Load gtag.js after the first interaction or when the page is idle | managed |
| Compare the Keystatic rule with the known traps: undeclared keys dropped on save, `publicPath` cut without a check, nested image fields that need a recursive glob, config passed as an island prop, the dev server on 127.0.0.1 for Cloud sign-in, a fetch before each push because editors commit too, folders editors write to never in `ci_paths_ignore` | rule |
| Shared Keystatic field builders in the starter | starter |
| The analytics assert in `deploy.yml` greps all of `dist/`, so a privacy policy that names `clarity.ms` fails the deploy while no id is set | managed |
| `check-keystatic-data.mjs` opens an entry's fields but not its body, so a body the admin refuses passes | managed |
| One exported constant for a category list: Zod enum, select options, default and display order. The Keystatic rule warns about the drift; a TRAPS check is missing | TRAPS |
| A trap to write down: astro-icon's default output ignores CSS `stroke-width` | TRAPS |
| Scripts and markup: scoped CSS misses nodes created in JavaScript, bundled scripts have no `document.currentScript`, a grid line past the track count opens an empty track, whitespace between text and an element collapses (write `{' '}`), a JSX comment between attributes breaks the build | rule |
| JSON-LD: a rule against `@id` references to nodes the page does not carry, and `<` and `>` stripped from CMS titles rendered as HTML | starter |
| A CI check that a declared font reaches the built HTML; the rule exists | managed |
| Motion and contrast: the first frame of a scroll reveal must already pass contrast, and reduced motion turns animation off. `animation-timeline` needs `!important` because the minifier folds it into the shorthand, `view-timeline-inset` defaults to `scroll-padding`, and an IntersectionObserver fallback runs only where `@supports` fails | rule |
| For a script-driven mobile menu: a closed drawer gets `inert`, an open one is capped in height. The starter's menu is a native `<details>` | rule |
| Header buttons that never wrap must not push the header wider than a 320px viewport | starter |
| A cookie list for GA4 and Clarity and a paragraph on declining in the privacy placeholder, and a rule that the banner text changes before an advertising tool is added | starter, rule |
| `.claudeignore`, and a doctor check that `CLAUDE.md` still points at `AGENTS.md` and that file paths named in `AGENTS.md` or `ROADMAP.md` exist | starter, doctor |
| An `/audit-agents` command, with a token budget, that checks the agent files against the code | starter |
| `.claude/settings.json` allows `bun run:*`; an exact list would keep out a trailing `--config <file>`, which runs code | starter |
| `.gitignore`: `.env.*` except `.env.example`, and `node_modules` without the slash so a worktree symlink is ignored too | starter |
| `ROADMAP.md` with a "blocked on" column and a list of decisions not to reopen; superseded rows marked in `docs/decisions.md` | starter |
| Runbook: keep the old host fed and a manual rollback workflow until that host is retired. Doctor compares the account id with the one the owner named | managed |
| A check for em and en dashes in content, for sites that ban them | managed |
| An `openspec/config.yaml` template | starter |
| Recipes, not defaults: click-to-load embeds, share links, an accessible lightbox, a table of contents that follows the scroll, an image sitemap | docs |
