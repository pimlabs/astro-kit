import { describe, expect, setDefaultTimeout, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { generate } from '../scripts/gen-docs.ts';
import * as api from '../scripts/public-api.ts';
import { loadKit } from '../src/kit.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = join(import.meta.dir, '..');

test('generated reference docs are up to date', () => {
  for (const [rel, expected] of Object.entries(generate())) {
    const actual = existsSync(join(ROOT, rel)) ? readFileSync(join(ROOT, rel), 'utf8') : '';
    expect(actual === expected, `${rel} is out of date with kit.yml or template/. Run: bun run docs`).toBe(true);
  }
});

test('no test awaits a promise through expect(p).rejects or .resolves', () => {
  // Why is in test/failure.ts; use failure() from there instead.
  const nested = /\)\s*\.(rejects|resolves)\./;
  const hits = [...new Bun.Glob('**/*.ts').scanSync(join(ROOT, 'test'))].filter((rel) => nested.test(readFileSync(join(ROOT, 'test', rel), 'utf8')));
  expect(hits).toEqual([]);
});

describe('every public name has a description in scripts/public-api.ts, and no description is left over', () => {
  const repo = loadKit(ROOT);
  const site = api.widestSite(repo);
  const same = (inCode: Iterable<string>, described: object) => {
    const code = [...new Set(inCode)].sort();
    // A reader whose pattern stopped matching would otherwise agree with an empty list.
    expect(code.length).toBeGreaterThan(0);
    expect(Object.keys(described).sort()).toEqual(code);
  };

  test('commands', () => same(api.commandsInCode(), api.COMMANDS));

  test('flags, per command', () => {
    const flags = api.flagsInCode();
    for (const [name, c] of Object.entries(api.COMMANDS)) expect([name, ...Object.keys(c.flags).sort()]).toEqual([name, ...[...(flags[name] ?? [])].sort()]);
    // Every option the shared parser knows is used by some command, so none can stay undocumented.
    const engine = ['new', 'adopt', 'update', 'release', 'version'].flatMap((c) => flags[c]);
    expect([...new Set(engine)].sort()).toEqual(api.engineFlagsInCode().sort());
  });

  test('astro-kit help names every command and flag', () => {
    const help = Bun.spawnSync(['bun', join(ROOT, 'bin/astro-kit'), 'help']).stdout.toString();
    const names = Object.entries(api.COMMANDS).flatMap(([name, c]) => [`  ${name}`, ...Object.keys(c.flags)]);
    expect(names.filter((n) => !help.includes(n))).toEqual([]);
  });

  test('environment variables of the command', () => same(api.cliEnvInCode(), api.CLI_ENV));

  test('exports of managed modules', () => {
    const modules = api.modulesInCode(site.managed);
    same(Object.keys(modules), { ...api.MODULES, ...api.INTERNAL_MODULES });
    for (const [path, doc] of Object.entries(api.MODULES)) same(modules[path], { ...doc, ...Object.fromEntries((api.INTERNAL_EXPORTS[path] ?? []).map((n) => [n, ''])) });
  });

  test('starter files import only documented exports of managed modules', () => {
    const undocumented: string[] = [];
    for (const [path, f] of site.starter) {
      for (const m of f.data.toString().matchAll(/^import (?:type )?(\{[^}]*\}|\w+) from '([^']*\/(?:kit|scripts)\/[^']+)'/gm)) {
        const target = Object.keys(api.MODULES).find((k) => k.replace(/\.ts$/, '').endsWith(m[2].replace(/^[./]+/, '').replace(/\.ts$/, '')));
        const names = m[1].startsWith('{') ? m[1].slice(1, -1).split(',').map((n) => n.trim().replace(/^type | as .*$/g, '')).filter(Boolean) : ['default'];
        for (const n of names) if (!target || !Object.hasOwn(api.MODULES[target], n)) undocumented.push(`${path}: ${n} from ${m[2]}`);
      }
    }
    expect(undocumented).toEqual([]);
  });

  test('managed scripts', () => same(api.scriptsInCode(site.managed), api.SCRIPTS));
  test('variables and secrets of a site', () => same(api.siteEnvInCode(repo), api.SITE_ENV));
  test('branches deploy.yml runs on', () => same(api.branchesInCode(site.managed), api.BRANCHES));
  test('starter files that managed code reads', () => same(Object.keys(api.readsInCode(site)), api.READS));
  test('package.json scripts', () => same(Object.keys(api.packageScriptsInCode(site.starter)), api.PACKAGE_SCRIPTS));

  test('names in the page still exist in the file that implements them', () => {
    expect(api.BROWSER.filter((b) => !site.managed.get(b.file)?.data.toString().includes(b.proof)).map((b) => b.name)).toEqual([]);
  });
});

test('links between the documentation pages resolve', () => {
  const slug = (h: string) => h.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
  const headings = (text: string) => [...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1]));
  const broken: string[] = [];
  for (const rel of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', ...new Bun.Glob('docs/{*,guide/*,reference/*}.md').scanSync(ROOT)]) {
    const text = readFileSync(join(ROOT, rel), 'utf8').replace(/^```[\s\S]*?^```/gm, '');
    for (const m of text.matchAll(/\]\((?!https?:|mailto:)([^)\s#]*)(?:#([^)\s]+))?\)/g)) {
      const target = m[1] ? join(ROOT, dirname(rel), m[1]) : join(ROOT, rel);
      if (!existsSync(target)) broken.push(`${rel}: ${m[1]}`);
      else if (m[2] && target.endsWith('.md') && !headings(readFileSync(target, 'utf8')).includes(m[2])) broken.push(`${rel}: ${m[1]}#${m[2]}`);
    }
  }
  expect(broken).toEqual([]);
});
