// Argument parsing for capture, audit, check-map and palette. Each subcommand owns its options, so the engine's Flags stay unchanged.
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import YAML from 'yaml';
import { ANSWERS_FILE } from '../kit.ts';
import { die, KitError } from '../util.ts';

type Spec = {
  /** options that take a value; repeatable ones collect into arrays */
  value: string[];
  repeat?: string[];
  bool: string[];
};

type Parsed = { positional: string[]; opts: Record<string, string | string[] | boolean> };

function parse(cmd: string, argv: string[], spec: Spec, usage: string): Parsed {
  const out: Parsed = { positional: [], opts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      if (a.startsWith('-') && a.length > 1) throw new KitError(`unknown option ${a}\n\n${usage}`);
      out.positional.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const name = eq === -1 ? a : a.slice(0, eq);
    const inline = eq === -1 ? undefined : a.slice(eq + 1);
    if (spec.bool.includes(name)) {
      if (inline !== undefined) throw new KitError(`${name} takes no value`);
      out.opts[name] = true;
    } else if (spec.value.includes(name)) {
      const v = inline ?? argv[++i];
      if (v === undefined) throw new KitError(`${name} needs a value`);
      if (spec.repeat?.includes(name)) ((out.opts[name] ??= []) as string[]).push(v);
      else out.opts[name] = v;
    } else {
      throw new KitError(`unknown option ${name} for '${cmd}'\n\n${usage}`);
    }
  }
  return out;
}

function int(name: string, v: string | undefined, min: number, fallback: number): number {
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v) || Number(v) < min) throw new KitError(`${name} must be an integer of at least ${min}, got '${v}'`);
  return Number(v);
}

export const CAPTURE_USAGE =
  'usage: astro-kit capture <url>... [--out <dir>] [--widths 390,1440] [--no-screens] [--no-dismiss]';
export const AUDIT_USAGE =
  'usage: astro-kit audit [<url>] [--out <dir>] [--max-pages <n>] [--capture <n>] [--include <prefix>]... [--exclude <prefix>]...';
export const CHECK_MAP_USAGE = 'usage: astro-kit check-map [<origin>] [--out <dir>] [--max-pages <n>] [--include <prefix>]...';
export const PALETTE_USAGE = 'usage: astro-kit palette <image>... [--name <name> | --per-image] [--colors <n>] [--out <dir>]';

export type CaptureArgs = { urls: string[]; out?: string; widths: number[]; screens: boolean; dismiss: boolean };

export function parseCapture(argv: string[]): CaptureArgs {
  const { positional, opts } = parse('capture', argv, { value: ['--out', '--widths'], bool: ['--no-screens', '--no-dismiss'] }, CAPTURE_USAGE);
  if (positional.length === 0) throw new KitError(CAPTURE_USAGE);
  if (positional.length > 20) throw new KitError(`capture takes at most 20 URLs, got ${positional.length}`);
  for (const u of positional) {
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      throw new KitError(`not a URL: ${u}`);
    }
    if (!/^https?:$/.test(url.protocol)) throw new KitError(`only http and https URLs can be captured: ${u}`);
  }
  const rawWidths = (opts['--widths'] as string | undefined) ?? '390,1440';
  const widths = rawWidths.split(',').map((w) => {
    if (!/^\d+$/.test(w.trim()) || Number(w) < 200 || Number(w) > 4000) throw new KitError(`--widths takes comma separated pixel widths from 200 to 4000, got '${rawWidths}'`);
    return Number(w.trim());
  });
  if (new Set(widths).size !== widths.length) throw new KitError('--widths lists a width twice');
  return {
    urls: positional,
    out: opts['--out'] as string | undefined,
    widths,
    screens: !opts['--no-screens'],
    dismiss: !opts['--no-dismiss'],
  };
}

function prefixes(name: string, given: Parsed['opts'][string] | undefined): string[] {
  return ((given as string[] | undefined) ?? []).map((p) => {
    if (!p.startsWith('/')) throw new KitError(`${name} takes a path prefix starting with /, got '${p}'`);
    return p;
  });
}

export type AuditArgs = {
  url?: string;
  out?: string;
  maxPages: number;
  capture: number;
  include: string[];
  exclude: string[];
  /** `--check-map`, the name of the check-map command up to v0.8.0; kept because sites made before then document it. */
  checkMap: boolean;
};

export function parseAudit(argv: string[]): AuditArgs {
  const { positional, opts } = parse(
    'audit',
    argv,
    { value: ['--out', '--max-pages', '--capture', '--include', '--exclude'], repeat: ['--include', '--exclude'], bool: ['--check-map'] },
    AUDIT_USAGE,
  );
  if (positional.length > 1) throw new KitError(AUDIT_USAGE);
  const checkMap = !!opts['--check-map'];
  if (checkMap && (opts['--capture'] || opts['--exclude'])) {
    throw new KitError('--check-map does not combine with --capture or --exclude');
  }
  return {
    url: positional[0],
    out: opts['--out'] as string | undefined,
    maxPages: int('--max-pages', opts['--max-pages'] as string | undefined, 1, 300),
    capture: int('--capture', opts['--capture'] as string | undefined, 0, 6),
    include: prefixes('--include', opts['--include']),
    exclude: prefixes('--exclude', opts['--exclude']),
    checkMap,
  };
}

export type CheckMapArgs = Pick<AuditArgs, 'url' | 'out' | 'maxPages' | 'include'>;

export function parseCheckMap(argv: string[]): CheckMapArgs {
  const { positional, opts } = parse('check-map', argv, { value: ['--out', '--max-pages', '--include'], repeat: ['--include'], bool: [] }, CHECK_MAP_USAGE);
  if (positional.length > 1) throw new KitError(CHECK_MAP_USAGE);
  return {
    url: positional[0],
    out: opts['--out'] as string | undefined,
    maxPages: int('--max-pages', opts['--max-pages'] as string | undefined, 1, 300),
    include: prefixes('--include', opts['--include']),
  };
}

export type PaletteArgs = { images: string[]; name?: string; colors: number; out?: string; perImage: boolean };

export function parsePalette(argv: string[]): PaletteArgs {
  const { positional, opts } = parse('palette', argv, { value: ['--name', '--colors', '--out'], bool: ['--per-image'] }, PALETTE_USAGE);
  if (positional.length === 0) throw new KitError(PALETTE_USAGE);
  const name = opts['--name'] as string | undefined;
  const perImage = !!opts['--per-image'];
  if (perImage && name !== undefined) throw new KitError('--per-image names each palette after its image, so it does not combine with --name');
  if (name !== undefined && !/^[a-z0-9][a-z0-9._-]*$/i.test(name)) throw new KitError(`--name must be a file name stem (letters, digits, . _ -), got '${name}'`);
  const colors = int('--colors', opts['--colors'] as string | undefined, 2, 8);
  if (colors > 32) throw new KitError('--colors takes at most 32');
  return { images: positional, name, colors, out: opts['--out'] as string | undefined, perImage };
}

// ---------------------------------------------------------------------------
// Where output goes, and what the site says about itself
// ---------------------------------------------------------------------------

export const isSiteRoot = (dir: string) => existsSync(join(dir, ANSWERS_FILE));

/** `--out` resolved against cwd, or `<cwd>/<defaultRel>` when cwd is a site root. Outside a site `--out` is required. */
export function resolveOut(cwd: string, out: string | undefined, defaultRel: string): string {
  if (out) return resolve(cwd, out);
  if (!isSiteRoot(cwd)) die(`${cwd} is not a site root (no ${ANSWERS_FILE}); run this from a site or pass --out <dir>`);
  return join(cwd, defaultRel);
}

/** The answers recorded in `.astro-kit.yml`, or an empty object outside a site. */
export function siteAnswers(cwd: string): Record<string, unknown> {
  if (!isSiteRoot(cwd)) return {};
  const doc = YAML.parse(readFileSync(join(cwd, ANSWERS_FILE), 'utf8')) ?? {};
  return doc.answers ?? {};
}

/** A path for messages: relative inside cwd, absolute outside it, never a ../../ climb. */
export function shown(cwd: string, p: string): string {
  const rel = relative(cwd, p);
  return rel === '' ? '.' : rel.startsWith('..') ? p : rel;
}
