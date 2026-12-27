// The dist image guard, the dist SEO lint, the image-pipeline rule and
// dependency advisories. Renders a real site, writes a fixture dist/ over it and runs the managed scripts.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import YAML from 'yaml';
import { isStarter, loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const kit = loadKit(ROOT);
const temps: string[] = [];
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const render = (given: Record<string, unknown> = {}) => renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);
const text = (files: ReturnType<typeof render>, path: string) => files.get(path)?.data.toString('utf8') ?? '';

function put(dir: string, files: Record<string, string>) {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
}

/** A rendered default site with only the two dist scripts needed; dist/ is written by each test. */
function site(dist: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-dist-')));
  temps.push(dir);
  const files = render();
  for (const p of ['scripts/check-dist-assets.mjs', 'scripts/check-dist-seo.mjs']) put(dir, { [p]: text(files, p) });
  put(dir, Object.fromEntries(Object.entries(dist).map(([p, c]) => [`dist/${p}`, c])));
  return dir;
}

const run = (dir: string, script: string) => {
  const r = Bun.spawnSync(['bun', join(dir, 'scripts', script)], { cwd: dir, env: { PATH: process.env.PATH ?? '' }, stdin: 'ignore' });
  return { code: r.exitCode ?? -1, out: r.stdout.toString() + r.stderr.toString() };
};

const HOST = 'https://www.example.test';
type Page = { title?: string; description?: string; canonical?: string | null; ogUrl?: string; ogImage?: string | null; h1?: number; robots?: string; body?: string };
function page(path: string, p: Page = {}): string {
  const canonical = p.canonical === undefined ? `${HOST}${path}` : p.canonical;
  const head = [
    `<title>${p.title ?? `Title of ${path}`}</title>`,
    `<meta name="description" content="${p.description ?? `About ${path}, in one line.`}">`,
    canonical === null ? '' : `<link rel="canonical" href="${canonical}">`,
    `<meta name="robots" content="${p.robots ?? 'index, follow'}">`,
    `<meta property="og:title" content="t"><meta property="og:description" content="d">`,
    `<meta property="og:url" content="${p.ogUrl ?? canonical ?? ''}">`,
    p.ogImage === null ? '' : `<meta property="og:image" content="${p.ogImage ?? `${HOST}/open-graph/home.png`}">`,
  ].join('');
  return `<!doctype html><html><head>${head}</head><body>${'<h1>H</h1>'.repeat(p.h1 ?? 1)}${p.body ?? ''}</body></html>`;
}
const sitemap = (paths: string[]) => `<?xml version="1.0"?><urlset>${paths.map((p) => `<url><loc>${HOST}${p}</loc></url>`).join('')}</urlset>`;

/** Two indexable pages, a noindex 404, a sitemap and the images they reference. */
const CLEAN: Record<string, string> = {
  'index.html': page('/', { body: '<img src="/_astro/hero.Ab12.webp"><link rel="manifest" href="/site.webmanifest">' }),
  'contact/index.html': page('/contact/'),
  '404.html': page('/404/', { robots: 'noindex, nofollow', canonical: null, title: 'Title of /' }),
  'sitemap-index.xml': '<sitemapindex></sitemapindex>',
  'sitemap-0.xml': sitemap(['/', '/contact/']),
  'site.webmanifest': '{"icons":[{"src":"/icon-192.png"}]}',
  '_astro/hero.Ab12.webp': 'img',
  '_astro/Layout.css': '.a{background:url(bg.Cd34.avif)}',
  '_astro/bg.Cd34.avif': 'img',
  'open-graph/home.png': 'img',
  'icon-192.png': 'img',
  'favicon.ico': 'img',
  '_headers': '/icon-192.png\n  Cache-Control: max-age=86400\n',
};

describe('check-dist-assets', () => {
  test('a dist whose every image is referenced passes', () => {
    const r = run(site(CLEAN), 'check-dist-assets.mjs');
    expect(r.out).toContain('all 5 image(s) in dist/ are referenced');
    expect(r.code).toBe(0);
  });

  test('an orphan image fails, and a mention in _headers does not count as a reference', () => {
    const r = run(site({ ...CLEAN, '_astro/hero-original.jpg': 'raw', 'open-graph/old.png': 'card', '_headers': '/open-graph/old.png\n' }), 'check-dist-assets.mjs');
    expect(r.code).toBe(1);
    expect(r.out).toContain('2 image(s) in dist/');
    expect(r.out).toContain('  _astro/hero-original.jpg');
    expect(r.out).toContain('  open-graph/old.png');
  });

  test('a missing dist/ cannot run', () => {
    const dir = site({});
    rmSync(join(dir, 'dist'), { recursive: true, force: true });
    expect(run(dir, 'check-dist-assets.mjs').code).toBe(2);
  });
});

describe('check-dist-seo', () => {
  test('a consistent dist passes and skips noindex pages', () => {
    const r = run(site(CLEAN), 'check-dist-seo.mjs');
    expect(r.out).toContain('2 indexable page(s) and the sitemap are consistent');
    expect(r.code).toBe(0);
  });

  const cases: [string, Record<string, string>, string][] = [
    ['a duplicated title', { 'contact/index.html': page('/contact/', { title: 'Title of /' }) }, '/, /contact/: share the title "Title of /"'],
    ['a duplicated description', { 'contact/index.html': page('/contact/', { description: 'About /, in one line.' }) }, 'share the description'],
    ['a description over 160 characters', { 'contact/index.html': page('/contact/', { description: 'x'.repeat(161) }) }, '/contact/: the description is 161 characters'],
    ['a missing canonical', { 'contact/index.html': page('/contact/', { canonical: null }) }, '/contact/: 0 canonical links'],
    ['a canonical without the slash', { 'contact/index.html': page('/contact/', { canonical: `${HOST}/contact` }) }, 'has no trailing slash'],
    ['a relative canonical', { 'contact/index.html': page('/contact/', { canonical: '/contact/' }) }, 'is not an absolute http(s) URL'],
    ['og:url that differs from the canonical', { 'contact/index.html': page('/contact/', { ogUrl: `${HOST}/` }) }, '/contact/: og:url'],
    ['a missing og:image', { 'contact/index.html': page('/contact/', { ogImage: null }) }, '/contact/: og:image is missing'],
    ['a second h1', { 'contact/index.html': page('/contact/', { h1: 2 }) }, '/contact/: 2 h1 elements'],
    ['an indexable page missing from the sitemap', { 'sitemap-0.xml': sitemap(['/']) }, `/contact/: its canonical ${HOST}/contact/ is not in the sitemap`],
    ['a sitemap entry for a noindex page', { 'sitemap-0.xml': sitemap(['/', '/contact/', '/404/']) }, `sitemap: ${HOST}/404/ is listed`],
  ];
  for (const [name, change, message] of cases) {
    test(`fails on ${name}`, () => {
      const r = run(site({ ...CLEAN, ...change }), 'check-dist-seo.mjs');
      expect(r.out).toContain(message);
      expect(r.code).toBe(1);
    });
  }

  test('a > or a stray apostrophe in an attribute does not hide the rest of the tag', () => {
    const head = { title: 'Prices > plans', description: "Prices > plans, and what's in <each>" };
    const r = run(site({ ...CLEAN, 'contact/index.html': page('/contact/', head).replace('<head>', "<head><meta name=x content=it's>") }), 'check-dist-seo.mjs');
    expect(r.out).toContain('2 indexable page(s)');
    expect(r.code).toBe(0);
  });

  test('the admin form and the site_description question allow exactly what the check allows', () => {
    const files = render();
    const max = Number(/const MAX_DESCRIPTION = (\d+);/.exec(text(files, 'scripts/check-dist-seo.mjs'))?.[1]);
    expect(max).toBeGreaterThan(0);
    const field = /defaultDescription: counted\(\s*fields\.text\(\{([\s\S]*?)\n {12}\}\)/.exec(text(files, 'keystatic/groups/settings.ts'))?.[1] ?? '';
    expect(field).toContain(`length: { max: ${max} }`);
    expect(field).toContain(`${max} is the hard limit here`);
    expect(text(files, 'keystatic/groups/contact.ts')).toContain(`isRequired: true, length: { max: ${max} }`);
    expect(() => render({ site_description: 'x'.repeat(max) })).not.toThrow();
    expect(() => render({ site_description: 'x'.repeat(max + 1) })).toThrow(`Keep it to ${max} characters or fewer`);
  });

  test('a missing sitemap index fails', () => {
    const { 'sitemap-index.xml': _, ...rest } = CLEAN;
    const r = run(site(rest), 'check-dist-seo.mjs');
    expect(r.code).toBe(1);
    expect(r.out).toContain('/sitemap-index.xml: missing');
  });
});

describe('the dist checks, the image rule and advisories ship as managed files', () => {
  const variants = [{}, { use_keystatic: false, use_analytics: false, use_web3forms: false }, { intake: 'new' }];

  test('deploy.yml runs both dist checks after the build in every variant', () => {
    for (const given of variants) {
      const wf = text(render(given), '.github/workflows/deploy.yml');
      const build = wf.indexOf('- run: "bun run build"');
      expect(build).toBeGreaterThan(0);
      expect(wf.indexOf('run: bun scripts/check-dist-assets.mjs')).toBeGreaterThan(build);
      expect(wf.indexOf('run: bun scripts/check-dist-seo.mjs')).toBeGreaterThan(build);
    }
  });

  test('the image-pipeline rule is managed, path-scoped and names the guard', () => {
    const path = '.claude/rules/image-pipeline.md';
    expect(isStarter(kit, path)).toBe(false);
    for (const given of variants) {
      const rule = text(render(given), path);
      const front = YAML.parse(/^---\n([\s\S]*?)\n---/.exec(rule)?.[1] ?? '');
      expect(front.paths).toContain('public/**');
      expect(rule).toContain('scripts/check-dist-assets.mjs');
    }
    expect(text(render(), 'AGENTS.md')).toContain('.claude/rules/image-pipeline.md');
  });

  test('dependabot covers bun as well as github-actions, and advisories have a local command', () => {
    const files = render();
    const dep = YAML.parse(text(files, '.github/dependabot.yml'));
    expect(dep.updates.map((u: { 'package-ecosystem': string }) => u['package-ecosystem'])).toEqual(['github-actions', 'bun']);
    const pkg = JSON.parse(text(files, 'package.json'));
    expect(pkg.scripts['audit:deps']).toBe('bun audit --audit-level=high');
    // A managed file reaches sites whose package.json has the old script name, so it names neither.
    expect(text(files, '.github/dependabot.yml')).not.toContain('bun run audit');
    expect(pkg.scripts.check).not.toContain('audit');
    expect(text(files, 'scripts/doctor.mjs')).toContain("skip('dependency-advisories'");
    for (const p of ['scripts/check-dist-assets.mjs', 'scripts/check-dist-seo.mjs', '.github/dependabot.yml']) expect(isStarter(kit, p)).toBe(false);
  });
});
