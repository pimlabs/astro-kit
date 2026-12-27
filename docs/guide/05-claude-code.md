# 5. Using the kit with Claude Code

The kit ships a Claude Code skill, and every site it makes is set up for Claude Code: agent rules in `AGENTS.md`, path-scoped rules in `.claude/rules/`, a permission deny list in `.claude/settings.json`, and optionally a setup hook for cloud sessions.

## The skill

The install step links `skill/` into `~/.claude/skills/astro-kit`, so every local Claude Code session can load it. It triggers when you mention astro-kit or `.astro-kit.yml`, or ask for a new company or venture website on this stack. Because it is a symlink, pulling the kit repo updates the skill too.

What to ask it, in plain words:

| you want | ask something like |
|---|---|
| a new site | "Start a new site for Acme with astro-kit. Here is their deck." |
| to adopt a site | "Bring this repo under astro-kit." |
| to update a site | "Update this site to the latest astro-kit and resolve the conflicts." |
| to fix something everywhere | "This `_headers` fix belongs in the kit. Promote it and release a patch." |

Rules the skill follows on every task, so you know what to expect:

- It confirms the Cloudflare account and the GitHub owner with you out loud before any deploy, secret or repo step. It never takes them from a cached `wrangler` or `gh` login.
- It never runs wrangler against a real account or creates repos or secrets unless you named the account and approved that exact step.
- It never pushes without approval, never commits to `main` of a site that deploys on push, and adds no `Co-Authored-By` trailer.
- Browsers run headless only, through a Playwright script. It does not use the browser MCP tools.
- Everything it writes to disk is English, with no emoji and no em or en dashes.
- For `release`, it follows the pull request route in [guide 04, section 7](04-kit-maintenance.md#7-release) and never pushes a tag, since the tag is created on GitHub when the release is published there, after your yes to that version.

## Intake for a new site

The skill does not run `astro-kit new` first. It starts with the content, because the kit can generate files but not facts.

1. **One concrete example first.** It asks something like "Tell me about the last time someone asked what this organisation does, and what you said", and waits. It does not open with a form or a verdict.
2. **Whatever sources you have.** Any mix works:
   - **A deck or document.** It reads the whole thing and quotes it. It does not paraphrase it into new claims.
   - **Sample sites you like.** It writes down what you like about each, in your words.
   - **Only preferences and context.** It interviews you, then writes down what it heard.
3. **Decisions go into `docs/decisions.md`** of the new site as they are made: date, decision, who decided, source. Anything unknown stays marked "to be supplied by the owner".
4. **No invented facts about a real organisation.** No numbers, names, titles, clients or dates that did not come from you or a source you named. Placeholder copy stays obviously placeholder ("Replace this paragraph with ...") until the real text arrives, and `bun run doctor` keeps blocking launch until it does.
5. **Visual choices are shown, not described.** It builds two or three prototypes and gives you one link per variant, instead of offering choices as measurements.
6. **Then it runs the kit**, hands you the local dev URL, and walks the runbook one step at a time, confirming the account and owner first ([01-new-site.md](01-new-site.md)).

## Working in a site

Every site carries its own instructions, so any Claude Code session opened in it knows the rules without the skill:

- `AGENTS.md` (read through `CLAUDE.md`): hard rules such as no `wrangler login`, `whoami` or `deploy`, no push to `main`, no invented facts, no writing legal text, no editing managed files.
- `.claude/rules/*.md`: detailed rules that load only when a matching file is touched, for example `url-shape.md` for routes, redirects and the sitemap, and `keystatic.md` for the admin.
- `.claude/settings.json`: a deny list that holds in every session, covering `wrangler` login, deploy, rollback and secrets, `gh secret`, `gh variable`, `gh repo create`, `gh pr merge`, force pushes and pushes to `main`, `git reset --hard` and `rm -rf`.

The check a session should run before calling work done:

```sh
# in the site root
bun run check && bun test && bun run build && bun run check:dist && bun run doctor
```

A change to a managed file made in a site will conflict on the next update. Ask Claude to promote it into the kit instead ([04-kit-maintenance.md](04-kit-maintenance.md)).

## Cloud sessions

With `use_claude_cloud` on (the default), a site can be worked on in a Claude Code cloud session at claude.ai/code, where the session runs on a VM instead of your laptop. The kit adds:

- a SessionStart hook in `.claude/settings.json` that runs `scripts/claude-cloud-setup.sh` on startup and resume;
- the script itself, which does nothing unless `CLAUDE_CODE_REMOTE=true`, then installs bun at `bun_version` from npm, runs `bun install --frozen-lockfile`, and copies `.env.example` to `.env` if there is none;
- `docs/claude-cloud.md` in the site, with the full setup and its limits.

A successful start prints something like:

```
claude-cloud-setup: bun 1.4.5, dependencies installed from bun.lock, created .env from .env.example
```

### One-time setup

1. Install the Claude GitHub App on the repository's OWNER, with access to the repo. Without it the session cannot clone.
2. In claude.ai/code, create an environment and select the repo.
3. Network: the default Trusted level reaches the npm registry, GitHub and Google Fonts, which is enough to build. To test the live contact form, choose Custom, add `api.web3forms.com`, and tick "Also include default list of common package managers".
4. Environment variables: nothing sensitive. `PUBLIC_ANALYTICS_OFF=1` is a good idea. Never put Cloudflare tokens, `GH_TOKEN`, real analytics ids or a sensitive Web3Forms key there; anyone who uses the environment can read them.
5. No setup script is needed, the hook does it. It loads only in a single-repository session.

### Moving work between laptop and cloud

```sh
# on your laptop, in the site: push first, then start a cloud session on the current branch
git push -u origin HEAD
claude --cloud "Replace the placeholder copy on the homepage with the text in docs/decisions.md"
```

Uncommitted changes are not sent; the session clones from GitHub. To bring a cloud session back to your laptop:

```sh
# on your laptop, in the site, with a clean tree
claude --teleport <session-id>
```

That needs the same repo, the branch pushed, and the same claude.ai account.

### Seeing the result

The VM has no public port. A cloud session opens its PR as today and pushes a `preview/` branch when the owner asks (`git push origin HEAD:preview/<name>`); CI then uploads a `noindex` preview and sets its URL as a commit status, which `gh pr checks` lists (once the site's first production deploy exists). A pull request alone runs no CI. Inside the session, `bun run build` with `bun run preview` or `bun run preview:worker` and `curl` on localhost, or a headless Playwright script, verifies a change.

### What cannot happen in the cloud

Deploys and any wrangler call against the account, owner logins (including Keystatic Cloud sign-in), reaching a dev server from outside, and browser MCP tools. Those stay on the laptop, with you.
