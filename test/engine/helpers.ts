// Fixture kits and sites in temp dirs, driven through the real CLI.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import YAML from 'yaml';

export const BIN = resolve(import.meta.dir, '../../bin/astro-kit');

// Isolated from the user's git config (signing, hooks, templates) and from ASTRO_KIT_SRC.
const ENV: Record<string, string> = {
  PATH: process.env.PATH ?? '',
  HOME: process.env.HOME ?? '',
  TMPDIR: process.env.TMPDIR ?? '/tmp',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

const temps: string[] = [];
export function tmp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-test-')));
  temps.push(d);
  return d;
}
export function cleanup() {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}

export function sh(cwd: string, ...cmd: string[]): string {
  const r = Bun.spawnSync(cmd, { cwd, env: ENV, stdin: 'ignore' });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(' ')} failed: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
}

export type Run = { code: number; out: string };
export function kit(cwd: string, args: string[], env: Record<string, string | undefined> = {}): Run {
  const r = Bun.spawnSync(['bun', BIN, ...args], { cwd, env: { ...ENV, ...env }, stdin: 'ignore' });
  return { code: r.exitCode ?? -1, out: r.stdout.toString() + r.stderr.toString() };
}

/** Write files (null deletes) relative to dir. */
export function put(dir: string, files: Record<string, string | null>) {
  for (const [p, c] of Object.entries(files)) {
    const abs = join(dir, p);
    if (c === null) rmSync(abs, { force: true });
    else {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, c);
    }
  }
}

/** For kit(): git with no name or email, which must not guess one from the host either. */
export const NO_IDENTITY = {
  GIT_AUTHOR_NAME: undefined,
  GIT_AUTHOR_EMAIL: undefined,
  GIT_COMMITTER_NAME: undefined,
  GIT_COMMITTER_EMAIL: undefined,
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'user.useConfigOnly',
  GIT_CONFIG_VALUE_0: 'true',
};

export const read = (dir: string, p: string) => readFileSync(join(dir, p), 'utf8');
export const exists = (dir: string, p: string) => existsSync(join(dir, p));
export const state = (dir: string) => YAML.parse(read(dir, '.astro-kit.yml'));

export const NOTES = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n';

export const KIT_YML = `starter:
  - README.md
  - src/**
questions:
  - { name: site_name, type: str, ask: core, default: Demo }
  - { name: use_x, type: bool, default: false }
  - { name: items, type: list, default: [a, b] }
`;

/** A small kit repo tagged v0.1.0. */
export function makeKit(extra: Record<string, string | null> = {}): string {
  const dir = tmp();
  put(dir, {
    'kit.yml': KIT_YML,
    'bin/astro-kit': '# placeholder so release recognises a kit repo\n',
    'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n## v0.1.0 (2026-01-01)\n\nFirst.\n',
    'template/README.md.jinja': '# [[ site_name ]]\n',
    'template/src/page.txt': 'starter page\n',
    'template/config.txt.jinja': 'name: [[ site_name ]]\nitems: [[ items | join(",") ]]\nalpha\nbeta\ngamma\n',
    'template/notes.md': NOTES,
    'template/[% if use_x %]x.txt[% endif %]': 'x\n',
    ...extra,
  });
  sh(dir, 'git', 'init', '-q', '-b', 'main');
  commit(dir, 'kit v0.1.0');
  sh(dir, 'git', 'tag', 'v0.1.0');
  return dir;
}

export function commit(dir: string, msg: string) {
  sh(dir, 'git', 'add', '-A');
  sh(dir, 'git', 'commit', '-q', '-m', msg);
}

/** Change kit template files, commit and tag. */
export function release(kitDir: string, tag: string, files: Record<string, string | null>) {
  put(kitDir, files);
  commit(kitDir, `kit ${tag}`);
  sh(kitDir, 'git', 'tag', tag);
}

/** A site made by `new` from kitDir, inside a fresh temp dir. */
export function makeSite(kitDir: string, args: string[] = []): string {
  const parent = tmp();
  const r = kit(parent, ['new', 'site', '--defaults', '--kit', kitDir, ...args]);
  if (r.code !== 0) throw new Error(`new failed: ${r.out}`);
  return join(parent, 'site');
}
