# 2. Adopting an existing site

`astro-kit adopt` brings a site that was not made with the kit under it, so later kit fixes reach it through `astro-kit update`. It is deliberately timid: it adds what is missing and leaves everything else alone, unless you name a file with `--take`. The work is in deciding, file by file, which of your existing files the kit should manage from now on.

## What adopt does

In the root of an existing git repository with a clean tree, adopt:

1. Resolves the answers. In a terminal it asks the same core questions as `new`; `--defaults` skips the prompts, `--set key=value` answers any question.
2. Renders the kit's managed files for those answers.
3. Writes each managed file that does not exist in the repo yet.
4. Writes the kit's version over each existing file named with `--take`.
5. Writes `.astro-kit.yml` with the kit version, the kit source, the answers and the excluded paths.
6. Commits nothing.

## What adopt never does

- It never changes a file that already exists, unless `--take` names it. An existing managed file is reported as kept, marked as the same as or different from the kit's version.
- It never writes a starter file (`package.json`, `astro.config.mjs`, pages, components, content, styles and the rest). Starter files are the site's; adopt does not even list them.
- It never writes anything under an `--exclude` path.
- It never commits, and it never runs on a dirty tree, from a subdirectory, or in a repo that already has `.astro-kit.yml`.

## A real run

```sh
# in the existing site's repo root, on a new branch
astro-kit adopt --defaults --exclude scripts --exclude legacy/ \
  --take public/_headers \
  --set site_name="Old Site" --set use_analytics=false
```

```
Created (12):
  + .claude/rules/keystatic.md
  ...
  + wrangler.jsonc
Taken, the kit's version written over yours (1); 'git diff' shows what yours had, 'git restore <path>' brings it back:
  ~ public/_headers
Kept as they are (1), 'astro-kit update' merges kit changes into them later:
  = .github/workflows/deploy.yml (differs from the kit's version)
Excluded: scripts, legacy

astro-kit: adopted astro-kit v9.9.9. Nothing is committed; review, then: git add -A && git commit -m 'Adopt astro-kit v9.9.9'
```

`+` is a file the kit just wrote. `~` is an existing file the kit's version replaced, because `--take` named it. `=` is a managed path that already existed and was left exactly as it was; the note after it says whether it already matches what the kit would write. A kept path noted as `a symlink` or `not a regular file` is one the kit cannot merge into: exclude it, or replace it with a regular file before the first update.

## `--exclude`

`--exclude <path>` keeps a path out of the kit, now and on every later update. It is relative to the repo root; a trailing slash is ignored. An excluded directory covers everything under it: `--exclude scripts` means none of the kit's `scripts/*.mjs` are written and your own `scripts/` stays yours. Repeat the flag for each path.

The list is stored, sorted, in `.astro-kit.yml`:

```yaml
excluded:
  - legacy
  - scripts
```

Only managed paths need excluding. Starter paths are never touched anyway. The managed paths are listed in [../reference/files.md](../reference/files.md).

## `--take`

`--take <path>` hands an existing file to the kit: adopt writes the kit's version over it, file mode included, and from then on it is an ordinary managed file. Paths work as for `--exclude`: relative to the repo root, a trailing slash ignored, a directory covering every managed file under it. Repeat the flag for each path. Nothing about it is stored in `.astro-kit.yml`.

Adopt checks every `--take` before it writes anything, and refuses the whole run, with every problem listed, when a path:

- reaches no managed file for these answers, for instance a typo, or a file a question turned off;
- reaches only starter files, which adopt never writes;
- is the repo root itself, or lies outside the repo;
- is also covered by an `--exclude`;
- is a symlink or a directory where the kit has a file;
- is a file git does not track, usually because it is ignored, since then nothing could bring it back;
- is tracked under a name that differs only in case, which a case-insensitive disk such as macOS's hides;
- is marked `skip-worktree` or `assume-unchanged`, since `git status` then hides your local copy and no commit holds it.

A `--take` path that does not exist yet is simply created. A taken file that already matched the kit's version is listed as `(already the kit's version)`.

Your version is not lost. Adopt runs only on a clean tree and refuses the flagged files above, so every taken file is still in the last commit: `git diff <path>` shows exactly what your version had that the kit's does not, and `git restore <path>` brings yours back.

## Choosing the answers

Some answers must match what the site already runs, or the kit's files will describe a different site:

- `worker_name` must be the name of the existing Cloudflare Worker. The default is derived from the host, and a different name deploys a second Worker.
- `site_host` and `route_mode` must match how the host reaches the Worker today. `zone_route` keeps existing DNS; `custom_domain` needs a host with no DNS record of its own.
- `compatibility_date` should be the date the site already uses.
- `ci_checks_before_build` defaults to `bunx --bun astro check` and `bun test`. A site with no tests must drop `bun test`.
- `ci_build_command` names the command that produces `dist/`, if it is not `bun run build`.
- `env_prefix` is `PUBLIC_` when Astro reads the variables through `import.meta.env`, empty when they are read through `astro:env` or `loadEnv`.
- `critical_redirects` lists retired URLs with real search equity; CI then fails if one disappears from `public/_redirects`.

Every question is in [../reference/questions.md](../reference/questions.md). An answer can be changed later with `astro-kit update --set`, but a wrong `worker_name` at adopt is cheaper to fix before the first deploy.

## Deciding, per file, whether the kit should manage it

Every existing managed file needs a decision, and it has to be made before adopt runs, because `--take` and `--exclude` are given to adopt. To make it, compare your file with what the kit would write for the same answers. Render a throwaway site with the same `--set` values and diff:

```sh
# on your laptop, anywhere
REF=$(mktemp -d)/ref
astro-kit new "$REF" --defaults --set site_name="Old Site" --set use_analytics=false
diff "$REF/.github/workflows/deploy.yml" .github/workflows/deploy.yml   # run in the site root
```

Then pick one of three outcomes.

### Identical

Nothing to do. The kit manages it and updates merge cleanly.

### Differs only in comments, whitespace or trivia: take the kit version

Hand the file to the kit with `--take`, so adopt writes its own version over yours:

```sh
# in the site root, on the adopt branch
astro-kit adopt ... --take .github/workflows/deploy.yml
git diff .github/workflows/deploy.yml   # what your version had that the kit's does not
```

This matters more than it looks. A kept file is merged on each update against what the kit rendered before, and your version shares nothing with that. Tested: a site kept its own `public/_headers`, and the first kit release that touched `_headers` produced a whole-file conflict, with your entire file in one section and the kit's entire file in the other. A file that was only a comment away from the kit's version costs you that conflict on every release, for nothing.

If the site added real rules to a managed file that has a place for them, take the kit version anyway and move your rules there. `public/_headers` has a section at the end reserved for the site; lines in it survive every update. After `--take public/_headers`, `git diff public/_headers` lists your old rules as removed lines, so copy the ones you still need into that section before committing.

### Rewritten for this site: exclude it

When the file does something the kit's version does not, and the difference is on purpose, exclude it with `--exclude <path>`. The kit then never writes or updates it, and fixes to that file in the kit will not reach this site. Write down in `docs/decisions.md` why it is excluded, so the next person does not "fix" it.

If you are unsure, prefer taking the kit version and changing an answer, or proposing the difference as a kit fix ([04-kit-maintenance.md](04-kit-maintenance.md)). Every exclusion is a file the kit can no longer keep safe.

## After adopt

Everything adopt wrote is uncommitted. Review it, run the site's own checks, then commit:

```sh
# in the site root
git status
bun install
bun run check && bun test && bun run build
git add -A && git commit -m "Adopt astro-kit vX.Y.Z"
```

To change a decision before committing, undo the run and adopt again with different flags. Adopt started from a clean tree, so `git restore .` brings back every taken file. Then delete `.astro-kit.yml` and every file adopt listed under Created. `git clean -nd` lists most of them, but not those under a path your `.gitignore` covers, such as an ignored `.claude/`; delete those by hand, or the next adopt reports them as kept.

Once the adoption is committed, a kept file can still be handed to the kit while the site records the latest kit version. Copy that file from a reference render (`astro-kit new` with the answers in `.astro-kit.yml`) and commit it. It then equals what the next update merges against, so that update applies cleanly.

The site does not gain the kit's `package.json` scripts, because `package.json` is a starter file. Commands that exist only in kit-made sites, such as `bun run doctor` or `bun run preview:worker`, have to be added by hand if you want them; the scripts they call (`scripts/doctor.mjs`) are managed and were written by adopt unless excluded. The two worth adding are `"check": "astro check && bun scripts/check.mjs"` and `"check:dist": "bun scripts/check.mjs --dist"`: they run every check script CI runs, and an update keeps their list current.

## Checklist

- [ ] On a new branch, clean tree, in the repo root.
- [ ] `worker_name`, `site_host`, `route_mode` and `compatibility_date` match what is deployed today.
- [ ] CI answers fit the site (`ci_checks_before_build`, `ci_build_command`).
- [ ] A reference render made with the same answers.
- [ ] Every existing managed file diffed against it and put in one of: identical, handed to the kit (`--take`), excluded (`--exclude`).
- [ ] Adopt run with every `--take` and `--exclude` needed; the Created, Taken, Kept and Excluded lists read, and every kept file marked as differing is one you meant to keep.
- [ ] `git diff` on each taken file read, and site rules worth keeping moved into the file's site section.
- [ ] `bun run check`, `bun test` and `bun run build` pass.
- [ ] `.astro-kit.yml` committed together with the new files.
- [ ] Merged through a PR, since the site may deploy on push to `main`.
