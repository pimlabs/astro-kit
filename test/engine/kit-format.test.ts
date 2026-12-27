// The command comes from a checkout and the template from a tag, so an old command can meet a new kit.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { resolve } from 'node:path';
import { cliVersion, KIT_FORMAT, loadKit } from '../../src/kit.ts';
import { cleanup, commit, exists, kit, KIT_YML, makeKit, makeSite, put, read, release, sh, state, tmp } from './helpers.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

afterAll(cleanup);

const ROOT = resolve(import.meta.dir, '../..');
const NEWER = KIT_FORMAT + 1;
const withFormat = (format: unknown) => `format: ${format}\n${KIT_YML}`;
/** A release whose template moved: read with the old rules, notes.md is gone and managed/notes.md is new. */
const moved = { 'kit.yml': withFormat(NEWER), 'template/notes.md': null, 'template/managed/notes.md': 'new\n' };

describe('kit format', () => {
  test('update refuses a newer format before it writes anything', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', moved);
    const r = kit(site, ['update']);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`kit v0.2.0 has format ${NEWER}, and this astro-kit (${cliVersion()}) reads up to format ${KIT_FORMAT}. Nothing was changed.`);
    expect(r.out).toContain(`in ${ROOT}, run 'git pull --ff-only' and 'bun install'`);
    expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
  });

  test('update refuses when the recorded version is the newer one', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', moved);
    put(site, { '.astro-kit.yml': read(site, '.astro-kit.yml').replace('v0.1.0', 'v0.2.0') });
    commit(site, 'updated by a newer command');
    const r = kit(site, ['update', '--to', 'v0.1.0']);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`kit v0.2.0 has format ${NEWER}`);
    expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
  });

  test('new and adopt refuse a newer format and leave nothing behind', () => {
    const k = makeKit(moved);
    const parent = tmp();
    const made = kit(parent, ['new', 'site', '--defaults', '--kit', k]);
    expect(made.code).toBe(1);
    expect(made.out).toContain(`has format ${NEWER}`);
    expect(exists(parent, 'site')).toBe(false);

    const site = tmp();
    sh(site, 'git', 'init', '-q');
    put(site, { 'a.txt': 'a\n' });
    commit(site, 'site');
    const adopted = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(adopted.code).toBe(1);
    expect(adopted.out).toContain(`has format ${NEWER}`);
    expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
  });

  test('a site from a tag without a number updates to one that has it', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', { 'kit.yml': withFormat(KIT_FORMAT), 'template/notes.md': 'v2\n' });
    release(k, 'v0.3.0', moved);
    expect(kit(site, ['update', '--to', 'v0.2.0']).code).toBe(0);
    expect(read(site, 'notes.md')).toBe('v2\n');
    expect(state(site).kit_version).toBe('v0.2.0');
  });

  test.each(['two', '1.5', '0', '-1', '"1"', ''])('a format that is not a whole number is refused: %j', (value) => {
    const dir = tmp();
    put(dir, { 'kit.yml': withFormat(value) });
    expect(() => loadKit(dir, 'kit v0.2.0')).toThrow('kit v0.2.0: format must be a whole number from 1');
  });

  test("this repo's own kit.yml carries the format this code reads", () => {
    expect(read(ROOT, 'kit.yml')).toContain(`\nformat: ${KIT_FORMAT}\n`);
  });
});

describe('version', () => {
  const changelog = (text: string) => {
    const dir = tmp();
    put(dir, { 'CHANGELOG.md': text });
    return dir;
  };

  test('the command version is the top release of its own CHANGELOG.md, marked when notes wait', () => {
    const releases = '## v0.10.0 (2026-02-01)\n\n- B.\n\n## v0.9.0 (2026-01-01)\n\n- A.\n';
    expect(cliVersion(changelog(`# Changelog\n\n## Unreleased\n\n${releases}`))).toBe('v0.10.0');
    expect(cliVersion(changelog(`# Changelog\n\n${releases}`))).toBe('v0.10.0');
    expect(cliVersion(changelog(`# Changelog\n\n## Unreleased\n\n- C.\n\n${releases}`))).toBe('v0.10.0 + unreleased changes');
  });

  test('a checkout with no release heading or no CHANGELOG.md still answers', () => {
    expect(cliVersion(changelog('# Changelog\n\n## Unreleased\n\n- A.\n'))).toBe('(unknown version)');
    expect(cliVersion(tmp())).toBe('(unknown version)');
  });

  test('prints the command, the latest tag of the source and the version of the site', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', { 'template/notes.md': 'v2\n' });
    const own = `astro-kit ${cliVersion()}`;
    expect(kit(site, ['version'])).toEqual({ code: 0, out: `${own}\nlatest    v0.2.0  (${k})\nsite      v0.1.0\n` });
    expect(kit(tmp(), ['version', '--kit', k])).toEqual({ code: 0, out: `${own}\nlatest    v0.2.0  (${k})\n` });
  });
});
