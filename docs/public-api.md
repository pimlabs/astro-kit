# The public API and its stability

What a site, or a script around the kit, may rely on, where each part is documented, and which release a change to it needs. Anything not on this page is internal and can change in any release.

A thing is public when **an existing site can break because the kit changed it**. That is a smaller set than "everything the kit exports": most of what a new site starts with belongs to the site and is never touched again.

## What is public

| surface | what it covers | reference |
|---|---|---|
| Command line | commands, flags, exit codes, environment variables, which files a command writes | [reference/cli.md](reference/cli.md) (generated) |
| Questions | names, types, choices, rules, and what an answer means | [reference/questions.md](reference/questions.md) (generated) |
| Managed files | their paths, and the question that brings each one | [reference/files.md](reference/files.md) (generated) |
| What a site uses from them | modules, `data-track` and the consent names, variables and secrets, branches, script commands and exit codes | [reference/site-api.md](reference/site-api.md) (generated) |
| What they read from the site | the starter files and shapes that managed code depends on | [reference/site-api.md](reference/site-api.md#site-files-the-kit-reads) (generated) |
| `.astro-kit.yml` | its four keys | [reference/site-api.md](reference/site-api.md#astro-kityml) (generated) |
| Intake formats | `spec/` and `audit/`, which gates read and reruns merge | [intake-formats.md](intake-formats.md) |

## Who owns a file after `new`

| layer | on `update` | so a kit change |
|---|---|---|
| managed | merged three ways with the site's edits | reaches every site, and can break one |
| starter | never touched | reaches only sites made afterwards, and breaks none |
| site's own | never touched | does not reach it |

[reference/files.md](reference/files.md) says which layer each path is in. The result `update` gives for every combination of edits is in [guide 03](guide/03-update.md#what-happens-to-each-file).

Two things follow that are easy to miss:

- **A starter file keeps importing what it imported on the day the site was made.** Nothing updates it, so a name exported by `src/kit/` or `scripts/sitemap-lastmod.mjs` has to keep working for the starter files of every release since `v0.1.0`, not only for the current ones.
- **A site owns its `package.json`, and the kit does not know which versions are in it.** The managed files are tested in CI with the versions in the current `template/package.json.jinja` only. After an update, run the site's own checks and build.

## What is not public

- **Starter components and helpers**: `Button`, `Section`, `resolveSeo` and the rest. They are documented for whoever builds a new site in [reference/starter.md](reference/starter.md) (generated), but they are the site's code.
- **The kit's own modules** under `src/`. The kit is a command, not a library.
- **Text on the terminal**, the findings of `doctor` and the gates included. A script reads the exit code, or the files a command writes.
- **Exports that only managed files use**, such as those of `scripts/check-spec.mjs`. Where a public module has some, [reference/site-api.md](reference/site-api.md#modules) names them as internal.
- **The inside of a managed file**: comments, step names, layout. A site that edits one accepts merges and conflicts.

## Which release a change needs

The base rule is in [guide 04](guide/04-kit-maintenance.md#which-bump-when): the bump is what updating costs a site, and between two the larger wins. This table applies it to each surface.

| surface | patch | minor | major |
|---|---|---|---|
| Command line | behaviour that did not match the documentation | a new command, flag or output file | a command or flag removed, renamed or given another default; an exit code that changes meaning |
| Questions | a better help text; a rule that wrongly refused an answer | a new question with a default; a new choice; another default, because sites keep the answer they stored | a question or choice removed or renamed; an answer that comes to mean something else; a rule that refuses an answer sites already store |
| Managed files | a fix a site takes with no decision | a new file | a file moved, removed or renamed |
| Modules and page names | a fix behind the same declaration | a new export, attribute or event | one removed or renamed; a declaration that old callers no longer fit; a new shape of the stored consent record |
| Variables, secrets, branches | | a new optional one | one removed or renamed; one that becomes required |
| Checks in CI and gates | a check that passes more sites | a check that only reports | a check that can fail a site which was green |
| Site files the kit reads | reading a shape it wrongly refused | reading something new, with a fallback when it is absent | needing something an existing site does not have |
| Intake formats | | a new column or key that readers ignore when absent | one removed, renamed or given another meaning |
| Starter files | a fix for new sites | a new component, page or dependency version | never on its own |

**Before `v1.0.0`, a change from the major column ships as a minor release.** That is what the releases so far did: `v0.6.0` removed two questions and a workflow, and `v0.7.0` added checks that can fail a site which was green. So while the version starts with `v0`, read the CHANGELOG before taking a minor release; a patch release stays safe.

A change from the major column always comes with a CHANGELOG line that names what breaks and the steps to take. There is no deprecation period: the old name stops working in the release that says so, unless the reference lists it as still working. A site is never forced to move, because `update --to` stops at any release and an update is only a diff until it is merged.

The command and the template have separate versions. `update` reads the template from a tag, while the command that runs is the checkout it was installed from, so refresh that checkout after each release ([guide 04](guide/04-kit-maintenance.md#7-release)). `astro-kit version` prints both. A command too old for the template's `format` stops before it writes ([guide 04](guide/04-kit-maintenance.md#when-to-raise-the-format-number)).

## Keeping this true

`bun run docs` builds the generated pages from the code, and takes the descriptions the code cannot give from `scripts/public-api.ts`. `test/docs.test.ts` fails when:

- a command, flag, environment variable, module export, managed script, variable, secret, branch, `package.json` script or starter file that managed code reads has no description;
- a description is left over for something that is gone;
- a page is out of date with the code.

So a change to the public API fails the tests until it is documented. The bump is still a person's call, and exit codes and the Intake formats are described by hand: change their text with the code.
