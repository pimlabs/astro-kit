// Five ways adopt and update once touched a path they must not, each reproduced before it was fixed.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, commit, exists, kit, makeKit, makeSite, NOTES, put, read, release, sh, state, tmp } from './helpers.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

afterAll(cleanup);

/** A fresh repo with one committed file, ready for adopt. */
function repo(files: Record<string, string> = { 'a.txt': 'a\n' }): string {
  const site = tmp();
  sh(site, 'git', 'init', '-q', '-b', 'main');
  put(site, files);
  return site;
}

describe('update never reads or writes through a non-regular managed path (gap 1)', () => {
  test('a directory at a managed path is reported, not read', () => {
    const k = makeKit();
    const site = makeSite(k);
    rmSync(join(site, 'notes.md'));
    put(site, { 'notes.md/inside.txt': 'a\n' });
    commit(site, 'dir');
    release(k, 'v0.2.0', { 'template/notes.md': NOTES.replace('one', 'ONE (kit)') });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    expect(r.out).toContain('ATTENTION: notes.md: not a regular file; not read or written');
    expect(read(site, 'notes.md/inside.txt')).toBe('a\n');
  });

  test('a symlink at a managed path is reported, and its target is never merged into', () => {
    const k = makeKit();
    const site = makeSite(k);
    rmSync(join(site, 'notes.md'));
    sh(site, 'ln', '-s', 'README.md', 'notes.md');
    commit(site, 'link');
    const readme = read(site, 'README.md');
    release(k, 'v0.2.0', { 'template/notes.md': NOTES.replace('one', 'ONE (kit)') });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    expect(r.out).toContain('ATTENTION: notes.md: a symlink; not read or written');
    expect(read(site, 'README.md')).toBe(readme);
    expect(state(site).excluded).toEqual([]);
  });
});

describe('a path under a symlinked parent is refused (gap 2)', () => {
  test('adopt refuses before writing, and --exclude lets it through', () => {
    const k = makeKit({ 'template/pub/h.txt': 'h\n' });
    const outside = tmp();
    const site = repo();
    sh(site, 'ln', '-s', outside, 'pub');
    commit(site, 'link');
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('pub/h.txt: under the symlink pub');
    expect(readdirSync(outside)).toEqual([]);
    expect(exists(site, '.astro-kit.yml')).toBe(false);
    expect(exists(site, 'config.txt')).toBe(false);

    const ok = kit(site, ['adopt', '--defaults', '--kit', k, '--exclude', 'pub']);
    expect(ok.code).toBe(0);
    expect(readdirSync(outside)).toEqual([]);
  });

  test('update skips the path with an ATTENTION line and writes nothing outside the repo', () => {
    const k = makeKit();
    const site = makeSite(k);
    const outside = tmp();
    sh(site, 'ln', '-s', outside, 'pub');
    commit(site, 'link');
    release(k, 'v0.2.0', { 'template/pub/h.txt': 'h\n' });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    expect(r.out).toContain('ATTENTION: pub/h.txt: under the symlink pub');
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe('adopt checks every parent directory before writing (gap 3)', () => {
  test('a file where the kit needs a directory refuses adopt with nothing written', () => {
    const k = makeKit({ 'template/pub/h.txt': 'h\n' });
    const site = repo({ 'a.txt': 'a\n', pub: 'a file\n' });
    commit(site, 'file');
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('pub/h.txt: pub is a file where the kit needs a directory');
    expect(r.out).not.toContain('    at ');
    expect(exists(site, 'config.txt')).toBe(false);
    expect(exists(site, '.astro-kit.yml')).toBe(false);
    expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
  });
});

describe('a managed path outside a sparse-checkout cone is kept (gap 4)', () => {
  test('adopt lists it as kept and never writes it', () => {
    const k = makeKit({ 'template/deep/d.txt': 'kit\n' });
    const site = repo({ 'a.txt': 'a\n', 'deep/d.txt': 'mine\n' });
    commit(site, 'mine');
    sh(site, 'git', 'sparse-checkout', 'set', '--cone');
    expect(exists(site, 'deep/d.txt')).toBe(false);
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('= deep/d.txt (outside the sparse-checkout cone');
    expect(r.out).not.toContain('+ deep/d.txt');
    expect(exists(site, 'deep/d.txt')).toBe(false);
  });

  test('update leaves it alone and does not record it as deleted', () => {
    const k = makeKit({ 'template/deep/d.txt': 'kit\n' });
    const site = makeSite(k);
    sh(site, 'git', 'sparse-checkout', 'set', '--cone');
    expect(exists(site, 'deep/d.txt')).toBe(false);
    release(k, 'v0.2.0', { 'template/deep/d.txt': 'kit, changed\n' });
    const r = kit(site, ['update']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('note: deep/d.txt: outside the sparse-checkout cone; not touched');
    expect(state(site).excluded).toEqual([]);
    expect(exists(site, 'deep/d.txt')).toBe(false);
  });
});

describe('created files that .gitignore covers are named (gap 5)', () => {
  test('adopt warns that git add -A will not commit them', () => {
    const k = makeKit({ 'template/.claude/rules/r.md': 'rule\n' });
    const site = repo({ '.gitignore': '.claude/\n' });
    commit(site, 'ignore');
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Ignored by your .gitignore');
    expect(r.out).toContain('! .claude/rules/r.md');
    expect(r.out).not.toContain('! config.txt');
  });

  test('update warns for a file it adds under an ignored path', () => {
    const k = makeKit();
    const site = makeSite(k);
    put(site, { '.gitignore': 'gen/\n' });
    commit(site, 'ignore');
    mkdirSync(join(site, 'gen'));
    release(k, 'v0.2.0', { 'template/gen/g.txt': 'g\n' });
    const r = kit(site, ['update']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('note: gen/g.txt: ignored by your .gitignore');
  });
});
