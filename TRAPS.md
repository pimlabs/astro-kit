# Silent traps

Every trap below builds green and deploys green; the damage shows up later or never. Sorted by severity, worst first. Each Check runs from a site's root and prints the offending lines or an AFFECTED/MISSING message; empty output means clear unless the check says review.

### pr-code-beside-deploy-token
- Symptom: none until the Cloudflare token is used from somewhere else. A push to a preview branch whose code someone else controls (an automated agent, a bot, a prompt-injected edit to `package.json`, the lockfile or `astro.config.mjs`) runs in the job that holds `CLOUDFLARE_API_TOKEN`.
- Why it is silent: the run is green and the preview works. Skipping the Cloudflare steps with step `if:` conditions does not help, because a secret any step of a job references is in that runner's memory from the first step, and an install script on a hosted runner can read it with `sudo`.
- Fix: build and assert in a job that references no Cloudflare secret, and deploy from a separate job whose job-level `if:` starts only for `main`, for a person's push to `preview/`, and for a push to `content/` by a person or by Keystatic Cloud. A push by any other bot builds and stops. The deploy job takes `dist/` as an artifact instead of building again. This holds only while everyone who can push to the repository may be trusted, because a push runs its own copy of the workflow.
- Check: `awk '/^jobs:/{J=1;next} !J&&/secrets\.CLOUDFLARE/{print "AFFECTED: a workflow-level secret reaches every job"} J&&/^  [A-Za-z0-9_-]+:/{j=$1;sub(/:$/,"",j);f=0} J&&/^    [a-z-]+:/{f=($1=="if:")} J&&f&&/sender\.type != .Bot./{b[j]=1} J&&/secrets\.CLOUDFLARE/{s[j]=1} END{for(k in s) if(!b[k]) print "AFFECTED: job " k " holds the Cloudflare secrets with no job-level if against bot senders"}' .github/workflows/deploy.yml`

### consent-reject-still-sends
- Symptom: after a visitor presses Reject, gtag.js still downloads and Google still receives a hit with IP, user agent and page URL, on every page.
- Why it is silent: Consent Mode v2 withholds cookies, not requests. Only the Clarity branch usually reads the decision, so the GA4 loader and the event fan-out carry on.
- Fix: arm the GA4 loader only while the stored decision is not denied, repeat the same guard inside the event function, and give the Reject button no `data-track`.
- Check: `grep -rlE "gtag/js" src | xargs -r grep -LE "(===|!==) *.denied.|getDecision|consentState"`

### stored-consent-widens-grant
- Symptom: a visitor who accepted analytics is silently granted `ad_user_data`, `ad_personalization` and `ad_storage` from their second page view onward.
- Why it is silent: the banner and the block that restores consent from storage are separate code. Measuring only the page where Accept was clicked never runs the restore block.
- Fix: keep both blocks byte-identical and grant `analytics_storage` alone; each block carries a comment naming the other.
- Check: `grep -rnE "ad_(user_data|personalization|storage)['\"]?: *['\"]granted" src`

### provider-script-not-inline
- Symptom: a provider script ships on every page even with consent denied or the id unset, because the consent gate wraps nothing.
- Why it is silent: a bundled `<script>` is hoisted into a shared chunk regardless of which page rendered it, so a JS `if` around it gates nothing and no warning appears.
- Fix: inject every provider script with `is:inline`, from an Astro conditional that emits nothing when the id is empty.
- Check: `grep -rlE "googletagmanager|clarity\.ms" src | xargs -r awk '/^[ \t]*(\*|\/\/)/{next} /<script/{t=$0; while (t !~ />/ && (getline l)>0) t=t l; if (t !~ /is:inline/) print FILENAME": "substr(t,1,100)}' `

### canonical-host-unverified
- Symptom: every canonical tag, `og:url` and sitemap entry carries the wrong host (apex versus www, or a fallback literal) and nothing looks wrong in a browser.
- Why it is silent: `astro.config.mjs` falls back to a literal when the env var is missing, and a CI assertion that reads the same variable as the build matches the same mistake.
- Fix: pass the host to the build step explicitly, then grep `dist/sitemap-0.xml` for a host taken from a different source, such as the `wrangler.jsonc` route.
- Check: `grep -qs "dist/sitemap" .github/workflows/deploy.yml || echo "AFFECTED: no sitemap host assertion in deploy.yml"`

### preview-noindex-missing
- Symptom: every `*.workers.dev` preview, and the production Worker on its `workers.dev` name, is a crawlable duplicate of the site.
- Why it is silent: Cloudflare Pages adds `X-Robots-Tag: noindex` to previews; Workers does not, and nothing reports the difference.
- Fix: add `https://:version.:subdomain.workers.dev/*` with `X-Robots-Tag: noindex` to `public/_headers`, and keep preview canonicals pointing at production.
- Check: `grep -qs "workers.dev" public/_headers || echo "AFFECTED: no workers.dev noindex rule"`

### preview-reports-to-production
- Symptom: a reviewer clicking through a branch preview records pageviews and events in the production GA4 and Clarity projects.
- Why it is silent: the preview is a normal build with real ids, and the analytics dashboards simply look busier.
- Fix: set a subtractive `ANALYTICS_OFF` from the ref in the build env, on for every branch but `main`, and make CI fail when a production id appears in a preview `dist/`.
- Check: `grep -nE "ANALYTICS_OFF" .github/workflows/deploy.yml | grep -qE "refs/heads/main|pull_request" || echo "AFFECTED: previews do not disable analytics"`

### cache-control-in-wildcard
- Symptom: fingerprinted assets under `/_astro/*` are re-downloaded on every navigation instead of cached for a year.
- Why it is silent: Cloudflare concatenates matching `_headers` rules instead of overriding, so a `/*` Cache-Control produces `max-age=0, ..., max-age=31536000` and the browser reads the first value.
- Fix: keep only security headers in the `/*` block; put Cache-Control on specific paths (`/_astro/*` immutable, hand-placed files a day).
- Check: `awk '/^\/\*[ \t]*$/{s=1;next} /^[^ \t#]/{s=0} s&&/[Cc]ache-[Cc]ontrol/{print FILENAME": "$0}' public/_headers`

### asset-router-config
- Symptom: unknown URLs return a bare Cloudflare error page, or return 200 so crawlers treat every typo as a real page.
- Why it is silent: the default `not_found_handling` is `none`, and `single-page-application` answers 200; neither fails a deploy. `html_handling` left implicit also decides the canonical URL shape.
- Fix: set `"not_found_handling": "404-page"` and an explicit `html_handling` in `wrangler.jsonc`.
- Check: `grep -v '^[[:space:]]*//' wrangler.jsonc | grep -Eq '"not_found_handling": *"404-page"' || echo "AFFECTED: not_found_handling is not 404-page"; grep -v '^[[:space:]]*//' wrangler.jsonc | grep -q '"html_handling"' || echo "AFFECTED: html_handling implicit"`

### asset-config-not-shipped
- Symptom: the site deploys without security headers, noindex rule or redirects, and old URLs 404.
- Why it is silent: Cloudflare reads `_headers` and `_redirects` only from the uploaded `dist/`; a copy outside `public/` builds fine and is never served.
- Fix: keep both files in `public/` and assert `dist/_headers` and `dist/_redirects` in CI before upload.
- Check: `for f in _headers _redirects; do [ -f public/$f ] || echo "MISSING public/$f"; done; grep -qs "dist/_headers" .github/workflows/deploy.yml || echo "NO CI assertion for dist/_headers"`

### events-never-reach-ga4
- Symptom: `data-track` events fill `dataLayer` but GA4 shows no custom events, for months.
- Why it is silent: a plain object pushed to `dataLayer` is Tag Manager's contract; GA4 only receives what `gtag('event', ...)` sends. Nothing errors.
- Fix: call `gtag('event', name, params)` in the single event fan-out; it is safe before gtag.js loads because the command queues.
- Check: `grep -rqE "data-track" src && { grep -rqE "gtag\(['\"]event['\"]" src || echo "AFFECTED: data-track in markup, no gtag event call"; }`

### redirect-rule-ignored
- Symptom: an admin or rewrite rule never applies, yet `wrangler deploy` succeeds.
- Why it is silent: Cloudflare drops a rule whose destination folds back onto its own source (`html_handling` strips `/index` and `.html`; a splat matches zero characters) and reports it only as "Infinite loop detected ... ignored" in `wrangler dev`.
- Fix: rewrite with placeholder rules whose destination cannot match the source, and read the valid/invalid rule counts when `wrangler dev` boots.
- Check: `awk '!/^#/ && NF>=2 && $1 ~ /\*/ && index($2,substr($1,1,length($1)-2))==1 {print FILENAME": "$0}' public/_redirects`

### redirect-shape-too-broad
- Symptom: a retired path family redirects to a page that is itself a 404, or the slashed and unslashed form of a redirect source behaves differently.
- Why it is silent: a splat forwards every future slug that looks similar, and `html_handling` never normalises a redirect source because it is not a static asset.
- Fix: write retired URLs out as exact rules, both with and without the trailing slash, and keep any catch-all last (first match wins).
- Check: `awk '!/^#/ && NF>=3 && $3 ~ /^30/ && $1 ~ /[*:]/ {print "pattern rule: "$0} !/^#/ && NF>=3 && $3 ~ /^30/ && $1 !~ /[*:]/ {s=$1; sub(/\/$/,"",s); if ($1 ~ /\/$/) a[s]=1; else b[s]=1} END{for (k in b) if (!(k in a)) print "no slashed twin: "k; for (k in a) if (k!="" && !(k in b)) print "no unslashed twin: "k}' public/_redirects`

### critical-redirect-as-pattern
- Symptom: a retired URL listed in `critical_redirects` answers 404 although CI checks for its rule.
- Why it is silent: up to v0.10.0 `deploy.yml` used the path as a `grep` pattern, so a similar rule satisfied it: `/blog/*` passed on a rule for `/blog` alone, and `/a.b` on `/aXb`. The same bug reported `/blog/*` and `/a+b` as lost while their rule was there.
- Fix: run `astro-kit update`; the check now compares the path with the first column of each rule, as text. If CI then reports a path, put its rule back in `public/_redirects`.
- Check: `grep -nE "grep -qE '\^.*[\]s' dist/_redirects" .github/workflows/deploy.yml`

### article-old-address-lost
- Symptom: the old address of a blog article answers 404 after an editor changed its slug, deleted it or archived it, and links and search results that lead there stop working.
- Why it is silent: the build does not know that a page is gone, and the admin gives no warning. Only a rebuilt site with a `keep` row for that address fails, and then no save reaches the site any more.
- Fix: run `astro-kit update`, import `articleRedirects` from `./src/kit/article-redirects.mjs` in `astro.config.mjs`, and add `articleRedirects()` to `integrations`. It reads git, so it also covers what changed before.
- Check: `[ ! -d src/content/posts ] || grep -q 'articleRedirects(' astro.config.mjs || echo "MISSING: no redirect from the old address of an article"`

### audit-excluded-path-unmapped
- Symptom: after cutover a legacy URL answers 404 although the old sitemap listed it, and the parity gate was green.
- Why it is silent: an audit run with `--exclude` before the kit fix dropped those paths from `audit/url-map.md` altogether, and `check-parity.mjs` only checks paths the map and `urls.json` know.
- Fix: re-run `astro-kit audit` with the current kit; an excluded path now keeps a `pending` row with decision `kit:excluded`. Decide each one.
- Check: `for f in audit/sitemaps/*.xml; do grep -o '<loc>[^<]*</loc>' "$f"; done | sed -E 's#<loc>(<!\[CDATA\[)? *https?://[^/]+##; s#(\]\]>)? *</loc>##' | sort -u | while read -r p; do grep -qF "| \`${p:-/}\` |" audit/url-map.md || echo "MISSING: ${p:-/}"; done`

### audit-rerun-drops-decision
- Symptom: a legacy path that was decided as `gone` or `redirect` in `audit/url-map.md` is `keep` again, with an empty decision cell.
- Why it is silent: before the kit fix, `astro-kit audit` skipped a row without its `last seen` cell, or below a blank line in the table, and then added the path again with its default. The parity gate accepts both the lost row and the new one.
- Fix: restore the row from `git log -p -- audit/url-map.md`, then run `astro-kit audit` with the current kit: it reads those rows, and stops with an error on one it cannot read.
- Check: `(git log -p --format= -- audit/url-map.md; cat audit/url-map.md) 2>/dev/null | awk -F'|' '{p=$2; gsub(/[ \140]/,"",p); a=$4; gsub(/[ \140]/,"",a)} /^\+\|/&&(a=="gone"||a=="redirect"){d[p]=1} /^\|/&&a=="keep"&&(p in d){print "REVIEW: "p" was gone or redirect once and is keep now"}'` (review)

### audit-js-pagination
- Symptom: page 2 onward of a legacy listing (posts, products) never gets a url-map row, so those URLs 404 after cutover.
- Why it is silent: a pager made of buttons or `#` links, or a load-more button, gives the crawl nothing to follow, and the sitemap may not list the later pages either.
- Fix: open the flagged pages in `audit/MANIFEST.md` (Pages that need a look), find the real URLs of the later pages, and run `astro-kit audit --include <prefix>` for them.
- Check: `bun -e 'for (const u of (await Bun.file("audit/urls.json").json()).urls) if (u.jsPagination) console.log("REVIEW: " + u.path)' 2>/dev/null; grep -rliE 'load[ -]?more|muat lebih' audit/live 2>/dev/null` (review)

### trailing-slash-drift
- Symptom: every internal link costs a 307 round trip, and links, canonicals, sitemap and OG paths disagree about which URL is real.
- Why it is silent: `auto-trailing-slash` quietly normalises the wrong form, so nothing looks broken; a nav lookup comparing `/portfolio` to a stored `/portfolio/` just falls back to its default.
- Fix: choose one shape (directory format serves slashed), then make every link, data file, route key, canonical and sitemap entry use it.
- Check: `grep -rnE '[hH]ref[^=:]{0,3}[=:] *.\/[a-z0-9/_-]*[a-z0-9_-][^a-z0-9/_.#?-]' src` (expect nothing on a directory-format site)

### og-path-strip
- Symptom: social preview images 404 on every page.
- Why it is silent: `path.slice(1, -1)` assumes both ends are slashes; on the other URL shape it clips a real character, the build still passes, and only the generated OG path is wrong.
- Fix: strip with an explicit `replace(/^\/|\/$/g, '')`, and change the OG route and `generatedOgImagePath()` together, since they are exact inverses.
- Check: `grep -rnE "slice\(1, *-1\)" src | grep -vE ":[0-9]+:[[:space:]]*(//|\*)"`  (review: safe only while every route key is slashed)

### dist-orphan-image
- Symptom: dist/ carries full-size originals next to their optimised versions, or OG cards no page links, and every deploy uploads them. On one site in this lineage fixing it took dist/ from 50 MB to 31 MB.
- Why it is silent: the page renders the optimised image and looks right; a property read on an image module, an eager glob or a file left in `public/` copies the original without any warning.
- Fix: render every image through `<Image>`, `<Picture>` or `getImage` with a `width`, keep images in `src/assets/`, and let `deploy.yml` run `scripts/check-dist-assets.mjs` (kit releases after v0.6.0). `.claude/rules/image-pipeline.md` lists the causes.
- Check: `bun run build >/dev/null && bun scripts/check-dist-assets.mjs` (a site before the script: `cd dist && find . -type f \( -name '*.png' -o -name '*.jp*g' -o -name '*.webp' -o -name '*.avif' \) | sed 's|^\.||' | while read f; do grep -rqF --include='*.html' --include='*.css' --include='*.js' --include='*.xml' --include='*.webmanifest' "$f" . || echo "ORPHAN: $f"; done`)

### seo-head-drift
- Symptom: two pages share a title and description, a page has a second hidden h1, a canonical or `og:url` names another URL, a share preview has no image, or a page is missing from the sitemap.
- Why it is silent: all of it lives in the head or in XML no browser shows, and the build has no opinion about any of it. Each of these shipped on a site in this lineage.
- Fix: let `deploy.yml` run `scripts/check-dist-seo.mjs` (kit releases after v0.6.0); a page meant to stay out of search carries `noindex` and is then skipped.
- Check: `bun run build >/dev/null && bun scripts/check-dist-seo.mjs`

### whatsapp-number-in-page
- Symptom: the WhatsApp button on one branch's page opens another branch's chat, or a number typed the local way (`08...`) opens an error page. This shipped on a site in this lineage.
- Why it is silent: the link is valid HTML and opens WhatsApp; only the person who receives the message, or nobody, knows it went to the wrong place.
- Fix: keep every number in one data file, in international form, and let a page name its contact by id. `use_whatsapp` does this: `src/data/whatsapp.json` holds the numbers and an unknown id lists every contact instead of picking one.
- Check: `grep -rnE "(wa\.me/|whatsapp\.com/send/?\?phone=|whatsapp://send/?\?phone=)(\+|%2B)?[0-9]" src --exclude='*.test.ts'`  (review: a number typed in a page)

### asset-name-with-at-sign
- Symptom: pages on Cloudflare load without their stylesheet. Its name holds an `@`, such as `index@_@astro.<hash>.css`, and the asset router answers with a redirect instead of the file.
- Why it is silent: the build is green and `astro preview` serves the file. Astro's own file names are safe; the `@` appears once a config sets `assetFileNames` with `[name]`, often only to rename images.
- Fix: remove the override, or give CSS a fixed name in it. Then load a page through `bun run preview:worker`, which uses Cloudflare's router.
- Check: `[ ! -d dist/_astro ] || find dist/_astro -name '*@*'` (after a build)

### off-scale-utility
- Symptom: a margin, text size or radius has no effect (`mt-7`, `text-sm`, `rounded-lg`), or a button ships with text at 2:1 on its fill.
- Why it is silent: once `global.css` clears a Tailwind namespace, a utility whose token does not exist generates no CSS and no warning. Contrast has no build check at all.
- Fix: let `deploy.yml` run `scripts/check-design.mjs` (kit releases after v0.7.0). It fails only when `global.css` has a `@contrast`, `@budget` or `@allow` line; before that it prints a report. Text over a photo still needs a person to look.
- Check: `bun scripts/check-design.mjs | grep -v "meet their contrast"`

### managed-path-through-symlink
- Symptom: `astro-kit update` merges the kit's change into the file a symlink points at, conflict markers included, or writes a new managed file through a symlinked directory to a place outside the repository that git never sees.
- Why it is silent: the update reports a clean merge or an added file; only the other file, or the directory outside the repo, changed. Kit versions up to v0.6.0 read and wrote through both.
- Fix: replace the symlink with a regular file or directory, or list the path in `excluded`. After v0.6.0 adopt refuses such a path before writing anything, and update skips it with an ATTENTION line.
- Check: `git ls-files -s | awk '$1=="120000"{print "REVIEW: symlink " $4}'`

### managed-file-ignored
- Symptom: a managed file the kit created (often under `.claude/`) exists on one machine and nowhere else; on another clone the next `astro-kit update` records it as deleted by the site and adds it to `excluded`, so it never updates again.
- Why it is silent: `git add -A` skips ignored files without a word, and the file works where it was created. After v0.6.0 adopt and update name each created file that `.gitignore` covers.
- Fix: un-ignore the path, or `git add -f` it, and commit; then remove it from `excluded` in `.astro-kit.yml` if an update already put it there.
- Check: `git ls-files --others --ignored --exclude-standard -- .claude .github scripts deploy public wrangler.jsonc | sed 's/^/NOT COMMITTED: /'`

### analytics-env-not-in-build
- Symptom: production ships without analytics, or with the wrong host, after a green build.
- Why it is silent: `${{ vars.X }}` is an empty string when the variable is not passed in the build step's `env:`, and an empty id means "off".
- Fix: pass every variable the code reads in `deploy.yml`, then assert in CI that a configured id appears in `dist/` and an unset one leaves no provider code.
- Check: `for v in $(grep -rhoE "\b(PUBLIC_)?(GA_MEASUREMENT_ID|CLARITY_PROJECT_ID|ANALYTICS_OFF)\b" src astro.config.mjs 2>/dev/null | sort -u); do grep -q "$v" .github/workflows/deploy.yml || echo "NOT PASSED TO BUILD: $v"; done`

### blank-id-semantics
- Symptom: a provider loads with a garbage id, or two dormant providers switch on in production.
- Why it is silent: unset gives `undefined`, CI gives `''`, and GitHub refuses a blank variable so people store whitespace or `none`; a configured id is the on switch, so a placeholder is a live provider.
- Fix: read every id as `(id ?? '').trim() !== ''`, keep whitespace as the only filler, never a visible placeholder, and lock it in a unit test.
- Check: `grep -rlE "clarity" src | xargs -r grep -lE "\.trim\(\)" | grep -q . || echo "AFFECTED: no provider file trims ids"`

### analytics-off-typed-boolean
- Symptom: the preview switch either fails validation on every preview or reads false and ships production ids.
- Why it is silent: CI emits `'1'` or the empty string, but Astro's boolean field coerces only `'true'`/`'false'`.
- Fix: declare it as a string field and compare with `=== '1'`.
- Check: `grep -rnE "ANALYTICS_OFF" astro.config.mjs src | grep -E "envField\.boolean"`

### dev-server-reports
- Symptom: a developer with real ids in `.env` sends localhost pageviews into production analytics after accepting the banner.
- Why it is silent: the banner works exactly as on production.
- Fix: suppress analytics whenever `import.meta.env.DEV` is true, with a subtractive-only opt-in variable to lift it.
- Check: `grep -rqE "import\.meta\.env\.DEV" src && grep -rqE "ANALYTICS_DEV" src || echo "AFFECTED: no DEV suppression with an opt-in"`

### paths-ignore-swallows-content
- Symptom: a commit that only edits Markdown content produces no workflow run and never deploys.
- Why it is silent: `**.md` in `paths-ignore` crosses directories, so it swallows `src/content/**.md` too; there is no red run to notice.
- Fix: anchor as `'*.md'`, and never list `wrangler.jsonc`, `_headers` or `_redirects` as ignored.
- Check: `grep -nE "^[[:space:]]*-.*\*\*\.md" .github/workflows/*.yml`

### workflow-value-unquoted
- Symptom: CI installs another bun than the one asked for (`1.10` becomes 1.1), or a command in the workflow runs without its end.
- Why it is silent: YAML reads an unquoted value before GitHub does. `1.10` is the number 1.1, and everything from a space and `#` on is a comment. The run can stay green. Only a colon and a space inside the command breaks the file with an error.
- Fix: quote the value. The managed `deploy.yml` quotes every answer in kit releases after v0.10.0, so run `astro-kit update`.
- Check: `grep -nE "bun-version: *[0-9]+\.[0-9]+ *$|^ *(- )?run: *[^\"'|> ].* #" .github/workflows/*.yml`

### sitemap-lastmod-shallow
- Symptom: every sitemap URL carries the deploy day as `lastmod`, teaching Google to ignore the field.
- Why it is silent: the default `fetch-depth: 1` makes every file look created by the one fetched commit; the values are plausible.
- Fix: check out with `fetch-depth: 0` (and `git fetch --unshallow` if a dashboard builder ever takes over).
- Check: `[ -f scripts/sitemap-lastmod.mjs ] && ! grep -qs "fetch-depth: 0" .github/workflows/deploy.yml && echo "AFFECTED: lastmod reads git but the clone is shallow"`

### sitemap-lastmod-migration
- Symptom: after a migration every article carries the same `lastmod`, the day its file was committed, and Google learns to ignore the field.
- Why it is silent: git is right about the file and wrong about the article. The dates look plausible, and the page itself shows the real one.
- Fix: name the front matter fields that hold the real dates: `date: [updatedDate, publishDate]` on that route in the `lastmod_routes` answer.
- Check: `cat dist/sitemap-[0-9]*.xml 2>/dev/null | grep -oE '<lastmod>[0-9-]{10}' | sort | uniq -c | awk '$1 > 5 {print "REVIEW: " $1 " pages share " $2}'`

### keystatic-spa-fallback
- Symptom: a hard reload on an admin sub-route lands on the 404 page, or the admin loses its place.
- Why it is silent: `/keystatic/* -> /keystatic/ 200` is rejected as an infinite loop while the deploy succeeds, and a redirect (rather than a 200 rewrite) changes the URL the admin router reads.
- Fix: use the two placeholder rules `/keystatic/:section` and `/keystatic/:section/*`, both to `/keystatic/` with 200, placed last.
- Check: `[ -d src/pages/keystatic ] && { grep -nE '^/keystatic/\*' public/_redirects; grep -qE '^/keystatic/:section' public/_redirects || echo "MISSING placeholder rules"; }`

### file-below-admin-fallback
- Symptom: a file the build writes below `/keystatic/` answers with the admin page on the deployed site.
- Why it is silent: `/keystatic/:section/*` in `public/_redirects` is a rewrite with status 200, and on Workers Static Assets it answers before the file does. `astro dev` and `bun run preview` do not read that rule, so there the file loads. Seen with `wrangler dev`.
- Fix: give the admin's own files another folder, such as `/admin-data/`, and disallow it in `robots.txt`.
- Check: `find dist/keystatic -type f ! -name index.html 2>/dev/null`  (review: any file it lists is hidden)

### upload-served-as-is
- Symptom: anyone can download the photo as the editor uploaded it, with the camera's data and sometimes the place in it.
- Why it is silent: every page shows the resized copy, which carries none of that. A list that reads `.src` of an image module, such as one for a photo picker, serves the original beside it, and a check that looks for unused images sees that the list names it. Found on one site in this lineage, in the first version of its photo library.
- Fix: list `(await getImage({ src: image, width, format: 'webp' })).src`, never `image.src`.
- Check: `grep -rnE "\.src\b" src/pages --include='*.json.ts' 2>/dev/null`  (review: each one reads a result of `getImage`, or an SVG)

### keystatic-admin-indexable
- Symptom: the admin shell can be crawled and indexed.
- Why it is silent: it is a static page like any other, and nothing marks it private.
- Fix: send `X-Robots-Tag: noindex, nofollow` for `/keystatic/*` in `_headers` and exclude it from the sitemap.
- Check: `[ -d src/pages/keystatic ] && { grep -A1 '^/keystatic' public/_headers | grep -q X-Robots-Tag || echo "AFFECTED: admin has no noindex header"; }`

### lab-route-in-sitemap
- Symptom: a design prototype (`/lab/a/`) is listed in `sitemap-0.xml` and gets indexed.
- Why it is silent: the spec gate reports a built lab route as APPROVAL, which only fails with `--production`, and a preview build that includes one looks normal.
- Fix: keep `/lab/` out of the sitemap filter in `astro.config.mjs` (new intake sites have the line), and never build a lab route on `main`.
- Check: `grep -ho '<loc>[^<]*/lab/[^<]*</loc>' dist/sitemap-*.xml 2>/dev/null; test -d spec && ! grep -q "startsWith('/lab/')" astro.config.mjs && echo "MISSING: no /lab/ filter in astro.config.mjs"`

### keystatic-extension-mismatch
- Symptom: the admin lists zero entries while the site renders them normally.
- Why it is silent: `src/content.config.ts` and the Keystatic config each declare the file extension and location, and nothing compares them.
- Fix: keep the two in agreement; entries with frontmatter plus body use a Markdown `contentField`, not `format: { data: 'yaml' }`.
- Check: `[ -f keystatic.config.ts ] && { grep -n "pattern" src/content.config.ts; grep -rn "path:" keystatic.config.ts keystatic 2>/dev/null; }`  (review: prints both sides, extensions must agree)

### schema-stricter-than-admin
- Symptom: one editor click in the admin fails the next production build, with no developer present and no diff explaining it.
- Why it is silent: Zod validates at build time, so a rule the admin can violate (an enum value, a cleared image that writes `null`) only shows when the build runs. The category list lives in several places and only the Zod one is loud.
- Fix: keep the schema permissive and the reader strict; use `.nullish()` for image fields; keep enum, admin options and defaults in one shared list.
- Check: `grep -nE "^[^/]*image\(\)" src/content.config.ts | grep -v nullish; grep -nE "^[^/]*(z\.enum|\.regex\(|\.url\()" src/content.config.ts`  (review: the second command lists every strict rule to compare with the admin fields)

### deploy-token-wrong-scope
- Symptom: deploy fails with an authentication error that reads like a Cloudflare outage, or lands in a different account than the domain's.
- Why it is silent: a leftover token scoped to Cache Purge passes any "is it set" check, and a cached `wrangler login` acts on whichever account it holds.
- Fix: add a credentials guard step that names the real cause, use an account API token with `Workers Scripts:Edit` on the account and `Workers Routes:Edit` on the site's domain (runbook step 2), and take the account id from the owner rather than `wrangler whoami`.
- Check: `grep -qE '\[ -[nz] .*(CF_|CLOUDFLARE)' .github/workflows/deploy.yml || echo "AFFECTED: no credentials guard"`

### deploy-from-branch
- Symptom: a manual workflow run on a feature branch puts unmerged work on the live Worker.
- Why it is silent: `workflow_dispatch` accepts any ref and the deploy step does not care.
- Fix: gate the production job on `github.ref == 'refs/heads/main'`.
- Check: `grep -q "refs/heads/main" .github/workflows/deploy.yml || echo "AFFECTED: no main-only condition on production deploy"`

### preview-url-pinned
- Symptom: the preview status and the run summary promise a URL that follows the branch but link one pinned to a single commit.
- Why it is silent: `wrangler versions upload` prints two `workers.dev` URLs, the versioned one first, and both work until the next push.
- Fix: match the alias URL by name, fall back to the versioned one, and sanitise the alias to `[a-z0-9-]`.
- Check: `grep -q 'preview-alias' .github/workflows/deploy.yml && { grep -q '\${ALIAS}-' .github/workflows/deploy.yml || echo "AFFECTED: preview URL is not matched by alias"; }`

### publish-date-field-unlisted
- Symptom: an entry dated for today stays unpublished until the next unrelated push, because the daily rebuild ran, found nothing due and skipped.
- Why it is silent: the due check reads only the fields `publish_date_fields` lists, so an entry dated by any other field (an event's start date, say) never counts, and a skipped run ends green with a notice.
- Fix: list every field the site publishes by in `publish_date_fields` (`astro-kit update --set publish_date_fields='[...]'`).
- Check: `[ -f scripts/publish-due.mjs ] && grep -rhoE --include='*.md*' --include='*.markdown' --include='*.y*ml' --include='*.json' "[A-Za-z_]+[\"']? *: *[\"']?[0-9]{4}-[0-9]{2}-[0-9]{2}" src | sed -E 's/^([A-Za-z_]+).*/\1/' | sort -u | while read -r k; do grep -q "\"$k\"" scripts/publish-due.mjs || echo "REVIEW: $k holds dates and is not in publish_date_fields"; done`

### keystatic-array-beside-image
- Symptom: an editor adds one item to a list in the admin and saves; the commit also deletes the entry's image fields and its Markdown body, with no error shown. Or the save is refused with "A path was requested for deletion which does not exist".
- Why it is silent: the editor sees only the change they made, the build passes with the fields gone, and a page renders without its image. Reported in Keystatic issue #1627 for Keystatic Cloud, on entries whose `fields.array` sat beside `fields.image` fields and a body; an array-only singleton in the same project saved cleanly.
- Fix: keep `fields.array` out of any entry that also has a `fields.image`, a `fields.file` or a content field. Move the list to its own singleton, or make the images a collection. Where a dropped field would ship, make the build fail on it.
- Check: `ls keystatic/groups/*.ts 2>/dev/null | xargs -r grep -lE "fields\.array" | xargs -r grep -lE "fields\.(image|file)|photo\(|contentField" | sed 's/^/REVIEW: an array and an image, file or body in /'`

### keystatic-markdown-body
- Symptom: a page shows `{% table %}` as text, or a Heading 1 in the body fails the next deploy with "2 h1 elements".
- Why it is silent: the Keystatic editor shows a proper table, but saves it as a Markdoc tag, and Astro prints that tag as raw text in a `.md` page. The build and every check pass. The heading is refused only in CI, after the save is a commit.
- Fix: give a `fields.markdoc` body saved as `.md` the options `table: false` and `heading: [2, 3]`, and let the layout print a body `h1` as `h2`, as `LegalLayout.astro` in new sites does: the heading option limits the menu, and a pasted `# Title` still saves. First remove saved tables, because the admin refuses to open a text that holds one once the option is off, and `check:data` does not notice. A body that needs tables uses `fields.mdx({ extension: 'md' })`.
- Check: `grep -rnE "^(\{%|#) " --include='*.md' src/content 2>/dev/null; grep -rnE "fields\.markdoc\(" keystatic 2>/dev/null`  (review: raw tags and Heading 1 lines already saved, and bodies whose options to read)

### keystatic-block-in-markdown
- Symptom: a ready-made block of the editor shows its marks as text, or the text after its first empty line stands outside it.
- Why it is silent: the editor shows the block as it should be, and saves it as a tag in a `.md` file. Markdown ends such a tag at an empty line, and reads the indented children of a `wrapper` as Markdown or as code. The build and every check pass.
- Fix: only blocks without children, whose attributes are texts on one line. `articleSection()` in `src/kit/admin-sections.ts` makes such a block and stores a text of several lines on one. The page finds the tags with `splitSections()`.
- Check: `grep -rnE "\b(wrapper|repeating)\(" keystatic 2>/dev/null`  (review: blocks with children in a body that is saved as `.md`)

### keystatic-url-without-scheme
- Symptom: a social icon or another link typed in the admin opens a 404 on the site itself.
- Why it is silent: `fields.url` accepts `instagram.com/acme`, which a browser reads as a path. The build passes, and the same value goes into the JSON-LD `sameAs`.
- Fix: use `fields.text` with a pattern that needs `https://`, and drop a value without it in the reader, as `src/lib/field-rules.ts` in new sites does.
- Check: `grep -rnE "fields\.url\(" keystatic keystatic.config.ts 2>/dev/null; grep -rnE "\"url\": *\"[^\"]" src/data 2>/dev/null | grep -vE "\"url\": *\"https?://"`

### keystatic-raised-by-dependabot
- Symptom: after a merged minor or patch update of `@keystatic/core`, a form in the admin is blank, or a panel or the links of a form are gone.
- Why it is silent: the build, the types and the data check do not open the admin, and the site itself renders as before. Parts of the kit hang on places in Keystatic's screen that it does not promise, and an error in one of them removed the whole form.
- Fix: `astro-kit update`. Dependabot then leaves `@keystatic/*` alone, `bun run check` asks for the version the kit was tested with, and `bun scripts/check-admin.mjs` opens every screen.
- Check: `[ ! -f keystatic.config.ts ] || grep -qs '"@keystatic/\*"' .github/dependabot.yml || echo "MISSING: Dependabot can raise @keystatic/core with nobody opening the admin"`

### keystatic-heavy-save
- Symptom: an editor saves an entry with camera originals, the admin shows a 504, and later the site has the entry twice.
- Why it is silent: the commit had landed despite the error. Seen on one site in this lineage with a save of about 29 MB through Keystatic Cloud; that the duplicate came from saving again is likely, not proven. A job that compresses photos after the commit runs too late to prevent it.
- Fix: use `photo()` from `src/kit/photo-field.ts` (kit releases after v0.7.0) for every photo field, so the browser shrinks the photo before the save. After an error on save, check the latest commits before saving again.
- Check: `grep -rnE "fields\.image\(" keystatic keystatic.config.ts 2>/dev/null; find src/assets src/content -type f -size +1000k 2>/dev/null | grep -iE "\.(jpe?g|png|webp|avif|heic|tiff?)$"`  (review: fields that upload originals, and photos already committed over 1 MB)

### uppercase-image-extension
- Symptom: a photo an editor uploaded as `IMG_0001.JPG` never shows on the page.
- Why it is silent: `import.meta.glob` matches case-sensitively, so `*.jpg` skips the file, the build stays green and the page renders without it.
- Fix: pass `caseSensitive: false` to the glob, and lowercase an extension before comparing it. `photo()` stores new uploads with a lowercase extension.
- Check: `find src/assets src/content -type f 2>/dev/null | grep -E "\.[a-z]*[A-Z][A-Za-z]*$" | grep -iE "\.(jpe?g|png|webp|avif|gif|svg)$"; grep -rnE "import\.meta\.glob.*(jpe?g|png|webp|avif)" src | grep -v "caseSensitive: false"`  (review: files that a lowercase glob misses, and globs that would miss them)

### keystatic-branch-unprefixed
- Symptom: an editor's Keystatic branch gets no preview, and the editor waits for a link that never comes.
- Why it is silent: `deploy.yml` runs only for `content/**`, and without `branchPrefix` Keystatic names a branch whatever the editor types. A push nothing listens to runs nothing, so there is no failed run to see.
- Fix: give the storage `branchPrefix: 'content/'` in `keystatic.config.ts`. It is a starter file, so `astro-kit update` never adds it to an existing site.
- Check: `[ -f keystatic.config.ts ] && grep -qE "kind: *'(cloud|github)'" keystatic.config.ts && { grep -qE "branchPrefix: *['\"]content/['\"]" keystatic.config.ts || echo "AFFECTED: Keystatic branches are not under content/, so they get no preview"; }`

### keystatic-preview-opens-live
- Symptom: an editor saves on a branch, presses Preview, and sees the old text, or a 404 for a new entry.
- Why it is silent: Keystatic opens a `previewUrl` such as `/blog/{slug}/` on the site the admin runs on, which is production. Nothing says that the page is not the one just saved.
- Fix: `previewUrl: branchPreview('/blog/{slug}/')`, from `src/kit/branch-preview.ts` (kit releases after v0.13.0), and `astro-kit update --set workers_subdomain=<account subdomain>`. A page of your own below `/keystatic/` cannot do this: the admin rules in `public/_redirects` win over a file, so it is never served.
- Check: `grep -rnE "previewUrl: *['\"]/" keystatic keystatic.config.ts 2>/dev/null; [ -f src/kit/branch-preview.ts ] && grep -qE "^ *workers_subdomain: *(''|\"\")? *$" .astro-kit.yml && echo "AFFECTED: workers_subdomain is empty, so no preview of a branch is linked"`

### admin-css-after-the-site
- Symptom: a rule for the admin in a stylesheet of the site's own stops working after `astro-kit update`, when the kit styles a class of the same name. All of the kit's begin with `admin-`.
- Why it is silent: both rules are valid and equally strong, so the one that loads last wins, and nothing opens the admin to look. The admin page imported `src/kit/admin.css` after `keystatic.config.ts`, which brings the site's stylesheet.
- Fix: `astro-kit update` (kit releases after v0.16.0). It moves the import in `src/pages/keystatic/[...params].astro`, a managed file, above all others. After a conflict there, keep that import once, in first place.
- Check: `f='src/pages/keystatic/[...params].astro'; [ ! -f "$f" ] || grep '^import ' "$f" | head -1 | grep -q 'kit/admin\.css' || grep -rlE "^import ['\"][^'\"]+\.css['\"]" keystatic keystatic.config.ts 2>/dev/null | sed 's/^/REVIEW: loads before the styles of the kit: /'`

### custom-domain-existing-dns
- Symptom: the trigger step fails with "already has externally managed DNS records", or a deploy from CI replaces the old DNS record and the old site is gone with no copy of the record, or, with no `routes` entry at all, the site is served only from `workers.dev`.
- Why it is silent: without an interactive terminal wrangler 4.177.0 sends `override_existing_dns_record: true` and asks nothing (read in its source, not tried on a real zone). When Cloudflare refuses instead, the upload and activation succeed, so production keeps serving the old origin. A zone route also restores the old origin on removal instead of erroring.
- Fix: declare only the canonical host in `routes` (`custom_domain: true`, or a zone route while the old record exists), check and export the zone's records before that merge (runbook step 5), and do apex redirects at the edge.
- Check: `grep -v '^[[:space:]]*//' wrangler.jsonc | grep -Eq '"(custom_domain|zone_name)"' || echo "NO routes entry: workers.dev only"`

### banner-in-head
- Symptom: Reject and Accept become tab stops one and two, ahead of the skip link.
- Why it is silent: a `<div>` in `<head>` makes the parser close the head implicitly and reparent the banner to the top of `<body>`; the page still looks right.
- Fix: render the banner after the footer; only scripts stay in `<head>`.
- Check: `for f in src/layouts/*.astro; do awk -v f="$f" '/<ConsentBanner/{b=NR} /<\/head>/{h=NR} END{if (b && h && b<h) print f": banner line "b" before </head> line "h}' "$f"; done`

### favicon-starter
- Symptom: the starter favicon (or none) shows in production tabs, and iOS finds no home-screen icon.
- Why it is silent: browsers request `/favicon.ico` by convention whatever the markup says, so an untouched default keeps being served.
- Fix: ship a real `favicon.ico` (16, 32 and 48 in one file), `apple-touch-icon.png` and a manifest at the root of `public/`, with a paper ground on home-screen icons.
- Check: `for f in favicon.ico apple-touch-icon.png site.webmanifest; do [ -f public/$f ] || echo "MISSING public/$f"; done; file public/favicon.ico | grep -q "3 icons" || echo "AFFECTED: favicon.ico is not a 16/32/48 icon"`

### legacy-head-dropped
- Symptom: after a rebuild the owner loses a Search Console property, shared links show a plain text card instead of the photo, or results lose the logo, the article date or the icon.
- Why it is silent: none of these tags shows on the page, the build is green, and Search Console keeps working until it next looks for the code.
- Fix: carry each one over from `audit/live/`; `SITE_VERIFICATION` in `src/lib/seo.ts` and `ORGANIZATION_IMAGES` in `src/lib/schema.ts` hold the site-wide ones.
- Check: `[ -f scripts/check-parity.mjs ] && bun scripts/check-parity.mjs --dist | grep -E '\[(legacy-head|verification|large-icon|share-image|structured-data)\]'`

### cf-email-in-copy
- Symptom: the new site prints `[email protected]` where the contact address should be.
- Why it is silent: Cloudflare email protection on the legacy site replaced every address with that text plus a script, an audit made before the kit fix copied the text into `audit/pages/`, and it reads like copy when moved into `spec/content/`.
- Fix: re-run `astro-kit audit`, which decodes the address, or take the address from the owner; never ship the placeholder.
- Check: `grep -rnE 'email.{0,10}protected|__cf_email__|data-cfemail|/cdn-cgi/l/email-protection' spec src 2>/dev/null`

### spec-seo-unsourced
- Symptom: an approved page ships a title, description or line the owner never wrote, quoted from the wrong lines of the narrative.
- Why it is silent: `source:` names lines but nothing compared them with the copy, so an offset of a few lines passed review twice in a pilot.
- Fix: correct the line numbers or the copy until the `sourced` report of `check-spec.mjs` is empty.
- Check: `bun scripts/check-spec.mjs 2>/dev/null | grep '\[sourced\]'`

### astro-virtual-import-top-level
- Symptom: CI goes red at the unit-test step, or unit tests cannot import the analytics module.
- Why it is silent: a top-level `astro:env` or `astro:content` import only exists inside the Astro runtime, so the failure is far from its cause.
- Fix: import lazily inside the function that needs it and keep the resolver pure.
- Check: `for t in $(find src -name '*.test.ts'); do grep -HnE "^import .*astro:(env|content)" "${t%.test.ts}.ts" 2>/dev/null; done`

### env-outside-schema
- Symptom: a variable reads `undefined` for months.
- Why it is silent: bare `import.meta.env.X` without a schema entry gives no error, whereas an `envField` entry fails the build when a required value is missing. `PUBLIC_` on a server-only value also inlines it into client bundles.
- Fix: declare every variable in the `astro:env` schema and prefix only what browser code imports.
- Check: `grep -q envField astro.config.mjs && grep -rnE "import\.meta\.env\.[A-Z_]+" src keystatic* --include=*.ts --include=*.tsx --include=*.astro | grep -vE "\.(DEV|PROD|MODE|BASE_URL|SITE|SSR)\b|:[0-9]+:[[:space:]]*(//|\*)"`

### public-value-as-secret
- Symptom: build logs print `***` where the canonical host should be, including in the assertion step that exists to show it.
- Why it is silent: GitHub masks secret values by substring match, and a public value stored as a secret masks everywhere.
- Fix: keep anything visible in View Source in Actions variables; only tokens are secrets.
- Check: `grep -noE "secrets\.[A-Z_]+" .github/workflows/deploy.yml | grep -vE "CLOUDFLARE|GITHUB_TOKEN"`

### astro-check-toolchain
- Symptom: `astro check` fails with "The TypeScript module loaded does not expose the programmatic API".
- Why it is silent: it reads like a broken install, not a version constraint.
- Fix: pin TypeScript to the 6.x range until `@astrojs/check` supports 7.
- Check: `jq -e '(.devDependencies.typescript // .dependencies.typescript // "0") | test("^[~^]?[0-6](\\.|$)")' package.json >/dev/null || echo "AFFECTED: TypeScript is 7 or newer"`

### wrangler-unpinned
- Symptom: CI deploys with a different wrangler than the one used locally, or a lockfile-frozen install fails late.
- Why it is silent: a wrangler run through `bunx` resolves whatever is newest unless it is recorded in `package.json` and the lockfile.
- Fix: add wrangler to `devDependencies`, commit the lockfile, and install with `--frozen-lockfile`.
- Check: `jq -e '.devDependencies.wrangler // .dependencies.wrangler' package.json >/dev/null || echo "AFFECTED: wrangler not in package.json"; grep -q frozen-lockfile .github/workflows/deploy.yml || echo "AFFECTED: install is not frozen"`

### dev-content-stale-after-restart
- Symptom: after `astro dev` restarts on a config change, content edits stop reaching the running server. Production builds stay correct.
- Why it is silent: the pages keep answering 200 with the old text and no error or warning is logged, so it reads as a stale page. Before Astro 7.3.6 the content layer got the Vite watcher only once at startup; the restart closes that watcher and the glob loader stays on it (withastro/astro#18251). The restart is easy to cause by accident: `configRE` matches any path ending in `astro.config.*` and Vite watches the project root, ignored paths included, so adding or removing a worktree under `.claude/worktrees/` is enough, as is a merge that changes the config.
- Fix: run Astro 7.3.6 or newer. `package.json` is a starter file, so `astro-kit update` does not raise it; bump `astro` in the site by hand and commit `bun.lock`. On an older Astro, press `s` then Enter in the dev terminal to sync the content layer, or restart dev.
- Check: `v=$(grep -oE '"astro": \["astro@[0-9.]+' bun.lock | sed 's/.*@//'); [ "$(printf '7.3.6\n%s\n' "$v" | sort -V | head -1)" = 7.3.6 ] || echo "AFFECTED: bun.lock resolves astro to ${v:-nothing}, older than 7.3.6"`
