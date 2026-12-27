#!/usr/bin/env bun
// Fails when dist/ ships an image that nothing in the build references.
//
// Managed by astro-kit. A raw image reaches dist/ silently: a property read on
// an image module outside the pipeline copies the original, an eager glob pulls
// in every file it matches, and an Open Graph card can be generated for a route
// no page points at. The page still looks right, so only the bytes on the CDN
// show it. The check is reference-based, never extension-based: an image counts
// as used when its root path appears in a page, a stylesheet, a script, the web
// manifest or a sitemap.
//
//   bun scripts/check-dist-assets.mjs [--dist <dir>]
//   exit 0 every image is referenced, 1 an orphan ships, 2 cannot run
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const at = args.indexOf('--dist');
const DIST = join(ROOT, at >= 0 ? args[at + 1] ?? '' : 'dist');

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?)$/i;
// Files a browser references: _headers and _redirects are read by Cloudflare, never by a page.
const REFERRER = /\.(html?|css|m?js|json|webmanifest|xml|txt)$/i;
const NOT_A_REFERRER = new Set(['_headers', '_redirects']);
// A browser asks for these by convention, whether or not a page names them.
const IMPLICIT = new Set(['favicon.ico', 'apple-touch-icon.png']);

if (!existsSync(DIST) || !statSync(DIST).isDirectory()) {
  console.error(`check-dist-assets: ${relative(ROOT, DIST) || DIST} not found. Run the build first.`);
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

const files = walk(DIST);
const images = files.filter((f) => IMAGE.test(f));
const corpus = files
  .filter((f) => REFERRER.test(f) && !NOT_A_REFERRER.has(f))
  .map((f) => readFileSync(join(DIST, f), 'utf8'))
  .join('\n');

const used = (img) => {
  if (IMPLICIT.has(img)) return true;
  const path = `/${img}`;
  if (corpus.includes(path) || corpus.includes(encodeURI(path))) return true;
  // A fingerprinted file under _astro/ is unique by name, and a stylesheet may name it relatively.
  return img.startsWith('_astro/') && corpus.includes(img.slice(img.lastIndexOf('/') + 1));
};

const orphans = images.filter((i) => !used(i));
if (orphans.length) {
  const bytes = orphans.reduce((n, f) => n + statSync(join(DIST, f)).size, 0);
  console.error(`check-dist-assets: ${orphans.length} image(s) in dist/ that no page, stylesheet, script, manifest or sitemap references (${Math.round(bytes / 1024)} KB):`);
  for (const o of orphans) console.error(`  ${o}`);
  console.error('Find what copied each one: an image module read outside <Image>/getImage, an eager glob, a file left in public/, or an OG card for a route no page links. See .claude/rules/image-pipeline.md.');
  process.exit(1);
}
console.log(`check-dist-assets: all ${images.length} image(s) in dist/ are referenced.`);
