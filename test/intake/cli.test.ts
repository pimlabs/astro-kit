import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BIN, cleanup, kit, makeKit, tmp } from '../engine/helpers.ts';
import { startFixture, type Fixture } from './fixture-server.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

/** Async, so the in-process fixture server can answer while the CLI runs. */
async function run(cwd: string, args: string[], env: Record<string, string> = {}) {
  const p = Bun.spawn(['bun', BIN, ...args], { cwd, env: { PATH: process.env.PATH!, HOME: process.env.HOME!, TMPDIR: process.env.TMPDIR ?? '/tmp', ...env }, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err };
}

let fx: Fixture;
const dirs: string[] = [];
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), 'astro-kit-cli-'));
  dirs.push(d);
  return d;
};
beforeAll(() => {
  fx = startFixture();
});
afterAll(() => {
  fx.stop();
  cleanup();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('usage and preconditions', () => {
  test('help lists the four commands', async () => {
    const r = await run(scratch(), ['help']);
    expect(r.code).toBe(0);
    for (const c of ['capture <url>...', 'audit [<url>]', 'check-map [<origin>]', 'palette <image>...']) expect(r.out).toContain(c);
  });

  // One process per test: each start of the CLI takes over a second on a busy CI runner, and four in one test passed its 5 s limit.
  for (const [args, message] of [
    [['capture'], 'usage: astro-kit capture'],
    [['capture', 'https://a.test', '--bogus'], 'unknown option --bogus'],
    [['palette'], 'usage: astro-kit palette'],
    [['audit', 'a', 'b'], ''],
  ] as [string[], string][]) {
    test(`bad arguments exit 1 with the usage line: ${args.join(' ')}`, async () => {
      expect(await run(scratch(), args)).toMatchObject({ code: 1, out: expect.stringContaining(message) });
    });
  }

  // Parsing, a check after parsing, and the first request each reject at a different point.
  for (const args of [['capture'], ['audit', '--out'], ['palette', 'nope.png', '--out', 'p'], ['audit', 'http://127.0.0.1:9', '--out', 'a', '--capture', '0']]) {
    test(`an error is one message, not a stack trace: ${args.join(' ')}`, async () => {
      const r = await run(scratch(), args);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/^astro-kit: /m);
      expect(r.out).not.toMatch(/^\s+at |^error: /m);
    });
  }

  test('outside a site, --out is required', async () => {
    const r = await run(scratch(), ['audit', fx.origin, '--capture', '0']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('not a site root');
    expect(r.out).toContain('--out');
  });

  test('audit needs a URL when the site records no legacy_url', async () => {
    const site = scratch();
    writeFileSync(join(site, '.astro-kit.yml'), 'kit_version: v0.0.0\nkit_source: x\nanswers:\n  site_name: X\nexcluded: []\n');
    const r = await run(site, ['audit', '--capture', '0']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('legacy_url');
  });

  test('an unreachable origin is a precondition error', async () => {
    const r = await run(scratch(), ['audit', 'http://127.0.0.1:9', '--out', 'a', '--capture', '0']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('cannot reach http://127.0.0.1:9');
  });

  test('a missing browser tells the user how to install it and exits 1', async () => {
    const empty = scratch();
    const env = { PLAYWRIGHT_BROWSERS_PATH: empty };
    for (const args of [['capture', fx.origin, '--out', 'c'], ['palette', 'x.png', '--out', 'p']]) {
      writeFileSync(join(empty, 'x.png'), 'x');
      const r = await run(empty, args, env);
      expect(r.code).toBe(1);
      expect(r.out).toContain('bunx playwright-core install chromium-headless-shell');
    }
    const a = await run(empty, ['audit', fx.origin, '--out', 'a'], env);
    expect(a.code).toBe(1);
    expect(a.out).toContain('--capture 0');
  }, 30_000);
});

describe('the audit from inside a site, at the real politeness limits', () => {
  test('reads legacy_url, writes audit/, exits 2 on a truncated crawl, and check-map takes an origin', async () => {
    const site = scratch();
    writeFileSync(join(site, '.astro-kit.yml'), `kit_version: v0.0.0\nkit_source: x\nanswers:\n  site_name: X\n  legacy_url: ${fx.origin}\nexcluded: []\n`);
    const before = fx.hits.length;
    const r = await run(site, ['audit', '--max-pages', '2', '--capture', '0']);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/astro-kit: fetched 2 page\(s\)/);
    expect(r.out).toContain('crawl truncated by --max-pages');
    for (const f of ['urls.json', 'MANIFEST.md', 'url-map.md', 'robots.txt', 'live/index.html', 'pages/index.md']) expect(existsSync(join(site, 'audit', f))).toBe(true);
    expect(existsSync(join(site, 'audit', 'design'))).toBe(false);
    const gaps = fx.hits.slice(before).map((h) => h.at);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i] - gaps[i - 1]).toBeGreaterThanOrEqual(450);

    const map = join(site, 'audit', 'url-map.md');
    writeFileSync(map, readFileSync(map, 'utf8').replace(/^\| `\/p\/\d`.*\n/gm, ''));
    const check = await run(site, ['check-map', fx.origin, '--max-pages', '3']);
    expect(check.out).toContain('astro-kit: checked 3 of');
    expect(existsSync(join(site, 'audit', 'cutover-check.md'))).toBe(true);
    expect(check.code).toBe(2);
    const report = readFileSync(join(site, 'audit', 'cutover-check.md'), 'utf8');
    expect(report).toContain('Written by `astro-kit check-map`');

    // The name up to v0.8.0 runs the same command.
    const old = await run(site, ['audit', '--check-map', fx.origin, '--max-pages', '3']);
    expect(old).toEqual(check);
    expect(readFileSync(join(site, 'audit', 'cutover-check.md'), 'utf8')).toBe(report);
  }, 60_000);
});

describe('new prints the intake next steps', () => {
  const kitYml = `starter:
  - README.md
questions:
  - { name: site_name, type: str, ask: core, default: Demo }
  - { name: intake, type: choice, ask: core, choices: [{ value: none, label: none }, { value: new, label: new }, { value: rebuild, label: rebuild }], default: none }
  - { name: legacy_url, type: str, default: "" }
  - { name: use_x, type: bool, default: false }
  - { name: items, type: list, default: [a, b] }
`;
  test('only when intake is new or rebuild', () => {
    const src = makeKit({ 'kit.yml': kitYml });
    const make = (...set: string[]) => kit(tmp(), ['new', 'site', '--defaults', '--kit', src, ...set.flatMap((s) => ['--set', s])]);
    const none = make();
    expect(none.code).toBe(0);
    expect(none.out).not.toContain('Intake');
    const n = make('intake=new');
    expect(n.code).toBe(0);
    expect(n.out).toContain("Intake (new site)");
    expect(n.out).toContain('astro-kit capture');
    expect(n.out).toContain('astro-kit palette');
    const rb = make('intake=rebuild', 'legacy_url=https://old.example.test');
    expect(rb.out).toContain('rebuild of https://old.example.test');
    expect(rb.out).toContain('astro-kit audit');
  });
});
