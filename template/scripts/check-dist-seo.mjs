#!/usr/bin/env bun
// Lints the head of every built page and the sitemap, on dist/ after the build.
//
// Managed by astro-kit. Every rule here once shipped wrong on a site in this
// lineage with a green build: two pages with the same title and description, a
// second hidden h1, a canonical on the wrong host, a share preview with no
// image, a page missing from the sitemap. None of it shows in a browser.
//
// An indexable page (no robots noindex) must carry exactly one non-empty title,
// a description of at most 160 characters, an absolute canonical ending in a
// slash, og:title, og:description, og:image and an og:url equal to the
// canonical, and exactly one h1. Titles and descriptions are unique across
// indexable pages. The sitemap lists every indexable page's canonical and
// nothing else. A noindex page (404, drafts, the admin) is skipped.
//
//   bun scripts/check-dist-seo.mjs [--dist <dir>]
//   exit 0 clean, 1 a rule fails, 2 cannot run
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const at = args.indexOf('--dist');
const DIST = join(ROOT, at >= 0 ? args[at + 1] ?? '' : 'dist');
const MAX_DESCRIPTION = 160;

if (!existsSync(DIST) || !statSync(DIST).isDirectory()) {
  console.error(`check-dist-seo: ${relative(ROOT, DIST) || DIST} not found. Run the build first.`);
  process.exit(2);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else out.push(relative(DIST, abs).split(sep).join('/'));
  }
  return out;
}

const decode = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The attributes of one start tag, names lowercased, values decoded. */
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

// A `>` inside a quoted value does not end the tag.
const tags = (html, name) => (html.match(new RegExp(`<${name}\\b(?:=\\s*"[^"]*"|=\\s*'[^']*'|[^>])*>`, 'gi')) ?? []).map(attrs);
const metaBy = (html, key, value) => tags(html, 'meta').filter((a) => (a[key] ?? '').toLowerCase() === value);
const route = (file) => `/${file.replace(/(^|\/)index\.html$/, '$1')}`;

const problems = [];
const fail = (where, msg) => problems.push(`${where}: ${msg}`);

const pages = [];
for (const file of walk(DIST).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(join(DIST, file), 'utf8');
  const robots = metaBy(html, 'name', 'robots').map((a) => a.content ?? '').join(',');
  if (/noindex/i.test(robots)) continue;
  const where = route(file);
  const titles = [...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => decode(m[1]).trim());
  if (titles.length !== 1) fail(where, `${titles.length} <title> elements; a page has exactly one`);
  else if (!titles[0]) fail(where, 'the <title> is empty');

  const descs = metaBy(html, 'name', 'description').map((a) => (a.content ?? '').trim());
  if (descs.length !== 1) fail(where, `${descs.length} meta descriptions; a page has exactly one`);
  else if (!descs[0]) fail(where, 'the meta description is empty');
  else if (descs[0].length > MAX_DESCRIPTION) fail(where, `the description is ${descs[0].length} characters; search results cut it after about ${MAX_DESCRIPTION}`);

  const canon = tags(html, 'link').filter((a) => (a.rel ?? '').toLowerCase().split(/\s+/).includes('canonical')).map((a) => a.href ?? '');
  let canonical = null;
  if (canon.length !== 1) fail(where, `${canon.length} canonical links; an indexable page has exactly one`);
  else {
    try {
      const u = new URL(canon[0]);
      if (!/^https?:$/.test(u.protocol)) throw new Error();
      canonical = u.href;
      if (!u.pathname.endsWith('/')) fail(where, `the canonical ${canon[0]} has no trailing slash; Workers answers that form with a redirect`);
    } catch {
      fail(where, `the canonical "${canon[0]}" is not an absolute http(s) URL`);
    }
  }

  for (const p of ['og:title', 'og:description', 'og:image', 'og:url']) {
    const v = metaBy(html, 'property', p).map((a) => (a.content ?? '').trim());
    if (!v.length || !v[0]) fail(where, `${p} is missing; a share preview falls back to whatever the platform guesses`);
  }
  const ogUrl = metaBy(html, 'property', 'og:url')[0]?.content;
  if (canonical && ogUrl && ogUrl !== canonical) fail(where, `og:url ${ogUrl} differs from the canonical ${canonical}`);

  const h1 = (html.match(/<h1\b/gi) ?? []).length;
  if (h1 !== 1) fail(where, `${h1} h1 elements; a page has exactly one, a visually hidden one included`);

  pages.push({ where, title: titles[0] ?? '', description: descs[0] ?? '', canonical });
}

for (const key of ['title', 'description']) {
  const seen = new Map();
  for (const p of pages) if (p[key]) seen.set(p[key], [...(seen.get(p[key]) ?? []), p.where]);
  for (const [v, where] of seen) if (where.length > 1) fail([...where].sort().join(', '), `share the ${key} "${v.slice(0, 70)}". Give each page its own, for a fixed route in ROUTE_SEO in src/lib/seo.ts`);
}

// --- sitemap ----------------------------------------------------------------
const maps = walk(DIST).filter((f) => /^sitemap-(?!index).*\.xml$/.test(f));
if (!existsSync(join(DIST, 'sitemap-index.xml'))) fail('/sitemap-index.xml', 'missing; @astrojs/sitemap writes it, so the integration is off or the build failed');
else {
  const locs = new Set(maps.flatMap((f) => [...readFileSync(join(DIST, f), 'utf8').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decode(m[1]))));
  const canonicals = new Set(pages.map((p) => p.canonical).filter(Boolean));
  for (const p of pages) if (p.canonical && !locs.has(p.canonical)) fail(p.where, `its canonical ${p.canonical} is not in the sitemap`);
  for (const loc of locs) if (!canonicals.has(loc)) fail('sitemap', `${loc} is listed but no indexable page has it as canonical (a noindex page, a missing page, or another host)`);
}

if (problems.length) {
  console.error(`check-dist-seo: ${problems.length} problem(s) in ${relative(ROOT, DIST) || 'dist'}:`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`check-dist-seo: ${pages.length} indexable page(s) and the sitemap are consistent.`);
