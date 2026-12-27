import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attentionOf, checkMap, runAudit, type AuditFile, type AuditUrl } from '../../src/intake/audit.ts';
import { HostPool } from '../../src/intake/polite.ts';
import { failure } from '../failure.ts';
import { startFixture, type Fixture } from './fixture-server.ts';

let fx: Fixture;
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'astro-kit-audit-'));
  dirs.push(d);
  return d;
};
const quiet = () => {};
const audit = (out: string, o: Partial<Parameters<typeof runAudit>[0]> = {}) =>
  runAudit({ origin: fx.origin, out, cwd: out, maxPages: 300, capture: 0, include: [], exclude: [], pool: new HostPool(0), log: quiet, ...o });
const read = (d: string, f: string) => readFileSync(join(d, f), 'utf8');

beforeAll(() => {
  fx = startFixture({ delayMs: 15 });
});
afterAll(() => {
  fx.stop();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('audit inventory', () => {
  let out: string;
  let file: AuditFile;
  let hitsBefore: number;
  beforeAll(async () => {
    out = tmp();
    hitsBefore = fx.hits.length;
    file = (await audit(out)).file;
  });
  const url = (p: string) => file.urls.find((u) => u.path === p)!;

  test('finds pages from the sitemap index and from links, with sources and lastmod', () => {
    for (const p of ['/', '/about', '/services/', '/contact', '/team', '/p/1', '/p/6']) expect(url(p)?.kind).toBe('page');
    expect(url('/about').lastmod).toBe('2026-02-01');
    expect(url('/about').sources).toContain('sitemap:/sitemap-pages.xml');
    expect(url('/blog/post-1').kind).toBe('page');
    expect(url('/blog/post-1').sources.every((s) => s.startsWith('link:'))).toBe(true);
    expect(url('/sitemap.xml').kind).toBe('sitemap');
    expect(url('/sitemap-pages.xml').kind).toBe('sitemap');
    expect(existsSync(join(out, 'sitemaps', 'sitemap-pages.xml'))).toBe(true);
    expect(read(out, 'robots.txt')).toContain('Disallow: /private/');
  });

  test('records redirects without following them, broken links, documents and feeds', () => {
    expect(url('/old-page')).toMatchObject({ kind: 'redirect', status: 301, location: '/about', fetched: true });
    expect(url('/missing')).toMatchObject({ kind: 'error', status: 404 });
    expect(url('/files/brochure.pdf')).toMatchObject({ kind: 'file', fetched: false, status: null });
    expect(url('/feed/').kind).toBe('feed');
  });

  test('never requests admin, robots-disallowed, logout or query URLs', () => {
    const asked = fx.hits.slice(hitsBefore).map((h) => h.path);
    for (const bad of ['/wp-admin/options.php', '/private/secret', '/logout?action=logout', '/search?s=fixture', '/files/brochure.pdf']) {
      expect(asked).not.toContain(bad);
    }
    expect(url('/wp-admin/options.php').kind).toBe('disallowed');
    expect(url('/private/secret').kind).toBe('disallowed');
    expect(url('/search?s=fixture').kind).toBe('query');
  });

  test('sends the kit user agent and never has more than 2 requests in flight', () => {
    const mine = fx.hits.slice(hitsBefore);
    expect(mine.length).toBeGreaterThan(10);
    expect(mine.every((h) => /^astro-kit\/\S+ \(\+site rebuild inventory\)$/.test(h.ua))).toBe(true);
    expect(fx.maxInFlight()).toBeLessThanOrEqual(2);
  });

  test('reads forms with enctype and never stores hidden values', () => {
    const forms = url('/contact').forms!;
    expect(forms).toHaveLength(2);
    expect(forms[0]).toMatchObject({ index: 0, id: 'apply', method: 'post', enctype: 'multipart/form-data', postsTo: 'same-origin' });
    expect(forms[0].action).toBe(`${fx.origin}/apply`);
    const f = Object.fromEntries(forms[0].fields.map((x) => [x.name, x]));
    expect(f.fullname).toMatchObject({ type: 'text', required: true, label: 'Full name' });
    expect(f.email).toMatchObject({ type: 'email', required: true, label: 'Email address' });
    expect(f.topic).toMatchObject({ type: 'select', options: ['Sales', 'Support'] });
    expect(f.cv.type).toBe('file');
    expect(f.via).toMatchObject({ type: 'radio', options: ['phone', 'email'], label: 'Contact by' });
    expect(f.message.label).toBe('Your message');
    expect(f._wpnonce).toEqual({ name: '_wpnonce', type: 'hidden', required: false, label: null });
    expect(readFileSync(join(out, 'urls.json'), 'utf8')).not.toContain('SECRET123');
    expect(forms[1]).toMatchObject({ postsTo: 'third-party', postsToHost: 'forms.example.net', purpose: 'newsletter' });
    expect(read(out, 'MANIFEST.md')).toMatch(/Forms that need a decision[\s\S]*\/contact#0[\s\S]*file input/);
  });

  test('names an input without a name attribute from its binding or id and finds the submit handler', () => {
    const [lw, js] = url('/kontak').forms!;
    expect(lw).toMatchObject({ handler: 'livewire', method: 'post', postsTo: 'same-origin' });
    const f = Object.fromEntries(lw.fields.map((x) => [x.name, x]));
    expect(Object.keys(f).sort()).toEqual(['agree', 'email', 'message', 'name', 'token']);
    expect(f.name).toMatchObject({ type: 'text', required: true, label: 'Nama', nameFrom: 'wire:model' });
    expect(f.email).toMatchObject({ type: 'email', required: true, nameFrom: 'wire:model' });
    expect(f.message).toMatchObject({ type: 'textarea', nameFrom: 'wire:model' });
    expect(f.agree).toMatchObject({ type: 'checkbox', required: true, nameFrom: 'id' });
    expect(f.token).toEqual({ name: 'token', type: 'hidden', required: false, label: null, nameFrom: 'wire:model' });
    expect(js).toMatchObject({ handler: 'js', postsTo: 'none' });
    expect(js.fields[0]).toEqual({ name: 'q', type: 'text', required: false, label: null });
    expect(url('/contact').forms!.map((x) => x.handler)).toEqual(['native', 'native']);
    expect(readFileSync(join(out, 'urls.json'), 'utf8')).not.toContain('SECRET456');
    const manifest = read(out, 'MANIFEST.md');
    const section = /## Forms that need a decision([\s\S]*?)## All forms/.exec(manifest)![1];
    expect(section).toContain('/kontak#0');
    expect(section).toMatch(/\/kontak#1[^\n]*submits through JS; the action attribute is not where data goes/);
  });

  test('measures trackers and the slash shape', () => {
    expect(file.trackers.map((t) => t.kind)).toContain('ga4');
    expect(file.urlShape.canonical).toBe('mixed');
    expect(file.urlShape.other).toBe('redirect');
    expect(file.urlShape.samples.length).toBeGreaterThan(0);
  });

  test('writes live html and pages in spec/content format', () => {
    expect(url('/about').html).toBe('live/about.html');
    expect(existsSync(join(out, 'live', 'about.html'))).toBe(true);
    expect(existsSync(join(out, 'live', 'blog', 'post-1.html'))).toBe(true);
    const md = read(out, 'pages/about.md');
    expect(md).toContain('status: draft');
    expect(md).toContain('title: "About | Fixture Studio"');
    expect(md).toContain('description: "About the fixture."');
    expect(md.match(/^## .+$/gm)).toEqual(['## hero', '## our-story', '## our-story-2', '## numbers']);
    expect(md).toContain('<!-- h1 -->\nAbout us');
    expect(md).toContain('<!-- h2 -->\nOur story');
    expect(md).toContain('| Year | Sites |');
    expect(md).not.toContain('footer text');
    expect(read(out, 'pages/blog/post-1.md')).toContain('First post');
  });

  test('merges url-map.md with sensible defaults', () => {
    const map = read(out, 'url-map.md');
    const row = (p: string) => new RegExp(`^\\| \`${p.replace(/[/.]/g, '\\$&')}\` \\|.*$`, 'm').exec(map)?.[0] ?? '';
    expect(row('/about')).toMatch(/\| 200 \| keep \| `\/about\/` \|/);
    expect(row('/old-page')).toMatch(/\| 301 \| redirect \| `\/about\/` \| kit:legacy-301 \|/);
    expect(row('/sitemap.xml')).toMatch(/redirect \| `\/sitemap-index.xml` \| kit:sitemap/);
    expect(row('/files/brochure.pdf')).toMatch(/\| - \| pending \|/);
    expect(row('/missing')).toBe('');
    expect(row('/wp-admin/options.php')).toBe('');
  });
});

describe('audit limits and re-runs', () => {
  test('respects --max-pages, still inventories the sitemap, and reports truncation', async () => {
    const out = tmp();
    const r = await audit(out, { maxPages: 3 });
    expect(r.truncated).toBe(true);
    expect(r.file.crawl).toMatchObject({ fetched: 3, truncated: true, maxPages: 3 });
    expect(r.file.urls.filter((u) => u.fetched && u.kind !== 'sitemap')).toHaveLength(3);
    const p6 = r.file.urls.find((u) => u.path === '/p/6')!;
    expect(p6).toMatchObject({ kind: 'page', fetched: false, status: null });
    expect(existsSync(join(out, 'live', 'p', '6.html'))).toBe(false);
    // Six pages are not a collection, so an unfetched one waits for a decision instead of defaulting to keep.
    expect(read(out, 'url-map.md')).toMatch(/`\/p\/6` \| - \| pending \|  \| kit:unfetched \|/);
  });

  test('a truncated manifest says its lists are partial, and a link-only page past the cap still gets a row', async () => {
    const out = tmp();
    const r = await audit(out, { maxPages: 2 });
    expect(r.file.urls.filter((u) => u.kind === 'page' && !u.fetched).length).toBeGreaterThan(5);
    const manifest = read(out, 'MANIFEST.md');
    for (const heading of ['Redirects', 'Found only by links', 'Forms that need a decision']) {
      const body = new RegExp(`## ${heading}\\n([\\s\\S]*?)\\n## `).exec(manifest)![1];
      expect(body).toMatch(/_partial: \d+ inventoried URLs were not fetched, so this list is incomplete\. See url-map\.md rows with decision kit:unfetched\._/);
    }
    expect(manifest).toMatch(/## Redirects[\s\S]*_none among the 2 fetched pages_/);
    expect(manifest).toMatch(/Found only by links\n\n_partial[^\n]*\n\n\| path \| found on \|[\s\S]*`\/blog\/post-1`/);
    const linkOnly = r.file.urls.find((u) => u.path === '/blog/post-1')!;
    expect(linkOnly).toMatchObject({ kind: 'page', fetched: false });
    expect(linkOnly.sources[0]).toBe('link:/');
    expect(read(out, 'url-map.md')).toMatch(/`\/blog\/post-1` \| - \| pending \|  \| kit:unfetched \|/);
  });

  test('a complete crawl keeps the plain _none_ and no partial note', async () => {
    const out = tmp();
    await audit(out, { include: ['/team'] });
    expect(read(out, 'MANIFEST.md')).not.toContain('_partial:');
  });

  test('--exclude skips fetching but keeps the path in urls.json and url-map.md; --include limits discovery', async () => {
    const out = tmp();
    const before = fx.hits.length;
    const r = await audit(out, { exclude: ['/p/', '/blog'] });
    const asked = fx.hits.slice(before).map((h) => h.path);
    expect(asked.some((p) => p.startsWith('/p/') || p.startsWith('/blog'))).toBe(false);
    const p1 = r.file.urls.find((u) => u.path === '/p/1')!;
    expect(p1).toMatchObject({ kind: 'page', fetched: false, excluded: true, status: null });
    expect(r.file.urls.find((u) => u.path === '/blog/post-1')).toMatchObject({ fetched: false, excluded: true });
    // Skipped on purpose, so the crawl is not truncated by it.
    expect(r.truncated).toBe(false);
    expect(read(out, 'url-map.md')).toMatch(/`\/p\/1` \| - \| pending \|  \| kit:excluded \|/);
    expect(read(out, 'MANIFEST.md')).toMatch(/## Not visited[\s\S]*`\/p\/1` \| excluded \|/);
    const inc = await audit(tmp(), { include: ['/team'] });
    expect(inc.file.urls.filter((u) => u.kind === 'page').map((u) => u.path).sort()).toEqual(['/', '/team']);
  });

  test('a second run keeps human decisions and prose in url-map.md and refreshes last seen', async () => {
    const out = tmp();
    await audit(out);
    const edited = read(out, 'url-map.md')
      .replace('# URL map', '# URL map\n\nOwner note: decided on the call of 2026-09-30.')
      .replace(/^\| `\/files\/brochure.pdf` \| - \| pending \|.*$/m, '| `/files/brochure.pdf` | - | keep | `/files/brochure.pdf` | D7 | 2000-01-01 |')
      .replace(/^\| `\/about` \| 200 \| keep \| `\/about\/` \|.*$/m, '| `/about` | 200 | redirect | `/who-we-are/` | D9 | 2000-01-01 |')
      .concat('\n## Notes\n\nKept after the table.\n');
    writeFileSync(join(out, 'url-map.md'), edited);
    const second = await audit(out);
    const map = read(out, 'url-map.md');
    expect(map).toContain('Owner note: decided on the call of 2026-09-30.');
    expect(map).toContain('## Notes\n\nKept after the table.');
    expect(map).toMatch(/`\/files\/brochure.pdf` \| - \| keep \| `\/files\/brochure.pdf` \| D7 \|/);
    expect(map).toMatch(/`\/about` \| 200 \| redirect \| `\/who-we-are\/` \| D9 \| \d{4}-\d\d-\d\d \|/);
    expect(map).not.toContain('2000-01-01 |\n| `/about`');
    expect(map.includes('| D9 | 2000-01-01 |')).toBe(false);
    expect(second.mapAdded).toBe(0);
    expect(map.match(/^\| `\/about` /gm)).toHaveLength(1);
  });

  test('a url-map.md row that cannot be read stops the audit before the crawl', async () => {
    const out = tmp();
    const map = '| legacy | status | action | target | decision | last seen |\n|---|---|---|---|---|---|\n| `/about` | 200 | gone | D9 |\n';
    writeFileSync(join(out, 'url-map.md'), map);
    expect((await failure(audit(out))).message).toContain('cannot be read: /about');
    expect(read(out, 'url-map.md')).toBe(map);
    expect(existsSync(join(out, 'urls.json'))).toBe(false);
  });
});

describe('audit attention items (exit 2)', () => {
  const u = (path: string, o: Partial<AuditUrl>): AuditUrl => ({ path, kind: 'error', status: 404, location: null, contentType: null, fetched: true, sources: ['link:/'], lastmod: null, ...o });
  const file = (urls: AuditUrl[], truncated = false) => ({ crawl: { truncated }, urls }) as unknown as AuditFile;

  test('a link-only 404 is listed in MANIFEST.md but is not an attention item', async () => {
    const out = tmp();
    const r = await audit(out);
    expect(r.file.urls.find((x) => x.path === '/missing')).toMatchObject({ kind: 'error', status: 404 });
    expect(r.attention).toEqual([]);
    expect(read(out, 'MANIFEST.md')).toMatch(/## Broken links[\s\S]*`\/missing` \| 404/);
  });

  test('truncation, network failures, 5xx and sitemap-listed 4xx are; a link-only 4xx is not', () => {
    expect(attentionOf(file([u('/a', {})]))).toEqual([]);
    expect(attentionOf(file([u('/a', { status: 410 })]))).toEqual([]);
    expect(attentionOf(file([], true))).toEqual(['crawl truncated by --max-pages']);
    expect(attentionOf(file([u('/a', { status: null })]))).toEqual(['1 URL(s) without a response']);
    expect(attentionOf(file([u('/a', { status: 503 }), u('/b', { status: 500 })]))).toEqual(['2 URL(s) answered 5xx']);
    expect(attentionOf(file([u('/a', { sources: ['sitemap:/sitemap.xml'] }), u('/b', { sources: ['seed'] })]))).toEqual(['2 sitemap-listed URL(s) answered 4xx']);
  });
});

describe('audit of a site with shared forms, flags, trackers and cookies', () => {
  let srv: ReturnType<typeof Bun.serve>;
  const NEWSLETTER = '<form action="https://list.example.net/subscribe" method="post"><input type="email" name="email" required><button>Join</button></form>';
  const page = (title: string, body: string) =>
    new Response(
      `<!doctype html><html lang="en"><head><title>${title}</title><script async src="https://www.googletagmanager.com/gtag/js?id=G-FIX1234567"></script><script>gtag('config', 'G-FIX1234567');</script></head><body><header><nav><a href="/">Home</a><a href="/a">Programs</a><a href="/b">Contact us</a></nav></header><main>${body}</main><footer>${NEWSLETTER}</footer></body></html>`,
      { headers: { 'content-type': 'text/html', 'set-cookie': 'PHPSESSID=abc; Path=/; HttpOnly' } },
    );
  beforeAll(() => {
    srv = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname: p, origin } = new URL(req.url);
        if (p === '/robots.txt') return new Response('', { status: 404 });
        if (p === '/sitemap.xml') return new Response(`<urlset>${['/', '/a', '/b', '/listed-gone'].map((l) => `<url><loc>${origin}${l}</loc></url>`).join('')}</urlset>`, { headers: { 'content-type': 'application/xml' } });
        if (p === '/') return page('Home', '<meta name="google-site-verification" content="code-1"><h1>Home</h1><a href="/boom">x</a>');
        if (p === '/a') return page('', '<p>No heading.</p><input type="range" name="loan"><button class="more">Load more</button>');
        if (p === '/b') return page('Contact', '<h1>Contact</h1>');
        if (p === '/boom') return new Response('down', { status: 502 });
        return new Response('nope', { status: 404 });
      },
    });
  });
  afterAll(() => void srv.stop(true));

  test('flags, groups and ids reach urls.json and MANIFEST.md, and the 502 and sitemap 404 need attention', async () => {
    const out = tmp();
    const r = await runAudit({ origin: `http://127.0.0.1:${srv.port}`, out, cwd: out, maxPages: 50, capture: 0, include: [], exclude: [], pool: new HostPool(0), log: quiet });
    expect(r.attention).toEqual(['1 URL(s) answered 5xx', '1 sitemap-listed URL(s) answered 4xx']);
    const a = r.file.urls.find((x) => x.path === '/a')!;
    expect(a).toMatchObject({ jsPagination: true, widgets: ['input[type=range] loan'] });
    expect(r.file.trackers.find((t) => t.kind === 'ga4')).toMatchObject({ ids: ['G-FIX1234567'], pages: 3 });
    expect(r.file.cookies).toEqual([{ host: '127.0.0.1', name: 'PHPSESSID', pages: 3 }]);
    expect(r.file.nav).toEqual([{ label: 'Home', href: '/' }, { label: 'Programs', href: '/a' }, { label: 'Contact us', href: '/b' }]);
    // The same footer form on three pages is one group, named after its first page.
    const groups = r.file.urls.filter((x) => x.forms?.length).map((x) => x.forms![0].group);
    expect(groups).toEqual(['/#0', '/#0', '/#0']);

    const m = read(out, 'MANIFEST.md');
    const section = (h: string) => new RegExp(`## ${h}\\n([\\s\\S]*?)\\n## `).exec(m)?.[1] ?? '';
    expect(section('Pages that need a look')).toMatch(/`\/a` \| empty title; no h1; JS-only pagination; widgets outside a form: input\[type=range\] loan/);
    expect(section('Primary navigation')).toContain('| Programs | `/a` |');
    expect(section('All forms')).toMatch(/\| `\/#0` \| 3 \| `\/`, `\/a`, `\/b` \| third-party \|/);
    expect(section('Trackers')).toContain('| googletagmanager.com | ga4 | G-FIX1234567 | 3 |');
    expect(r.file.urls.find((x) => x.path === '/')!.verification).toEqual([{ name: 'google-site-verification', content: 'code-1' }]);
    expect(section('Ownership codes')).toContain('| google-site-verification | `code-1` | `/` |');
    expect(section('Cookies')).toContain('| 127.0.0.1 | PHPSESSID | 3 |');

    // A page carried from an audit older than `verification` is read again from live/, or the list says it is incomplete.
    const again = async (dropLive: boolean) => {
      const old = JSON.parse(read(out, 'urls.json'));
      for (const x of old.urls) delete x.verification;
      writeFileSync(join(out, 'live/b.html'), '<html><head><meta name="msvalidate.01" content="code-2"></head></html>');
      if (dropLive) rmSync(join(out, 'live/b.html'));
      writeFileSync(join(out, 'urls.json'), JSON.stringify(old));
      await runAudit({ origin: `http://127.0.0.1:${srv.port}`, out, cwd: out, maxPages: 50, capture: 0, include: ['/a'], exclude: [], pool: new HostPool(0), log: quiet });
      return /## Ownership codes\n([\s\S]*?)\n## /.exec(read(out, 'MANIFEST.md'))![1];
    };
    const kept = await again(false);
    expect(kept).toContain('| msvalidate.01 | `code-2` | `/b` |');
    expect(kept).not.toContain('_incomplete');
    expect(await again(true)).toContain('_incomplete: 1 page(s)');
  });
});

describe('check-map', () => {
  test('passes keep, redirect and gone rows, fails a wrong target and a pending row', async () => {
    const out = tmp();
    writeFileSync(
      join(out, 'url-map.md'),
      [
        '# URL map',
        '',
        '| legacy | status | action | target | decision | last seen |',
        '|---|---|---|---|---|---|',
        '| `/` | 200 | keep | `/` | | 2026-09-30 |',
        '| `/team` | 200 | keep | `/team/` | | 2026-09-30 |',
        '| `/services` | 301 | keep | `/services/` | | 2026-09-30 |',
        '| `/about/` | 301 | redirect | `/about` | D1 | 2026-09-30 |',
        '| `/old-page` | 301 | redirect | `/team` | D2 | 2026-09-30 |',
        '| `/missing` | 404 | gone | | D3 | 2026-09-30 |',
        '| `/about` | 200 | gone | | D4 | 2026-09-30 |',
        '| `/later` | - | pending | | | 2026-09-30 |',
        '',
      ].join('\n'),
    );
    const r = await checkMap({ origin: fx.origin, out, maxPages: 300, include: [], pool: new HostPool(0), log: quiet });
    expect(r.failed).toBe(3);
    const md = read(out, 'cutover-check.md');
    expect(md).toContain('| legacy | action | expected | got | ok |');
    const okOf = (p: string) => new RegExp(`\\| \`${p}\` \\|.*\\| (yes|NO) \\|`).exec(md)?.[1];
    expect(['/', '/team', '/services', '/about/', '/missing'].map(okOf)).toEqual(['yes', 'yes', 'yes', 'yes', 'yes']);
    expect(['/old-page', '/about', '/later'].map(okOf)).toEqual(['NO', 'NO', 'NO']);
  });

  test('--include checks a slice, and slices add up to a complete check', async () => {
    const out = tmp();
    writeFileSync(
      join(out, 'url-map.md'),
      ['# URL map', '', '| legacy | status | action | target | decision | last seen |', '|---|---|---|---|---|---|', '| `/` | 200 | keep | `/` | | 2026-09-30 |', '| `/team` | 200 | keep | `/team/` | | 2026-09-30 |', '| `/p/1` | 200 | keep | `/p/1/` | | 2026-09-30 |', '| `/p/2` | 200 | keep | `/p/2/` | | 2026-09-30 |', ''].join('\n'),
    );
    const run = (include: string[]) => checkMap({ origin: fx.origin, out, maxPages: 300, include, pool: new HostPool(0), log: quiet });
    const first = await run(['/p/']);
    expect(first).toMatchObject({ checked: 2, total: 4, truncated: true, failed: 0 });
    expect(read(out, 'cutover-check.md')).not.toContain('`/team`');
    const second = await run(['/team']);
    expect(second).toMatchObject({ checked: 1, carried: 2, truncated: true, failed: 0 });
    const md = read(out, 'cutover-check.md');
    for (const p of ['/team', '/p/1', '/p/2']) expect(md).toContain(`| \`${p}\` |`);
    expect(md).toContain('1 rows were not checked');
    // A run with no --include checks every row again.
    expect(await run([])).toMatchObject({ checked: 4, carried: 0, truncated: false, failed: 0 });
    expect(read(out, 'cutover-check.md')).toContain('All rows pass.');
  });

  test('a missing url-map.md is a precondition error', async () => {
    const err = await failure(checkMap({ origin: fx.origin, out: tmp(), maxPages: 5, include: [], pool: new HostPool(0), log: quiet }));
    expect(err?.message).toContain('astro-kit audit');
  });
});

describe('politeness with the real limits', () => {
  test('requests to one host start at least 500 ms apart', async () => {
    const before = fx.hits.length;
    const pool = new HostPool();
    await Promise.all(['/about', '/team', '/contact', '/p/1'].map((p) => pool.get(`${fx.origin}${p}`)));
    const at = fx.hits.slice(before).map((h) => h.at);
    expect(at).toHaveLength(4);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(450);
  });
});

describe('a capped crawl samples the whole site', () => {
  let srv: ReturnType<typeof Bun.serve>;
  const TOP = ['/services', '/team', '/impact', '/contact', '/insurance'];
  const html = (title: string, links: string[] = []) =>
    new Response(`<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${links.map((l) => `<a href="${l}">${l}</a>`).join('')}</main></body></html>`, { headers: { 'content-type': 'text/html' } });
  beforeAll(() => {
    srv = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname: p, origin } = new URL(req.url);
        if (p === '/sitemap.xml') {
          const locs = [...Array.from({ length: 50 }, (_, i) => `/blog/post-${i}`), ...TOP, '/'];
          return new Response(`<urlset>${locs.map((l) => `<url><loc>${origin}${l}</loc></url>`).join('')}</urlset>`, { headers: { 'content-type': 'application/xml' } });
        }
        if (p === '/') return html('Home', ['/app', '/blog/post-3']);
        if (p === '/app' || p === '/blog' || TOP.includes(p) || /^\/blog\/post-\d+$/.test(p)) return html(p);
        return new Response('nope', { status: 404 });
      },
    });
  });
  afterAll(() => void srv.stop(true));
  const big = (out: string, o: Partial<Parameters<typeof runAudit>[0]> = {}) =>
    runAudit({ origin: `http://127.0.0.1:${srv.port}`, out, cwd: out, maxPages: 10, capture: 0, include: [], exclude: [], pool: new HostPool(0), log: quiet, ...o });
  const fetchedPaths = (f: AuditFile) => f.urls.filter((u) => u.kind === 'page' && u.fetched).map((u) => u.path);

  test('50 posts and 5 top-level pages under --max-pages 10: every top-level page and the link-only page are fetched', async () => {
    const out = tmp();
    const r = await big(out);
    const got = fetchedPaths(r.file);
    expect(got).toHaveLength(10);
    for (const p of ['/', '/app', ...TOP]) expect(got).toContain(p);
    expect(got.filter((p) => p.startsWith('/blog/'))).toHaveLength(3);
    expect(r.truncated).toBe(true);
    // The unfetched posts are a sampled collection, so they keep their paths with a marker rather than waiting.
    expect(read(out, 'url-map.md')).toMatch(/`\/blog\/post-49` \| - \| keep \| `\/blog\/post-49\/` \| kit:collection-sample \|/);
  });

  test('a re-run fetches what the last run skipped and keeps what it fetched', async () => {
    const out = tmp();
    const first = await big(out, { maxPages: 4 });
    const one = fetchedPaths(first.file);
    expect(one).toHaveLength(4);
    const second = await big(out, { maxPages: 4 });
    const both = fetchedPaths(second.file);
    for (const p of one) expect(both).toContain(p);
    expect(both.length).toBeGreaterThan(one.length);
    expect(both.some((p) => !one.includes(p))).toBe(true);
    const carried = second.file.urls.find((u) => u.path === one[1])!;
    expect(existsSync(join(out, carried.html!))).toBe(true);
  });

  test('--include on a second run adds a section without erasing the first run', async () => {
    const out = tmp();
    const first = await big(out, { maxPages: 6 });
    const before = fetchedPaths(first.file);
    const second = await big(out, { maxPages: 8, include: ['/blog/'] });
    const after = fetchedPaths(second.file);
    for (const p of before) expect(after).toContain(p);
    expect(after.filter((p) => p.startsWith('/blog/')).length).toBeGreaterThan(before.filter((p) => p.startsWith('/blog/')).length);
  });
});
