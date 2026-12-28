// scripts/check-admin.mjs in Chromium, on a stand-in for Keystatic and `astro dev`. The real admin
// is opened by ci.yml; its two sites have no entry in a folder.
import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { hasChromium } from './intake/fixture-server.ts';

const ROOT = resolve(import.meta.dir, '..');
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-check-admin-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const files = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), {}, false).answers);
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
for (const path of ['scripts/check-admin.mjs', 'src/kit/keystatic-screen.ts']) write(path, files.get(path)!.data.toString());
write('src/kit/admin.css', 'a { color: var(--kui-color); }');
write('package.json', '{"type":"module"}');
write('keystatic.config.ts', `export default { collections: { notes: { schema: { title: { kind: 'form' } } } } };`);
write('node_modules/@keystatic/core/package.json', '{"name":"@keystatic/core","type":"module","exports":{"./reader":"./reader.js"}}');
write('node_modules/@keystatic/core/reader.js', `export const createReader = () => ({ collections: { notes: { list: async () => ['a/b'] } } });`);
symlinkSync(join(ROOT, 'node_modules/playwright-core'), join(dir, 'node_modules/playwright-core'));

// One page for every address, which reads its own address, and a 404 for an encoded slash.
const PAGE = `<main></main><script>
  const [, entry] = location.pathname.split('/item/');
  document.querySelector('main').innerHTML = entry === undefined || entry === 'a%2Fb'
    ? '<form><input></form><div role="grid"><b role="rowheader">a/b</b></div>' : 'Not found';
</script>`;
write('node_modules/.bin/astro', `#!/usr/bin/env bun
const page = ${JSON.stringify(PAGE)};
Bun.serve({
  hostname: 'localhost',
  port: Number(process.argv[process.argv.indexOf('--port') + 1]),
  fetch: ({ url }) => (url.includes('%2F') ? new Response('', { status: 404 }) : new Response(page, { headers: { 'content-type': 'text/html' } })),
});`);
chmodSync(join(dir, 'node_modules/.bin/astro'), 0o755);

// 90 s, because the check itself waits 60 s before it says what never came.
test.skipIf(!hasChromium)('an entry in a folder is opened, though the dev server has no page at its address', async () => {
  const run = Bun.spawn([process.execPath, 'scripts/check-admin.mjs', 'notes'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
  const [out, err] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
  expect({ out, err, code: await run.exited }).toEqual({ out: 'check-admin: 3 of 3 screens in order.\n', err: '', code: 0 });
}, 90_000);
