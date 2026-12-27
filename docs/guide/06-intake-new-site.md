# 6. A new site from a narrative and references

Use this path when the site does not exist yet and the copy has to come from the owner: a deck, a document, a pile of notes, a few reference sites. The kit adds a `spec/` folder where every page is written down, approved by a named person, and only then moved into the site. A gate keeps anything unapproved off production.

If you are moving an existing live site onto this stack, read [07-rebuild.md](07-rebuild.md) instead. If you only need a starter site with placeholder copy, [01-new-site.md](01-new-site.md) is enough.

This guide is the walk-through. Every file format is in [../intake-formats.md](../intake-formats.md), and the reasons and gates are in [../INTAKE.md](../INTAKE.md).

## The idea in one picture

```
narrative + references  ->  spec/  (draft -> review -> approved)  ->  site files  ->  gates
```

- `spec/` is where copy is agreed. Pages never read it while they run.
- Approved copy is moved word for word into Keystatic, `src/data` or `src/content`.
- `bun run gate` reads the built `dist/` and checks that only approved copy shipped.

## Before you run anything

Do not open with a form. Ask the owner one open question about a real recent case:

> The last time someone asked what this organisation does, what did you say?

Let them answer in their own words. Only after that decide what the sources are: a deck or document, sample sites they like, or nothing but preferences. Each source is treated differently, see step 3.

Rules that hold for the whole path:

- Never invent a fact. No numbers, names, titles, clients or dates that the owner did not supply.
- A gap stays a gap. Leave the section empty and add a row to `spec/questions.md`.
- Only a human approves. Claude may move a file to `review`, never to `approved`.
- Every decision is recorded with its date, who decided it, and the source.
- Visual choices are settled by looking at two or three prototypes, each as its own link.

## Step 1. Create the site

```sh
# on your laptop, in the folder that holds your projects
astro-kit new ~/Developer/Project/<site> --set intake=new \
  --set site_name="Example Studio" --set site_host=www.example.com \
  --set site_description="One sentence about what the site is for."
cd ~/Developer/Project/<site>
bun install
git add bun.lock && git commit -m "Add bun.lock"
git switch -c feat/intake
```

Run `bun install` and commit `bun.lock` before anything else: `bun run doctor` fails on a missing or untracked `bun.lock`, and CI installs with `--frozen-lockfile`. Pass `--set site_description` for the same kind of reason. Without it the default sentence ("Replace this sentence with what the site is for") becomes the meta description and the JSON-LD description on every page, and the production gate fails on it. The footer carries a second placeholder, `identity.statement` in `src/data/site-settings.json`, and the starter home page carries a third in `src/pages/index.astro`. Replace all of them with approved copy before `--production` can pass.

`route_mode` stays `none`. That means main deploys only to a `workers.dev` address (which is noindex), and nothing reaches the real host yet. Deploys and branch previews work while copy is still in review.

## Step 2. Collect the sources

Put them where the gates and the reviewers can find them.

| what | where |
|---|---|
| the narrative (deck text, document, notes) | `spec/sources/`, as Markdown, with the original file beside it |
| screenshots, brand material, images the owner likes | `spec/references/moodboard/`, one row in its README per image, in the owner's words |
| reference websites | the Sources table in `spec/design.md`, with what the owner likes about each |

Do not reflow the narrative after its first commit. Copy blocks cite it by line number, so moving lines breaks every citation.

## Step 3. Measure the references

Measure, do not guess. These commands run on your laptop, in the site folder, and write only inside `spec/references/`.

```sh
# on your laptop, in the site folder
# home page plus one or two inner pages of each reference site
astro-kit capture https://reference.example/ https://reference.example/about/

# colours from the moodboard images
astro-kit palette spec/references/moodboard/*
```

`capture` writes full-page screenshots, a `*.tokens.json` per page and a `tokens.md` with ready-to-paste `design.md` rows. `palette` writes colours, contrast pairs and a swatch image. Every row they produce has the status `proposed`. Nothing measured is applied to the site yet.

The first time, a browser is needed:

```sh
# on your laptop, once
bunx playwright-core install chromium-headless-shell
```

Commit the outputs.

## Step 4. Propose the structure

Draft `spec/sitemap.md` from the narrative. Each row is a route with its kind, its purpose, and the sections it will have. Sections are named, never written out. Every structural unknown becomes a row in `spec/questions.md`.

Routes are normalised to a trailing slash: a row written as `` `/about` `` is the route `/about/`. The spec file for a page route derives from that normalised route, so `/about/` is `spec/content/about.md`, `/services/web/` is `spec/content/services/web.md`, and `/` is `spec/content/index.md`.

Then the owner reads it. Approval means setting `status: approved`, `approvedBy` and `approvedOn` in the front matter, in one place. The structure is approved separately from the copy.

## Step 5. Write the page specs

Create one file per page route in `spec/content/`, starting from `_TEMPLATE.md`.

- Copy is quoted verbatim from `spec/sources/`, and each block says where it came from.
- Something the sources do not say is an empty section, plus a question.
- Drafted copy, meaning words the sources do not contain, is written only when the owner asks for it. It goes in `spec/drafts/`, ending each section with what it rests on. It never goes straight into `spec/content/`.
- A finished file moves from `draft` to `review`. `review` has no gate effect; it is a signal to the owner and it is counted by `bun run doctor`.

## Step 6. Design directions

Turn the measurements into two or three directions in `spec/design.md`. Every token row is `proposed` and carries the measured source, or the word `guess` when there is none.

Build each direction as a lab route, for example `/lab/a/`, and list it in `spec/sitemap.md` with the kind `lab`. A lab route uses specimen text only, such as "Heading sample" and "Body sample text", never copy from `spec/`: real spec copy that reaches a built page is reported as `draft-leak` until it is approved, and the gate cannot tell a prototype from a page. A lab route overrides the `--color-*` and `--font-*` variables on its own wrapper, so `src/styles/global.css` is not touched.

Then give the owner one link per direction, complete with `http://` and checked for a 200, and let them choose by looking. Do not ask them to choose between numbers.

When they choose:

1. Record it in the "Choices agreed" log in `design.md`, dated.
2. Mark the chosen rows `approved` and the others `rejected`.
3. Copy the approved values into `src/styles/global.css` by hand, each with a comment naming its source row.

The gate fails a production build that still contains a lab route.

## Step 7. Owner review

The owner reviews the spec files themselves and the lab previews. Pages never read `spec/`, so a draft does not render anywhere on its own. It appears on a preview only when a developer wires that copy into a page on a branch pushed to `preview/`, and the gate then reports it as `draft-leak`, which is expected on a preview and blocks production. The owner approves file by file. A named person and a date go into each file. When drafted copy is accepted, it moves verbatim from `spec/drafts/` into `spec/content/`.

## Step 8. Build from approved copy

- Transfer copy word for word into Keystatic singletons or entries, `src/data`, `src/content`, or the page.
- Take `seo.title` and `seo.description` from the spec exactly.
- Build only the forms and features listed in `spec/features.md`.
- Do not fix wording on the way through. A wrong line is raised as a question.

## Step 9. Run the gates

```sh
# in the site folder
bun run check             # includes check:spec, source only
bun run build && bun run gate
bun run doctor            # lists what still blocks launch
```

On preview branches the gates report and do not fail, except for structure errors. To rehearse launch:

```sh
# in the site folder
bun run gate -- --production
```

That run fails on anything a visitor must not see: a route that is not approved, a "Replace this" placeholder, a leaked spec comment or draft line, a title that differs from the spec, a lab route.

## Step 10. Launch

Launch is the commit that sets `route_mode`. It changes the deploy workflow so pushes to main run the gates with `--production`. From then on a push with anything unapproved fails.

```sh
# in the site folder, on a branch
astro-kit update --set route_mode=custom_domain
```

Use `zone_route` instead when the hostname already has a DNS record. Merge it, and follow the deploy runbook in `deploy/` for the Cloudflare and GitHub steps. Confirm the Cloudflare account and the GitHub owner with the owner first; a login already cached on the laptop is not permission.

## What the gates check

`bun run doctor` and `docs/troubleshooting.md` name every check. In short:

- Structure problems always fail: a spec file that does not parse, a route that is built but not in the sitemap, bad front matter.
- Approval problems fail only with `--production`: unapproved pages, placeholders, leaks, mismatched titles.
- Coverage and verbatim differences are reported only.

## When something goes wrong

See [../troubleshooting.md](../troubleshooting.md), sections on the intake commands and on the gates.
