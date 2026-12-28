# 4. Changing the kit

A fix made in one site fixes one site. If the file is managed, make the fix once in the kit, release it, and update each site. This page covers that loop.

## Where things live in the kit repo

| path | holds |
|---|---|
| `template/` | every file a site gets; `.jinja` files are rendered with the answers |
| `kit.yml` | the questions, their defaults, and the `starter:` globs |
| `src/`, `bin/astro-kit` | the engine (`cli.ts`, `commands.ts`, `kit.ts`, `render.ts`, `util.ts`) |
| `src/intake/` | the intake commands `capture`, `audit`, `check-map` and `palette`: their arguments, headless Chromium, polite fetching, crawl order, colour maths, HTML extraction and `url-map.md` |
| `test/` | engine tests (`engine/`), intake tests (`intake/`, served from the small site in `fixtures/intake/`), the intake gate tests (`intake-gates.test.ts`), the reference docs test (`docs.test.ts`) and the `failure()` helper for rejections (`failure.ts`) |
| `scripts/gen-docs.ts`, `scripts/public-api.ts` | generate `docs/reference/`; the second holds the descriptions the code cannot give |
| `docs/` | the guides, `troubleshooting.md`, `public-api.md`, what a site may rely on, and `intake-formats.md`; the design reasons in `STARTER.md` and `INTAKE.md`; `reference/`, generated and never edited by hand |
| `skill/` | the Claude Code skill; `~/.claude/skills/astro-kit` links to this folder of your clone, so the skill is read from the working copy, not from a tag |
| `CHANGELOG.md` | what each release changes, read by whoever updates a site |
| `TRAPS.md` | silent failures, each with a Check command |
| `.githooks/` | the repo's `commit-msg` and `pre-push` hooks; [claude-project.md](../claude-project.md) says what they refuse and how they are enabled |

Templates use `[[ ]]` for values, `[% %]` for logic and `[# #]` for comments, so they stay apart from the `${{ }}` expressions in GitHub Actions workflows.

A file that exists only when a flag is on carries the condition in its own name, for example `template/docs/[% if use_claude_cloud %]claude-cloud.md[% endif %].jinja`. With the flag off the file is absent, not empty.

## The loop

### 1. Branch

```sh
# in the kit repo
git switch main && git pull
git switch -c fix/headers-cache-paths
```

### 2. Fix it in `template/`

Edit the managed file under `template/`, or `kit.yml` if the fix is a new question or a new default. If a site already carries the fix, copy its intent, not its site-specific values: anything that differs between sites should become a question, not a hard-coded value.

A change to a starter file is fine too, but it only reaches sites created after the release. Existing sites need it by hand; say which in the changelog line.

### 3. Add a CHANGELOG line

Under `## Unreleased` in `CHANGELOG.md`, one line per change, written for the person updating a site:

```markdown
## Unreleased

- `public/_headers`: one day of caching now also covers `/fonts/*`.
```

`release` refuses to run while that section is empty.

### 4. Add a TRAPS.md entry if the failure was silent

If the bug built green and deployed green, add an entry to `TRAPS.md` in the same shape as the others: Symptom, Why it is silent, Fix, and a Check command that runs from a site root and prints the offending lines (empty output means clear). The Check is what lets someone find the same bug in a site that has not updated yet.

### 5. Test

```sh
# in the kit repo
bun test --parallel ./test
bun run docs                 # regenerates docs/reference/
```

Run `bun run docs` whenever you change `kit.yml`, add, remove or rename a file in `template/`, or touch a command, a flag or anything else in [the public API](../public-api.md). The docs test fails with "Run: bun run docs" if the committed reference pages are out of date, and names what is missing when something public has no description in `scripts/public-api.ts`.

To try the change on a real site before releasing it, remember the engine only reads tagged content. Make a throwaway tagged copy and point `--kit` at it:

```sh
# in the kit repo
T=$(mktemp -d) && mkdir "$T/kit"
tar -cf - --exclude .git --exclude node_modules . | tar -xf - -C "$T/kit"
git -C "$T/kit" init -q -b main && git -C "$T/kit" add -A && git -C "$T/kit" commit -qm 'chore: try a change'
git -C "$T/kit" tag v9.9.9
bin/astro-kit new "$T/site" --defaults --kit "$T/kit"
cd "$T/site" && bun install && bun run check && bun test && bun run build
```

`bin/astro-kit` runs the code in this folder. A plain `astro-kit` runs the checkout it was installed from, which may not hold your change.

Nothing there reaches GitHub. Do not use `--kit` on a real site, because update records the source you pass. The copy carries `.githooks/`, so where the hooks are enabled for every repository, as in the Claude Project, its commit message must be a Conventional Commit too.

### 6. Pull request and CI

Push the branch and open a PR in `pimlabs/astro-kit`. The kit's CI (`.github/workflows/ci.yml`) runs two jobs:

- **engine**: `bun install --frozen-lockfile`, then `bun test --parallel=4 ./test`.
- **starter**: exports the commit into a throwaway repo, tags it, generates a site in seven variants (defaults; minimal, with Keystatic, analytics and Web3Forms off; Indonesian with `zone_route`; intake `new`; intake `rebuild`; a blog; a blog without the admin), and runs `bun install`, `bun run check`, `bun test` and `bun run build` in each. In the defaults and the blog it also opens every screen of the admin in Chromium, and in the blog once more with every part of the kit broken, where Keystatic's own screens must still open.

Merge when both are green.

### Raising Keystatic

Sites do not raise it themselves: Dependabot skips it there, and a site's `bun run check` asks for the version of its kit release. So a security fix reaches no site before the kit releases it: take one up the day it is proposed.

Dependabot looks every weekday, Monday to Friday, without its usual wait of three days after a release. It opens a pull request here that raises `.github/keystatic/package.json`. That one stays red, because the version stands in two more places it cannot read.

1. On a branch of your own, set the version in `.github/keystatic/package.json`, in `template/package.json.jinja` and in `TESTED` of `check-keystatic-version.mjs`. A test fails while they differ.
2. Open the pull request. Dependabot closes its own once yours is merged. The admin steps of the starter job name every place that is gone; repair it in `src/kit/keystatic-screen.ts`.
3. Give the command for existing sites in the CHANGELOG line. After a release, sign in once on a deployed site: CI does not cover Keystatic Cloud.

### 7. Release

A release is a pull request of its own, and its tag is created on GitHub. In the Claude Project a thread runs these commands ([claude-project.md](../claude-project.md)); they are the same in any clone.

```sh
# in the kit repo, with a clean tree
git fetch origin --tags
bin/astro-kit version                  # the "latest" line is the latest tag, here v0.6.0
git switch -c release/v0.7.0 origin/main
bun install
bin/astro-kit release minor
git tag -d v0.7.0                      # the tag is created on GitHub instead
git push -u origin release/v0.7.0
```

```
astro-kit: running bun test ./test
bun test v1.4.5 (...)
...
 0 fail
...
astro-kit: released v0.7.0 (was v0.6.0)
astro-kit: not pushed; sites will not see v0.7.0 until: git push --atomic origin HEAD v0.7.0
```

The versions here come from a test run and will differ for you. `release` runs the tests, moves the `## Unreleased` lines under `## vX.Y.Z (YYYY-MM-DD)`, leaves an empty `## Unreleased`, commits `Release vX.Y.Z`, and creates an annotated tag. It works on any branch, and it reads the current version from local tags, hence the fetch. Ignore its last line: on this route nobody pushes a tag.

Then:

1. Open a pull request titled `Release v0.7.0` from `release/v0.7.0`. CI runs on it as on any other.
2. Once CI is green, it is merged with a merge commit. In the Claude Project the release thread does this itself when the owner has asked for that exact version and `CHANGELOG.md` is the only file the pull request changes. If it changes any other file, a separate verify thread must first report no open problem on that same head. Right before merging, the thread runs `git fetch origin main` and merges only if `origin/main` is still the commit the release branch was cut from; otherwise it stops and tells the owner, because the tag would hold changes that the notes do not list. Outside the Project the owner merges.
3. Write the release notes. They are short and written for a site owner: first what is new, then what to do after `astro-kit update`, then a link to the changelog. The full list stays in `CHANGELOG.md`.
4. Once the owner has said yes to that exact version, publish the release on the merge commit, from a computer where `gh` is signed in as an owner of the repository. In the Claude Project a thread on the owner's computer does this; the platform does not let a cloud thread publish a release.

   ```sh
   gh release create v0.7.0 --repo pimlabs/astro-kit --target <sha> --title v0.7.0 --notes-file <notes file>
   ```

   Without `gh`, the owner opens a link that fills in the tag, the target and the title, checks that the target shows the merge commit, pastes the release notes, and publishes. Do not put the notes in the link: it gets too long to open on a phone.

   ```
   https://github.com/pimlabs/astro-kit/releases/new?tag=v0.7.0&target=<sha>&title=v0.7.0
   ```

   Both create the tag. `<sha>` is the full sha of the merge commit, never `main`, which may have moved on.

Sites see `v0.7.0` once that tag exists. GitHub creates a lightweight tag, which the engine reads the same as an annotated one: it lists tags with `git ls-remote --tags --refs` and fetches one with `git clone --branch <tag>`. Afterwards, run `git pull --ff-only` in the laptop checkout that the installed CLI and skill point at.

The laptop alternative, `astro-kit release <level> --push` on an up-to-date `main`, still commits, tags and pushes `main` and the tag in one step, without a pull request. It needs a clone where `.githooks/` is not enabled and a `main` that GitHub does not protect, so never use it on `pimlabs/astro-kit`: GitHub refuses the push to `main`, and the push is atomic, so the tag does not land either. The release commit and the tag then exist only in your clone.

### 8. Update the sites, one at a time

Follow [03-update.md](03-update.md) in each site, each on its own branch and PR. The site the fix came from should come out of its update with no diff left in that file; if it still differs, the kit fix and the site fix are not the same.

## Which bump when

The version is `vMAJOR.MINOR.PATCH`, and the base is the latest tag. The question is always what updating costs a site.

| bump | when | examples |
|---|---|---|
| `patch` | a fix that a site takes with no decision and no new answer | a wrong header value, a CI assert that missed a case, a typo in a rule file, an engine bug fix |
| `minor` | something new that existing sites get with sensible defaults | a new question with a default, a new managed file, a new optional feature behind a flag, starter improvements for new sites |
| `major` | an update that needs a person to act, or changes what an existing answer means | a question removed or renamed, a default flipped on a live behaviour, a managed file moved so sites conflict, anything the CHANGELOG has to explain as manual steps |

[public-api.md](../public-api.md#which-release-a-change-needs) applies this to each part of the public API, and says what holds before `v1.0.0`.

When unsure between two, take the larger. A bump that is too big costs a moment of reading; one that is too small lets someone update a live site without reading the changelog.

## When to raise the format number

`format` in `kit.yml` tells a command whether it can read the kit at all. The command comes from a checkout and the template from a tag, so an old command can meet a new template. Raise the number, together with `KIT_FORMAT` in `src/kit.ts`, when a command without your change would read the kit wrongly: `template/` moves or is split, file names or tags are rendered by other rules, or a key in `kit.yml` changes meaning. A new question, a new file or other text in a template does not need it.

- The new code must still read every older format, and a kit with no number as format 1. `update` renders the version a site records as well as the new one.
- Everyone has to refresh their command before the next `update`, so it is a change from the major row above, and its CHANGELOG line says so.

## Things that bite

- **Untagged work is invisible.** `new`, `adopt` and `update` read only tags, so an edited `template/` does nothing until it is released.
- **Unpushed tags are invisible to sites.** Sites record the GitHub URL, not your laptop path.
- **`release` needs** the kit repo root (where `kit.yml` and `bin/astro-kit` live), a clean tree, a non-empty `## Unreleased`, and every tag fetched: it numbers the release from local tags. `ASTRO_KIT_SKIP_TESTS=1` skips the test run; do not use it for a real release.
- **A question is forever.** Once sites store an answer, renaming the question is a major bump. Choose names carefully.
