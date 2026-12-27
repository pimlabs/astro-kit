# astro-kit

astro-kit is for people who run several Astro sites and want a fix made once to reach all of them. It creates each site from one versioned template, and `astro-kit update` later merges newer kit versions into it.

- **Shared files stay current.** The deploy workflow, headers, check scripts and agent rules are updated by the kit. Your pages, content, styles and `package.json` belong to the site and are never touched.
- **Your edits survive.** Updates are three-way merges that you review as an uncommitted diff. When you and the kit changed the same lines, you get a conflict, not an overwrite.
- **Silent faults get caught.** The deploy workflow checks the built site for problems a green build hides, such as a wrong canonical host.

A single site gains less from it, and it does not fit another stack or server rendering. [Why astro-kit](docs/why-astro-kit.md) has the evidence, a comparison with `create astro` and other tools, and the limits.

The sites it makes are Astro static output with Tailwind v4, Keystatic, Web3Forms and consent-gated analytics, deployed to Cloudflare Workers Static Assets from GitHub Actions with `noindex` previews from `preview/` branches. Keystatic, Web3Forms and analytics can each be switched off.

## Status

The kit is at `v0`: a minor release can hold a breaking change, which the [changelog](CHANGELOG.md) then names. CI builds and checks a new site in seven variants on every change. One site made with the kit is in production, on its `workers.dev` address.

**Not tested yet:** a deploy to a domain that already has a DNS record, which may replace that record, and a second live site. [ROADMAP.md](ROADMAP.md#not-tested-yet) has the full list. Before you attach a domain, export its DNS records, as runbook step 5 in your site says.

## The three layers

Every file in a site belongs to exactly one layer.

| layer | examples | written by | on `update` |
|---|---|---|---|
| managed | `wrangler.jsonc`, `public/_headers`, `.github/workflows/deploy.yml`, the kit's files in `scripts/`, `src/kit/`, `.claude/rules/` | `new`, `adopt`, `update` | three-way merged to the new kit version |
| starter | `package.json`, pages, components, content, data, styles, `astro.config.mjs` | `new` only | never touched, the site owns them |
| site-owned | anything the site adds | you | never touched |

The `starter:` globs in `kit.yml` decide the split: a rendered path that matches one is starter, everything else is managed. The full list per path is in [docs/reference/files.md](docs/reference/files.md).

## Install

Needs [bun](https://bun.sh) 1.2.21 or later and `git`. `new` makes the first commit of a site, so git must know your name and email: `git config --global user.name` and `git config --global user.email` each print one, or set them first. No GitHub account is needed until you push a site.

```sh
# on your laptop, once
git clone https://github.com/pimlabs/astro-kit.git ~/Developer/tools/astro-kit
cd ~/Developer/tools/astro-kit
bun install
mkdir -p ~/.local/bin ~/.claude/skills
ln -s "$PWD/bin/astro-kit" ~/.local/bin/astro-kit     # the command
ln -s "$PWD/skill" ~/.claude/skills/astro-kit         # the Claude Code skill, only if you use it
```

`~/.local/bin` must be on your `PATH`. If the next command is not found, add `export PATH="$HOME/.local/bin:$PATH"` to your shell's startup file and open a new terminal.

Check it:

```sh
# anywhere outside a site
astro-kit version
# astro-kit v0.14.0
# latest    v0.14.0  (https://github.com/pimlabs/astro-kit.git)
```

The kit is always read from a pushed release tag, never from your working copy. With no flag, the source is the `origin` URL of the clone above, and that URL is what sites record, so `update` works on any machine that can read the repo. `--kit <path|url>` or `ASTRO_KIT_SRC` point at another source.

## Five-minute quickstart

```sh
# on your laptop, in the folder that holds your projects
astro-kit new acme-website --defaults \
  --set site_name="Acme Co" \
  --set site_host=www.acme.com \
  --set worker_name=acme-website
```

```sh
# in the new site
cd acme-website
bun install
git add bun.lock && git commit -m "Add bun.lock"
bun run dev          # http://localhost:4321/
bun run check && bun test && bun run build
bun run doctor       # what still blocks launch; it exits 1 on a new site
```

`new` makes the first commit for you. CI installs with `--frozen-lockfile`, so `bun.lock` must be committed before the first push. From here, going live is [docs/guide/01-new-site.md](docs/guide/01-new-site.md).

Without `--defaults`, `new` asks the core questions in the terminal and takes the default for the rest. All of them are in [docs/reference/questions.md](docs/reference/questions.md).

## Commands

| command | where | what it does |
|---|---|---|
| `new <dir>` | anywhere | renders the latest kit tag into an empty `<dir>`, runs `git init`, makes the first commit |
| `adopt [--exclude <path>]... [--take <path>]...` | root of an existing site, clean tree | writes the managed files that do not exist yet, plus `.astro-kit.yml`; an existing file is kept unless `--take` names it; commits nothing |
| `update [--to vX.Y.Z]` | root of a site, clean tree | three-way merges the managed files to the latest (or given) tag; commits nothing |
| `release <patch\|minor\|major> [--push]` | root of the kit repo, clean tree | runs the tests, stamps `CHANGELOG.md`, commits, tags; pushes only with `--push` |
| `capture <url>...` | root of a site; elsewhere with `--out` | measures up to 20 reference pages in headless Chromium (computed styles, outline, screenshots at each width) into `spec/references/<host>/` |
| `audit [<url>]` | root of a site; elsewhere with `--out` | crawls a live site, `legacy_url` by default and at most 300 pages, into `audit/`: `urls.json`, `MANIFEST.md`, `url-map.md`, `live/`, `pages/`, `design/` |
| `check-map [<origin>]` | root of a site; elsewhere with `--out` | cutover proof: requests every legacy path in `url-map.md` against `<origin>` (default `https://<site_host>`) and writes `cutover-check.md` |
| `palette <image>...` | root of a site; elsewhere with `--out` | clusters colour candidates from images into a palette JSON, a Markdown table and a swatch PNG in `spec/references/palette/` |
| `version` | anywhere | prints the version of the command, the kit's latest tag and source, plus the site version inside a site |
| `help` | anywhere | prints usage; `<command> --help` prints the part about one command |

`capture`, `audit`, `check-map` and `palette` run on your laptop and never become site dependencies; guides [06](docs/guide/06-intake-new-site.md) and [07](docs/guide/07-rebuild.md) walk through them.

Every flag, exit code and environment variable is in [docs/reference/cli.md](docs/reference/cli.md). A command refuses a flag that is not its own.

Exit codes: `0` done, `1` usage or precondition error, `2` needs attention: an update conflict or attention item, or a `capture`, `audit` or `check-map` run that finished with skipped pages, errors, a truncated crawl or a mismatch.

## Documentation

Guides, in the order you will need them:

- [docs/guide/01-new-site.md](docs/guide/01-new-site.md): from `astro-kit new` to a live site with branch previews
- [docs/guide/02-adopt.md](docs/guide/02-adopt.md): bringing an existing site under the kit
- [docs/guide/03-update.md](docs/guide/03-update.md): updating a site, reading the summary, resolving conflicts, changing answers
- [docs/guide/04-kit-maintenance.md](docs/guide/04-kit-maintenance.md): changing the kit, releasing, versioning rules
- [docs/guide/05-claude-code.md](docs/guide/05-claude-code.md): driving the kit with Claude Code, locally and in cloud sessions
- [docs/guide/06-intake-new-site.md](docs/guide/06-intake-new-site.md): a new site from a narrative and references, with approved copy and gates
- [docs/guide/07-rebuild.md](docs/guide/07-rebuild.md): moving an existing live site onto the kit, with the URL map and cutover proof
- [docs/troubleshooting.md](docs/troubleshooting.md): every error message, and the common site-side problems

Reference:

- [docs/public-api.md](docs/public-api.md): what a site may rely on, and which release a breaking change needs
- [docs/reference/cli.md](docs/reference/cli.md): every command, flag, exit code and environment variable (generated)
- [docs/reference/site-api.md](docs/reference/site-api.md): what a site uses from its managed files, and what they read from it (generated)
- [docs/reference/starter.md](docs/reference/starter.md): components, helpers, scripts and tokens a new site starts with (generated)
- [docs/reference/questions.md](docs/reference/questions.md): every question, its default and when it is asked (generated)
- [docs/reference/files.md](docs/reference/files.md): every rendered path, managed or starter, and the flag that gates it (generated)
- [docs/intake-formats.md](docs/intake-formats.md): the files under `spec/` and `audit/`, and what the intake commands write
- [docs/STARTER.md](docs/STARTER.md): why a generated site is built the way it is
- [docs/INTAKE.md](docs/INTAKE.md): why intake works the way it does, and what each gate checks
- [TRAPS.md](TRAPS.md): silent failures already paid for, each with a Check command
- [CHANGELOG.md](CHANGELOG.md): what each release changes, read it before updating a site
- [kit.yml](kit.yml): the questions and the starter globs themselves
- [skill/SKILL.md](skill/SKILL.md): the Claude Code skill

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) says how to report a bug and send a change. Report a security problem in private, as [SECURITY.md](SECURITY.md) describes, never in an issue.

## License

The kit is under the [MIT license](LICENSE), copyright Pimlabs.

**Files in your site are yours.** As an added permission from Pimlabs, you may use, change, relicense and pass on every file that an `astro-kit` command writes into a site under any terms and without the MIT copyright and license notice. That covers managed and starter files, edited or not. It cannot cover what is not Pimlabs' to give: text and images that `audit` and `capture` copy from other websites keep their owners' rights. Nor does it cover the kit itself: the command, and `template/` as it stands in this repository, stay under MIT. No command writes the kit's `LICENSE` into a site.

One file is outside both: the Geist font for social cards, `src/assets/og/Geist-Regular.ttf` in a site, is under the SIL Open Font License. Its license, `OFL.txt`, sits beside it; keep the two together.
