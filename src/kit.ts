// Kit source, versions, questions and the site's answers file.
import { $ } from 'bun';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import YAML from 'yaml';
import { type Answers, renderCondition, renderString } from './render.ts';
import { die, git, isUrl, KitError, tempDir } from './util.ts';

export const ANSWERS_FILE = '.astro-kit.yml';
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

// ---------------------------------------------------------------------------
// Source and versions
// ---------------------------------------------------------------------------

/** The kit repo holding this code, symlinks resolved. */
export const selfKit = () => realpathSync(join(import.meta.dir, '..'));

/**
 * The version of the code that runs, read from the checkout's own CHANGELOG.md, which `release` stamps:
 * the top release heading, marked when lines wait under Unreleased. Needs no git, tag or network.
 */
export function cliVersion(dir = selfKit()): string {
  const file = join(dir, 'CHANGELOG.md');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const released = /^## (v\d+\.\d+\.\d+)\b/m.exec(text)?.[1];
  if (!released) return '(unknown version)';
  const waiting = text.split(/^## Unreleased[ \t]*$/m)[1]?.split(/^## /m)[0].trim();
  return waiting ? `${released} + unreleased changes` : released;
}

/** Absolute path (symlinks resolved) or URL of a kit source given on the command line or in env. */
export function normalizeSource(src: string, cwd: string): string {
  if (isUrl(src)) return src;
  const abs = resolve(cwd, src);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) die(`kit source is not a directory or git URL: ${src}`);
  return realpathSync(abs);
}

export function pickSource(flag: string | undefined, stored: string | undefined, cwd: string): string {
  if (flag) return normalizeSource(flag, cwd);
  if (stored) return stored;
  if (process.env.ASTRO_KIT_SRC) return normalizeSource(process.env.ASTRO_KIT_SRC, cwd);
  return originOf(selfKit()) ?? selfKit();
}

/** A repo's origin URL. Sites record it instead of a laptop path, so the source works on any machine. */
export function originOf(dir: string): string | undefined {
  const r = Bun.spawnSync(['git', '-C', dir, 'remote', 'get-url', 'origin']);
  const url = r.exitCode === 0 ? r.stdout.toString().trim() : '';
  return url || undefined;
}

export function compareTags(a: string, b: string): number {
  const pa = TAG.exec(a)!.slice(1).map(Number);
  const pb = TAG.exec(b)!.slice(1).map(Number);
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
}

export async function listTags(src: string): Promise<string[]> {
  let names: string[];
  if (isUrl(src)) {
    const r = await $`git ls-remote --tags --refs ${src}`.quiet().nothrow();
    if (r.exitCode !== 0) die(`cannot list tags of ${src}: ${r.stderr.toString().trim()}`);
    names = r.stdout.toString().split('\n').map((l) => l.split('\t')[1]?.replace('refs/tags/', '') ?? '');
  } else {
    names = (await git(src, 'tag', '--list')).split('\n');
  }
  return names.filter((t) => TAG.test(t)).sort(compareTags);
}

export async function latestTag(src: string): Promise<string | undefined> {
  return (await listTags(src)).at(-1);
}

const exported = new Map<string, string>();
/** Tagged kit content in a temp dir. Never a working tree: untagged commits do not exist here. */
export async function exportTag(src: string, tag: string): Promise<string> {
  const key = `${src}@${tag}`;
  const hit = exported.get(key);
  if (hit) return hit;
  const dir = tempDir('astro-kit-src-');
  if (isUrl(src)) {
    const r = await $`git clone -q --depth 1 --branch ${tag} -c advice.detachedHead=false ${src} ${dir}`.quiet().nothrow();
    if (r.exitCode !== 0) die(`cannot fetch ${tag} from ${src}: ${r.stderr.toString().trim()}`);
  } else {
    const r = await $`git -C ${src} archive --format=tar ${tag} | tar -x -C ${dir}`.quiet().nothrow();
    if (r.exitCode !== 0) die(`cannot export ${tag} from ${src}: ${r.stderr.toString().trim()}`);
  }
  if (!existsSync(join(dir, 'kit.yml'))) die(`${src} at ${tag} has no kit.yml`);
  exported.set(key, dir);
  return dir;
}

// ---------------------------------------------------------------------------
// kit.yml
// ---------------------------------------------------------------------------

export type QType = 'str' | 'bool' | 'choice' | 'multiselect' | 'list';
export type Question = {
  name: string;
  type: QType;
  help?: string;
  default?: unknown;
  choices?: { value: unknown; label?: string }[];
  when?: string;
  validate?: string;
  ask?: 'core' | 'advanced';
};
export type Kit = { dir: string; starter: string[]; questions: Question[] };

/**
 * The newest `format` in kit.yml this code reads. It must keep reading every older one, because `update`
 * also renders the version a site records. When to raise it: docs/guide/04-kit-maintenance.md.
 */
export const KIT_FORMAT = 1;

/** Refuse a kit laid out in a way this code does not know. Kits up to v0.9.0 carry no number and are format 1. */
function checkFormat(format: unknown, label: string) {
  if (format === undefined) return;
  if (!Number.isInteger(format) || (format as number) < 1) die(`${label}: format must be a whole number from 1, got ${JSON.stringify(format)}`);
  if ((format as number) > KIT_FORMAT) {
    die(
      `${label} has format ${format}, and this astro-kit (${cliVersion()}) reads up to format ${KIT_FORMAT}. Nothing was changed.\n` +
        `Update the command first: in ${selfKit()}, run 'git pull --ff-only' and 'bun install'.`,
    );
  }
}

/** `label` names the kit in a format error. */
export function loadKit(dir: string, label = 'kit.yml'): Kit {
  const doc = YAML.parse(readFileSync(join(dir, 'kit.yml'), 'utf8')) ?? {};
  // First: in a newer format, nothing below may mean what it means here.
  checkFormat(doc.format, label);
  const questions: Question[] = doc.questions ?? [];
  for (const q of questions) {
    if (!['str', 'bool', 'choice', 'multiselect', 'list'].includes(q.type)) {
      die(`kit.yml: question ${q.name} has unknown type ${q.type}`);
    }
  }
  return { dir, starter: doc.starter ?? [], questions };
}

export function isStarter(kit: Kit, path: string): boolean {
  return kit.starter.some((g) => new Bun.Glob(g).match(path));
}

const isTemplate = (v: unknown) => typeof v === 'string' && /\[\[|\[%/.test(v);

function coerce(q: Question, v: unknown): unknown {
  switch (q.type) {
    case 'bool': {
      if (typeof v === 'boolean') return v;
      const s = String(v ?? '').trim().toLowerCase();
      if (['true', 'yes', 'y', '1', 'on'].includes(s)) return true;
      if (['false', 'no', 'n', '0', 'off', ''].includes(s)) return false;
      throw new KitError(`${q.name}: expected true or false, got ${JSON.stringify(v)}`);
    }
    case 'list':
    case 'multiselect': {
      const list = typeof v === 'string' ? YAML.parse(v) : v;
      if (list == null) return [];
      if (!Array.isArray(list)) throw new KitError(`${q.name}: expected a list, got ${JSON.stringify(v)}`);
      if (q.type === 'multiselect') {
        const ok = (q.choices ?? []).map((c) => c.value);
        const bad = list.filter((x) => !ok.includes(x));
        if (bad.length) throw new KitError(`${q.name}: not a choice: ${bad.join(', ')} (choices: ${ok.join(', ')})`);
      }
      return list;
    }
    case 'choice': {
      const s = v == null ? '' : String(v);
      const ok = (q.choices ?? []).map((c) => String(c.value));
      if (!ok.includes(s)) throw new KitError(`${q.name}: ${JSON.stringify(s)} is not one of ${ok.map((o) => JSON.stringify(o)).join(', ')}`);
      return s;
    }
    default:
      return v == null ? '' : String(v);
  }
}

function defaultOf(q: Question, ctx: Answers): unknown {
  const d = q.default;
  if (isTemplate(d)) return coerce(q, renderString(d as string, ctx, `default of ${q.name}`).trim());
  return coerce(q, structuredClone(d ?? (q.type === 'bool' ? false : q.type === 'str' || q.type === 'choice' ? '' : [])));
}

function validate(q: Question, ctx: Answers): string {
  return q.validate ? renderString(q.validate, ctx, `validate of ${q.name}`).trim() : '';
}

function ask(q: Question, dflt: unknown): string | null {
  console.log(`\n${q.name}: ${q.help ?? ''}`);
  if (q.choices) q.choices.forEach((c, i) => console.log(`  ${i + 1}. ${c.label ?? c.value} [${String(c.value)}]`));
  const shown = typeof dflt === 'string' ? dflt : JSON.stringify(dflt);
  const raw = prompt(`${q.name} [${shown}]:`);
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  if (q.type === 'choice' && q.choices && Number.isInteger(n) && n >= 1 && n <= q.choices.length) {
    return String(q.choices[n - 1].value);
  }
  return raw;
}

export type Resolved = { answers: Answers; defaulted: string[] };

/**
 * Walk the questions in order. `given` wins; otherwise core questions are
 * prompted when `interactive`, and everything else takes its default. A
 * question whose `when` renders false is neither asked nor kept. `hint` is added
 * to the error when the answer to that question is refused.
 */
export function resolveAnswers(kit: Kit, given: Answers, interactive: boolean, hint: (name: string) => string = () => ''): Resolved {
  const answers: Answers = {};
  const defaulted: string[] = [];
  for (const q of kit.questions) {
    if (q.when !== undefined && !renderCondition(String(q.when), answers, `when of ${q.name}`)) continue;
    const dflt = defaultOf(q, answers);
    let value: unknown;
    if (Object.hasOwn(given, q.name)) {
      try {
        value = coerce(q, given[q.name]);
      } catch (e) {
        if (e instanceof KitError) die(e.message + hint(q.name));
        throw e;
      }
    } else if (interactive && q.ask === 'core') {
      for (;;) {
        const raw = ask(q, dflt);
        try {
          value = raw === null ? dflt : coerce(q, q.type === 'str' ? raw : YAML.parse(raw) ?? raw);
        } catch (e) {
          console.log(`  ${(e as Error).message}`);
          continue;
        }
        const err = validate(q, { ...answers, [q.name]: value });
        if (!err) break;
        console.log(`  ${err}`);
      }
    } else {
      value = dflt;
      defaulted.push(q.name);
    }
    answers[q.name] = value;
    const err = validate(q, answers);
    if (err) die(`${q.name}: ${err}${hint(q.name)}`);
  }
  return { answers, defaulted };
}

/**
 * Parse `--set key=value` pairs against a kit's questions. A `str` answer is kept as typed: read as YAML,
 * `Acme: we sell` is a map, ` #` starts a comment and `1.10` is a number. Every other type is YAML.
 */
export function parseSets(sets: string[], kit: Kit): Answers {
  const out: Answers = {};
  const types = new Map(kit.questions.map((q) => [q.name, q.type]));
  for (const s of sets) {
    const eq = s.indexOf('=');
    if (eq < 1) die(`--set expects key=value, got '${s}'`);
    const key = s.slice(0, eq);
    if (!types.has(key)) die(`--set ${key}: no such question in this kit version`);
    const raw = s.slice(eq + 1);
    out[key] = types.get(key) === 'str' ? raw : YAML.parse(raw);
  }
  return out;
}

// ---------------------------------------------------------------------------
// .astro-kit.yml
// ---------------------------------------------------------------------------

export type SiteState = { kit_version: string; kit_source: string; answers: Answers; excluded: string[] };

/** An entry (--exclude, --take) covers the path itself and, as a directory, everything under it. */
export function isCovered(path: string, entries: Iterable<string>): boolean {
  for (const e of entries) {
    const dir = e.replace(/\/+$/, '');
    if (path === dir || path.startsWith(`${dir}/`)) return true;
  }
  return false;
}

export function readState(root: string): SiteState {
  const doc = YAML.parse(readFileSync(join(root, ANSWERS_FILE), 'utf8')) ?? {};
  if (!doc.kit_version || !TAG.test(doc.kit_version)) die(`${ANSWERS_FILE} has no valid kit_version`);
  return { kit_version: doc.kit_version, kit_source: doc.kit_source, answers: doc.answers ?? {}, excluded: doc.excluded ?? [] };
}

export function writeState(root: string, s: SiteState) {
  const body = YAML.stringify(
    { kit_version: s.kit_version, kit_source: s.kit_source, answers: s.answers, excluded: [...new Set(s.excluded)].sort() },
    { lineWidth: 0 },
  );
  const header = '# Written by astro-kit. Change an answer with `astro-kit update --set key=value`, not by hand.\n';
  writeFileSync(join(root, ANSWERS_FILE), header + body);
}
