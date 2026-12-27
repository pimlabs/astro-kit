// The managed sitemap-lastmod.mjs, rendered with a route map and run on a small git repository.
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { cleanup, put, sh, tmp } from './engine/helpers.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const kit = loadKit(ROOT);
afterAll(cleanup);

const DATES = ['updatedDate', 'publishDate'];
const ROUTES = [
  { route: '^/privacy-policy/$', file: 'src/content/pages/privacy.md' },
  { route: '^/articles/([^/]+)/$', file: 'src/content/articles/$1.md', date: DATES },
  { route: '^/news/([^/]+)/$', file: 'src/content/news/$1.md', date: 'day' },
];
const post = (front: string) => `---\ntitle: A\n${front}\n---\nupdatedDate: 2030-01-01\n`;

const FILES: Record<string, string> = {
  'src/content/pages/privacy.md': post('publishDate: 2020-01-01'),
  'src/content/articles/changed.md': post('publishDate: 2020-01-01\nupdatedDate: "2021-02-03"'),
  'src/content/articles/new.md': post('publishDate: 2020-01-01\nupdatedDate: null'),
  'src/content/articles/zoned.md': post('publishDate: 2020-01-01T08:00:00+07:00'),
  'src/content/articles/unzoned.md': post('publishDate: 2020-01-01T08:00'),
  'src/content/articles/impossible.md': post('publishDate: 2020-02-30'),
  'src/content/articles/planned.md': post('publishDate: 2020-01-01\nupdatedDate: 2999-01-01'),
  'src/content/articles/future.md': post('publishDate: 2999-01-01T08:00:00+07:00'),
  'src/content/articles/none.md': post('draft: false'),
  'src/content/articles/crlf.md': post('publishDate: 2020-01-01').replaceAll('\n', '\r\n'),
  'src/content/articles/V1.2 café.md': post('publishDate: 2020-01-01'),
  'src/content/news/one.md': post('day: 2022-05-06'),
};

test('a route with `date` reads its front matter and never git, any other route reads git', () => {
  const dir = tmp();
  const script = renderTree(join(ROOT, 'template'), resolveAnswers(kit, { lastmod_routes: ROUTES }, false).answers).get('scripts/sitemap-lastmod.mjs')!;
  const paths = ['/privacy-policy/', ...['changed', 'new', 'zoned', 'unzoned', 'impossible', 'planned', 'future', 'none', 'crlf', 'V1.2 café', 'absent'].map((name) => `/articles/${name}/`), '/news/one/', '/contact/'];
  put(dir, {
    ...FILES,
    'scripts/sitemap-lastmod.mjs': script.data.toString('utf8'),
    'run.mjs': `import { withLastmod } from './scripts/sitemap-lastmod.mjs';
console.log(JSON.stringify(Object.fromEntries(${JSON.stringify(paths)}.map((p) => [p, withLastmod({ url: 'https://example.test' + p }).lastmod ?? null]))));`,
  });
  sh(dir, 'git', 'init', '-q');
  sh(dir, 'git', 'add', '-A');
  sh(dir, 'git', 'commit', '-q', '-m', 'migrate');
  const committed = sh(dir, 'git', 'log', '-1', '--format=%cI');
  expect(JSON.parse(sh(dir, 'bun', 'run.mjs'))).toEqual({
    '/privacy-policy/': committed,
    '/articles/changed/': '2021-02-03',
    '/articles/new/': '2020-01-01',
    '/articles/zoned/': '2020-01-01T08:00:00+07:00',
    '/articles/unzoned/': '2020-01-01',
    '/articles/impossible/': null,
    '/articles/planned/': '2020-01-01',
    '/articles/future/': null,
    '/articles/none/': null,
    '/articles/crlf/': '2020-01-01',
    '/articles/V1.2 café/': '2020-01-01',
    '/articles/absent/': null,
    '/news/one/': '2022-05-06',
    '/contact/': null,
  });
});
