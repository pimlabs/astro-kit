# Security policy

## Report a vulnerability

Report it privately through GitHub: [open a private report](https://github.com/pimlabs/astro-kit/security/advisories/new), or use **Report a vulnerability** on the repository's Security tab. You need a GitHub account. The report is visible only to you and the maintainers.

Do not describe the problem in a public issue, pull request or commit. If the form is not available, open an issue that asks for a private channel and says nothing else.

Include:

- the output of `astro-kit version`;
- the file or command concerned, and the answers in `.astro-kit.yml` that matter;
- the steps to reproduce it, on a new site if possible;
- what an attacker gains, and what they need to have first.

Leave out real tokens and visitor data. If a token has leaked, revoke it first.

No response time is guaranteed. The discussion stays in the private report until a fix is released.

## What this covers

- The `astro-kit` command: for example, writing outside the site's folder, or running code from a page that `capture` or `audit` visits.
- The files it writes into a site, managed and starter: for example, a deploy workflow that exposes the Cloudflare token, or analytics that send data after a visitor declined.

Report these elsewhere:

- A problem in one site's own code or content goes to the owner of that site.
- A problem in Astro, Keystatic, wrangler or another dependency goes to that project. Report it here as well when the way the kit uses it creates the problem or makes it worse.

## Which versions get a fix

Only the latest release. A fix ships as a new release, and older ones are not patched. Its line in [CHANGELOG.md](CHANGELOG.md) says what a site has to do:

- A fix in a managed file reaches a site through `astro-kit update` ([guide 03](docs/guide/03-update.md)), and is live after the next deploy.
- A fix in a starter file does not reach existing sites, because the site owns those files. The line names the change to make by hand.
- A fix in the command itself needs a refresh of the checkout it runs from: `git pull --ff-only`, then `bun install`.

[TRAPS.md](TRAPS.md) lists known silent failures, some of them about security or privacy, with a command that checks a site for each.
