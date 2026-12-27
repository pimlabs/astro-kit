import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseFlags } from '../../src/cli.ts';
import { cleanup, commit, exists, kit, KIT_YML, makeKit, makeSite, NO_IDENTITY, NOTES, put, read, release, sh, state, tmp } from './helpers.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

afterAll(cleanup);

describe('new', () => {
  test('renders the latest tag, writes the answers file and makes the first commit', () => {
    const k = makeKit();
    const parent = tmp();
    const r = kit(parent, ['new', 'site', '--defaults', '--kit', k, '--set', 'site_name=Acme']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('bun install');
    const site = join(parent, 'site');
    expect(read(site, 'README.md')).toBe('# Acme\n');
    expect(read(site, 'src/page.txt')).toBe('starter page\n');
    expect(read(site, 'config.txt')).toStartWith('name: Acme\nitems: a,b\n');
    expect(exists(site, 'x.txt')).toBe(false);
    expect(state(site)).toMatchObject({ kit_version: 'v0.1.0', kit_source: k, answers: { site_name: 'Acme', use_x: false }, excluded: [] });
    expect(sh(site, 'git', 'log', '--format=%B')).toBe('Start from astro-kit v0.1.0');
    expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
  });

  // Each of these is something else in YAML: a map, a comment, a number, null, a list, an alias, a syntax error.
  const TEXTS = ['Acme: we sell', 'We sell #1 tea # daily', '1.10', '007', 'null', 'yes', '[draft] text', '*star', 'a: b: c', '"quoted"', ' a=b ', ''];

  test.each(TEXTS)('--set keeps the text %j as typed in new, adopt and update', (text) => {
    const k = makeKit();
    const set = ['--set', `site_name=${text}`];
    const made = makeSite(k, set);

    const adopted = tmp();
    sh(adopted, 'git', 'init', '-q');
    put(adopted, { 'a.txt': 'a\n' });
    commit(adopted, 'site');
    expect(kit(adopted, ['adopt', '--defaults', '--kit', k, ...set]).code).toBe(0);

    const updated = makeSite(k);
    expect(kit(updated, ['update', ...set]).code).toBe(0);

    // The next update reads the recorded answer back and must not change it.
    release(k, 'v0.2.0', { 'template/notes.md': 'new\n' });
    expect(kit(made, ['update']).code).toBe(0);

    for (const site of [made, adopted, updated]) {
      expect(state(site).answers.site_name).toBe(text);
      expect(read(site, 'config.txt')).toStartWith(`name: ${text}\n`);
    }
  });

  test('--set still reads a bool, a list, a choice and a multiselect as YAML', () => {
    const choices = 'choices: [{ value: p }, { value: q }, { value: "" }]';
    const k = makeKit({
      'kit.yml': `${KIT_YML}  - { name: one, type: choice, default: p, ${choices} }\n  - { name: many, type: multiselect, default: [], ${choices} }\n`,
    });
    const site = makeSite(k, ['use_x=yes', 'items=["a: b", c] # note', 'one=""', 'many=[p, q]'].flatMap((s) => ['--set', s]));
    expect(state(site).answers).toMatchObject({ use_x: true, items: ['a: b', 'c'], one: '', many: ['p', 'q'] });
  });

  test('refuses a non-empty target', () => {
    const k = makeKit();
    const parent = tmp();
    put(parent, { 'site/keep.txt': 'x' });
    expect(kit(parent, ['new', 'site', '--defaults', '--kit', k]).code).toBe(1);
  });

  test('without a git identity it says what to set, writes nothing, and a retry works', () => {
    const k = makeKit();
    const parent = tmp();
    const args = ['new', 'sites/acme', '--defaults', '--kit', k];
    const r = kit(parent, args, NO_IDENTITY);
    expect(r.code).toBe(1);
    expect(r.out).toContain('git config --global user.name');
    expect(r.out).toContain('git config --global user.email');
    expect(readdirSync(parent)).toEqual([]);
    expect(kit(parent, args).code).toBe(0);
  });

  test('takes an identity that the git config gives only to repos in that folder', () => {
    const k = makeKit();
    const parent = tmp();
    const configs = tmp();
    put(configs, {
      main: `[user]\n  useConfigOnly = true\n[includeIf "gitdir:${parent}/"]\n  path = ${configs}/work\n`,
      work: '[user]\n  name = Work\n  email = work@example.invalid\n',
    });
    const env = { ...NO_IDENTITY, GIT_CONFIG_COUNT: undefined, GIT_CONFIG_GLOBAL: join(configs, 'main') };
    expect(kit(parent, ['new', 'site', '--defaults', '--kit', k], env)).toMatchObject({ code: 0 });
    expect(sh(join(parent, 'site'), 'git', 'log', '--format=%an')).toBe('Work');
  });

  test('takes an identity that the git config gives only on main', () => {
    const k = makeKit();
    const parent = tmp();
    const configs = tmp();
    put(configs, {
      main: `[init]\n  defaultBranch = other\n[user]\n  useConfigOnly = true\n[includeIf "onbranch:main"]\n  path = ${configs}/work\n`,
      work: '[user]\n  name = Work\n  email = work@example.invalid\n',
    });
    const env = { ...NO_IDENTITY, GIT_CONFIG_COUNT: undefined, GIT_CONFIG_GLOBAL: join(configs, 'main') };
    expect(kit(parent, ['new', 'site', '--defaults', '--kit', k], env)).toMatchObject({ code: 0 });
  });

  test('a first commit that fails keeps what someone added or edited while it waited', () => {
    const k = makeKit();
    const parent = tmp();
    const site = join(parent, 'site');
    const bin = tmp();
    put(bin, { sign: `#!/bin/sh\ncd '${site}'\necho mine > notes.txt\necho mine > src/mine.txt\necho mine >> config.txt\nexit 1\n` });
    chmodSync(join(bin, 'sign'), 0o755);
    const env = { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'true', GIT_CONFIG_KEY_1: 'gpg.program', GIT_CONFIG_VALUE_1: join(bin, 'sign') };
    const r = kit(parent, ['new', 'site', '--defaults', '--kit', k], env);
    expect(r.code).toBe(1);
    expect(r.out).toContain('config.txt, notes.txt, src.');
    expect(readdirSync(site).sort()).toEqual(['config.txt', 'notes.txt', 'src']);
    expect(readdirSync(join(site, 'src'))).toEqual(['mine.txt']);
    expect(read(site, 'config.txt')).toEndWith('gamma\nmine\n');
  });

  test('a first commit that fails leaves no files behind, and keeps an empty folder that was there', () => {
    const k = makeKit();
    const parent = tmp();
    mkdirSync(join(parent, 'mine'));
    const env = { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'true', GIT_CONFIG_KEY_1: 'gpg.program', GIT_CONFIG_VALUE_1: 'false' };
    for (const target of ['mine', 'sites/acme']) {
      const r = kit(parent, ['new', target, '--defaults', '--kit', k], env);
      expect(r.code).toBe(1);
      expect(r.out).toContain('git commit');
      expect(r.out).toContain(`The files of ${target} were removed again`);
    }
    expect(readdirSync(parent)).toEqual(['mine']);
    expect(readdirSync(join(parent, 'mine'))).toEqual([]);
  });

  test('a relative --kit path is stored absolute', () => {
    const k = makeKit();
    const parent = tmp();
    const rel = relative(parent, k);
    expect(rel).toStartWith('../');
    const r = kit(parent, ['new', 'site', '--defaults', '--kit', rel]);
    expect(r.code).toBe(0);
    expect(state(join(parent, 'site')).kit_source).toBe(k);
  });

  test('a git URL source is cloned at the tag and stored as given', () => {
    const k = makeKit();
    const site = makeSite(k.replace(/^/, 'file://'));
    expect(state(site).kit_source).toBe(`file://${k}`);
    release(k, 'v0.2.0', { 'template/notes.md': 'from url\n' });
    expect(kit(site, ['update']).code).toBe(0);
    expect(read(site, 'notes.md')).toBe('from url\n');
  });

  test('unknown --set key and failed validation exit 1', () => {
    const k = makeKit();
    expect(kit(tmp(), ['new', 's', '--defaults', '--kit', k, '--set', 'nope=1']).code).toBe(1);
    put(k, { 'kit.yml': `questions:\n  - { name: n, type: str, default: "", validate: "[% if not n %]n is required.[% endif %]" }\n` });
    commit(k, 'validated');
    sh(k, 'git', 'tag', 'v0.2.0');
    const r = kit(tmp(), ['new', 's', '--defaults', '--kit', k]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('n is required.');
  });
});

describe('adopt', () => {
  test('keeps existing files byte-identical, skips starter files, leaves it uncommitted', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'config.txt': 'my own config\n' });
    commit(site, 'mine');
    const r = kit(site, ['adopt', '--defaults', '--kit', k, '--exclude', 'x.txt']);
    expect(r.code).toBe(0);
    expect(read(site, 'config.txt')).toBe('my own config\n');
    expect(read(site, 'notes.md')).toBe(NOTES);
    expect(exists(site, 'README.md')).toBe(false);
    expect(exists(site, 'src/page.txt')).toBe(false);
    expect(state(site).excluded).toEqual(['x.txt']);
    expect(sh(site, 'git', 'status', '--porcelain').split('\n').sort()).toEqual(['?? .astro-kit.yml', '?? notes.md']);
    expect(r.out).toContain('+ notes.md');
    expect(r.out).toContain('= config.txt');
  });

  test('an excluded directory covers every file under it, on adopt and on update', () => {
    const k = makeKit({ 'template/lib/a.txt': 'a\n', 'template/lib/b.txt': 'b\n' });
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'mine.txt': 'mine\n' });
    commit(site, 'mine');
    expect(kit(site, ['adopt', '--defaults', '--kit', k, '--exclude', 'lib/']).code).toBe(0);
    expect(exists(site, 'lib/a.txt')).toBe(false);
    expect(state(site).excluded).toEqual(['lib']);
    commit(site, 'adopt');
    release(k, 'v0.2.0', { 'template/lib/a.txt': 'a2\n', 'template/lib/c.txt': 'c\n' });
    expect(kit(site, ['update']).code).toBe(0);
    expect(exists(site, 'lib')).toBe(false);
  });

  test('refuses a dirty tree, untracked files included', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'a.txt': 'a' });
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('not clean');
  });

  test('marks each kept file as the same as or different from the kit version', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'notes.md': NOTES, 'config.txt': 'my own config\n' });
    commit(site, 'mine');
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("= notes.md (same as the kit's version)");
    expect(r.out).toContain("= config.txt (differs from the kit's version)");
    expect(r.out).not.toContain('Taken');
  });

  test('--take writes the kit version over a tracked file, and the next update merges it cleanly', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'notes.md': 'my notes\n', 'config.txt': 'my own config\n' });
    commit(site, 'mine');
    const r = kit(site, ['adopt', '--defaults', '--kit', k, '--take', 'notes.md']);
    expect(r.code).toBe(0);
    expect(read(site, 'notes.md')).toBe(NOTES);
    expect(read(site, 'config.txt')).toBe('my own config\n');
    expect(r.out).toContain('~ notes.md');
    expect(sh(site, 'git', 'diff', '--name-only')).toBe('notes.md');
    expect(sh(site, 'git', 'ls-files', '--others')).toBe('.astro-kit.yml');
    commit(site, 'adopt');

    release(k, 'v0.2.0', {
      'template/notes.md': NOTES.replace('one', 'ONE (kit)'),
      'template/config.txt.jinja': 'name: [[ site_name ]]\nitems: [[ items | join(",") ]]\nALPHA\nbeta\ngamma\n',
    });
    const u = kit(site, ['update']);
    // The taken file follows the kit; the kept one shares nothing with the kit's base and conflicts.
    expect(u.code).toBe(2);
    expect(read(site, 'notes.md')).toBe(NOTES.replace('one', 'ONE (kit)'));
    expect(u.out).toContain('M notes.md');
    expect(u.out).toContain('CONFLICT: config.txt');
  });

  test('--take of a directory covers the managed files under it and leaves the rest alone', () => {
    const k = makeKit({ 'template/lib/a.txt': 'a\n', 'template/lib/b.txt': 'b\n' });
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'lib/a.txt': 'mine a\n', 'lib/own.txt': 'own\n', 'notes.md': NOTES });
    commit(site, 'mine');
    const r = kit(site, ['adopt', '--defaults', '--kit', k, '--take', 'lib/', '--take', 'notes.md']);
    expect(r.code).toBe(0);
    expect(read(site, 'lib/a.txt')).toBe('a\n');
    expect(read(site, 'lib/b.txt')).toBe('b\n');
    expect(read(site, 'lib/own.txt')).toBe('own\n');
    expect(r.out).toContain('+ lib/b.txt');
    expect(r.out).toContain('~ lib/a.txt');
    expect(r.out).toContain("~ notes.md (already the kit's version)");
    expect(state(site).excluded).toEqual([]);
    expect(state(site)).not.toHaveProperty('take');
  });

  test('--take refuses before writing anything when a path cannot be taken safely', () => {
    const k = makeKit();
    // Each case: the arguments, the message, the files committed, then what happens after the commit.
    const cases: [string[], string, Record<string, string>, ((site: string) => void)?][] = [
      [['--take', 'README.md'], 'README.md: starter files only', { 'README.md': '# mine\n' }],
      [['--take', 'nope.txt'], 'nope.txt: no managed file', { 'a.txt': 'a\n' }],
      // x.txt is managed, but only rendered when use_x is true.
      [['--take', 'x.txt'], 'x.txt: no managed file', { 'x.txt': 'mine\n' }],
      [['--take', '.'], '.: the whole repo cannot be taken', { 'notes.md': 'mine\n' }],
      [['--take', '../notes.md'], '../notes.md: outside the repository', { 'notes.md': 'mine\n' }],
      [['--take', 'notes.md', '--exclude', 'notes.md'], 'notes.md: covered by both --take and --exclude', { 'notes.md': 'mine\n' }],
      [['--take', 'notes.md'], 'notes.md: not tracked by git', { '.gitignore': 'notes.md\n' }, (site) => put(site, { 'notes.md': 'local\n' })],
      [['--take', 'notes.md'], 'notes.md: not a regular file', { 'notes.md/inside.txt': 'a\n' }],
      // Both flags hide a local edit from git status, so the tree looks clean while the commit is stale.
      ...(['--skip-worktree', '--assume-unchanged'].map((flag) => [
        ['--take', 'notes.md'],
        'notes.md: marked skip-worktree or assume-unchanged',
        { 'notes.md': 'committed\n' },
        (site: string) => {
          sh(site, 'git', 'update-index', flag, 'notes.md');
          put(site, { 'notes.md': 'local\n' });
        },
      ]) as [string[], string, Record<string, string>, (site: string) => void][]),
    ];
    for (const [args, message, files, after] of cases) {
      const site = tmp();
      sh(site, 'git', 'init', '-q', '-b', 'main');
      put(site, files);
      commit(site, 'mine');
      after?.(site);
      const r = kit(site, ['adopt', '--defaults', '--kit', k, ...args]);
      expect(r.code).toBe(1);
      expect(r.out).toContain('--take refused, nothing was written');
      expect(r.out).toContain(message);
      expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
      if (after) expect(read(site, 'notes.md')).toBe('local\n');
    }
  }, 30_000);

  test('a directory where the kit has a file is kept with a note, never read or written', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'notes.md/inside.txt': 'a\n' });
    commit(site, 'dir');
    const r = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('= notes.md (not a regular file; exclude it, or replace it with a regular file)');
    expect(read(site, 'notes.md/inside.txt')).toBe('a\n');
  });

  test('--take sets the kit file mode and lists a path that only had to be created under Created', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'notes.md': 'mine\n' });
    chmodSync(join(site, 'notes.md'), 0o755);
    commit(site, 'mine');
    const r = kit(site, ['adopt', '--defaults', '--kit', k, '--take', 'notes.md', '--take', 'config.txt']);
    expect(r.code).toBe(0);
    expect(statSync(join(site, 'notes.md')).mode & 0o111).toBe(0);
    expect(r.out).toContain('+ config.txt');
    expect(r.out).toContain('Taken, the kit\'s version written over yours (1)');

    const fresh = tmp();
    sh(fresh, 'git', 'init', '-q', '-b', 'main');
    put(fresh, { 'a.txt': 'a\n' });
    commit(fresh, 'mine');
    const created = kit(fresh, ['adopt', '--defaults', '--kit', k, '--take', 'notes.md']);
    expect(created.code).toBe(0);
    expect(created.out).toContain('+ notes.md');
    expect(created.out).not.toContain('Taken');
  });

  // Only a case-insensitive disk (macOS by default) finds Notes.md when asked for notes.md.
  const probe = tmp();
  put(probe, { 'a.txt': '' });
  test.if(exists(probe, 'A.TXT'))('--take names the tracked file when only the case differs', () => {
    const k = makeKit();
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    put(site, { 'Notes.md': 'mine\n' });
    commit(site, 'mine');
    const r = kit(site, ['adopt', '--defaults', '--kit', k, '--take', 'notes.md']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('notes.md: git tracks it as Notes.md; rename it with git mv first');
  });

  test('--take refuses a symlink and never writes through one', () => {
    const k = makeKit();
    const outside = tmp();
    put(outside, { 'target.md': 'outside the repo\n' });
    const site = tmp();
    sh(site, 'git', 'init', '-q', '-b', 'main');
    sh(site, 'ln', '-s', join(outside, 'target.md'), 'notes.md');
    commit(site, 'link');
    const r = kit(site, ['adopt', '--defaults', '--kit', k, '--take', 'notes.md']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('notes.md: a symlink');
    expect(read(outside, 'target.md')).toBe('outside the repo\n');

    // Without --take the symlink is kept, and a dangling one is not written through either.
    rmSync(join(outside, 'target.md'));
    const kept = kit(site, ['adopt', '--defaults', '--kit', k]);
    expect(kept.code).toBe(0);
    expect(kept.out).toContain('= notes.md (a symlink; exclude it, or replace it with a regular file)');
    expect(exists(outside, 'target.md')).toBe(false);
  });
});

describe('update', () => {
  test('changes on different lines merge cleanly', () => {
    const k = makeKit();
    const site = makeSite(k);
    put(site, { 'notes.md': NOTES.replace('seven', 'SEVEN (site)') });
    commit(site, 'site edit');
    release(k, 'v0.2.0', { 'template/notes.md': NOTES.replace('one', 'ONE (kit)') });
    const r = kit(site, ['update']);
    expect(r.code).toBe(0);
    expect(read(site, 'notes.md')).toBe(NOTES.replace('one', 'ONE (kit)').replace('seven', 'SEVEN (site)'));
    expect(state(site).kit_version).toBe('v0.2.0');
    expect(sh(site, 'git', 'log', '--format=%s', '-1')).toBe('site edit');
  });

  test('a same-line change exits 2 with diff3 markers', () => {
    const k = makeKit();
    const site = makeSite(k);
    put(site, { 'notes.md': NOTES.replace('three', 'three (site)') });
    commit(site, 'site edit');
    release(k, 'v0.2.0', { 'template/notes.md': NOTES.replace('three', 'three (kit)') });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    const text = read(site, 'notes.md');
    expect(text).toContain('<<<<<<< before updating\nthree (site)\n||||||| last update\nthree\n=======\nthree (kit)\n>>>>>>> after updating');
    expect(r.out).toContain('CONFLICT: notes.md');
  });

  test('a file the site deleted stays deleted and is recorded in excluded', () => {
    const k = makeKit();
    const site = makeSite(k);
    sh(site, 'git', 'rm', '-q', 'notes.md');
    commit(site, 'drop notes');
    release(k, 'v0.2.0', { 'template/notes.md': `${NOTES}eight\n` });
    const r = kit(site, ['update']);
    expect(r.code).toBe(0);
    expect(exists(site, 'notes.md')).toBe(false);
    expect(state(site).excluded).toEqual(['notes.md']);
    expect(r.out).toContain('notes.md: you deleted it');
    commit(site, 'update');
    release(k, 'v0.3.0', { 'template/notes.md': `${NOTES}nine\n` });
    expect(kit(site, ['update']).code).toBe(0);
    expect(exists(site, 'notes.md')).toBe(false);
  });

  test('flipping a flag with --set adds, then removes, a conditional file', () => {
    const k = makeKit();
    const site = makeSite(k);
    expect(kit(site, ['update']).out).toContain('already on v0.1.0');
    let r = kit(site, ['update', '--set', 'use_x=true']);
    expect(r.code).toBe(0);
    expect(read(site, 'x.txt')).toBe('x\n');
    expect(state(site).answers.use_x).toBe(true);
    commit(site, 'x on');
    r = kit(site, ['update', '--set', 'use_x=false']);
    expect(r.code).toBe(0);
    expect(exists(site, 'x.txt')).toBe(false);
    expect(state(site).answers.use_x).toBe(false);
  });

  test('an answer change re-renders a managed file', () => {
    const k = makeKit();
    const site = makeSite(k);
    expect(kit(site, ['update', '--set', 'items=[p, q, r]']).code).toBe(0);
    expect(read(site, 'config.txt')).toContain('items: p,q,r\n');
  });

  test('a kit rename of a locally edited file reports attention and loses nothing', () => {
    const k = makeKit();
    const site = makeSite(k);
    const edited = NOTES.replace('two', 'two (site)');
    put(site, { 'notes.md': edited });
    commit(site, 'site edit');
    release(k, 'v0.2.0', { 'template/notes.md': null, 'template/docs/notes.md': NOTES });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    expect(read(site, 'notes.md')).toBe(edited);
    expect(read(site, 'docs/notes.md')).toBe(NOTES);
    expect(r.out).toContain('kit removed notes.md; your edited copy kept');
  });

  test('a kit removal deletes an untouched file and keeps an edited one', () => {
    const k = makeKit();
    const site = makeSite(k);
    put(site, { 'config.txt': `${read(site, 'config.txt')}delta (site)\n` });
    commit(site, 'site edit');
    release(k, 'v0.2.0', { 'template/config.txt.jinja': null, 'template/notes.md': null });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    expect(read(site, 'config.txt')).toContain('delta (site)');
    expect(exists(site, 'notes.md')).toBe(false);
    expect(r.out).toContain('kit removed config.txt; your edited copy kept');
  });

  test('a kit-added path the site already has merges against an empty base', () => {
    const k = makeKit();
    const site = makeSite(k);
    put(site, { 'new.txt': 'site version\n' });
    commit(site, 'site file');
    release(k, 'v0.2.0', { 'template/new.txt': 'kit version\n' });
    const r = kit(site, ['update']);
    expect(r.code).toBe(2);
    expect(read(site, 'new.txt')).toContain('<<<<<<< before updating\nsite version\n');
  });

  test('starter files are never touched by update', () => {
    const k = makeKit();
    const site = makeSite(k);
    put(site, { 'README.md': '# Mine\n', 'src/page.txt': null });
    commit(site, 'own the starter');
    release(k, 'v0.2.0', { 'template/README.md.jinja': '# [[ site_name ]] v2\n', 'template/src/page.txt': 'v2\n', 'template/src/other.txt': 'new starter\n' });
    const r = kit(site, ['update']);
    expect(r.code).toBe(0);
    expect(read(site, 'README.md')).toBe('# Mine\n');
    expect(exists(site, 'src/page.txt')).toBe(false);
    expect(exists(site, 'src/other.txt')).toBe(false);
    expect(state(site).excluded).toEqual([]);
  });

  describe('a recorded answer that breaks a rule', () => {
    const q = (rule: string) => `${KIT_YML}  - ${rule}\n`;
    const max = (n: number) => q(`{ name: text, type: str, default: "", validate: "[% if (text | length) > ${n} %]Keep it to ${n} characters or fewer.[% endif %]" }`);
    const choice = (values: string) => q(`{ name: text, type: choice, default: a, choices: [${values}] }`);
    const A = '{ value: a }';
    const B = '{ value: longer }';
    const HINT = 'run update again with --set text="..."';

    test.each([
      ['a validate rule', max(9), max(3), 'text: Keep it to 3 characters or fewer.'],
      ['a removed choice', choice(`${A}, ${B}`), choice(A), 'text: "longer" is not one of "a"'],
    ])('%s: the error names --set, nothing changes, and that command works', (_, before, after, message) => {
      const k = makeKit({ 'kit.yml': before });
      const site = makeSite(k, ['--set', 'text=longer']);
      release(k, 'v0.2.0', { 'kit.yml': after, 'template/notes.md': 'new\n' });
      const r = kit(site, ['update']);
      expect(r.code).toBe(1);
      expect(r.out).toContain(message);
      expect(r.out).toContain(HINT);
      expect(sh(site, 'git', 'status', '--porcelain')).toBe('');

      expect(kit(site, ['update', '--set', 'text=a']).code).toBe(0);
      expect(state(site).answers.text).toBe('a');
      expect(read(site, 'notes.md')).toBe('new\n');
    });

    test('two refused answers: the second error names both flags', () => {
      const two = (n: number) => `${max(n)}${max(n).slice(KIT_YML.length).replaceAll('text', 'more')}`;
      const k = makeKit({ 'kit.yml': two(9) });
      const site = makeSite(k, ['--set', 'text=longer', '--set', 'more=longer']);
      release(k, 'v0.2.0', { 'kit.yml': two(3) });
      expect(kit(site, ['update']).out).toContain(HINT);
      const r = kit(site, ['update', '--set', 'text=a']);
      expect(r.code).toBe(1);
      expect(r.out).toContain('run update again with --set text="..." --set more="..."');
      expect(kit(site, ['update', '--set', 'text=a', '--set', 'more=b']).code).toBe(0);
    });

    test('a refused value replaced by hand, then updated: value and kit_version go back together', () => {
      const k = makeKit({ 'kit.yml': max(9), 'template/text.txt.jinja': '[[ text ]]\n' });
      const site = makeSite(k, ['--set', 'text=longer']);
      const recorded = read(site, '.astro-kit.yml');
      release(k, 'v0.2.0', { 'kit.yml': max(3) });
      put(site, { '.astro-kit.yml': recorded.replace('text: longer', 'text: a') });
      commit(site, 'edit by hand');
      expect(kit(site, ['update']).code).toBe(0);
      expect(read(site, 'text.txt')).toBe('longer\n');

      put(site, { '.astro-kit.yml': read(site, '.astro-kit.yml').replace('text: a', 'text: longer') });
      commit(site, 'only the value back');
      const r = kit(site, ['update', '--set', 'text=a']);
      expect(r.code).toBe(1);
      expect(r.out).toContain('with the kit_version it had then');

      put(site, { '.astro-kit.yml': recorded });
      commit(site, 'both back');
      expect(kit(site, ['update', '--set', 'text=a']).code).toBe(0);
      expect(read(site, 'text.txt')).toBe('a\n');
      expect(state(site).kit_version).toBe('v0.2.0');
    });

    test('no hint for a value just given with --set, nor in new and adopt', () => {
      const k = makeKit({ 'kit.yml': max(3) });
      const site = makeSite(k);
      const bare = tmp();
      sh(bare, 'git', 'init', '-q');
      for (const [cwd, ...args] of [[site, 'update'], [tmp(), 'new', 's', '--defaults', '--kit', k], [bare, 'adopt', '--defaults', '--kit', k]]) {
        const r = kit(cwd, [...args, '--set', 'text=longer']);
        expect(r.code).toBe(1);
        expect(r.out).toContain('text: Keep it to 3 characters or fewer.');
        expect(r.out).not.toContain('run update again');
      }
    });

    test('an answer edited by hand into one the recorded version refuses is put back, then changed with --set', () => {
      const k = makeKit({ 'kit.yml': max(3), 'template/text.txt.jinja': '[[ text ]]\n' });
      const site = makeSite(k, ['--set', 'text=a']);
      const recorded = read(site, '.astro-kit.yml');
      put(site, { '.astro-kit.yml': recorded.replace('text: a', 'text: longer') });
      commit(site, 'edit by hand');
      const r = kit(site, ['update', '--set', 'text=b']);
      expect(r.code).toBe(1);
      expect(r.out).toContain('Put the value from before the edit back in that file');
      expect(r.out).toContain('Only then change it, with: astro-kit update --set text="..."');

      put(site, { '.astro-kit.yml': recorded });
      commit(site, 'put it back');
      expect(kit(site, ['update', '--set', 'text=b']).code).toBe(0);
      expect(read(site, 'text.txt')).toBe('b\n');
    });
  });

  test('a dirty tree is refused', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', { 'template/notes.md': 'changed\n' });
    put(site, { 'scratch.txt': 'untracked' });
    const r = kit(site, ['update']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('not clean');
    expect(read(site, 'notes.md')).toBe(NOTES);
  });

  test('untagged kit commits and working-tree edits are ignored', () => {
    const k = makeKit();
    put(k, { 'template/notes.md': 'committed, untagged\n' });
    commit(k, 'untagged');
    put(k, { 'template/notes.md': 'working tree only\n' });
    const site = makeSite(k);
    expect(read(site, 'notes.md')).toBe(NOTES);
    const r = kit(site, ['update']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('already on v0.1.0');
  });

  test('--to picks a specific version', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', { 'template/notes.md': 'v2\n' });
    release(k, 'v0.10.0', { 'template/notes.md': 'v10\n' });
    expect(kit(site, ['update', '--to', 'v0.2.0']).code).toBe(0);
    expect(read(site, 'notes.md')).toBe('v2\n');
    commit(site, 'to v2');
    expect(kit(site, ['update']).code).toBe(0);
    expect(read(site, 'notes.md')).toBe('v10\n');
    expect(state(site).kit_version).toBe('v0.10.0');
  });
});

describe('release', () => {
  test('stamps CHANGELOG.md, commits and makes an annotated tag', () => {
    const k = makeKit();
    put(k, { 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- Added a thing.\n\n## v0.1.0 (2026-01-01)\n\nFirst.\n' });
    commit(k, 'note');
    const r = kit(k, ['release', 'minor'], { ASTRO_KIT_SKIP_TESTS: '1' });
    expect(r.code).toBe(0);
    expect(r.out).toContain('git push --atomic origin HEAD v0.2.0');
    const today = new Date();
    const d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    expect(read(k, 'CHANGELOG.md')).toBe(`# Changelog\n\n## Unreleased\n\n## v0.2.0 (${d})\n\n- Added a thing.\n\n## v0.1.0 (2026-01-01)\n\nFirst.\n`);
    expect(sh(k, 'git', 'cat-file', '-t', 'v0.2.0')).toBe('tag');
    expect(sh(k, 'git', 'log', '--format=%B', '-1')).toBe('Release v0.2.0');
  });

  test('--push publishes the release commit and tag to origin', () => {
    const k = makeKit();
    let r = kit(k, ['release', 'patch', '--push'], { ASTRO_KIT_SKIP_TESTS: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('--push needs an origin remote');
    const remote = tmp();
    sh(remote, 'git', 'init', '-q', '--bare');
    sh(k, 'git', 'remote', 'add', 'origin', remote);
    sh(k, 'git', 'push', '-q', 'origin', 'main', 'v0.1.0');
    put(k, { 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- Fix.\n' });
    commit(k, 'note');
    r = kit(k, ['release', 'patch', '--push'], { ASTRO_KIT_SKIP_TESTS: '1' });
    expect(r.code).toBe(0);
    expect(sh(remote, 'git', 'tag', '--list')).toContain('v0.1.1');
    expect(sh(remote, 'git', 'log', '--format=%s', '-1', 'main')).toBe('Release v0.1.1');
  });

  test('--push sends no tag when origin refuses main', () => {
    const k = makeKit();
    const remote = tmp();
    sh(remote, 'git', 'init', '-q', '--bare');
    sh(k, 'git', 'remote', 'add', 'origin', remote);
    sh(k, 'git', 'push', '-q', 'origin', 'main', 'v0.1.0');
    // Refuses per ref, as branch protection does; a pre-receive hook would refuse the whole push by itself.
    put(remote, { 'hooks/update': '#!/bin/sh\n[ "$1" != refs/heads/main ]\n' });
    chmodSync(join(remote, 'hooks/update'), 0o755);
    put(k, { 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- Fix.\n' });
    commit(k, 'note');
    const r = kit(k, ['release', 'patch', '--push'], { ASTRO_KIT_SKIP_TESTS: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('git push');
    expect(sh(remote, 'git', 'tag', '--list')).toBe('v0.1.0');
  });

  test('without a git identity it leaves the tree clean', () => {
    const k = makeKit();
    put(k, { 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- Fix.\n' });
    commit(k, 'note');
    const r = kit(k, ['release', 'patch'], { ASTRO_KIT_SKIP_TESTS: '1', ...NO_IDENTITY });
    expect(r.code).toBe(1);
    expect(r.out).toContain('git config --global user.name');
    expect(sh(k, 'git', 'status', '--porcelain')).toBe('');
  });

  test('refuses an empty Unreleased section and a dirty tree', () => {
    const k = makeKit();
    let r = kit(k, ['release', 'patch'], { ASTRO_KIT_SKIP_TESTS: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('empty');
    put(k, { 'CHANGELOG.md': '## Unreleased\n\n- x\n' });
    r = kit(k, ['release', 'patch'], { ASTRO_KIT_SKIP_TESTS: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('not clean');
  });
});

describe('flags and help, per command', () => {
  const TAKES: Record<string, string[]> = {
    new: ['--set', '--defaults', '--kit'],
    adopt: ['--set', '--defaults', '--kit', '--exclude', '--take'],
    update: ['--set', '--defaults', '--kit', '--to'],
    release: ['--push'],
    version: ['--kit'],
  };
  const ALL = [...new Set(Object.values(TAKES).flat())];
  const argv = (flag: string) => (['--defaults', '--push'].includes(flag) ? [flag] : [flag, 'x']);

  test("a command takes its own flags and refuses every other command's", () => {
    for (const [cmd, own] of Object.entries(TAKES)) {
      for (const flag of ALL) {
        if (own.includes(flag)) expect(() => parseFlags(cmd, argv(flag))).not.toThrow();
        else expect(() => parseFlags(cmd, argv(flag))).toThrow(`unknown option ${flag} for '${cmd}'`);
      }
      expect(() => parseFlags(cmd, ['--exclud=x'])).toThrow(`unknown option --exclud for '${cmd}'`);
    }
  });

  test('a yes/no flag refuses a value, so --push=false cannot push', () => {
    for (const [cmd, flag] of [['release', '--push'], ['new', '--defaults'], ['adopt', '--defaults'], ['update', '--defaults']]) {
      for (const v of ['false', 'true', '']) expect(() => parseFlags(cmd, [`${flag}=${v}`])).toThrow(`${flag} takes no value`);
    }
  });

  test('update --exclude stops before touching the site', () => {
    const k = makeKit();
    const site = makeSite(k);
    release(k, 'v0.2.0', { 'template/notes.md': 'new\n' });
    const r = kit(site, ['update', '--exclude', 'notes.md']);
    expect(r.code).toBe(1);
    expect(r.out).toStartWith("astro-kit: unknown option --exclude for 'update'");
    expect(sh(site, 'git', 'status', '--porcelain')).toBe('');
  });

  test('<command> --help prints that command only, and runs nothing', () => {
    const cwd = tmp();
    for (const cmd of [...Object.keys(TAKES), 'capture', 'audit', 'check-map', 'palette']) {
      const r = kit(cwd, [cmd, 'site', '--help']);
      expect(r.code).toBe(0);
      expect(r.out).toStartWith(`Usage: astro-kit ${cmd} [args]\n\n  ${cmd}`);
      expect(r.out).toContain('Exit codes:');
      // One entry shown, the command's own.
      expect([...r.out.matchAll(/^  ([a-z][a-z-]*)/gm)].map((m) => m[1])).toEqual([cmd]);
      for (const flag of ALL) if (TAKES[cmd]) expect(r.out.includes(flag)).toBe(TAKES[cmd].includes(flag));
      expect(kit(cwd, [cmd, '-h']).out).toBe(r.out);
    }
    expect(exists(cwd, 'site')).toBe(false);
    expect(kit(cwd, ['frobnicate', '--help']).code).toBe(1);
  }, 30_000);
});
