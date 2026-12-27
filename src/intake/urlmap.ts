// audit/url-map.md: parse, default, merge and write (docs/intake-formats.md). A human owns the action, target and decision cells.
import type { AuditUrl } from './audit.ts';
import { KitError } from '../util.ts';
import { COLLECTION_MIN, groupOf } from './queue.ts';

export type MapRow = {
  legacy: string;
  status: string;
  action: string;
  target: string;
  decision: string;
  lastSeen: string;
};

/** `bad` names the lines that look like a row and cannot be read as one. */
export type ParsedMap = { before: string; rows: MapRow[]; bad: string[]; after: string };

export const MAP_HEADER = ['legacy', 'status', 'action', 'target', 'decision', 'last seen'];
const DEFAULT_PROSE = '# URL map\n\n';

// The row rule of docs/intake-formats.md. The template's check-parity.mjs has its own copy, because a site never depends on
// the CLI; a test feeds both the same rows.
const ROW = /^\s*\|\s*`?\//;
const cellsOf = (line: string) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
// Only a pair around the whole cell: a decision such as `D7` approved keeps its backticks.
const unwrap = (cell: string) => cell.replace(/^`([^`]*)`$/, '$1').replace(/\\\|/g, '|');
// Code fences, and HTML comments that do not start inside a row. A path row in one may be an example, or live below a
// fence that was never closed, so it is refused rather than guessed.
const HIDDEN = /^(?![ \t]*\|)[^\n]*?<!--[\s\S]*?-->|^[ \t]*(`{3,}|~{3,})(?!~)[^`\n]*\n(?:[^\n]*\n)*?[ \t]*\1[`~]*[ \t\r]*$/gm;
const visibleLines = (text: string) => text.replace(HIDDEN, (m) => m.replace(/[^\n]/g, ' ')).split('\n');
const SEPARATOR = /^[\s|:-]*$/;
const isHeader = (l: string) => cellsOf(l).slice(0, 3).join().toLowerCase() === MAP_HEADER.slice(0, 3).join();

function parseRow(line: string): MapRow | string {
  const raw = cellsOf(line);
  const [legacy, status, action, target, decision, lastSeen = ''] = raw.map(unwrap);
  return raw.length < 5 || !/^`\/[^`]*`$/.test(raw[0]) ? legacy : { legacy, status, action, target, decision, lastSeen };
}

export function parseUrlMap(text: string): ParsedMap {
  const lines = text.split('\n');
  const visible = visibleLines(text);
  const isTable = (l: string | undefined) => l?.trimStart().startsWith('|') ?? false;
  const before: string[] = [];
  const after: string[] = [];
  const rows: MapRow[] = [];
  const bad = lines.filter((l, i) => ROW.test(l) !== ROW.test(visible[i])).map((l) => /\/[^`|\s]*(?=`?\s*\|)/.exec(l)?.[0] ?? l.trim());
  let found = false;
  for (let i = 0; i < lines.length; ) {
    let end = i + 1;
    if (isTable(visible[i])) while (isTable(visible[end])) end++;
    const block = lines.slice(i, end);
    // A blank line inside the table splits it in two; the rows of every part belong to the map. Another table is prose,
    // but its path rows are refused: check-parity.mjs reads them as rows of the map.
    const headed = end > i + 1 && SEPARATOR.test(block[1]);
    const ours = isTable(lines[i]) && isTable(visible[i]) && (isHeader(block[0]) || ROW.test(block[0]) || (found && !headed));
    if (ours) {
      found = true;
      for (const l of block.filter((x) => !isHeader(x) && !SEPARATOR.test(x))) {
        const row = parseRow(l);
        if (typeof row === 'string') bad.push(row);
        else rows.push(row);
      }
    } else {
      if (isTable(visible[i])) bad.push(...block.filter((l) => ROW.test(l)).map((l) => unwrap(cellsOf(l)[0])));
      (found ? after : before).push(...block);
    }
    i = end;
  }
  if (!found) return { before: text.trimEnd() ? `${text.trimEnd()}\n\n` : DEFAULT_PROSE, rows, bad, after: '' };
  return { before: before.join('\n'), rows, bad, after: after.join('\n') };
}

/** The map, or an error: a row that is skipped here would come back with its default and lose its decision. */
export function readUrlMap(text: string): ParsedMap {
  const map = parseUrlMap(text);
  const twice = new Set(map.rows.map((r) => r.legacy).filter((p, i, all) => all.indexOf(p) !== i));
  const problems = [
    ...(map.bad.length ? [`rows that cannot be read: ${map.bad.join(', ')}. A row is | \`/path\` | status | action | target | decision | last seen |, with the path in backticks, at least the first five cells, and a | inside a cell written as \\|, in a table whose header starts with legacy | status | action, outside code fences and comments`] : []),
    ...(twice.size ? [`paths with more than one row: ${[...twice].join(', ')}. Keep the row with the right decision`] : []),
  ];
  if (problems.length) throw new KitError(`url-map.md has ${problems.join('; and ')}. Correct the file and run the command again; url-map.md was not changed.`);
  return map;
}

const written = (cell: string) => cell.replace(/\|/g, '\\|');
const line = (r: MapRow) => {
  const [legacy, status, action, target, decision, lastSeen] = [r.legacy, r.status, r.action, r.target, r.decision, r.lastSeen].map(written);
  return `| \`${legacy}\` | ${status} | ${action} | ${target ? `\`${target}\`` : ''} | ${decision} | ${lastSeen} |`;
};

export function renderUrlMap(p: Omit<ParsedMap, 'bad'>): string {
  const rows = [...p.rows].sort((a, b) => (a.legacy < b.legacy ? -1 : a.legacy > b.legacy ? 1 : 0));
  const table = [`| ${MAP_HEADER.join(' | ')} |`, `|${MAP_HEADER.map(() => '---').join('|')}|`, ...rows.map(line)].join('\n');
  const after = p.after.replace(/^\n+/, '');
  return `${p.before.replace(/\n*$/, '\n\n')}${table}\n${after ? `\n${after.replace(/\n*$/, '\n')}` : ''}`;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const DOC_EXT = /\.(pdf|docx?|xlsx?|pptx?|zip)$/i;
const PAGE_EXT = /\.(html?|php|aspx?)$/i;

export const isDocumentPath = (p: string) => DOC_EXT.test(p);

const decoded = (p: string) => {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
};

export const slashed = (p: string) => (p.endsWith('/') ? p : `${p}/`);

/** `/about.php` is `/about/`, `/dir/index.html` is `/dir/`, `/index.php` is `/`. */
function withoutExtension(path: string): string {
  const stem = path.replace(PAGE_EXT, '');
  return slashed(stem.replace(/\/index$/i, '') || '/');
}

/** A path with uppercase or non-ASCII characters: renaming it is a decision, not a default. */
const needsDecision = (path: string) => /[A-Z]/.test(decoded(path)) || /[^\x00-\x7f]/.test(decoded(path));

type Def = Pick<MapRow, 'action' | 'target' | 'decision'>;

/**
 * The default for everything but a redirect, or null when the URL earns no row. `sampled` is true for a page
 * in a collection (8 or more pages in one directory) where the crawl fetched at least one 200 sibling: the
 * fetched ones stand for the rest. A page nobody fetched and no sibling stands for is not known to be a page
 * that keeps its path, so it waits for a decision.
 */
function plainDefault(u: AuditUrl, sampled: boolean): Def | null {
  if (u.kind === 'page') {
    if (PAGE_EXT.test(u.path)) return { action: 'redirect', target: withoutExtension(u.path), decision: 'kit:extension' };
    if (needsDecision(u.path)) return { action: 'pending', target: '', decision: '' };
    // --exclude skipped the fetch on purpose; the path still needs a decision, or cutover would lose it.
    if (!u.fetched && u.excluded) return { action: 'pending', target: '', decision: 'kit:excluded' };
    if (!u.fetched) return sampled ? { action: 'keep', target: slashed(u.path), decision: 'kit:collection-sample' } : { action: 'pending', target: '', decision: 'kit:unfetched' };
    return { action: 'keep', target: slashed(u.path), decision: '' };
  }
  if (u.kind === 'sitemap') {
    return u.path === '/sitemap-index.xml'
      ? { action: 'keep', target: u.path, decision: 'kit:sitemap' }
      : { action: 'redirect', target: '/sitemap-index.xml', decision: 'kit:sitemap' };
  }
  if (u.kind === 'file' && isDocumentPath(u.path)) return { action: 'pending', target: '', decision: '' };
  if (u.kind === 'feed') return { action: 'pending', target: '', decision: '' };
  return null;
}

/** Path a same-site Location points at, or null for another site or a query string. */
function locationPath(location: string, origin: string): string | null {
  try {
    const base = new URL(origin);
    const u = new URL(location, base);
    const strip = (h: string) => h.replace(/^www\./, '');
    if (strip(u.hostname) !== strip(base.hostname) || u.port !== base.port || u.search) return null;
    return u.pathname;
  } catch {
    return null;
  }
}

export type MergeResult = { text: string; rows: MapRow[]; added: number; pending: number };

/**
 * Merge a crawl into the existing map. Rows match by legacy path. A row a human decided keeps its action, target
 * and decision; a pending row is recomputed; status and last seen refresh for every path the crawl saw; a path it
 * did not see keeps its row and its old last seen. Prose around the table is preserved. A row that cannot be read stops
 * the merge.
 */
export function mergeUrlMap(existing: string | null, urls: AuditUrl[], origin: string, today: string): MergeResult {
  const parsed = readUrlMap(existing ?? DEFAULT_PROSE);
  const rows = new Map(parsed.rows.map((r) => [r.legacy, r]));
  const statusOf = (u: AuditUrl) => (u.status === null ? '-' : String(u.status));
  let added = 0;

  const apply = (u: AuditUrl, def: Def | null) => {
    const old = rows.get(u.path);
    if (old) {
      old.status = statusOf(u);
      old.lastSeen = today;
      if (old.action === 'pending' && def) Object.assign(old, def);
    } else if (def) {
      rows.set(u.path, { legacy: u.path, status: statusOf(u), ...def, lastSeen: today });
      added++;
    }
  };

  const groups = new Map<string, { pages: number; fetched200: boolean }>();
  for (const u of urls) {
    if (u.kind !== 'page') continue;
    const g = groups.get(groupOf(u.path)) ?? { pages: 0, fetched200: false };
    g.pages++;
    g.fetched200 ||= u.fetched && u.status === 200;
    groups.set(groupOf(u.path), g);
  }
  const sampled = (u: AuditUrl) => {
    const g = groups.get(groupOf(u.path));
    return !!g && g.pages >= COLLECTION_MIN && g.fetched200;
  };

  for (const u of urls) if (u.kind !== 'redirect') apply(u, plainDefault(u, sampled(u)));

  const targetFor = (path: string): string | null => {
    const alt = path.endsWith('/') ? path.slice(0, -1) || '/' : `${path}/`;
    for (const p of [path, alt]) {
      const r = rows.get(p);
      if (r && (r.action === 'keep' || r.action === 'redirect') && r.target) return r.target;
    }
    return null;
  };
  for (const u of urls) {
    if (u.kind !== 'redirect') continue;
    const path = u.location ? locationPath(u.location, origin) : null;
    const target = path ? targetFor(path) : null;
    apply(u, target ? { action: 'redirect', target, decision: 'kit:legacy-301' } : { action: 'pending', target: '', decision: '' });
  }

  const all = [...rows.values()];
  return {
    text: renderUrlMap({ ...parsed, rows: all }),
    rows: all,
    added,
    pending: all.filter((r) => r.action === 'pending').length,
  };
}
