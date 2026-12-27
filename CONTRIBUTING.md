# Contributing to astro-kit

A change to the kit can reach every site built with it, so most of the work in a contribution is showing what it does to a site that already exists. This page says what to do before and around a change. [AGENTS.md](AGENTS.md) has the rules and the reasons behind them, and [guide 04](docs/guide/04-kit-maintenance.md) has the steps in detail.

Found a security problem? Do not open an issue or a pull request. Follow [SECURITY.md](SECURITY.md).

## Report a bug

First look in [troubleshooting](docs/troubleshooting.md), which lists the error messages, and in [TRAPS.md](TRAPS.md), which lists the failures that show no error. Then open an issue with:

- the full output of `astro-kit version`, run in the site if there is one;
- the exact command, what it printed, and its exit code;
- what you expected instead;
- for a problem after `update`, the version the site came from.

Leave out tokens, and the name of any client or site that is not yours to share.

## Before you write code

Open an issue first when the change adds a question, a command or a dependency, or when it breaks something in [the public API](docs/public-api.md). A question stays forever once sites have stored an answer to it. For a bug fix or a correction in the docs, a pull request is enough.

Check which layer the change belongs to ([the three layers](README.md#the-three-layers)). A fix in a managed file reaches existing sites through `update`. A fix in a starter file reaches only sites created later.

## Set up

You need `git` and `bun`; CI runs the bun version pinned in [ci.yml](.github/workflows/ci.yml). Fork the repository, then:

```sh
git clone https://github.com/<you>/astro-kit.git
cd astro-kit
bun install
git config core.hooksPath .githooks
bunx playwright-core install chromium-headless-shell   # for the browser tests, once
bun test --parallel ./test
```

Without a Chromium the browser tests skip themselves, and the run still passes. In CI they fail instead.

Do not create a real site with the command from your fork: a site records the `origin` URL of the clone it came from and updates from there. To try a change, use the throwaway copy in [guide 04, step 5](docs/guide/04-kit-maintenance.md#5-test).

## Make the change

1. Work on a branch named `<type>/<slug>`, such as `fix/headers-cache-paths`. One change per branch.
2. Add a test that fails without your change, when it changes what the code does.
3. Add a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md) when a site or a user of the command will notice the change. Write it for the person updating a site, and say what they have to do.
4. Add an entry to [TRAPS.md](TRAPS.md) when the bug built and deployed without an error.
5. Run `bun test --parallel ./test` and `bun run docs`, and commit what the second one changes in `docs/reference/`.

Write everything in English, without em dashes, en dashes or emoji. Use invented names in examples, never those of a real client or site.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/). They carry no `Co-Authored-By` line and no line that names an AI tool as the author; the `commit-msg` hook refuses the common ones. You may use such a tool, and you answer for what it wrote.

## Open the pull request

Open it against `main`. Say what was wrong, what changes for an existing site, and how you tested it. CI runs the tests and then builds a new site in several variants; both must be green.

A maintainer reviews and merges it. Releases are made separately, so leave version numbers and tags alone. Your change reaches sites with the next release, not with the merge.

## License of your contribution

You keep the copyright to your work. By opening a pull request you agree that it is licensed under the [MIT license](LICENSE), and that the added permission in the [README](README.md#license) covers it too: what a command writes into a site may be used there without the MIT notice. Contribute only what you have the right to license this way, and name the source and license of anything you did not write.
