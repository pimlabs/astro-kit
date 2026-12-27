# 3. Updating a site

`astro-kit update` moves a site's managed files to a newer kit version with a three-way merge, file by file. It never commits. You review the result like any other change and merge it through a PR.

## Before you run it

- **Read `CHANGELOG.md` in the kit** for every version between the site's and the target. It says what changes and whether anything needs doing by hand.
- **Clean tree.** Untracked files count as dirty. Commit or stash first.
- **Repo root.** Run it where `.astro-kit.yml` lives.
- **A branch.** The site may deploy on every push to `main`.
- **Read access to the kit source.** The site records it in `.astro-kit.yml` as `kit_source`, normally `https://github.com/pimlabs/astro-kit.git`, so `git` on your machine must be able to read that repo.

```sh
# in the site root
git switch -c chore/astro-kit-vX.Y.Z
astro-kit version    # this command's version, "latest" with the newest kit tag, "site" with the recorded one
astro-kit update
```

`--to vX.Y.Z` targets a specific tag instead of the latest. It also goes backwards: `--to` an older tag merges the site down to it, which usually conflicts.

## What happens to each file

For every managed path, update renders three versions and compares them: your file now, what the site's recorded kit version renders ("last update", the common base), and what the target version renders.

| situation | result |
|---|---|
| kit did not change the file | nothing, your edits (if any) stay, not listed |
| kit changed it, you did not | replaced with the new version, listed `M` |
| kit changed it, you changed other lines | merged, listed `M path (merged with your edits)` |
| kit and you changed the same lines | conflict markers written, listed `CONFLICT`, exit 2 |
| kit added a file you do not have | written, listed `A` |
| kit added a file you already have (text) | merged against an empty base, listed `M path (merged with your copy)` or `CONFLICT` |
| kit removed a file you did not edit | deleted, listed `D` |
| kit removed a file you edited | kept, listed `ATTENTION: kit removed <path>; your edited copy kept`, exit 2 |
| you deleted a managed file | not recreated, added to `excluded`, listed as a `note` |
| binary file changed by you and the kit | yours kept, listed `ATTENTION`, exit 2 |
| kit added a binary file you already have, and yours differs | yours kept, listed `ATTENTION`, exit 2 |
| starter or excluded path | never touched |

## Reading the summary

A clean update:

```
astro-kit update: v9.9.9 -> v9.9.10
  M .claude/rules/url-shape.md
  A docs/extra.md

Nothing is committed. Review, then commit everything including .astro-kit.yml.
```

One that needs you:

```
astro-kit update: v9.9.10 -> v9.9.11
  M docs/extra.md
  D src/kit/README.md
  note: docs/claude-cloud.md: you deleted it; not recreated, now listed in excluded
  CONFLICT: .claude/rules/url-shape.md (look for '<<<<<<< before updating')

Nothing is committed. Review, then commit everything including .astro-kit.yml.
```

and another:

```
astro-kit update: v9.9.11 -> v9.9.12
  M public/_headers (merged with your edits)
  ATTENTION: kit removed docs/extra.md; your edited copy kept
```

Exit code `0` means every file merged. Exit code `2` means at least one `CONFLICT` or `ATTENTION` line needs you. If a newer kit added questions, the summary also says `New questions, answered with their defaults: <names>`; core questions are prompted instead when you run in a terminal.

The version in `.astro-kit.yml` moves to the target **even when there are conflicts**. Do not rerun update to "retry": the tree is now dirty, so a second run stops with `working tree is not clean`, and on a clean tree it says `already on vX.Y.Z, the latest kit version` and changes nothing. Resolve the markers instead.

## Resolving a conflict

Conflicts use diff3 markers with three labelled sections. A real one, where the site had reworded a line of `.claude/rules/url-shape.md` and the kit reworded the same line:

```
<<<<<<< before updating
Read this MINE touching a route, a redirect, the sitemap, or anything under
||||||| last update
Read this BEFORE touching a route, a redirect, the sitemap, or anything under
=======
Read this AFTER touching a route, a redirect, the sitemap, or anything under
>>>>>>> after updating
```

| label | is |
|---|---|
| `before updating` | your file as it was |
| `last update` | what the site's previous kit version rendered, the common base |
| `after updating` | what the new kit version renders |

Compare each side with the base to see who changed what: here the site changed `BEFORE` to `MINE` and the kit changed `BEFORE` to `AFTER`. Keep the intent of both, not one side wholesale. Then delete all four marker lines.

```sh
# in the site root
grep -rn '^<<<<<<< before updating' . --exclude-dir=node_modules   # should print nothing
bun run check && bun test && bun run build && bun scripts/check.mjs --dist
```

A site made before `scripts/check.mjs` existed names its checks one by one in `package.json`, which `update` never changes, so CI can run a check that `bun run check` does not. Run `bun scripts/check.mjs` directly, or change two lines in `package.json` once, keeping any command of your own that is in them:

```json
"check": "astro check && bun scripts/check.mjs",
"check:dist": "bun scripts/check.mjs --dist",
```

If you find yourself resolving the same conflict on every release, the site's change belongs in the kit ([04-kit-maintenance.md](04-kit-maintenance.md)) or the path belongs in `excluded`.

For `ATTENTION: kit removed <path>; your edited copy kept`: decide whether the site still needs the file. Delete it to follow the kit, or keep it as a site-owned file.

## Changing an answer with `--set`

Answers live in `.astro-kit.yml`. Change them only through update, never by hand. Update takes the recorded answers as the ones your files were made with, so a value edited there never reaches the managed files, and no message says so:

```sh
# in the site root, on a branch
astro-kit update --set cloudflare_secrets_set=true
astro-kit update --set site_host=www.new.com --set route_mode=custom_domain
```

When the site is already on the latest version, only the answers change:

```
astro-kit update: answers changed, still on v9.9.12
```

and the managed files are re-rendered and merged with the new answer, exactly like a version change. `--set route_mode=none`, for example, removes the route block from `wrangler.jsonc` and updates the runbook.

Two limits:

- **Derived answers do not recompute.** `worker_name` was derived from the host when the site was made and is stored. Changing `site_host` leaves `worker_name` as it is; set it explicitly if you really mean to (it creates a second Worker).
- **Starter files are not re-rendered.** Anything a starter file took from the old answer, such as `astro.config.mjs` or `src/data/site-settings.json`, stays until you edit it by hand.

A text (`str`) answer is kept exactly as typed: the quotes in `--set site_description="Acme: we sell"` are for the shell, so do not add a second pair. Every other type is YAML. A list is `--set 'critical_redirects=[/old-page/]'`. The questions and their types: [../reference/questions.md](../reference/questions.md).

## Excluded paths

Paths listed under `excluded:` in `.astro-kit.yml`, and everything under them, are never written, merged or deleted by update. A path gets there three ways: `--exclude` at adopt, deleting a managed file (update records it), or adding it to the list by hand. Check the list after any update that printed a `note:` line, and confirm the exclusion is what you meant.

## Committing

Commit the managed files and `.astro-kit.yml` together, so the recorded version always matches the files:

```sh
# in the site root
git add -A
git commit -m "Update astro-kit to vX.Y.Z"
git push -u origin chore/astro-kit-vX.Y.Z
gh pr create --fill
```

A pull request runs no CI. To see the update before merging, push it to a preview branch (`git push origin chore/astro-kit-vX.Y.Z:preview/astro-kit-vX.Y.Z`), and merge once that run is green and the preview looks right. When updating many sites, do them one at a time.
