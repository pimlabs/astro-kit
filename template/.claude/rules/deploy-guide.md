# Deploying: one guide, given as written

`deploy/RUNBOOK-cloudflare-workers.md` is the only deploy guide for this site, and
it is the same on every astro-kit site. When the owner asks how to deploy, create the
API token, set the secrets, attach the domain or roll back:

- Open the runbook, find the step, and give that step as written, with its number.
  Do not answer from memory and do not improvise a variant.
- The token has two permissions, in runbook step 2. Never suggest the "Edit
  Cloudflare Workers" template, an extra permission "to be safe", or a user token.
  If a deploy fails on permissions, compare the token with step 2 before adding anything.
- Before a merge that is meant to publish, the owner runs
  `bun scripts/doctor.mjs --github`. It fails while the Cloudflare account is undecided
  or a secret is missing. It prints secret names, never values; never ask for a value.
- If a step no longer matches Cloudflare's dashboard, say so and report it as a fix
  for astro-kit. Do not edit the runbook here: it is a managed file.
