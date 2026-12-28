// The icons of the admin menu: src/kit/admin-menu.ts and the admin page that prints them.
import { afterAll, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const render = (over: Record<string, unknown>) => renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), over, false).answers);
const files = render({ use_whatsapp: true, use_analytics: true });
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-admin-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const entry = join(dir, 'admin-menu.ts');
writeFileSync(entry, files.get('src/kit/admin-menu.ts')?.data ?? '');
writeFileSync(join(dir, 'keystatic-screen.ts'), files.get('src/kit/keystatic-screen.ts')?.data ?? '');

const set = { icons: { mail: { body: '<path d="M1 1"/>' } }, aliases: { envelope: { parent: 'mail' } } };

test('an item is found by the end of its address, on every branch', async () => {
  const { menuIconStyle } = await import(entry);
  const css: string = menuIconStyle(set, { contactPage: 'mail' });
  expect(css).toContain('nav a:is([href$="/collection/contactPage"],[href$="/singleton/contactPage"])');
  expect(css).toContain(encodeURIComponent('<path d="M1 1"/>'));
  // It is printed inside a <style>, so nothing in it may close the element.
  expect(css).not.toContain('</');
});

test('an old name of an icon works, an unknown one stops the build', async () => {
  const { menuIconStyle } = await import(entry);
  expect(menuIconStyle(set, { a: 'envelope' })).toBe(menuIconStyle(set, { a: 'mail' }));
  expect(() => menuIconStyle(set, { a: 'nope' })).toThrow('"nope", chosen for "a"');
});

test('the starter picks an icon for every item of its menu, and no other', () => {
  for (const tree of [files, render({ use_whatsapp: false, use_analytics: false }), render({ use_blog: true })]) {
    const config = tree.get('keystatic.config.ts')!.data.toString();
    const menu = config.slice(config.indexOf('navigation: {'), config.indexOf('collections: {'));
    const items = [...menu.matchAll(/'(\w+)'(?!:)/g)].map((m) => m[1]!);
    const chosen = [...tree.get('keystatic/menu-icons.ts')!.data.toString().matchAll(/^  (\w+): '/gm)].map((m) => m[1]!);
    expect(items.length).toBeGreaterThan(3);
    expect(chosen.sort()).toEqual(items.sort());
  }
});

// The kit does not install astro, so this expands the glob the way Vite does: `import: 'default'`
// becomes a named import, which stops the build when the file has no such export.
let sites = 0;
async function adminPageIcons(menuIcons: string | null, params?: string) {
  const site = join(dir, `site-${sites++}`);
  const put = (path: string, data: string) => {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), data);
  };
  if (menuIcons !== null) put('keystatic/menu-icons.ts', menuIcons);
  for (const path of ['src/kit/admin-menu.ts', 'src/kit/keystatic-screen.ts']) put(path, files.get(path)!.data.toString());
  put('node_modules/@iconify-json/lucide/index.js', `export const icons = ${JSON.stringify(set)};`);

  const page = files.get('src/pages/keystatic/[...params].astro')!.data.toString();
  const code = page.slice(page.indexOf('// A glob, not an import'), page.indexOf('\n---\n'));
  const glob = /import\.meta\.glob(?:<.*?>)?\('([^']+)', (\{.*?\})\)/;
  const [, path, options] = glob.exec(code) ?? [];
  expect(path).toBe('../../../keystatic/menu-icons.ts');
  const name = /import: '(\w+)'/.exec(options!)?.[1];
  const imported = menuIcons === null ? '' : `import ${name ? `{ ${name} as file }` : '* as file'} from '${path}';\n`;
  put(
    'src/pages/keystatic/page.ts',
    `${imported}const Astro = { params: { params: ${JSON.stringify(params)} } };\n${code.replace(glob, menuIcons === null ? '({})' : '({ file })')}\nexport { menuIcons };\n`
  );
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const { menuIcons: css } = await import(join(site, 'src/pages/keystatic/page.ts'));
    return { css, warnings: warn.mock.calls.map(([text]) => String(text)) };
  } finally {
    warn.mockRestore();
  }
}

test('the admin page prints the icons a site chose, and none without the file', async () => {
  const chosen = `import { icons } from '@iconify-json/lucide';\nimport { menuIconStyle } from '../src/kit/admin-menu';\nexport default menuIconStyle(icons, { posts: 'mail' });\n`;
  const { css, warnings } = await adminPageIcons(chosen);
  expect(css).toContain('/collection/posts');
  expect(warnings).toEqual([]);
  expect(await adminPageIcons(null)).toEqual({ css: undefined, warnings: [] });
});

test("a site's own older icons file, without a default export, does not stop the build", async () => {
  const older = "export const MENU_ICONS = { posts: 'mail' };\nexport const menuIconStyle = () => 'nav{}';\n";
  const { css, warnings } = await adminPageIcons(older);
  expect(css).toBeUndefined();
  expect(warnings).toEqual([expect.stringContaining('keystatic/menu-icons.ts does not default-export')]);
  // The admin has dozens of pages; one warning is enough.
  expect((await adminPageIcons(older, 'collection/posts')).warnings).toEqual([]);
});
