import { $ } from 'bun';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** An error the CLI reports as `astro-kit: <message>` and exits with `code`. */
export class KitError extends Error {
  constructor(message: string, public code = 1) {
    super(message);
  }
}

export const die = (message: string): never => {
  throw new KitError(message);
};

export const info = (message: string) => console.log(`astro-kit: ${message}`);

/** Run git in `cwd`; returns trimmed stdout, throws KitError with git's stderr on failure. */
export async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await $`git ${args}`.cwd(cwd).quiet().nothrow();
  if (r.exitCode !== 0) {
    die(`git ${args.join(' ')} failed in ${cwd}: ${r.stderr.toString().trim() || r.stdout.toString().trim()}`);
  }
  return r.stdout.toString().trim();
}

const temps: string[] = [];
export function tempDir(prefix = 'astro-kit-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
export function cleanupTemps() {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}

export const isUrl = (s: string) => /^[a-z+]+:\/\//i.test(s) || /^[^/\s]+@[^/\s]+:/.test(s);

/** Repo root of cwd, or KitError when cwd is not the root of a git work tree. */
export async function requireRepoRoot(cwd: string): Promise<string> {
  const r = await $`git rev-parse --show-toplevel`.cwd(cwd).quiet().nothrow();
  if (r.exitCode !== 0) die('not inside a git repo');
  const cdup = await git(cwd, 'rev-parse', '--show-cdup');
  if (cdup !== '') die(`run this from the repo root: ${r.stdout.toString().trim()}`);
  return cwd;
}

export async function requireClean(cwd: string) {
  const status = await git(cwd, 'status', '--porcelain');
  if (status !== '') die('working tree is not clean (untracked files count); commit or stash first');
}

/** Refuse when git has no name or email for a commit in `repo`. Asked in the repo itself: `includeIf` config depends on its path. */
export async function requireIdentity(repo: string, command: string) {
  for (const ident of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    const r = await $`git var ${ident}`.cwd(repo).quiet().nothrow();
    if (r.exitCode === 0) continue;
    const reason = r.stderr.toString().trim().split('\n').at(-1);
    die(
      `git does not know your name and email, and '${command}' makes a commit. Nothing was written. Set them, then run the command again:\n` +
        `  git config --global user.name "Your Name"\n  git config --global user.email "you@example.com"\n(git said: ${reason})`,
    );
  }
}
