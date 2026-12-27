// A site's own unit tests run in its deploy, before the build. This runs the starter's
// SEO tests in a site where a developer added pages, which no other CI job has.
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-seo-')));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function put(path: string, content: string | Buffer) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
}

// The kit does not install astro. The data here is valid, so this only has to apply the transforms.
const ZOD = `
const make = (parse) => ({ parse, nullish: () => make((v) => (v == null ? v : parse(v))), transform: (f) => make((v) => f(parse(v))) });
export const z = {
  string: () => make((v) => v),
  array: (item) => make((v) => v.map(item.parse)),
  object: (shape) => make((v) => Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, s.parse(v[k])]))),
};
`;

test("the starter's SEO tests pass in a site with pages of its own", () => {
  const DESCRIPTION = 'What Acme does.';
  const files = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), { site_name: 'Acme', site_description: DESCRIPTION }, false).answers);
  for (const [path, file] of files) if (path.startsWith('src/')) put(path, file.data);
  put('node_modules/astro/package.json', JSON.stringify({ name: 'astro', type: 'module', exports: { './zod': './zod.js' } }));
  put('node_modules/astro/zod.js', ZOD);

  const seo = files.get('src/lib/seo.ts')?.data.toString('utf8') ?? '';
  const rows = {
    '/thanks/': { title: 'Thanks', description: DESCRIPTION }, // noindex, or the home page took its text
    '/about/': { title: 'About', description: 'word '.repeat(50) },
    '/services/': { title: 'Services', description: '' },
  };
  const added = seo.replace("  '/404/': {", `${JSON.stringify(rows).slice(1, -1)},\n  '/404/': {`);
  expect(added).not.toBe(seo);
  put('src/lib/seo.ts', added);

  const r = Bun.spawnSync(['bun', 'test', './src/lib/seo.test.ts'], { cwd: dir, env: { PATH: process.env.PATH ?? '' }, stdin: 'ignore' });
  const out = r.stdout.toString() + r.stderr.toString();
  expect(out).toContain(' 0 fail');
  expect(r.exitCode).toBe(0);
});
