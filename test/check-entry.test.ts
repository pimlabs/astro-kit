// scripts/check.mjs, the one list of checks in a site. Renders real sites, replaces
// each check with a stub that reports how it was called, and compares that with the
// steps of deploy.yml, so a check wired into CI alone fails here.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isStarter, loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const kit = loadKit(ROOT);
const temps: string[] = [];
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

type Given = Record<string, unknown>;
const render = (given: Given) => renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);
/** Every check but the one that needs a browser. */
const checksOf = (files: ReturnType<typeof render>) => [...files.keys()].filter((p) => /^scripts\/check-(?!admin\.).*\.mjs$/.test(p)).map((p) => p.slice('scripts/'.length));

/** scripts/ of a rendered site, each check a stub. `fail` names the ones that exit 1, `gone` the ones that are not there. */
function site(given: Given, { fail = [] as string[], gone = [] as string[], dist = true } = {}): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-check-')));
  temps.push(dir);
  mkdirSync(join(dir, 'scripts'));
  if (dist) mkdirSync(join(dir, 'dist'));
  const files = render(given);
  writeFileSync(join(dir, 'scripts/check.mjs'), files.get('scripts/check.mjs')!.data);
  for (const name of checksOf(files)) {
    if (gone.includes(name)) continue;
    writeFileSync(join(dir, 'scripts', name), `console.log(['RAN ${name}', ...process.argv.slice(2)].join(' '), process.cwd() === ${JSON.stringify(dir)} ? '' : 'WRONG CWD');\nprocess.exit(${fail.includes(name) ? 1 : 0});\n`);
  }
  return dir;
}

function run(dir: string, ...args: string[]) {
  // From another directory on purpose: one check reads process.cwd().
  const r = Bun.spawnSync([process.execPath, join(dir, 'scripts/check.mjs'), ...args], { cwd: tmpdir(), env: { PATH: process.env.PATH ?? '' }, stdin: 'ignore' });
  const out = r.stdout.toString();
  return { code: r.exitCode, out, err: r.stderr.toString(), ran: [...out.matchAll(/^RAN (.*?) *$/gm)].map((m) => m[1]) };
}

/** The check steps of deploy.yml, before and after the build, without the production switch. */
function ciSteps(given: Given) {
  const wf = render(given).get('.github/workflows/deploy.yml')!.data.toString();
  const steps = (s: string) => [...s.matchAll(/run: bun scripts\/(check-.*)$/gm)].map((m) => m[1].replace(/ \$\{\{.*\}\}/, '').trim()).sort();
  const build = wf.indexOf('- run: "bun run build"');
  expect(build).toBeGreaterThan(0);
  return { before: steps(wf.slice(0, build)), after: steps(wf.slice(build)) };
}

const REBUILD = { intake: 'rebuild', legacy_url: 'https://www.example.com' };
/** Left out of deploy.yml on purpose: a save in the admin must go live also while the version waits. */
const HERE_ONLY = 'check-keystatic-version.mjs';
const VARIANTS: Record<string, Given> = {
  defaults: {},
  minimal: { use_keystatic: false, use_analytics: false, use_web3forms: false },
  'intake new': { intake: 'new' },
  'intake rebuild': REBUILD,
  launched: { ...REBUILD, site_host: 'www.example.com', route_mode: 'zone_route' },
};

describe('scripts/check.mjs', () => {
  for (const [name, given] of Object.entries(VARIANTS)) {
    test(`${name}: runs what deploy.yml runs, before and after the build`, () => {
      const dir = site(given);
      const ci = ciSteps(given);
      const source = run(dir), dist = run(dir, '--dist');
      expect(ci.before).not.toContain(HERE_ONLY);
      expect(source.ran.includes(HERE_ONLY)).toBe(given.use_keystatic !== false);
      expect(source.ran.filter((name) => name !== HERE_ONLY).sort()).toEqual(ci.before);
      expect(dist.ran.sort()).toEqual(ci.after);
      expect([source.code, dist.code]).toEqual([0, 0]);
      const names = new Set([...source.ran, ...dist.ran].map((c) => c.split(' ')[0]));
      expect([...names].sort()).toEqual(checksOf(render(given)).sort());
    });
  }

  test('--production reaches the spec and parity gates only', () => {
    expect(run(site(REBUILD), '--dist', '--production').ran).toEqual(['check-spec.mjs --dist --production', 'check-parity.mjs --dist --production', 'check-dist-assets.mjs', 'check-dist-seo.mjs']);
  });

  test('a failed check does not stop the others, and the exit code is 1', () => {
    const r = run(site(REBUILD, { fail: ['check-design.mjs', 'check-spec.mjs'] }));
    expect(r.ran).toHaveLength(6);
    expect(r.out).toContain('check: 4 passed, 2 failed: check-design.mjs, check-spec.mjs');
    expect(r.code).toBe(1);
  });

  test('a check the site deleted is skipped and named', () => {
    const r = run(site({}, { gone: ['check-design.mjs'] }));
    expect(r.out).toContain('1 skipped, not in scripts/: check-design.mjs');
    expect(r.code).toBe(0);
  });

  test('no build, an unknown option, or --production without --dist exits 2 and runs nothing', () => {
    const dir = site({}, { dist: false });
    for (const args of [['--dist'], ['--dits'], ['--production']]) {
      const r = run(dir, ...args);
      expect(r.code).toBe(2);
      expect(r.ran).toEqual([]);
      expect(r.err).toStartWith('check: ');
    }
  });

  test('it is managed, and package.json names no check in check or check:dist', () => {
    expect(isStarter(kit, 'scripts/check.mjs')).toBe(false);
    for (const given of Object.values(VARIANTS)) {
      const { scripts } = JSON.parse(render(given).get('package.json')!.data.toString());
      expect(scripts.check).toBe('astro check && bun scripts/check.mjs');
      expect(scripts['check:dist']).toBe('bun scripts/check.mjs --dist');
    }
  });
});
