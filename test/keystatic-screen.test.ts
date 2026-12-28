// What keeps an update of Keystatic from breaking the admin: the tested version, and one list of
// the places the kit relies on. The browser half is scripts/check-admin.mjs, run by ci.yml.
import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const files = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), { use_blog: true }, false).answers);
const text = (path: string) => files.get(path)!.data.toString();
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-screen-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, 'scripts'));
const check = join(dir, 'scripts/check-keystatic-version.mjs');
writeFileSync(check, text('scripts/check-keystatic-version.mjs'));

const runCheck = (dependencies: Record<string, string>) => {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies }));
  const { exitCode, stderr } = Bun.spawnSync([process.execPath, check]);
  return { exitCode, stderr: stderr.toString() };
};

test('a new site has the version of Keystatic that the check asks for', () => {
  expect(runCheck(JSON.parse(text('package.json')).dependencies)).toEqual({ exitCode: 0, stderr: '' });
});

test('another version is named, with the command that sets the tested one', () => {
  const { dependencies } = JSON.parse(text('package.json'));
  const core = '@keystatic/core';
  for (const version of ['0.0.1', `^${dependencies[core]}`]) {
    const { exitCode, stderr } = runCheck({ ...dependencies, [core]: version });
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`${core}: ${version} in package.json`);
    expect(stderr).toContain(`Run: bun add --exact ${core}@${dependencies[core]}\n`);
  }
});

test('the Dependabot of the kit watches the version that sites get', () => {
  const read = (path: string) => readFileSync(join(ROOT, '.github', path), 'utf8');
  const watched = JSON.parse(read('keystatic/package.json')).dependencies;
  const { dependencies } = JSON.parse(text('package.json'));
  expect(watched).toEqual(Object.fromEntries(Object.entries(dependencies).filter(([name]) => name.startsWith('@keystatic/'))));
  const { updates } = Bun.YAML.parse(read('dependabot.yml')) as { updates: { directory: string; cooldown?: object }[] };
  // Without the cooldown line, a security fix is proposed three days late.
  expect(updates.find(({ directory }) => directory === '/.github/keystatic')?.cooldown).toEqual({ exclude: ['*'] });
});

test('the Dependabot of a site leaves Keystatic alone', () => {
  const { updates } = Bun.YAML.parse(text('.github/dependabot.yml')) as { updates: { 'package-ecosystem': string; ignore: object[] }[] };
  // No `update-types`: with it, a security fix would still be proposed.
  expect(updates.find((update) => update['package-ecosystem'] === 'bun')!.ignore).toContainEqual({ 'dependency-name': '@keystatic/*' });
});

test("only keystatic-screen.ts looks for a part of Keystatic's screen", () => {
  const others = [...files.keys()].filter((path) => /^(src\/kit|keystatic)\/.*\.ts$/.test(path) && path !== 'src/kit/keystatic-screen.ts');
  expect(others.length).toBeGreaterThan(8);
  for (const path of others) {
    // Its own elements are marked with "admin-".
    const foreign = [...text(path).matchAll(/(?:querySelector(?:All)?(?:<\w+>)?|closest)\(\s*([^)]*)/g)].map((m) => m[1]!).filter((selector) => !selector.includes('admin-'));
    expect({ path, foreign }).toEqual({ path, foreign: [] });
  }
});

test('the admin page loads the styles of the kit first, so that those of the site win', () => {
  const imports = [...text('src/pages/keystatic/[...params].astro').matchAll(/^import .*'(.+)';$/gm)].map((m) => m[1]);
  expect(imports[0]).toBe('../../kit/admin.css');
  expect(imports).toContain('../../../keystatic.config');
});

test('admin.css finds a group of fields the same way', async () => {
  const entry = join(dir, 'keystatic-screen.ts');
  writeFileSync(entry, text('src/kit/keystatic-screen.ts'));
  const { PLACES } = await import(entry);
  const css = text('src/kit/admin.css').replace(/\/\*[\s\S]*?\*\//g, '').replaceAll("'", '"');
  for (const { selector } of [PLACES.group, PLACES.groupLabel]) expect(css).toContain(`\n${selector} {`);
  // While a filter is in use, ours stands in for the table, so it is hidden by the same place.
  const hidden = PLACES.articleTable.selector.replace('main:has(#page-title)', 'main:has(#page-title):has(.admin-filter[data-active])');
  expect(css).toContain(`\n${hidden} {`);
  // Nothing else in it hangs on what Keystatic writes into the page.
  const rest = [PLACES.group.selector, PLACES.groupLabel.selector, hidden].reduce((left, selector) => left.replaceAll(selector.replace('form ', ''), ''), css);
  expect([...rest.matchAll(/\[(?!data-(?:level|active|state|outside|empty)|open|aria-(?:pressed|current))[^\]]+\]/g)].map((m) => m[0]).filter((part) => part !== '[role="group"]')).toEqual([]);
});
