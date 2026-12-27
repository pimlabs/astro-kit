import { $ } from 'bun';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, type Stats, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  ANSWERS_FILE,
  cliVersion,
  exportTag,
  isCovered,
  isStarter,
  type Kit,
  originOf,
  latestTag,
  listTags,
  loadKit,
  parseSets,
  pickSource,
  readState,
  resolveAnswers,
  selfKit,
  writeState,
} from './kit.ts';
import { type RenderedFile, renderTree } from './render.ts';
import { die, git, info, KitError, requireClean, requireIdentity, requireRepoRoot, tempDir } from './util.ts';

export type Flags = {
  set: string[];
  defaults: boolean;
  kit?: string;
  to?: string;
  exclude: string[];
  take: string[];
  push?: boolean;
  positional: string[];
};

const interactive = (f: Flags) => !f.defaults && !!process.stdin.isTTY;

const loadVersion = async (src: string, tag: string) => loadKit(await exportTag(src, tag), `kit ${tag}`);

/** Managed files only: everything the kit renders that no starter glob claims. */
function managed(kit: Kit, files: Map<string, RenderedFile>): Map<string, RenderedFile> {
  return new Map([...files].filter(([p]) => !isStarter(kit, p)));
}

function writeFile(root: string, path: string, f: RenderedFile) {
  const abs = join(root, path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, f.data);
  if (f.exec) chmodSync(abs, 0o755);
}

/**
 * Why a managed path cannot be written safely because of what sits at one of its parent directories:
 * a symlink, through which the write would land outside the repo, or a file where a directory is needed.
 * Undefined when every existing parent is a real directory.
 */
function parentProblem(root: string, path: string): string | undefined {
  const parts = path.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const dir = parts.slice(0, i).join('/');
    const st = lstatSync(join(root, dir), { throwIfNoEntry: false });
    if (!st) return undefined;
    if (st.isSymbolicLink()) return `${path}: under the symlink ${dir}, so it would be written outside the repo`;
    if (!st.isDirectory()) return `${path}: ${dir} is a file where the kit needs a directory`;
  }
  return undefined;
}

/** The paths git tracks with the skip-worktree bit, which a sparse checkout sets outside its cone. */
async function outsideCone(root: string, paths: string[]): Promise<Set<string>> {
  if (!paths.length) return new Set();
  // -t tags each entry; S is skip-worktree. The file is in HEAD but deliberately absent from disk.
  const out = await git(root, '--literal-pathspecs', 'ls-files', '-t', '-z', '--', ...paths);
  return new Set(out.split('\0').filter((l) => l.startsWith('S ')).map((l) => l.slice(2)));
}

/** The paths the repo's ignore rules cover, so `git add -A` would never commit them. */
function ignoredPaths(root: string, paths: string[]): string[] {
  if (!paths.length) return [];
  const r = Bun.spawnSync(['git', 'check-ignore', '--stdin', '-z'], { cwd: root, stdin: Buffer.from(`${paths.join('\0')}\0`) });
  // Exit 1 means none is ignored; anything above 1 is git failing, which must not pass as "none".
  if (r.exitCode === 1) return [];
  if (r.exitCode !== 0) die(`git check-ignore failed: ${r.stderr.toString().trim()}`);
  return r.stdout.toString().split('\0').filter(Boolean);
}

// ---------------------------------------------------------------------------

/**
 * Create `dir`, or take it when it is empty. The caller records each file in `wrote` before writing it, and sets
 * `repo` before `git init`. `undo` removes only that, and the directories it leaves empty: a commit can wait on a
 * passphrase or a hook for minutes, and what someone puts in `dir` meanwhile is theirs. It returns what is left.
 */
function claimDir(target: string, dir: string) {
  if (existsSync(dir) && (!statSync(dir).isDirectory() || readdirSync(dir).length > 0)) {
    die(`target exists and is not empty: ${target}`);
  }
  const made: string[] = [];
  for (let d = dir; !existsSync(d); d = dirname(d)) made.push(d);
  mkdirSync(dir, { recursive: true });
  const claim = {
    wrote: new Map<string, Buffer>(),
    repo: false,
    undo(): string[] {
      try {
        if (claim.repo) rmSync(join(dir, '.git'), { recursive: true, force: true });
        const subdirs = new Set<string>();
        for (const [path, data] of claim.wrote) {
          const abs = join(dir, path);
          for (let d = dirname(abs); d !== dir; d = dirname(d)) subdirs.add(d);
          if (!lstatSync(abs, { throwIfNoEntry: false })?.isFile()) continue;
          const now = readFileSync(abs);
          // A write that a full disk cut short leaves the start of the file. Anything else was edited since.
          if (now.equals(data.subarray(0, now.length))) rmSync(abs);
        }
        // A child is always longer than its parent, so this goes from the inside out.
        for (const d of [...[...subdirs].sort((a, b) => b.length - a.length), ...made]) {
          if (existsSync(d) && readdirSync(d).length === 0) rmdirSync(d);
        }
      } catch {
        // The error that led here is the one to report; what could not be removed is in the list below.
      }
      return existsSync(dir) ? readdirSync(dir).sort() : [];
    },
  };
  return claim;
}

export async function cmdNew(f: Flags, cwd: string) {
  const [target] = f.positional;
  if (!target || f.positional.length > 1) die('usage: astro-kit new <dir> [--set key=value] [--defaults] [--kit <path|url>]');
  const dir = resolve(cwd, target);
  // Before the questions, so nobody answers them all for a refusal.
  const probe = claimDir(target, dir);
  try {
    probe.repo = true;
    // The same branch as below: `includeIf "onbranch:main"` can hold the identity.
    await git(dir, 'init', '-q', '-b', 'main');
    await requireIdentity(dir, 'new');
  } finally {
    probe.undo();
  }
  const src = pickSource(f.kit, undefined, cwd);
  const tag = (await latestTag(src)) ?? die(`kit at ${src} has no vX.Y.Z tag; run 'astro-kit release' in the kit first`);
  const kit = await loadVersion(src, tag);
  const { answers } = resolveAnswers(kit, parseSets(f.set, kit), interactive(f));
  const files = renderTree(join(kit.dir, 'template'), answers);

  const claim = claimDir(target, dir);
  try {
    for (const [path, file] of files) {
      claim.wrote.set(path, file.data);
      writeFile(dir, path, file);
    }
    writeState(dir, { kit_version: tag, kit_source: src, answers, excluded: [] });
    claim.wrote.set(ANSWERS_FILE, readFileSync(join(dir, ANSWERS_FILE)));
    claim.repo = true;
    await git(dir, 'init', '-q', '-b', 'main');
    await git(dir, 'add', '-A');
    await git(dir, 'commit', '-q', '-m', `Start from astro-kit ${tag}`);
  } catch (e) {
    const left = claim.undo();
    if (e instanceof KitError) {
      e.message += left.length
        ? `\nThe files that 'new' wrote were removed again. Still in ${target}, because they were added or changed meanwhile, or could not be removed: ${left.join(', ')}. Fix the cause, move these away, then run the command again.`
        : `\nThe files of ${target} were removed again. Fix the cause, then run the command again.`;
    }
    throw e;
  }

  info(`created ${target} from astro-kit ${tag} (${files.size} files, first commit made)`);
  // A path that climbs out of cwd reads worse than the absolute one.
  const rel = relative(cwd, dir) || '.';
  const shown = rel.startsWith('..') ? dir : rel;
  // CI installs with --frozen-lockfile and no lockfile ships, so bun.lock must be committed before the first push.
  console.log(`\nNext steps:\n  cd ${shown}\n  bun install\n  git add bun.lock && git commit -m "Add bun.lock"\n  bun run dev`);
  const runbook = 'deploy/RUNBOOK-cloudflare-workers.md';
  if (files.has(runbook)) console.log(`\nCloudflare and GitHub setup: ${join(shown, runbook)}`);
  if (answers.intake === 'new') {
    console.log(
      `\nIntake (new site): put the owner's narrative in spec/sources/, then measure references:\n  astro-kit capture <reference-url>...\n  astro-kit palette spec/references/moodboard/*\nRead spec/README.md, then draft spec/sitemap.md. route_mode stays none until launch.`,
    );
  } else if (answers.intake === 'rebuild') {
    console.log(
      `\nIntake (rebuild of ${answers.legacy_url}): take the inventory of the live site first, from inside the site:\n  astro-kit audit\nThen read audit/MANIFEST.md and decide every pending row of audit/url-map.md. route_mode stays none until cutover.`,
    );
  }
}

// ---------------------------------------------------------------------------

/**
 * Checks every --take before adopt writes anything: each must reach a managed file, none may also be
 * excluded, and every existing file it would overwrite must be a regular file that git tracks with no
 * skip-worktree or assume-unchanged flag, so the last commit holds exactly what is on disk and
 * `git restore` brings it back. `take` pairs each argument as given with its repo-relative path.
 * Returns the managed paths taken.
 */
async function checkTake(
  root: string,
  take: [string, string][],
  excluded: string[],
  rendered: Map<string, RenderedFile>,
  files: Map<string, RenderedFile>,
  onDisk: (path: string) => Stats | undefined,
): Promise<Set<string>> {
  const taken = new Set<string>();
  const problems: string[] = [];
  for (const [arg, t] of take) {
    if (t === '') {
      problems.push(`${arg}: the whole repo cannot be taken; name the files or directories`);
      continue;
    }
    if (t === '..' || t.startsWith('../') || isAbsolute(t)) {
      problems.push(`${arg}: outside the repository`);
      continue;
    }
    const hits = [...files.keys()].filter((p) => isCovered(p, [t]));
    if (!hits.length) {
      const starter = [...rendered.keys()].some((p) => isCovered(p, [t]));
      problems.push(starter ? `${t}: starter files only, and adopt never writes those` : `${t}: no managed file the kit renders for these answers is at or under this path`);
    }
    for (const p of hits) taken.add(p);
  }
  const existing: string[] = [];
  for (const p of taken) {
    const st = onDisk(p);
    if (isCovered(p, excluded)) problems.push(`${p}: covered by both --take and --exclude`);
    else if (st && !st.isFile()) problems.push(`${p}: ${st.isSymbolicLink() ? 'a symlink' : 'not a regular file'}; replace it by hand`);
    else if (st) existing.push(p);
  }
  if (existing.length) {
    // -v tags each entry: H is a plain tracked file; S is skip-worktree, lowercase is assume-unchanged.
    // With either flag the disk copy can differ from the commit while git status stays clean.
    const out = await git(root, '--literal-pathspecs', 'ls-files', '-v', '-z', '--', ...existing);
    const tags = new Map(out.split('\0').filter(Boolean).map((l) => [l.slice(2), l[0]]));
    let all: string[] | undefined;
    for (const p of existing) {
      const tag = tags.get(p);
      if (tag === 'H') continue;
      if (tag) {
        problems.push(`${p}: marked skip-worktree or assume-unchanged, so git cannot restore your copy; clear the flag first`);
        continue;
      }
      // On a case-insensitive disk, lstat finds Wrangler.jsonc when asked for wrangler.jsonc.
      all ??= (await git(root, 'ls-files', '-z')).split('\0');
      const twin = all.find((a) => a.toLowerCase() === p.toLowerCase());
      problems.push(twin ? `${p}: git tracks it as ${twin}; rename it with git mv first` : `${p}: not tracked by git (ignored?), so the overwrite could not be undone`);
    }
  }
  if (problems.length) die(`--take refused, nothing was written:\n  ${problems.join('\n  ')}`);
  return taken;
}

export async function cmdAdopt(f: Flags, cwd: string) {
  if (f.positional.length) {
    die('usage: astro-kit adopt [--exclude <path> ...] [--take <path> ...] [--set key=value] [--defaults] [--kit <path|url>]');
  }
  const root = await requireRepoRoot(cwd);
  await requireClean(root);
  if (existsSync(join(root, ANSWERS_FILE))) die(`${ANSWERS_FILE} already exists; this repo is adopted, use 'astro-kit update'`);
  const src = pickSource(f.kit, undefined, cwd);
  const tag = (await latestTag(src)) ?? die(`kit at ${src} has no vX.Y.Z tag`);
  const kit = await loadVersion(src, tag);
  const { answers } = resolveAnswers(kit, parseSets(f.set, kit), interactive(f));
  const inRepo = (p: string) => relative(root, resolve(cwd, p));
  const excluded = f.exclude.map(inRepo);
  const rendered = renderTree(join(kit.dir, 'template'), answers);
  const files = managed(kit, rendered);
  // lstat, not existsSync: a symlink at a managed path, even a dangling one, is the site's and must not be written through.
  const onDisk = (p: string) => lstatSync(join(root, p), { throwIfNoEntry: false });
  const take = f.take.map((p): [string, string] => [p, inRepo(p)]);
  const taken = await checkTake(root, take, excluded, rendered, files, onDisk);
  // Every parent is checked before the first write, so a refusal leaves nothing half written.
  const blocked = [...files.keys()].filter((p) => !isCovered(p, excluded)).map((p) => parentProblem(root, p)).filter((x) => x !== undefined);
  if (blocked.length) {
    die(`adopt refused, nothing was written:\n  ${blocked.join('\n  ')}\nExclude these paths with --exclude, or replace what is in the way and commit first.`);
  }
  const sparse = await outsideCone(root, [...files.keys()].filter((p) => !isCovered(p, excluded) && !onDisk(p)));

  const created: string[] = [];
  const replaced: string[] = [];
  const kept: string[] = [];
  for (const [path, file] of files) {
    if (isCovered(path, excluded)) continue;
    const st = onDisk(path);
    if (!st && sparse.has(path)) {
      kept.push(`${path} (outside the sparse-checkout cone; git tracks it, so it is left alone)`);
    } else if (!st) {
      writeFile(root, path, file);
      created.push(path);
    } else if (taken.has(path)) {
      const same = readFileSync(join(root, path)).equals(file.data);
      writeFile(root, path, file);
      // The kit's version includes its mode; writeFile only ever adds the exec bit.
      if (!file.exec) chmodSync(join(root, path), st.mode & 0o666);
      replaced.push(same ? `${path} (already the kit's version)` : path);
    } else if (!st.isFile()) {
      kept.push(`${path} (${st.isSymbolicLink() ? 'a symlink' : 'not a regular file'}; exclude it, or replace it with a regular file)`);
    } else {
      kept.push(`${path} (${readFileSync(join(root, path)).equals(file.data) ? 'same as' : 'differs from'} the kit's version)`);
    }
  }
  writeState(root, { kit_version: tag, kit_source: src, answers, excluded });

  console.log(`\nCreated (${created.length}):`);
  for (const p of created) console.log(`  + ${p}`);
  const ignored = ignoredPaths(root, created);
  if (ignored.length) {
    console.log(`Ignored by your .gitignore (${ignored.length}), so 'git add -A' will not commit them; un-ignore them or 'git add -f' them:`);
    for (const p of ignored) console.log(`  ! ${p}`);
  }
  if (replaced.length) {
    console.log(`Taken, the kit's version written over yours (${replaced.length}); 'git diff' shows what yours had, 'git restore <path>' brings it back:`);
    for (const p of replaced) console.log(`  ~ ${p}`);
  }
  console.log(`Kept as they are (${kept.length}), 'astro-kit update' merges kit changes into them later:`);
  for (const p of kept) console.log(`  = ${p}`);
  if (excluded.length) console.log(`Excluded: ${excluded.join(', ')}`);
  console.log('');
  info(`adopted astro-kit ${tag}. Nothing is committed; review, then: git add -A && git commit -m 'Adopt astro-kit ${tag}'`);
}

// ---------------------------------------------------------------------------

const isBinary = (b: Buffer) => b.subarray(0, 8000).includes(0);

/** Three-way merge through git merge-file. Returns merged bytes and whether conflicts remain. */
async function merge3(ours: Buffer, base: Buffer, theirs: Buffer): Promise<{ data: Buffer; conflict: boolean }> {
  const dir = tempDir('astro-kit-merge-');
  const [o, b, t] = ['ours', 'base', 'theirs'].map((n) => join(dir, n));
  writeFileSync(o, ours);
  writeFileSync(b, base);
  writeFileSync(t, theirs);
  const r = await $`git merge-file -p --diff3 -L ${'before updating'} -L ${'last update'} -L ${'after updating'} ${o} ${b} ${t}`
    .quiet()
    .nothrow();
  // Exit status is the conflict count; negative (255 here) means git itself failed.
  if (r.exitCode < 0 || r.exitCode > 127) die(`git merge-file failed: ${r.stderr.toString().trim()}`);
  rmSync(dir, { recursive: true, force: true });
  return { data: r.stdout, conflict: r.exitCode > 0 };
}

export async function cmdUpdate(f: Flags, cwd: string): Promise<number> {
  if (f.positional.length) die('usage: astro-kit update [--to vX.Y.Z] [--set key=value] [--kit <path|url>]');
  const root = await requireRepoRoot(cwd);
  if (!existsSync(join(root, ANSWERS_FILE))) die(`${ANSWERS_FILE} not found; this is not an astro-kit site (try 'astro-kit adopt')`);
  await requireClean(root);
  const state = readState(root);
  const src = pickSource(f.kit, state.kit_source, cwd);
  const tags = await listTags(src);
  if (!tags.includes(state.kit_version)) die(`kit at ${src} has no tag ${state.kit_version}, the version this site records`);
  if (f.to && !tags.includes(f.to)) die(`kit at ${src} has no tag ${f.to}`);
  let target = f.to ?? tags.at(-1)!;
  if (!f.to && tags.indexOf(target) <= tags.indexOf(state.kit_version)) {
    if (f.set.length === 0) {
      info(`already on ${state.kit_version}, the latest kit version`);
      return 0;
    }
    target = state.kit_version;
  }

  const oldKit = await loadVersion(src, state.kit_version);
  const newKit = await loadVersion(src, target);
  // The old render needs the recorded answers as they are, so --set cannot repair one that this version refuses.
  // A new value typed into the file would pass for the old one, and the managed files would silently keep the old one.
  const oldAnswers = resolveAnswers(oldKit, state.answers, false, (name) =>
    `\n${ANSWERS_FILE} does not hold a valid answer for ${state.kit_version}, the version it records. ` +
    `Put the value from before the edit back in that file, with the kit_version it had then ('git log -p -- ${ANSWERS_FILE}' shows both), and commit. ` +
    `Only then change it, with: astro-kit update --set ${name}="..."`,
  ).answers;
  const sets = parseSets(f.set, newKit);
  const given = { ...state.answers, ...sets };
  const fresh = newKit.questions.filter((q) => !Object.hasOwn(given, q.name)).map((q) => q.name);
  // One refusal stops the walk, so the hint repeats what this command already gave: the next run needs all of it.
  const { answers: newAnswers } = resolveAnswers(newKit, given, interactive(f), (name) =>
    Object.hasOwn(state.answers, name) && !Object.hasOwn(sets, name)
      ? `\nThis answer is recorded in ${ANSWERS_FILE}. Nothing was changed; run update again with ${[...Object.keys(sets), name].map((n) => `--set ${n}="..."`).join(' ')}`
      : '',
  );

  const base = managed(oldKit, renderTree(join(oldKit.dir, 'template'), oldAnswers));
  const theirs = managed(newKit, renderTree(join(newKit.dir, 'template'), newAnswers));
  const excluded = new Set(state.excluded);
  const paths = [...new Set([...base.keys(), ...theirs.keys()])]
    .filter((p) => !isStarter(newKit, p) && !isStarter(oldKit, p))
    .sort();

  const done: string[] = [];
  const conflicts: string[] = [];
  const attention: string[] = [];
  const notes: string[] = [];
  const added: string[] = [];
  const lstat = (p: string) => lstatSync(join(root, p), { throwIfNoEntry: false });
  const sparse = await outsideCone(root, paths.filter((p) => !isCovered(p, excluded) && !lstat(p)));
  for (const path of paths) {
    if (isCovered(path, excluded)) continue;
    const abs = join(root, path);
    const b = base.get(path);
    const t = theirs.get(path);
    // Nothing to do when the kit left the file as it was; only then is a site's odd path worth a line.
    const kitChanged = !(b && t && b.data.equals(t.data));
    const blocked = parentProblem(root, path);
    if (blocked) {
      if (kitChanged) attention.push(`${blocked}; not touched`);
      continue;
    }
    // lstat, not existsSync: a symlink or a directory at a managed path is never read or written through.
    const st = lstat(path);
    if (st && !st.isFile()) {
      if (kitChanged) {
        attention.push(`${path}: ${st.isSymbolicLink() ? 'a symlink' : 'not a regular file'}; not read or written, exclude it or replace it with a regular file`);
      }
      continue;
    }
    if (!st && sparse.has(path)) {
      if (kitChanged) notes.push(`${path}: outside the sparse-checkout cone; not touched`);
      continue;
    }
    const o = st ? readFileSync(abs) : undefined;

    if (b && t) {
      if (!o) {
        excluded.add(path);
        notes.push(`${path}: you deleted it; not recreated, now listed in excluded`);
      } else if (o.equals(t.data)) {
        // Already what the kit wants.
      } else if (o.equals(b.data)) {
        writeFile(root, path, t);
        done.push(`M ${path}`);
      } else if (b.data.equals(t.data)) {
        // Kit did not change it; the local edit stands.
      } else if (isBinary(o) || isBinary(b.data) || isBinary(t.data)) {
        attention.push(`${path}: binary file changed by both you and the kit; kept yours`);
      } else {
        const m = await merge3(o, b.data, t.data);
        writeFileSync(abs, m.data);
        (m.conflict ? conflicts : done).push(m.conflict ? path : `M ${path} (merged with your edits)`);
      }
    } else if (t) {
      if (!o) {
        writeFile(root, path, t);
        done.push(`A ${path}`);
        added.push(path);
      } else if (!o.equals(t.data)) {
        if (isBinary(o) || isBinary(t.data)) {
          attention.push(`${path}: the kit now ships this file and yours differs; kept yours`);
        } else {
          const m = await merge3(o, Buffer.alloc(0), t.data);
          writeFileSync(abs, m.data);
          (m.conflict ? conflicts : done).push(m.conflict ? path : `M ${path} (merged with your copy)`);
        }
      }
    } else if (b && o) {
      if (o.equals(b.data)) {
        rmSync(abs);
        done.push(`D ${path}`);
      } else {
        attention.push(`kit removed ${path}; your edited copy kept`);
      }
    }
  }
  for (const p of ignoredPaths(root, added)) notes.push(`${p}: ignored by your .gitignore, so 'git add -A' will not commit it`);
  writeState(root, { kit_version: target, kit_source: src, answers: newAnswers, excluded: [...excluded] });

  const moved = target === state.kit_version ? `answers changed, still on ${target}` : `${state.kit_version} -> ${target}`;
  console.log(`\nastro-kit update: ${moved}`);
  const answeredNew = fresh.filter((n) => Object.hasOwn(newAnswers, n));
  if (answeredNew.length) console.log(`New questions, answered with their defaults: ${answeredNew.join(', ')}`);
  for (const d of done) console.log(`  ${d}`);
  for (const n of notes) console.log(`  note: ${n}`);
  for (const a of attention) console.log(`  ATTENTION: ${a}`);
  for (const c of conflicts) console.log(`  CONFLICT: ${c} (look for '<<<<<<< before updating')`);
  if (!done.length && !conflicts.length && !attention.length) console.log('  no file changes');
  console.log(`\nNothing is committed. Review, then commit everything including ${ANSWERS_FILE}.`);
  return conflicts.length || attention.length ? 2 : 0;
}

// ---------------------------------------------------------------------------

export function nextVersion(current: string, bump: string): string {
  const [maj, min, pat] = current.slice(1).split('.').map(Number);
  if (bump === 'major') return `v${maj + 1}.0.0`;
  if (bump === 'minor') return `v${maj}.${min + 1}.0`;
  return `v${maj}.${min}.${pat + 1}`;
}

export async function cmdRelease(f: Flags, cwd: string) {
  const [bump] = f.positional;
  if (f.positional.length !== 1 || !['patch', 'minor', 'major'].includes(bump)) {
    die('usage: astro-kit release <patch|minor|major>');
  }
  const root = await requireRepoRoot(cwd);
  if (!existsSync(join(root, 'kit.yml')) || !existsSync(join(root, 'bin/astro-kit'))) {
    die(`not the kit repo (kit.yml and bin/astro-kit not found in ${root})`);
  }
  await requireClean(root);
  await requireIdentity(root, 'release');
  const origin = originOf(root);
  if (f.push && !origin) die('--push needs an origin remote');
  const changelog = join(root, 'CHANGELOG.md');
  if (!existsSync(changelog)) die('CHANGELOG.md not found');
  const text = readFileSync(changelog, 'utf8');
  const m = /^## Unreleased[ \t]*$/m.exec(text) ?? die("CHANGELOG.md has no '## Unreleased' section");
  const rest = text.slice(m.index + m[0].length);
  const body = rest.split(/^## /m)[0];
  if (!body.trim()) die("the '## Unreleased' section of CHANGELOG.md is empty; add a line first");

  if (process.env.ASTRO_KIT_SKIP_TESTS !== '1') {
    // Scoped to test/: a bare `bun test` also collects template/**/*.test.ts, which only run inside a site.
    info('running bun test ./test');
    const r = await $`bun test ./test`.cwd(root).nothrow();
    if (r.exitCode !== 0) die('tests failed; nothing was released');
  }

  const current = (await latestTag(root)) ?? 'v0.0.0';
  const next = nextVersion(current, bump);
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  writeFileSync(changelog, `${text.slice(0, m.index)}## Unreleased\n\n## ${next} (${today})${rest}`);
  await git(root, 'add', 'CHANGELOG.md');
  await git(root, 'commit', '-q', '-m', `Release ${next}`);
  await git(root, 'tag', '-a', next, '-m', next);
  info(`released ${next} (was ${current})`);
  if (f.push) {
    // Atomic: where main is protected, the tag alone would still land, and sites read tags.
    await git(root, 'push', '-q', '--atomic', 'origin', 'HEAD', next);
    info(`pushed ${next} to ${origin}`);
  } else if (origin) {
    // Sites read the kit from origin, so an unpushed tag is invisible to new, adopt and update.
    info(`not pushed; sites will not see ${next} until: git push --atomic origin HEAD ${next}`);
  } else {
    info(`not pushed. To publish: git push --atomic origin HEAD ${next}`);
  }
}

// ---------------------------------------------------------------------------

export async function cmdVersion(f: Flags, cwd: string) {
  let site: ReturnType<typeof readState> | undefined;
  const top = await $`git rev-parse --show-toplevel`.cwd(cwd).quiet().nothrow();
  const root = top.exitCode === 0 ? top.stdout.toString().trim() : undefined;
  if (root && existsSync(join(root, ANSWERS_FILE))) site = readState(root);
  const src = pickSource(f.kit, site?.kit_source, cwd);
  let latest: string | undefined;
  try {
    latest = await latestTag(src);
  } catch (e) {
    if (!(e instanceof KitError)) throw e;
  }
  console.log(`astro-kit ${cliVersion()}`);
  console.log(`latest    ${latest ?? '(no release tag yet)'}  (${src === selfKit() ? 'this kit' : src})`);
  if (site) console.log(`site      ${site.kit_version}`);
}
