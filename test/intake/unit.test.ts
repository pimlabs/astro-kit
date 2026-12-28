import { describe, expect, test } from 'bun:test';
import { parseHTML } from 'linkedom';
import { parseAudit, parseCapture, parseCheckMap, parsePalette } from '../../src/intake/args.ts';
import { blend, contrast, deltaE, oklabToRgb, oklch, parseHex, rgbToOklab, toHex } from '../../src/intake/color.ts';
import { extractPage, headingText, kebab, slugFor, toSectionedMarkdown } from '../../src/intake/extract.ts';
import { isSkipped, Limiter, parseRobots } from '../../src/intake/polite.ts';
import { mergeUrlMap, parseUrlMap } from '../../src/intake/urlmap.ts';
import { CrawlQueue, groupOf } from '../../src/intake/queue.ts';
import { designPages, type AuditUrl } from '../../src/intake/audit.ts';
import { kmeans, parseSitemap } from './internals.ts';
import { failure } from '../failure.ts';

const url = (path: string, o: Partial<AuditUrl> = {}): AuditUrl => ({ path, kind: 'page', status: 200, location: null, contentType: 'text/html', fetched: true, sources: [], lastmod: null, ...o });

describe('color', () => {
  test('hex round trip, WCAG contrast and OKLab', () => {
    expect(toHex(parseHex('#F9423A'))).toBe('#f9423a');
    expect(toHex(parseHex('#abc'))).toBe('#aabbcc');
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast(parseHex('#ffffff'), parseHex('#f9423a'))).toBeCloseTo(3.58, 1);
    for (const hex of ['#f9423a', '#1d1f20', '#00ff7f', '#808080']) expect(toHex(oklabToRgb(rgbToOklab(parseHex(hex))))).toBe(hex);
    expect(oklch(rgbToOklab([255, 255, 255])).l).toBeCloseTo(1, 3);
    expect(deltaE(rgbToOklab([255, 255, 255]), rgbToOklab([0, 0, 0]))).toBeCloseTo(1, 2);
    expect(toHex(blend([0, 0, 0], 0.5, [255, 255, 255]))).toBe('#808080');
  });
});

describe('polite', () => {
  test('robots: longest match wins, Allow wins a tie, the kit agent group applies, sitemaps are collected', () => {
    const r = parseRobots(
      ['User-agent: googlebot', 'Disallow: /', '', 'User-agent: *', 'Disallow: /private/', 'Allow: /private/open/', 'Disallow: /*.pdf$', 'Sitemap: https://x.test/sm.xml'].join('\n'),
    );
    expect(r.sitemaps).toEqual(['https://x.test/sm.xml']);
    expect(r.allowed('/')).toBe(true);
    expect(r.allowed('/private/a')).toBe(false);
    expect(r.allowed('/private/open/a')).toBe(true);
    expect(r.allowed('/files/a.pdf')).toBe(false);
    expect(r.allowed('/files/a.pdf?x=1')).toBe(true);
    expect(parseRobots('User-agent: astro-kit\nDisallow: /x').allowed('/x/y')).toBe(false);
    expect(parseRobots(null).allowed('/anything')).toBe(true);
  });

  test('skip pattern covers admin, login, cart and account paths and logout queries', () => {
    for (const u of ['/wp-admin/x', '/wp-login.php', '/admin', '/login', '/cart/', '/checkout', '/my/account', '/?action=edit', '/p?replytocom=3', '/x?logout=1']) {
      expect(isSkipped(new URL(u, 'https://x.test'))).toBe(true);
    }
    for (const u of ['/about', '/administration-team', '/accounting', '/blog/loginless']) expect(isSkipped(new URL(u, 'https://x.test'))).toBe(false);
  });

  test('limiter starts requests at least gap ms apart and never runs more than the in-flight limit', async () => {
    const l = new Limiter(60, 2);
    const starts: number[] = [];
    let running = 0;
    let max = 0;
    await Promise.all(
      Array.from({ length: 5 }, () =>
        l.run(async () => {
          starts.push(Date.now());
          max = Math.max(max, ++running);
          await Bun.sleep(150);
          running--;
        }),
      ),
    );
    starts.sort((a, b) => a - b);
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(55);
    expect(max).toBe(2);
  });

  test('a start that comes late pushes the next one back too', async () => {
    const l = new Limiter(60, 2);
    const starts: number[] = [];
    const runs = Array.from({ length: 3 }, () => l.run(async () => void starts.push(Date.now())));
    await Bun.sleep(10);
    // Block the event loop past the second start, as a busy machine does.
    const until = Date.now() + 100;
    while (Date.now() < until);
    await Promise.all(runs);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(55);
  });

  test('a start that is held up as it begins pushes the next one back too', async () => {
    const l = new Limiter(60, 2);
    const starts: number[] = [];
    const start = async (holdMs: number) => {
      Bun.sleepSync(holdMs);
      starts.push(Date.now());
    };
    await Promise.all([l.run(() => start(30)), l.run(() => start(0))]);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(55);
  });

  test('a run that throws does not stop the ones after it', async () => {
    const l = new Limiter(1, 2);
    const thrown = l.run(() => {
      throw new Error('no page');
    });
    const next = l.run(async () => 'ran');
    expect((await failure(thrown)).message).toBe('no page');
    expect(await next).toBe('ran');
  });
});

describe('extract', () => {
  test('kebab and slug', () => {
    expect(kebab('Über uns: Wer wir sind!')).toBe('uber-uns-wer-wir-sind');
    expect(kebab('!!!')).toBe('section');
    expect(slugFor('/')).toBe('index');
    expect(slugFor('/partners/north/')).toBe('partners/north');
    expect(slugFor('/about.php')).toBe('about.php');
    expect(slugFor('/../etc')).toBe('_/etc');
  });

  test('main content is chosen, chrome and forms are dropped, sections split at h2', () => {
    const html = `<html lang="id"><head><title> T </title><meta name="description" content="D"><link rel="canonical" href="/c"></head>
      <body><header><a href="/">Home</a></header><nav>menu</nav>
      <main><h1>Title</h1><p>Lead <a href="/x#frag">link</a>.</p><h2>Part One</h2><p>Body.</p><form><input name="q"></form><h2>Part Two</h2><ul><li>a</li><li>b</li></ul></main>
      <footer>foot</footer></body></html>`;
    const f = extractPage(html, 'https://x.test/p', 'https://x.test');
    expect(f).toMatchObject({ title: 'T', description: 'D', lang: 'id', canonical: 'https://x.test/c', h1: ['Title'] });
    expect(f.links).toEqual(['https://x.test/', 'https://x.test/x']);
    expect(f.forms).toHaveLength(1);
    const md = toSectionedMarkdown(f.mainHtml);
    expect(md).toBe('## hero\n\n<!-- h1 -->\nTitle\n\nLead [link](/x#frag).\n\n## part-one\n\n<!-- h2 -->\nPart One\n\nBody.\n\n## part-two\n\n<!-- h2 -->\nPart Two\n\n- a\n- b\n');
  });

  test('heading text keeps the space a theme draws with block spans or a line break', () => {
    const h = (html: string) => headingText(parseHTML(`<html><body>${html}</body></html>`).document.querySelector('h1')!);
    expect(h('<h1><span>Plan it once.</span><span>Build it well.</span></h1>')).toBe('Plan it once. Build it well.');
    expect(h('<h1>Line one<br>line two</h1>')).toBe('Line one line two');
    expect(h('<h1>Hel<b>lo</b> world</h1>')).toBe('Hello world');
    expect(h('<h1>3.5<span>x</span></h1>')).toBe('3.5x');
  });

  test('a page whose content starts with an h2 has no empty hero', () => {
    expect(toSectionedMarkdown('<h2>Only</h2><p>x</p>')).toMatch(/^## only\n/);
  });
});

describe('sitemap parsing', () => {
  test('urlset, index, entities and CDATA', () => {
    const set = parseSitemap('<urlset><url><loc>https://x.test/a?b=1&amp;c=2</loc><lastmod>2026-01-01</lastmod></url><url><loc><![CDATA[https://x.test/b]]></loc></url></urlset>');
    expect(set.isIndex).toBe(false);
    expect(set.entries).toEqual([
      { loc: 'https://x.test/a?b=1&c=2', lastmod: '2026-01-01' },
      { loc: 'https://x.test/b', lastmod: null },
    ]);
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://x.test/s1.xml</loc></sitemap></sitemapindex>').isIndex).toBe(true);
  });
});

describe('url-map defaults and merge', () => {
  const origin = 'https://www.x.test';
  const urls = [
    url('/'),
    url('/about'),
    url('/kontak.php'),
    url('/Tentang-Kami'),
    url('/dir/index.html'),
    url('/old', { kind: 'redirect', status: 301, location: 'https://x.test/about' }),
    url('/away', { kind: 'redirect', status: 302, location: 'https://elsewhere.test/' }),
    url('/sitemap_index.xml', { kind: 'sitemap' }),
    url('/sitemap-index.xml', { kind: 'sitemap' }),
    url('/files/a.pdf', { kind: 'file', status: null, fetched: false }),
    url('/logo.png', { kind: 'file', status: null, fetched: false }),
    url('/feed/', { kind: 'feed', status: null, fetched: false }),
    url('/gone', { kind: 'error', status: 404 }),
    url('/p/9', { status: null, fetched: false }),
  ];
  const rowOf = (text: string, p: string) => parseUrlMap(text).rows.find((r) => r.legacy === p);

  test('defaults follow the table of docs/intake-formats.md', () => {
    const { text } = mergeUrlMap(null, urls, origin, '2026-09-30');
    const r = (p: string) => rowOf(text, p);
    expect(r('/')).toMatchObject({ action: 'keep', target: '/', status: '200' });
    expect(r('/about')).toMatchObject({ action: 'keep', target: '/about/' });
    expect(r('/kontak.php')).toMatchObject({ action: 'redirect', target: '/kontak/', decision: 'kit:extension' });
    expect(r('/dir/index.html')).toMatchObject({ action: 'redirect', target: '/dir/' });
    expect(r('/Tentang-Kami')).toMatchObject({ action: 'pending', target: '' });
    expect(r('/old')).toMatchObject({ action: 'redirect', target: '/about/', decision: 'kit:legacy-301' });
    expect(r('/away')).toMatchObject({ action: 'pending' });
    expect(r('/sitemap_index.xml')).toMatchObject({ action: 'redirect', target: '/sitemap-index.xml', decision: 'kit:sitemap' });
    expect(r('/sitemap-index.xml')).toMatchObject({ action: 'keep', target: '/sitemap-index.xml' });
    expect(r('/files/a.pdf')).toMatchObject({ action: 'pending', status: '-' });
    expect(r('/feed/')).toMatchObject({ action: 'pending' });
    expect(r('/p/9')).toMatchObject({ action: 'pending', target: '', status: '-', decision: 'kit:unfetched' });
    expect(r('/logo.png')).toBeUndefined();
    expect(r('/gone')).toBeUndefined();
  });

  test('an unfetched page keeps its path only when a sampled collection stands for it', () => {
    const posts = Array.from({ length: 9 }, (_, i) => url(`/blog/post-${i}`, i === 0 ? {} : { status: null, fetched: false }));
    const unsampled = Array.from({ length: 9 }, (_, i) => url(`/news/item-${i}`, { status: null, fetched: false }));
    const flat = Array.from({ length: 9 }, (_, i) => url(`/page-${i}`, i === 0 ? {} : { status: null, fetched: false }));
    const small = [url('/team/a'), url('/team/b', { status: null, fetched: false })];
    const { text } = mergeUrlMap(null, [...posts, ...unsampled, ...flat, ...small], origin, '2026-09-30');
    const r = (p: string) => rowOf(text, p);
    expect(r('/blog/post-0')).toMatchObject({ action: 'keep', decision: '' });
    expect(r('/blog/post-5')).toMatchObject({ action: 'keep', target: '/blog/post-5/', decision: 'kit:collection-sample' });
    expect(r('/news/item-3')).toMatchObject({ action: 'pending', decision: 'kit:unfetched' });
    expect(r('/page-4')).toMatchObject({ action: 'pending', decision: 'kit:unfetched' });
    expect(r('/team/b')).toMatchObject({ action: 'pending', decision: 'kit:unfetched' });
  });

  test('a page fetched on a later run replaces its kit:unfetched default', () => {
    const first = mergeUrlMap(null, [url('/goals', { status: null, fetched: false })], origin, '2026-09-01').text;
    expect(rowOf(first, '/goals')).toMatchObject({ action: 'pending', decision: 'kit:unfetched' });
    const later = mergeUrlMap(first, [url('/goals')], origin, '2026-09-30').text;
    expect(rowOf(later, '/goals')).toMatchObject({ action: 'keep', target: '/goals/', decision: '' });
  });

  test('a decided row survives a re-run, a pending row is recomputed, unseen rows stay, prose stays', () => {
    const first = mergeUrlMap('# URL map\n\nIntro prose.\n', urls, origin, '2026-09-01').text;
    const edited = first
      .replace(/^\| `\/away` .*$/m, '| `/away` | 302 | gone | | D2 | 2026-09-01 |')
      .replace(/^\| `\/about` .*$/m, '| `/about` | 200 | redirect | `/who/` | D1 | 2026-09-01 |')
      .concat('\nAfter.\n');
    const later = mergeUrlMap(edited, [url('/about'), url('/Tentang-Kami', { kind: 'redirect', status: 301, location: '/' }), url('/new')], origin, '2026-09-30');
    const r = (p: string) => rowOf(later.text, p);
    expect(r('/about')).toMatchObject({ action: 'redirect', target: '/who/', decision: 'D1', lastSeen: '2026-09-30' });
    expect(r('/away')).toMatchObject({ action: 'gone', decision: 'D2', lastSeen: '2026-09-01' });
    expect(r('/Tentang-Kami')).toMatchObject({ action: 'redirect', target: '/', decision: 'kit:legacy-301', lastSeen: '2026-09-30' });
    expect(r('/new')).toMatchObject({ action: 'keep', target: '/new/' });
    expect(r('/kontak.php')).toMatchObject({ lastSeen: '2026-09-01' });
    expect(later.added).toBe(1);
    expect(later.text).toContain('Intro prose.');
    expect(later.text.trimEnd().endsWith('After.')).toBe(true);
    const legacy = parseUrlMap(later.text).rows.map((x) => x.legacy);
    expect(legacy).toEqual([...legacy].sort());
  });

  const HEAD = '| legacy | status | action | target | decision | last seen |\n|---|---|---|---|---|---|\n';
  const GONE = { action: 'gone', target: '', decision: 'D7', lastSeen: '2026-12-27' };
  const again = (map: string, path = '/old/') => mergeUrlMap(map, [url(path)], origin, '2026-12-27');

  test.each([
    ['has no last seen cell', `${HEAD}| \`/old/\` | 200 | gone | | D7 |\n`],
    ['follows a blank line inside the table', `${HEAD}| \`/a/\` | 200 | keep | \`/a/\` | | 2026-09-30 |\n\n| \`/old/\` | 200 | gone | | D7 | 2026-09-30 |\n`],
    ['is in a second map table', `${HEAD}| \`/a/\` | 200 | keep | \`/a/\` | | 2026-09-30 |\n\n## More\n\n${HEAD}| \`/old/\` | 200 | gone | | D7 | 2026-09-30 |\n`],
    ['follows a table that is not the map', `| action | meaning |\n|---|---|\n| gone | dropped |\n\n${HEAD}| \`/old/\` | 200 | gone | | D7 | 2026-09-30 |\n`],
  ])('a decided row survives a re-run when it %s', (_, map) => {
    const { text, added } = again(map);
    expect(rowOf(text, '/old/')).toMatchObject(GONE);
    expect(text.match(/`\/old\/`/g)).toHaveLength(1);
    expect(text.match(/\| legacy \|/g)).toHaveLength(1);
    expect(text.includes('| gone | dropped |')).toBe(map.includes('| gone | dropped |'));
    expect(added).toBe(0);
  });

  test('an inline code span or an unclosed fence hides no row', () => {
    for (const start of ['```x``` is inline', '```md']) {
      const { text } = again(`${start}\n\n${HEAD}| \`/old/\` | 200 | gone | | D7 | |\n\n${start === '```md' ? '' : '```\ncode\n```\n'}`);
      expect(rowOf(text, '/old/')).toMatchObject(GONE);
    }
  });

  // Each of these could be an example or a live row, so the audit names it instead of dropping it or guessing.
  test.each([
    ['an HTML comment', '<!--\n| `/parked/` | 200 | gone | | D1 | |\n-->'],
    ['a comment that opens after other text', 'Parked: <!--\n| `/parked/` | 200 | gone | | D1 | |\n-->'],
    ['a line that starts with a comment', '<!-- ok -->| `/parked/` | 200 | gone | | D1 | |'],
    ['a code fence', '```md\n| `/parked/` | 200 | gone | | D1 | |\n```'],
    ['a longer fence', '````md\n```\n| `/parked/` | 200 | gone | | D1 | |\n```\n````'],
    ['an indented fence', '- Example:\n\n    ~~~\n    | `/parked/` | 200 | gone | | D1 | |\n    ~~~'],
    ['a fence that was never closed before another one', '```md\n\n| `/parked/` | 200 | gone | | D1 | |\n\n```\ncode\n```'],
  ])('a row inside %s stops the merge', (_, block) => {
    const map = `${HEAD}| \`/old/\` | 200 | gone | | D7 | |\n`;
    for (const text of [`${block}\n\n${map}`, `${map}\n${block}\n`]) expect(() => again(text)).toThrow('cannot be read: /parked/');
  });

  test('an inline code span, a fence or a comment without rows changes nothing', () => {
    for (const prose of ['```x``` is inline', '```md\ntext\n```', '<!-- a note -->']) {
      const { text } = again(`${prose}\n\n${HEAD}| \`/old/\` | 200 | gone | | D7 | |\n\n\`\`\`\ncode\n\`\`\`\n`);
      expect(rowOf(text, '/old/')).toMatchObject(GONE);
      expect(text).toContain(prose);
    }
  });

  test('a table that shares only the first header cell is prose', () => {
    const other = '| legacy | meaning |\n|---|---|\n| foo | bar |';
    expect(again(`${HEAD}| \`/old/\` | 200 | gone | | D7 | |\n\n${other}\n`).text).toContain(other);
  });

  test('a | in a path or a cell is written as \\| and read back', () => {
    const first = again('', '/old|x').text;
    expect(first).toContain('| `/old\\|x` | 200 | keep | `/old\\|x/` |');
    const decided = first.replace(/^\| `\/old.*$/m, '| `/old\\|x` | 200 | gone | | D7, see a \\| b | |');
    expect(rowOf(again(decided, '/old|x').text, '/old|x')).toMatchObject({ ...GONE, decision: 'D7, see a | b' });
  });

  test('backticks inside a decision stay when the audit rewrites the row', () => {
    for (const decision of ['`D7` approved by owner', 'see `D7`', '`D7` and `D8`']) {
      expect(rowOf(again(`${HEAD}| \`/old/\` | 200 | gone | | ${decision} | |\n`).text, '/old/')?.decision).toBe(decision);
    }
  });

  test.each([
    ['a path in a table that is not the map', '\n| page | owner | due | state | note |\n|---|---|---|---|---|\n| `/new/` | Ana | Friday | open | copy |', 'cannot be read: /new/'],
    ['fewer than five cells', '| `/old/` | 200 | gone | D7 |', 'cannot be read: /old/'],
    ['a line that is no path', '| https://x.com/a | 200 | gone | | D7 | |', 'cannot be read: https://x.com/a'],
    ['a line that is no path, after a blank line', '| `/a/` | 200 | keep | `/a/` | | |\n\n| **`/old/`** | 200 | gone | | D7 | |', 'cannot be read: **`/old/`**'],
    ['a path without its slash', '| `old/` | 200 | gone | | D7 | |', 'cannot be read: old/'],
    ['a path without backticks', '| /old/ | 200 | gone | | D7 | 2026-09-30 |', 'cannot be read: /old/'],
    ['a second row for the same path', '| `/old/` | 200 | gone | | D7 | |\n| `/old/` | 200 | keep | `/old/` | | |', 'more than one row: /old/'],
  ])('%s stops the merge instead of losing the decision', (_, row, message) => {
    expect(() => again(`${HEAD}${row}\n`)).toThrow(message);
  });
});

describe('argument parsing', () => {
  test('capture', () => {
    expect(parseCapture(['https://a.test', '--widths', '320,1280', '--no-screens'])).toMatchObject({ widths: [320, 1280], screens: false, dismiss: true });
    expect(() => parseCapture([])).toThrow('usage');
    expect(() => parseCapture(['not a url'])).toThrow('not a URL');
    expect(() => parseCapture(['ftp://a.test'])).toThrow('http');
    expect(() => parseCapture(Array.from({ length: 21 }, (_, i) => `https://a${i}.test`))).toThrow('at most 20');
    expect(() => parseCapture(['https://a.test', '--bogus'])).toThrow('unknown option --bogus');
    expect(() => parseCapture(['https://a.test', '--widths', '100'])).toThrow('--widths');
  });
  test('audit', () => {
    expect(parseAudit([])).toMatchObject({ maxPages: 300, capture: 6, include: [], checkMap: false });
    expect(parseAudit(['https://a.test', '--max-pages=60', '--capture', '0', '--include', '/a', '--include', '/b', '--exclude', '/c'])).toMatchObject({
      url: 'https://a.test',
      maxPages: 60,
      capture: 0,
      include: ['/a', '/b'],
      exclude: ['/c'],
    });
    expect(() => parseAudit(['--include', 'a'])).toThrow('starting with /');
    expect(() => parseAudit(['--max-pages', '0'])).toThrow('at least 1');
    expect(() => parseAudit(['--check-map', '--capture', '2'])).toThrow('--check-map');
    expect(parseAudit(['--check-map', 'https://a.test']).checkMap).toBe(true);
  });
  test('check-map', () => {
    expect(parseCheckMap([])).toEqual({ url: undefined, out: undefined, maxPages: 300, include: [] });
    expect(parseCheckMap(['https://a.test', '--include', '/a', '--max-pages=5', '--out', 'x'])).toEqual({ url: 'https://a.test', out: 'x', maxPages: 5, include: ['/a'] });
    expect(() => parseCheckMap(['--include', 'a'])).toThrow('starting with /');
    expect(() => parseCheckMap(['a', 'b'])).toThrow('usage: astro-kit check-map');
    for (const f of ['--capture', '--exclude', '--check-map']) expect(() => parseCheckMap([f, '/x'])).toThrow(`unknown option ${f} for 'check-map'`);
  });
  test('palette', () => {
    expect(parsePalette(['a.png', 'b.png', '--colors', '5'])).toMatchObject({ images: ['a.png', 'b.png'], colors: 5 });
    expect(() => parsePalette([])).toThrow('usage');
    expect(() => parsePalette(['a.png', '--name', '../x'])).toThrow('--name');
    expect(() => parsePalette(['a.png', '--colors', '1'])).toThrow('at least 2');
  });
});

test('kmeans is deterministic', () => {
  const pts = [[255, 0, 0], [250, 5, 5], [0, 0, 255], [5, 5, 250], [0, 255, 0]].map((rgb, i) => ({ rgb: rgb as [number, number, number], lab: rgbToOklab(rgb as [number, number, number]), w: 0.2, img: 0 + (i & 0) }));
  const a = kmeans(pts, 3).map((c) => c.members.length).sort();
  const b = kmeans(pts, 3).map((c) => c.members.length).sort();
  expect(a).toEqual(b);
  expect(a).toEqual([1, 2, 2]);
});

describe('crawl order', () => {
  const drain = (q: CrawlQueue) => {
    const out: string[] = [];
    for (let p = q.next(); p !== undefined; p = q.next()) out.push(p);
    return out;
  };
  const fill = (paths: string[], before?: Map<string, boolean>) => {
    const q = new CrawlQueue(before);
    for (const p of paths) q.add(p);
    return q;
  };

  test('groups: a directory is its parent, a top-level page is its own group', () => {
    expect(groupOf('/blog/a/')).toBe('blog');
    expect(groupOf('/a/b/c')).toBe('a/b');
    expect(groupOf('/about')).not.toBe(groupOf('/goals'));
  });

  test('`/` first, then every group contributes before any contributes a second', () => {
    const q = fill(['/blog/a', '/blog/b', '/blog/c', '/about', '/partners/north', '/partners/south', '/', '/app']);
    expect(drain(q)).toEqual(['/', '/about', '/app', '/blog/a', '/partners/north', '/blog/b', '/partners/south', '/blog/c']);
  });

  test('a collection is held to 3 samples until every other path is out', () => {
    const posts = Array.from({ length: 10 }, (_, i) => `/blog/p${i}`);
    const order = drain(fill([...posts, '/partners/a', '/partners/b', '/partners/c', '/partners/d', '/partners/e']));
    const lastOther = Math.max(...order.map((p, i) => (p.startsWith('/partners') ? i : -1)));
    expect(order.slice(0, lastOther + 1).filter((p) => p.startsWith('/blog'))).toHaveLength(3);
    expect(order).toHaveLength(15);
  });

  test('paths the last run never fetched come before the ones it did', () => {
    const before = new Map([['/about', true], ['/team', true], ['/goals', false]]);
    const order = drain(fill(['/about', '/team', '/goals', '/app'], before));
    expect(order.slice(0, 2).sort()).toEqual(['/app', '/goals']);
  });

  test('a page discovered later joins the front of the queue, not the back', () => {
    const q = fill(Array.from({ length: 12 }, (_, i) => `/blog/p${i}`));
    q.next();
    q.add('/found-by-link');
    expect(q.next()).toBe('/found-by-link');
  });
});

describe('design capture candidates', () => {
  test('`/` first, then one entry of the largest collection, then the shallowest page of each other section', () => {
    const posts = Array.from({ length: 9 }, (_, i) => url(`/artikel/p${i}`, { wordCount: i === 4 ? 900 : 100 }));
    const all = [url('/'), url('/about'), url('/services/deep/page'), url('/services'), ...posts];
    expect(designPages(all).slice(0, 4)).toEqual(['/', '/artikel/p4', '/about', '/services']);
    expect(designPages(all)).toHaveLength(new Set(designPages(all)).size);
    expect(designPages(all).length).toBe(all.length);
  });
  test('unfetched or failing pages are not candidates', () => {
    expect(designPages([url('/'), url('/a', { fetched: false, status: null }), url('/b', { status: 404, kind: 'error' })])).toEqual(['/']);
  });
});

// ---------------------------------------------------------------------------
// Intake gaps (docs/INTAKE.md section 11)
// ---------------------------------------------------------------------------

const ORIGIN = 'https://www.example.test';
const page = (head: string, body: string) => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;

describe('tracker ids', () => {
  test('reads GA4, UA, GTM, Meta Pixel, Hotjar and Clarity ids', () => {
    const html = page(
      `<script async src="https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF"></script>
       <script>gtag('config', 'G-AB12CD34EF'); gtag('config', 'UA-1234567-2');</script>
       <script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-K9X7PQ');</script>
       <script>!function(f,b,e,v,n,t,s){}(window, document,'script','https://connect.facebook.net/en_US/fbevents.js'); fbq('init', '123456789012345');</script>
       <script>(function(h,o,t,j,a,r){h._hjSettings={hjid:3141592,hjsv:6};})(window,document,'https://static.hotjar.com/c/hotjar-','.js?sv=');</script>
       <script>(function(c,l,a,r,i,t,y){})(window, document, "clarity", "script", "abcd1234ef");</script>`,
      '<main><h1>T</h1></main>',
    );
    const t = Object.fromEntries(extractPage(html, `${ORIGIN}/`, ORIGIN).trackers.map((x) => [x.kind === 'other' ? x.host : x.kind, x.ids]));
    expect(t.ga4).toEqual(['G-AB12CD34EF', 'UA-1234567-2']);
    expect(t.gtm).toEqual(['GTM-K9X7PQ']);
    expect(t.meta_pixel).toEqual(['123456789012345']);
    expect(t['static.hotjar.com']).toEqual(['3141592']);
    expect(t.clarity).toEqual(['abcd1234ef']);
  });
});

describe('page flags', () => {
  test('primary nav labels come from the header nav', () => {
    const html = page('<title>x</title>', '<header><nav><a href="/">Home</a><a href="/about/">About us</a><a href="/about/">About us</a><a href="#">  </a></nav></header><main><nav><a href="/x">In page</a></nav><h1>x</h1></main>');
    expect(extractPage(html, `${ORIGIN}/`, ORIGIN).nav).toEqual([
      { label: 'Home', href: '/' },
      { label: 'About us', href: '/about/' },
    ]);
  });

  test('JS-only pagination: a load-more button or a pager with no real links, never a slider', () => {
    const js = (body: string) => extractPage(page('<title>x</title>', `<main><h1>x</h1>${body}</main>`), `${ORIGIN}/blog/`, ORIGIN).jsPagination;
    expect(js('<button class="btn">Load more</button>')).toBe(true);
    expect(js('<div class="pagination"><a href="#">1</a><a href="javascript:void(0)">2</a></div>')).toBe(true);
    expect(js('<nav class="pagination"><a href="/blog/page/2/">2</a></nav>')).toBe(false);
    expect(js('<div class="swiper-pagination"><span></span><span></span></div>')).toBe(false);
    expect(js('<p>No pager here.</p>')).toBe(false);
  });

  test('interactive widgets outside a form are listed, hidden inputs and form fields are not', () => {
    const html = page('<title>x</title>', '<main><h1>x</h1><input type="range" name="loan"><select id="tenor"><option>1</option></select><input type="hidden" name="t"><form><input name="inside"></form></main>');
    expect(extractPage(html, `${ORIGIN}/`, ORIGIN).widgets).toEqual(['input[type=range] loan', 'select tenor']);
  });
});

describe('audit/pages content', () => {
  test('a Cloudflare-obfuscated email is decoded and its /cdn-cgi link is never a crawl candidate', () => {
    // "a@b.co" XOR 0x2a, with the key as the first byte.
    const hex = (s: string, key = 0x2a) => key.toString(16).padStart(2, '0') + [...s].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, '0')).join('');
    const html = page('<title>x</title>', `<main><h1>x</h1><p>Mail <a href="/cdn-cgi/l/email-protection#${hex('a@b.co')}"><span class="__cf_email__" data-cfemail="${hex('a@b.co')}">[email&#160;protected]</span></a> today.</p></main>`);
    const f = extractPage(html, `${ORIGIN}/`, ORIGIN);
    const md = toSectionedMarkdown(f.mainHtml);
    expect(md).toContain('a@b.co');
    expect(md).not.toContain('protected');
    expect(md).not.toContain('cdn-cgi');
    expect(f.links.some((l) => l.includes('/cdn-cgi/'))).toBe(false);
  });

  test('banner and decorative images are dropped, content images with alt text stay', () => {
    const html = page(
      '<title>x</title>',
      '<main><h1>x</h1><div class="hero-slider"><img src="/a.jpg" alt="Slide one"></div><img src="/uploads/banner-2024.jpg" alt="Promo"><img src="/deco.png" alt=""><img src="/team.jpg" alt="Our team"></main>',
    );
    const md = toSectionedMarkdown(extractPage(html, `${ORIGIN}/`, ORIGIN).mainHtml);
    expect(md).toContain('![Our team](/team.jpg)');
    for (const gone of ['a.jpg', 'banner-2024', 'deco.png']) expect(md).not.toContain(gone);
  });
});

describe('url-map for an excluded path', () => {
  test('an excluded page keeps a pending row with kit:excluded', () => {
    const r = mergeUrlMap(null, [url('/'), url('/old/x', { fetched: false, status: null, excluded: true })], ORIGIN, '2026-12-04');
    expect(r.rows.find((x) => x.legacy === '/old/x')).toMatchObject({ action: 'pending', decision: 'kit:excluded', status: '-' });
  });
});

describe('argument parsing', () => {
  test('--check-map accepts --include, still refuses --exclude and --capture', () => {
    expect(parseAudit(['--check-map', '--include', '/blog/'])).toMatchObject({ checkMap: true, include: ['/blog/'] });
    expect(() => parseAudit(['--check-map', '--exclude', '/x'])).toThrow('--check-map');
  });

  test('palette --per-image, and it does not combine with --name', () => {
    expect(parsePalette(['a.png', 'b.png', '--per-image'])).toMatchObject({ perImage: true });
    expect(parsePalette(['a.png']).perImage).toBe(false);
    expect(() => parsePalette(['a.png', '--per-image', '--name', 'x'])).toThrow('--per-image');
  });
});
