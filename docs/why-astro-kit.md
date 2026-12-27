# Why astro-kit

For developers and agencies that run several Astro sites on Cloudflare Workers and want a fix made once to reach all of them.

## The problem

A starter saves time on day one. After that, each site is its own copy. A wrong cache header, a preview that search engines can index, or a deploy workflow that exposes a token has to be found and fixed in every repository by hand.

Many of these faults are silent: the build is green, the deploy is green, and the damage shows up later. [TRAPS.md](../TRAPS.md) lists the ones this kit already knows about, each with a command that checks for it.

## What the kit does about it

- **It keeps the shared files current.** Each site records its kit version and answers in `.astro-kit.yml`. `astro-kit update` merges a newer kit version into the managed files: the deploy workflow, `_headers`, `wrangler.jsonc`, check scripts, the analytics layer and agent rules ([full list](reference/files.md)).
- **It keeps your edits.** The merge is three-way, per file. If you and the kit changed the same lines, you get conflict markers and exit code 2. The `update` tests in [`test/engine/`](../test/engine) cover this.
- **It leaves the design alone.** Your pages, components, content, styles and `package.json` are written once and then belong to the site. `update` never touches them.
- **It never commits.** An update is a diff you review like any other change.
- **It checks each build.** The deploy workflow fails on, among other things, a wrong canonical host, broken SEO tags or an image nothing uses. In a new site it also fails on styles off the site's own design scale and on declared colour pairs with too little contrast.
- **It helps before the build and after a move.** `capture` and `palette` measure reference designs. For a rebuild, `audit` lists every URL it finds on the old site, and `check-map` tests the redirects after the move ([guide 07](guide/07-rebuild.md)).

## One change, five sites

On 27 December 2026 we made five sites with different answers, and edited the deploy workflow, `public/_headers` and the home page of each. Then we changed four files in a copy of the kit: the same workflow and headers, which are managed, and the home page and `package.json`, which are starter files. We tagged that copy and ran `update` in every site.

| site | exit code | deploy workflow and `_headers` | home page and `package.json` |
|---|---|---|---|
| defaults | 0 | merged with the edits | untouched |
| minimal (no CMS, analytics or form) | 0 | merged with the edits | untouched |
| Indonesian, zone route | 0 | merged with the edits | untouched |
| intake: new | 0 | merged with the edits | untouched |
| intake: rebuild | 0 | merged with the edits | untouched |

Every edit was still there. Making and updating all five took about four seconds with the kit on local disk.

These are generated sites with small edits on lines the kit did not change, not client projects. A site whose managed files were heavily edited will have conflicts.

To see a merge yourself, make a site, edit its deploy workflow, then play the kit and release a change to the same file. Nothing here leaves the folder:

```sh
# in an empty folder, with astro-kit installed
git clone https://github.com/pimlabs/astro-kit.git kit
astro-kit new site --defaults --kit "$PWD/kit"
sed -i.bak '1i\
# site edit
' site/.github/workflows/deploy.yml && rm site/.github/workflows/deploy.yml.bak
git -C site commit -qam "docs: a local edit"
echo '# kit change' >> kit/template/.github/workflows/deploy.yml.jinja
git -C kit commit -qam "docs: a kit change"
git -C kit tag v99.0.0
cd site
astro-kit update --defaults --kit "$PWD/../kit"
git diff
```

`update` reports `.github/workflows/deploy.yml (merged with your edits)`, and the diff adds the kit's line while yours stays.

## Compared with the alternatives

Checked against each tool's documentation on 26 December 2026.

| | gives you | later template fixes |
|---|---|---|
| [`create astro`](https://docs.astro.build/en/install-and-setup/) | a new project from an official example or any GitHub repository | not described. [`@astrojs/upgrade`](https://docs.astro.build/en/upgrade-astro/) updates Astro and its official integrations, not the template's files |
| [GitHub template repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-repository-from-a-template) | a copy that starts with a single commit | by hand: the new repository does not share the template's commit history |
| [Copier](https://copier.readthedocs.io/en/stable/updating/) | a project from any versioned template | `copier update` merges them, with conflict markers |
| astro-kit | an Astro site on one fixed stack, with its deploy workflow and checks | `astro-kit update` merges them into managed files only |

Updating from a template is not unique to astro-kit: Copier does it for any stack. What astro-kit adds is a maintained template for this stack, a fixed line between kit files and site files, and the intake and audit commands.

## When not to use it

- **You have one site and expect no more.** You still get the deploy workflow and checks, but updates pay off mainly when several sites share a fix.
- **You need another stack.** The kit assumes static output, Tailwind v4, Cloudflare Workers, GitHub Actions and bun. Keystatic, Web3Forms and analytics can be switched off; the kit has no switch for the rest.
- **You need server rendering.** The sites are static.
- **You want a finished design.** The starter pages are plain, with placeholder copy.
- **You want hands-off updates.** Someone runs `update`, reviews the diff and merges it in each repository.
- **You expect it to upgrade Astro in existing sites.** `package.json` belongs to the site. The kit's Dependabot config proposes minor and patch releases; a major upgrade is work in each site.
- **Your machine cannot reach the kit's repository.** Both `new` and `update` read it with `git`.

Ready to try it? Start with [guide 01](guide/01-new-site.md) for a new site, or [guide 02](guide/02-adopt.md) for an existing one.
