// scripts/publish-due.mjs decides whether the daily rebuild builds at all, so a wrong
// "nothing due" silently holds back a scheduled entry. Run as CI runs it, before install.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../../src/kit.ts';
import { renderTree } from '../../src/render.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '../..');
const kit = loadKit(ROOT);
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function site(files: Record<string, string>, fields = ['publishDate', 'startDate']) {
  const tree = renderTree(join(ROOT, 'template'), resolveAnswers(kit, { daily_rebuild: true, publish_date_fields: fields }, false).answers);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-due-')));
  dirs.push(dir);
  for (const [path, text] of Object.entries({ 'scripts/publish-due.mjs': tree.get('scripts/publish-due.mjs')!.data.toString('utf8'), ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return (...args: string[]) => {
    const r = Bun.spawnSync([process.execPath, 'scripts/publish-due.mjs', ...args], { cwd: dir });
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  };
}

const POST = { 'src/content/blog/launch.md': '---\ntitle: Launch\npublishDate: 2026-11-12\n---\n\nText.\n' };
const EVENT = { 'src/data/events.json': '[{"title":"Open day","startDate":"2026-11-20T09:00:00+07:00"}]\n' };

describe('publish-due.mjs', () => {
  test('exits 0 and names the entry when its date falls inside the window', () => {
    const r = site(POST)('2026-11-11T01:17:00Z', '2026-11-12T01:17:00Z');
    expect(r.code).toBe(0);
    expect(r.out).toContain('src/content/blog/launch.md: publishDate 2026-11-12');
  });

  test('exits 1 when every date is outside the window', () => {
    const due = site({ ...POST, ...EVENT });
    expect(due('2026-11-12T01:17:00Z', '2026-11-13T01:17:00Z').code).toBe(1);
    expect(due('2026-11-01T01:17:00Z', '2026-11-11T01:17:00Z').code).toBe(1);
  });

  test('reads a time with an offset from a JSON data file', () => {
    const due = site(EVENT);
    expect(due('2026-11-19T01:17:00Z', '2026-11-20T01:17:00Z').code).toBe(1);
    expect(due('2026-11-20T01:17:00Z', '2026-11-21T01:17:00Z').code).toBe(0);
  });

  test('exits 2 when no file carries a listed field, rather than reporting nothing due', () => {
    const r = site({ 'src/content/blog/a.md': '---\ndate: 2026-11-12\n---\n' })('2026-11-11T01:17:00Z', '2026-11-12T01:17:00Z');
    expect(r.code).toBe(2);
    expect(r.out).toContain('publish_date_fields');
  });

  test('exits 2 when a time it is given does not parse', () => {
    const due = site(POST);
    expect(due().code).toBe(2);
    expect(due('yesterday').code).toBe(2);
    expect(due('2026-11-11T01:17:00Z', 'now').code).toBe(2);
  });

  test('exits 2 when src/ is missing', () => {
    expect(site({})('2026-11-11T01:17:00Z', '2026-11-12T01:17:00Z').code).toBe(2);
  });
});
