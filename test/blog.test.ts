// The managed code of the blog: what is live, and what goes with what.
import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const files = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), { use_blog: true }, false).answers);
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-blog-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (path: string, data: string | Buffer) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), data);
};
for (const name of ['blog.ts', 'article-order.mjs', 'unused-originals.mjs']) put(name, files.get(`src/kit/${name}`)!.data);
const blog = await import(join(dir, 'blog.ts'));
put('admin-data.ts', files.get('src/kit/admin-data.ts')!.data);
const admin = await import(join(dir, 'admin-data.ts'));
put('article-rows.ts', files.get('src/kit/article-rows.ts')!.data);
const list = await import(join(dir, 'article-rows.ts'));
for (const name of ['article-reader.ts', 'keystatic-screen.ts']) put(name, files.get(`src/kit/${name}`)!.data);
const reader = await import(join(dir, 'article-reader.ts'));

test('an article is live once it is published and its day has begun in the zone of the site', () => {
  const evening = new Date('2026-03-01T18:00:00Z');
  expect(blog.today('UTC', evening)).toBe('2026-03-01');
  expect(blog.today('Asia/Jakarta', evening)).toBe('2026-03-02');
  const live = (status: string | null, publishDate: string | null) => blog.isLive({ status, publishDate }, '2026-03-02');
  expect(live('published', '2026-03-02')).toBe(true);
  expect(live('published', '2026-03-02T08:00:00+07:00')).toBe(true);
  expect(live('published', '2026-03-03')).toBe(false);
  expect(live('published', null)).toBe(false);
  for (const status of ['draft', 'archived', '', null]) expect(live(status, '2026-03-01')).toBe(false);
});

test('a slug is lowercase words with one hyphen or underscore between them', () => {
  for (const slug of ['a', 'my-article_2', '2026']) expect(blog.SLUG.test(slug), slug).toBe(true);
  for (const slug of ['', 'News', 'v1.2', 'café', '-a', 'a-', 'a--b', 'a-_b', 'a\n', 'seo?', 'c#', '100%', 'a b', 'a/b', '.a', 'a.', '.', 'a&b', '@a', 'a*', 'a:b', "it's"]) expect(blog.SLUG.test(slug), slug).toBe(false);
});

test('an empty list has one page, and a full page adds no empty one', () => {
  const sizes = (count: number) => blog.paginate(Array(count).fill(0), 12).map((page: { items: unknown[] }) => page.items.length);
  expect(sizes(0)).toEqual([0]);
  expect(sizes(12)).toEqual([12]);
  expect(sizes(13)).toEqual([12, 1]);
});

test('related articles share tags first, then the category, then are the newest', () => {
  const article = (slug: string, category: string | null, ...tags: string[]) => ({ slug, category, tags });
  const all = [article('newest', null), article('same-category', 'a'), article('me', 'a', 'x', 'y'), article('one-tag', 'b', 'x'), article('two-tags', 'b', 'y', 'x')];
  const slugs = (me: unknown, limit: number) => blog.relatedTo(me, all, limit).map((other: { slug: string }) => other.slug);
  expect(slugs(all[2], 9)).toEqual(['two-tags', 'one-tag', 'same-category', 'newest']);
  // Two articles without a category do not share one.
  expect(slugs(all[0], 1)).toEqual(['same-category']);
});

test('the text of an article is what a reader reads', () => {
  const markdown = '# Title\n\nA **bold** and *thin* [link](/a/), 2 * 3 and snake_case.\n\n![Alt](../x.png)\n\n- one\n- two\n\n| a | b |\n| - | - |\n\n1 \\< 2 <br> end';
  expect(blog.plainText(markdown)).toBe('A bold and thin link, 2 * 3 and snake_case. one two 1 < 2 end');
  expect(blog.plainText('2 \\* 3 \\* 4, \\_a\\_ and \\[b\\](c)\\\nend')).toBe('2 * 3 * 4, _a_ and [b](c) end');
  // A space at the end of a paragraph, a reference typed as text, and one that stands for nothing.
  expect(blog.plainText('Text.&#x20;\n\nMore&#32;&amp; \\&amp; &lt;b&gt; &#42;a&#42; &nope; &#x110000;')).toBe('Text. More & &amp; <b> *a* &nope; &#x110000;');
  expect(blog.plainText('')).toBe('');
  expect(blog.readingMinutes('')).toBe(1);
  expect(blog.readingMinutes('word '.repeat(201))).toBe(2);
});

test('the admin lists the newest article first, and names no article that is not on the site', async () => {
  const post = (slug: string, status: string, date: string) => put(`site/src/content/posts/${slug}.md`, `---\ntitle: T\nstatus: ${status}\npublishDate: ${date}\n---\n`);
  post('old', 'published', '2026-01-01');
  post('new', 'published', "'2026-02-01'");
  post('gone', 'archived', '2026-01-15');
  post('draft', 'draft', '2026-03-01');
  post('undated', 'published', '');
  post('planned', 'published', '2999-01-01');
  const { articleOrder } = await import(join(dir, 'article-order.mjs'));
  expect(articleOrder(join(dir, 'site'))).toEqual(['new', 'old']);
  expect(articleOrder(join(dir, 'nowhere'))).toEqual([]);
});

test('the dashboard counts an article once, and an archived one nowhere', () => {
  const file = (status: string, publishDate: string | null, title = 'T') => ({ status, publishDate, title });
  const all = [
    file('published', '2026-03-02'),
    file('published', '2026-03-03'),
    file('published', null),
    file('published', '2026-03-03', ''),
    file('draft', '2026-01-01'),
    file('archived', '2026-01-01'),
  ];
  expect(admin.countArticles(all, 1, '2026-03-02')).toEqual({ published: 1, scheduled: 1, drafts: 3 });
  expect(admin.countArticles([], 0, '2026-03-02')).toEqual({ published: 0, scheduled: 0, drafts: 0 });
});

test('the photo library finds the photos of a text, and a photo by every word typed', () => {
  const images = '../../assets/images/posts/a';
  const text = `A\n\n![A \\[b\\]](${images}/my%20photo.webp)\n\n<!-- ![Old](${images}/50%.png) ![Hidden](${images}/hidden.png) -->\n\n![](<${images}/50%.png>)\n\n\`![Code](${images}/code.png)\``;
  // What Astro says it rendered: nothing from the comment or the code.
  expect(admin.photosInText(text, [`${images}/my photo.webp`, `${images}/50%.png`, './beside.png'])).toEqual([
    { path: 'posts/a/my photo.webp', alt: 'A [b]' },
    { path: 'posts/a/50%.png', alt: '' },
  ]);
  expect(admin.photosInText(text)).toEqual([]);
  const photo = { src: '/_astro/cover.a1.webp', thumb: '', alt: 'A dog in the snow', title: 'Winter' };
  for (const query of ['', ' snow  WINTER ']) expect(admin.matches(photo, query), query).toBe(true);
  // An address is no answer to a search: every photo has `webp` in it.
  for (const query of ['dog summer', 'cover', 'webp']) expect(admin.matches(photo, query), query).toBe(false);
  expect(['image/webp', 'image/jpeg', 'image/svg+xml', 'text/html; charset=utf-8', null].map(admin.extensionFor)).toEqual(['webp', 'jpg', 'svg', null, null]);
});

test('a photo is found by the title of any article that shows it', () => {
  const photo = { src: '', thumb: '', alt: 'Snow', title: 'Newest', usedIn: [{ title: 'Newest', path: '/blog/b/' }, { title: 'Older one', path: '/blog/a/' }] };
  expect(admin.matches(photo, 'older snow')).toBe(true);
  expect(admin.matches(photo, 'blog')).toBe(false);
});

const row = (slug: string, fields: object = {}) => ({ slug, title: slug, status: 'published', publishDate: '2026-03-01', category: null, tags: [], ...fields });

test('the state of an article in the list is the one the site goes by', () => {
  const state = (fields: object) => list.stateOf(row('a', fields), '2026-03-02');
  expect(state({})).toBe('live');
  expect(state({ publishDate: '2026-03-03' })).toBe('scheduled');
  expect(state({ publishDate: null })).toBe('incomplete');
  expect(state({ title: '' })).toBe('incomplete');
  expect(state({ slug: 'v1.2' })).toBe('incomplete');
  expect(state({ status: 'archived', title: '' })).toBe('archived');
  for (const status of ['draft', '', null]) expect(state({ status })).toBe('draft');
});

test('the filters and the search narrow the list together', () => {
  const rows = [
    row('old', { publishDate: '2026-01-01', category: 'news', tags: ['x'] }),
    row('new', { title: 'Snow in March', category: 'news' }),
    row('plan', { status: 'draft', publishDate: null, tags: ['x', 'y'] }),
    row('half', { title: '' }),
  ];
  const slugs = (filters: object, search = '') => list.filterArticles(rows, { state: '', category: '', tag: '', ...filters }, search, '2026-03-02').map((found: { slug: string }) => found.slug);
  // What has no date first, then the newest.
  expect(slugs({})).toEqual(['plan', 'half', 'new', 'old']);
  expect(slugs({ state: 'live' })).toEqual(['new', 'old']);
  // The dashboard counts an incomplete article as a draft, and its number leads here.
  expect(slugs({ state: 'draft' })).toEqual(['plan', 'half']);
  expect(slugs({ state: 'incomplete' })).toEqual(['half']);
  expect(slugs({ category: 'news', tag: 'x' })).toEqual(['old']);
  expect(slugs({}, ' march  SNOW ')).toEqual(['new']);
  expect(slugs({ tag: 'x' }, 'snow')).toEqual([]);
});

/** Reads entries as the list of Keystatic does: names, then every field in the order of the schema. */
async function visit(order: string[], entries: Record<string, Record<string, unknown> | null>, base = '/keystatic/collection/posts') {
  Object.assign(globalThis, { window: { location: { pathname: base } } });
  const parse = (value: unknown) => value ?? null;
  const parseWithSlug = (value: unknown) => {
    if (!value) throw new Error('required');
    return { name: value };
  };
  const schema = Object.fromEntries(order.map((key) => [key, { kind: 'form', reader: key === 'title' ? { parse, parseWithSlug } : { parse } }]));
  const { schema: heard, slugField, parseSlugForSort } = reader.listenTo({ slugField: 'title', schema });
  expect(Object.keys(heard)).toEqual(order);
  reader.forgetVisit();
  for (const slug of Object.keys(entries)) parseSlugForSort(slug);
  await Promise.resolve();
  for (const [slug, data] of Object.entries(entries)) {
    if (!data || Object.keys(data).some((key) => !order.includes(key))) continue;
    for (const [key, field] of Object.entries<{ reader: { parse(value: unknown): unknown; parseWithSlug(value: unknown, args: object): unknown } }>(heard)) {
      try {
        if (key === slugField) field.reader.parseWithSlug(data[key], { slug });
        else field.reader.parse(data[key]);
      } catch {}
    }
  }
  await Promise.resolve();
  Reflect.deleteProperty(globalThis, 'window');
  return reader.articles(base);
}

test('the list knows the fields of each article, whatever their order in the schema', async () => {
  const entries = {
    a: { title: 'A', status: 'published', publishDate: '2026-03-01', category: 'news', tags: ['x'] },
    b: { title: 'B', status: 'draft' },
    c: { title: 'C', status: 'archived', publishDate: '2026-01-01' },
  };
  const rows = [
    row('a', { title: 'A', category: 'news', tags: ['x'] }),
    row('b', { title: 'B', status: 'draft', publishDate: null }),
    row('c', { title: 'C', status: 'archived', publishDate: '2026-01-01' }),
  ];
  for (const order of [['title', 'status', 'publishDate', 'category', 'tags'], ['status', 'publishDate', 'title', 'category', 'tags'], ['tags', 'category', 'publishDate', 'status', 'title']]) {
    expect(await visit(order, entries)).toEqual(rows);
  }
});

test('an article that Keystatic refuses is in the list, and leaves the others as they are', async () => {
  const rows = await visit(['title', 'status', 'publishDate', 'category', 'tags'], {
    a: { title: 'A', status: 'draft' },
    untitled: { status: 'published', publishDate: '2026-03-01' },
    'unknown-key': { title: 'Key', other: 1 },
    'no-yaml': null,
    z: { title: 'Z', status: 'published', publishDate: '2026-13-01' },
  });
  expect(rows).toEqual([
    row('a', { title: 'A', status: 'draft', publishDate: null }),
    row('untitled', { title: '' }),
    row('z', { title: 'Z', publishDate: null }),
    ...['unknown-key', 'no-yaml'].map((slug) => row(slug, { title: '', status: null, publishDate: null, isUnreadable: true })),
  ]);
  expect(rows.map((article: object) => list.stateOf(article, '2026-03-02'))).toEqual(['draft', 'incomplete', 'incomplete', 'unreadable', 'unreadable']);
});

test('the articles of one branch are not shown on another', async () => {
  const spring = '/keystatic/branch/spring/collection/posts';
  expect(await visit(['title'], { a: { title: 'A' } }, spring)).toHaveLength(1);
  expect(reader.articles('/keystatic/collection/posts')).toEqual([]);
  expect(await visit(['title'], { a: { title: 'A' }, b: { title: 'B' } })).toHaveLength(2);
  expect(reader.articles(spring)).toEqual([]);
});

test('the numbers of the dashboard are read again for each screen', async () => {
  let builds = 0;
  const { fetch } = globalThis;
  globalThis.fetch = (async () => Response.json({ published: ++builds })) as unknown as typeof fetch;
  try {
    expect([await admin.dashboardData(), await admin.dashboardData()]).toEqual([{ published: 1 }, { published: 2 }]);
  } finally {
    globalThis.fetch = fetch;
  }
});

test('a day that does not exist is no date', () => {
  for (const date of ['2026-13-01', '2026-02-30', 'soon', '', null]) expect(list.dayOf(date), `${date}`).toBeNull();
  expect(list.dayOf('2026-02-28T08:00:00+07:00')).toBe('2026-02-28');
});

test('a month of the calendar has whole weeks from Monday to Sunday', () => {
  const ends = (month: string) => {
    const weeks: string[][] = list.weeksOf(month);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    return [weeks.length, weeks[0]![0], weeks.at(-1)![6]];
  };
  expect(ends('2026-12')).toEqual([5, '2026-11-30', '2027-01-03']);
  expect(ends('2027-02')).toEqual([4, '2027-02-01', '2027-02-28']);
  expect(ends('2026-08')).toEqual([6, '2026-07-27', '2026-09-06']);
  expect([list.shiftMonth('2026-12', 1), list.shiftMonth('2026-01', -1)]).toEqual(['2027-01', '2025-12']);
});

test('a photo saved again is the same photo, and one in another colour is not', () => {
  const pixels = (value: (at: number) => number) => Uint8Array.from({ length: 300 }, (_, at) => value(at));
  const photo = pixels((at) => (at * 37) % 200);
  expect(admin.isSamePhoto(photo, pixels((at) => ((at * 37) % 200) + (at % 4)))).toBe(true);
  expect(admin.isSamePhoto(photo, pixels((at) => ((at * 37) % 200) + 6))).toBe(false);
  expect(admin.isSamePhoto(pixels((at) => (at % 3 === 0 ? 220 : 0)), pixels((at) => (at % 3 === 2 ? 220 : 0)))).toBe(false);
  // Two title cards that differ in one word.
  expect(admin.isSamePhoto(pixels(() => 255), pixels((at) => (at < 3 ? 180 : 255)))).toBe(false);
  // An SVG has no small copy.
  expect(admin.isSamePhoto(new Uint8Array(), new Uint8Array())).toBe(false);
});

test('only a copy of a content image that no page names is removed from dist', () => {
  put('built/src/assets/images/posts/a/cover.png', 'draft photo');
  put('built/src/assets/images/posts/b/cover.png', 'live photo');
  put('built/dist/_astro/cover.1.png', 'draft photo');
  put('built/dist/_astro/cover.2.png', 'live photo');
  put('built/dist/_astro/stray.3.png', 'not a content image');
  put('built/src/assets/images/posts/c/my café.svg', 'spaced photo');
  put('built/dist/_astro/my café.4.svg', 'spaced photo');
  put('built/dist/index.html', '<img src="/_astro/cover.2.png"><img src="/_astro/my%20caf%C3%A9.4.svg">');
  // It reads src/ of the folder the build runs in.
  const run = `import { unusedOriginals } from ${JSON.stringify(join(dir, 'unused-originals.mjs'))};
    unusedOriginals().hooks['astro:build:done']({ dir: new URL(${JSON.stringify(`${pathToFileURL(join(dir, 'built/dist'))}/`)}), logger: { info() {} } });`;
  const r = Bun.spawnSync(['bun', '-e', run], { cwd: join(dir, 'built'), stdin: 'ignore' });
  expect(r.stderr.toString()).toBe('');
  expect(['cover.1.png', 'cover.2.png', 'stray.3.png', 'my café.4.svg'].filter((name) => existsSync(join(dir, 'built/dist/_astro', name)))).toEqual(['cover.2.png', 'stray.3.png', 'my café.4.svg']);
  expect(readFileSync(join(dir, 'built/src/assets/images/posts/a/cover.png'), 'utf8')).toBe('draft photo');
});
