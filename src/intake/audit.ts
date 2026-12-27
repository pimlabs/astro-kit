// `astro-kit audit`: inventory of a live site, and `astro-kit check-map`, the cutover proof (docs/INTAKE.md 5.2, docs/intake-formats.md).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Browser } from 'playwright-core';
import { info, KitError } from '../util.ts';
import { parseAudit, parseCheckMap, resolveOut, shown, siteAnswers, type CheckMapArgs } from './args.ts';
import { closeBrowser, launchBrowser } from './browser.ts';
import { captureUrls } from './capture.ts';
import { detectTrackers, extractPage, pageSpecMarkdown, slugFor, verificationIn, type AuditForm, type NavLink, type PageFacts, type Tracker } from './extract.ts';
import { HostPool, isSkipped, kitVersion, pathOf, userAgent } from './polite.ts';
import { COLLECTION_MIN, CrawlQueue, groupOf } from './queue.ts';
import { isDocumentPath, mergeUrlMap, readUrlMap, type MapRow } from './urlmap.ts';

export type AuditUrl = {
  path: string;
  kind: 'page' | 'redirect' | 'file' | 'sitemap' | 'feed' | 'error' | 'disallowed' | 'query';
  status: number | null;
  location: string | null;
  contentType: string | null;
  fetched: boolean;
  /** under an --exclude prefix: inventoried, never fetched, and kept in url-map.md for a decision */
  excluded?: boolean;
  sources: string[];
  lastmod: string | null;
  title?: string;
  description?: string;
  canonical?: string | null;
  robots?: string | null;
  lang?: string | null;
  hreflang?: { lang: string; href: string }[];
  og?: { title?: string; description?: string; image?: string };
  jsonLdTypes?: string[];
  verification?: { name: string; content: string }[];
  h1?: string[];
  headings?: { level: number; text: string }[];
  forms?: AuditForm[];
  wordCount?: number;
  jsPagination?: boolean;
  widgets?: string[];
  html?: string;
  text?: string;
};

export type AuditFile = {
  origin: string;
  capturedAt: string;
  kitVersion: string;
  crawl: { maxPages: number; fetched: number; truncated: boolean; seeds: string[]; userAgent: string };
  urlShape: {
    canonical: 'slashed' | 'unslashed' | 'mixed';
    other: 'redirect' | 'same-200' | 'error' | 'unknown';
    samples: { path: string; status: number; location: string | null }[];
  };
  trackers: (Tracker & { pages: number })[];
  /** names of the cookies the audited responses set, per responding host; values are never kept */
  cookies: { host: string; name: string; pages: number }[];
  /** the primary navigation of `/` */
  nav: NavLink[];
  urls: AuditUrl[];
};

export type AuditOpts = {
  origin: string;
  out: string;
  cwd: string;
  maxPages: number;
  capture: number;
  include: string[];
  exclude: string[];
  pool: HostPool;
  browser?: Browser;
  log?: (msg: string) => void;
};

export type AuditResult = {
  file: AuditFile;
  /** what makes the command exit 2, from `attentionOf` */
  attention: string[];
  errors: number;
  brokenLinks: number;
  truncated: boolean;
  captured: number;
  mapRows: number;
  mapAdded: number;
  mapPending: number;
  /** design pages asked for, which is --capture unless the site has fewer candidates */
  captureWanted: number;
};

const IGNORED_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp|css|js|mjs|map|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|json|txt)$/i;
const FEED = /(^|\/)feed(\/|$)|\.(rss|atom)$/i;
const DEFAULT_SITEMAPS = ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml'];
const MAX_SITEMAP_FILES = 50;
const MAX_QUERY_RECORDS = 100;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);

const decodeEntities = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()],
  );

export function parseSitemap(xml: string): { isIndex: boolean; entries: { loc: string; lastmod: string | null }[] } {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const entries: { loc: string; lastmod: string | null }[] = [];
  const block = isIndex ? /<sitemap[\s>][\s\S]*?<\/sitemap>/gi : /<url[\s>][\s\S]*?<\/url>/gi;
  for (const b of xml.match(block) ?? []) {
    const loc = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/i.exec(b)?.[1];
    if (!loc) continue;
    entries.push({ loc: decodeEntities(loc), lastmod: /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(b)?.[1] ?? null });
  }
  return { isIndex, entries };
}

const sitemapFileName = (path: string) => {
  const stem = path.replace(/^\/+/, '').replace(/[^A-Za-z0-9._-]+/g, '--') || 'sitemap';
  return /\.xml$/i.test(stem) ? stem : `${stem}.xml`;
};

const bare = (h: string) => h.replace(/^www\./, '');
const sameSite = (u: URL, origin: URL) => bare(u.hostname) === bare(origin.hostname) && u.port === origin.port;
const write = (file: string, data: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
};

/** The last urls.json for this origin, or null when there is none, it does not parse, or it is another site's. */
function readPrevious(out: string, base: string): AuditFile | null {
  try {
    const f = JSON.parse(readFileSync(join(out, 'urls.json'), 'utf8')) as AuditFile;
    return f.origin === base && Array.isArray(f.urls) ? f : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The crawl
// ---------------------------------------------------------------------------

export async function runAudit(o: AuditOpts): Promise<AuditResult> {
  const log = o.log ?? info;
  const origin = new URL(o.origin);
  const base = origin.origin;
  const { pool } = o;
  const robots = await pool.robots(base);

  const urls = new Map<string, AuditUrl>();
  const facts = new Map<string, PageFacts>();
  const rawHtml = new Map<string, string>();
  // A re-run puts what the last run never fetched ahead of what it did fetch.
  const mapFile = join(o.out, 'url-map.md');
  // Before the crawl, so a map with an unreadable row costs no requests and leaves every file as it was.
  if (existsSync(mapFile)) readUrlMap(readFileSync(mapFile, 'utf8'));
  const previous = readPrevious(o.out, base);
  const queue = new CrawlQueue(new Map((previous?.urls ?? []).filter((u) => u.kind === 'page').map((u) => [u.path, u.fetched])));
  const seeds: string[] = ['/'];
  let queryRecords = 0;
  // Link-discovered candidates are recorded only once fetched, so an unfetched leftover leaves no half-filled row.
  const pending = new Map<string, string[]>();

  const record = (path: string, source: string, kind: AuditUrl['kind'], extra: Partial<AuditUrl> = {}): AuditUrl => {
    let e = urls.get(path);
    if (!e) urls.set(path, (e = { path, kind, status: null, location: null, contentType: null, fetched: false, sources: [], lastmod: null }));
    if (source && !e.sources.includes(source) && e.sources.length < 5) e.sources.push(source);
    Object.assign(e, extra);
    return e;
  };

  const allowedByFilter = (path: string) => path === '/' || o.include.length === 0 || o.include.some((p) => path.startsWith(p));
  // --exclude skips the fetch, not the inventory: an excluded legacy URL still needs a row in url-map.md.
  const excludedPath = (path: string) => path !== '/' && o.exclude.some((p) => path.startsWith(p));

  /** Decide what a discovered URL is, and queue it when it is a page candidate. */
  const consider = (href: string, from: URL, source: string, lastmod: string | null = null) => {
    let u: URL;
    try {
      u = new URL(href, from);
    } catch {
      return;
    }
    u.hash = '';
    if (!/^https?:$/.test(u.protocol) || !sameSite(u, origin)) return;
    const path = u.pathname;
    if (!allowedByFilter(path) || (IGNORED_EXT.test(path) && !isDocumentPath(path))) return;
    const withQuery = pathOf(u);
    const recordQuery = (kind: AuditUrl['kind']) => {
      if (queryRecords >= MAX_QUERY_RECORDS || urls.has(withQuery)) return;
      queryRecords++;
      record(withQuery, source, kind);
    };
    if (isSkipped(u) || !robots.rules.allowed(withQuery)) {
      if (u.search) recordQuery('disallowed');
      else record(path, source, 'disallowed');
      return;
    }
    if (u.search) return recordQuery('query');
    if (isDocumentPath(path)) return void record(path, source, 'file');
    if (FEED.test(path)) return void record(path, source, 'feed');
    if (excludedPath(path)) return void record(path, source, urls.get(path)?.kind ?? 'page', { excluded: true, ...(source.startsWith('sitemap:') ? { lastmod } : {}) });
    const known = urls.get(path);
    if (queue.has(path)) {
      const waiting = pending.get(path);
      if (known) record(path, source, known.kind);
      else if (waiting && waiting.length < 5 && !waiting.includes(source)) waiting.push(source);
      return;
    }
    queue.add(path);
    if (source.startsWith('sitemap:')) record(path, source, 'page', { lastmod });
    else if (known) record(path, source, known.kind);
    else pending.set(path, [source]);
  };
  // Sitemaps ---------------------------------------------------------------
  const sitemapFiles: { name: string; xml: string }[] = [];
  const robotsSitemaps = robots.rules.sitemaps.flatMap((s) => {
    try {
      const u = new URL(s, base);
      return sameSite(u, origin) ? [u.pathname] : [];
    } catch {
      return [];
    }
  });
  for (const s of robots.rules.sitemaps) seeds.push(s);
  const sitemapQueue: { path: string; parent: string }[] = robotsSitemaps.map((path) => ({ path, parent: 'seed' }));
  let defaultFound = false;
  for (const path of DEFAULT_SITEMAPS) {
    if (defaultFound) break;
    seeds.push(path);
    if (robotsSitemaps.includes(path)) {
      defaultFound = true;
      continue;
    }
    const r = await pool.get(`${base}${path}`);
    if (r.status === 200 && r.text && /<(urlset|sitemapindex)[\s>]/i.test(r.text)) {
      defaultFound = true;
      sitemapQueue.push({ path, parent: 'seed' });
    }
  }
  const seenSitemaps = new Set<string>();
  while (sitemapQueue.length && seenSitemaps.size < MAX_SITEMAP_FILES) {
    const { path, parent } = sitemapQueue.shift()!;
    if (seenSitemaps.has(path)) continue;
    seenSitemaps.add(path);
    const r = await pool.get(`${base}${path}`);
    const isXml = r.status === 200 && r.text !== null && /<(urlset|sitemapindex)[\s>]/i.test(r.text);
    if (!isXml) {
      record(path, parent === 'seed' ? 'seed' : `sitemap:${parent}`, 'error', { status: r.status, contentType: r.contentType, fetched: true, location: r.location });
      continue;
    }
    record(path, parent === 'seed' ? 'seed' : `sitemap:${parent}`, 'sitemap', { status: 200, contentType: r.contentType, fetched: true });
    sitemapFiles.push({ name: sitemapFileName(path), xml: r.text! });
    const { isIndex, entries } = parseSitemap(r.text!);
    for (const e of entries) {
      if (isIndex) {
        try {
          const u = new URL(e.loc, base);
          if (sameSite(u, origin)) sitemapQueue.push({ path: u.pathname, parent: path });
        } catch {
          // A malformed loc in someone else's sitemap is not worth stopping for.
        }
      } else {
        consider(e.loc, origin, `sitemap:${path}`, e.lastmod);
      }
    }
  }

  // Pages ------------------------------------------------------------------
  consider('/', origin, 'seed');
  let requested = 0;
  let active = 0;
  const slugs = new Map<string, string>();
  const slugOf = (path: string) => {
    let slug = slugFor(path);
    for (let n = 2; slugs.has(slug) && slugs.get(slug) !== path; n++) slug = `${slugFor(path)}-${n}`;
    slugs.set(slug, path);
    return slug;
  };

  const cookieCount = new Map<string, number>();
  const fetchOne = async (path: string) => {
    const r = await pool.get(`${base}${path}`);
    for (const c of r.cookies) cookieCount.set(`${origin.hostname}|${c}`, (cookieCount.get(`${origin.hostname}|${c}`) ?? 0) + 1);
    const src = pending.get(path) ?? [];
    pending.delete(path);
    const e = record(path, '', urls.get(path)?.kind ?? 'page', { status: r.status, contentType: r.contentType, location: r.location, fetched: true });
    for (const s of src) if (!e.sources.includes(s) && e.sources.length < 5) e.sources.push(s);
    const from = new URL(path, base);
    if (r.status === null) return void Object.assign(e, { kind: 'error' });
    if (r.status >= 300 && r.status < 400) {
      e.kind = 'redirect';
      if (r.location) consider(r.location, from, `link:${path}`);
      return;
    }
    if (r.status >= 400) return void (e.kind = 'error');
    const text = r.text;
    if (text !== null && /<(urlset|sitemapindex)[\s>]/i.test(text) && !/<html[\s>]/i.test(text)) {
      e.kind = 'sitemap';
      sitemapFiles.push({ name: sitemapFileName(path), xml: text });
      for (const en of parseSitemap(text).entries) consider(en.loc, origin, `sitemap:${path}`, en.lastmod);
      return;
    }
    if (text === null || !(/html/i.test(r.contentType ?? '') || /<html[\s>]/i.test(text))) return void (e.kind = 'file');
    e.kind = 'page';
    const f = extractPage(text, from.href, base);
    facts.set(path, f);
    rawHtml.set(path, text);
    for (const link of f.links) consider(link, from, `link:${path}`);
    for (const feed of f.feeds) consider(feed, from, `link:${path}`);
  };

  const worker = async () => {
    for (;;) {
      if (requested >= o.maxPages) return;
      const path = queue.next();
      if (path === undefined) {
        if (active === 0) return;
        await sleep(15);
        continue;
      }
      requested++;
      active++;
      try {
        await fetchOne(path);
      } finally {
        active--;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  // A link-only candidate the cap never reached still gets a row, or the url-map would not know it exists.
  for (const [path, srcs] of pending) for (const s of srcs) record(path, s, 'page');

  // A capped or --include re-run must not erase what an earlier run already fetched.
  const carried = new Set<string>();
  for (const old of previous?.urls ?? []) {
    const now = urls.get(old.path);
    const outside = o.include.length > 0 && old.path !== '/' && !o.include.some((p) => old.path.startsWith(p)) && !o.exclude.some((p) => old.path.startsWith(p));
    if (now ? !now.fetched && old.fetched : outside) {
      urls.set(old.path, { ...old, sources: [...new Set([...old.sources, ...(now?.sources ?? [])])].slice(0, 5) });
      carried.add(old.path);
    }
  }
  for (const path of carried) {
    const html = urls.get(path)?.html;
    if (html) slugs.set(html.replace(/^live\//, '').replace(/\.html$/, ''), path);
  }
  const truncated = [...urls.values()].some((u) => u.kind === 'page' && !u.fetched && !u.excluded);

  // Slash-shape probe --------------------------------------------------------
  const pagePaths = [...urls.values()].filter((u) => u.kind === 'page' && u.fetched && u.path !== '/');
  const samples: AuditFile['urlShape']['samples'] = [];
  for (const p of pagePaths.slice(0, 10)) {
    const other = p.path.endsWith('/') ? p.path.slice(0, -1) : `${p.path}/`;
    if (!other || IGNORED_EXT.test(p.path) || /\.[a-z0-9]{2,5}$/i.test(p.path)) continue;
    const r = await pool.get(`${base}${other}`);
    if (r.status !== null) samples.push({ path: other, status: r.status, location: r.location });
  }
  const slashCount = pagePaths.filter((p) => p.path.endsWith('/')).length;
  const outcome = (s: number) => (s >= 300 && s < 400 ? 'redirect' : s === 200 ? 'same-200' : 'error');
  const tally = new Map<string, number>();
  for (const s of samples) tally.set(outcome(s.status), (tally.get(outcome(s.status)) ?? 0) + 1);
  const urlShape: AuditFile['urlShape'] = {
    canonical: pagePaths.length === 0 ? 'slashed' : slashCount === pagePaths.length ? 'slashed' : slashCount === 0 ? 'unslashed' : 'mixed',
    other: ([...tally].sort((a, b) => b[1] - a[1])[0]?.[0] as AuditFile['urlShape']['other']) ?? 'unknown',
    samples,
  };

  // Files on disk --------------------------------------------------------------
  const shownOut = (() => {
    const at = shown(o.cwd, o.out);
    return at.startsWith('/') ? basename(o.out) : at;
  })();
  const capturedOn = today();
  for (const [path, f] of facts) {
    const e = urls.get(path)!;
    const slug = slugOf(path);
    e.html = `live/${slug}.html`;
    e.text = `pages/${slug}.md`;
    Object.assign(e, {
      title: f.title,
      description: f.description,
      canonical: f.canonical,
      robots: f.robots,
      lang: f.lang,
      hreflang: f.hreflang,
      og: f.og,
      jsonLdTypes: f.jsonLdTypes,
      verification: f.verification,
      h1: f.h1,
      headings: f.headings,
      forms: f.forms,
      wordCount: f.wordCount,
      jsPagination: f.jsPagination,
      widgets: f.widgets,
    });
    write(join(o.out, e.html), rawHtml.get(path)!);
    write(
      join(o.out, e.text),
      pageSpecMarkdown({ url: `${base}${path}`, capturedOn, liveFile: `${shownOut}/${e.html}`, title: f.title, description: f.description, mainHtml: f.mainHtml }),
    );
  }
  if (robots.text !== null) write(join(o.out, 'robots.txt'), robots.text);
  for (const s of sitemapFiles) write(join(o.out, 'sitemaps', s.name), s.xml);

  const trackerPages = new Map<string, Tracker & { pages: number }>();
  const countTrackers = (found: Tracker[]) => {
    for (const t of found) {
      const k = `${t.host}|${t.kind}`;
      const prev = trackerPages.get(k);
      const ids = [...new Set([...(prev?.ids ?? []), ...(t.ids ?? [])])].sort();
      trackerPages.set(k, { host: t.host, kind: t.kind, ...(ids.length ? { ids } : {}), pages: (prev?.pages ?? 0) + 1 });
    }
  };
  for (const f of facts.values()) countTrackers(f.trackers);
  for (const path of carried) {
    const e = urls.get(path)!;
    if (!e.html || !existsSync(join(o.out, e.html))) continue;
    const html = readFileSync(join(o.out, e.html), 'utf8');
    countTrackers(detectTrackers(html));
    // An audit from before this field existed.
    e.verification ??= verificationIn(html);
  }

  const list = [...urls.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  groupForms(list, base);
  const file: AuditFile = {
    origin: base,
    capturedAt: new Date().toISOString(),
    kitVersion: kitVersion(),
    crawl: { maxPages: o.maxPages, fetched: requested, truncated, seeds, userAgent: pool.ua },
    urlShape,
    trackers: [...trackerPages.values()].sort((a, b) => b.pages - a.pages),
    cookies: [...cookieCount]
      .map(([k, pages]) => ({ host: k.split('|')[0], name: k.slice(k.indexOf('|') + 1), pages }))
      .sort((a, b) => (a.host < b.host ? -1 : a.host > b.host ? 1 : a.name < b.name ? -1 : 1)),
    nav: facts.get('/')?.nav ?? previous?.nav ?? [],
    urls: list,
  };
  write(join(o.out, 'urls.json'), `${JSON.stringify(file, null, 2)}\n`);

  const merged = mergeUrlMap(existsSync(mapFile) ? readFileSync(mapFile, 'utf8') : null, list, base, capturedOn);
  write(mapFile, merged.text);
  write(join(o.out, 'MANIFEST.md'), manifest(file));

  // Design capture ---------------------------------------------------------------
  let captured = 0;
  let captureWanted = 0;
  if (o.capture > 0 && o.browser) {
    // A failed page is replaced by the next candidate, so --capture n gives n pages whenever n candidates exist.
    const candidates = designPages(list).map((p) => `${base}${p}`);
    captureWanted = Math.min(o.capture, candidates.length);
    for (let next = 0; captured < captureWanted && next < candidates.length; ) {
      const batch = candidates.slice(next, next + (captureWanted - captured));
      next += batch.length;
      const res = await captureUrls(o.browser, {
        urls: batch,
        dirFor: () => join(o.out, 'design'),
        widths: [390, 1440],
        screens: true,
        dismiss: true,
        pool,
        cwd: o.cwd,
        log,
      });
      captured += res.captured.length;
      for (const f of [...res.failed, ...res.skipped]) log(`design capture did not cover ${f.url}: ${f.reason}`);
    }
  }

  const errors = list.filter((u) => u.kind === 'error').length;
  const brokenLinks = list.filter((u) => u.kind === 'error' && u.sources.some((s) => s.startsWith('link:'))).length;
  return { file, attention: attentionOf(file), errors, brokenLinks, truncated, captured, captureWanted, mapRows: merged.rows.length, mapAdded: merged.added, mapPending: merged.pending };
}

const listed = (u: AuditUrl) => u.sources.some((s) => s === 'seed' || s.startsWith('sitemap:'));

/**
 * What makes `audit` exit 2: a truncated crawl, a URL with no response, a 5xx, and a 4xx the sitemap or robots.txt
 * lists, which says the site's own index is wrong. A 4xx reached only by a link is the live site's broken link: it is
 * listed in MANIFEST.md and is no reason to stop a script.
 */
export function attentionOf(f: Pick<AuditFile, 'crawl' | 'urls'>): string[] {
  const errs = f.urls.filter((u) => u.kind === 'error');
  const none = errs.filter((u) => u.status === null).length;
  const server = errs.filter((u) => u.status !== null && u.status >= 500).length;
  const gone = errs.filter((u) => u.status !== null && u.status >= 400 && u.status < 500 && listed(u)).length;
  const notXml = errs.filter((u) => u.status !== null && u.status < 400 && listed(u)).length;
  return [
    f.crawl.truncated ? 'crawl truncated by --max-pages' : '',
    none ? `${none} URL(s) without a response` : '',
    server ? `${server} URL(s) answered 5xx` : '',
    gone ? `${gone} sitemap-listed URL(s) answered 4xx` : '',
    notXml ? `${notXml} listed sitemap(s) did not answer a sitemap` : '',
  ].filter(Boolean);
}

/** Names every form after the first page (by path) holding a form with the same action, method and fields. */
function groupForms(list: AuditUrl[], base: string): void {
  const first = new Map<string, string>();
  for (const u of list) {
    for (const fm of u.forms ?? []) {
      const action = fm.action === `${base}${u.path}` ? 'self' : fm.action;
      const key = `${action}|${fm.method}|${fm.fields.map((x) => `${x.name}:${x.type}`).join(',')}`;
      if (!first.has(key)) first.set(key, `${u.path}#${fm.index}`);
      fm.group = first.get(key);
    }
  }
}

/**
 * Design capture candidates, best first: `/`, one entry of the largest collection (its typography is not the
 * landing page's), then the shallowest fetched page of each other first segment, then every remaining fetched page.
 */
export function designPages(urls: AuditUrl[]): string[] {
  const depth = (p: string) => p.split('/').filter(Boolean).length;
  const byDepth = (a: string, b: string) => depth(a) - depth(b) || (a < b ? -1 : 1);
  const pages = urls.filter((u) => u.kind === 'page' && u.status === 200 && u.fetched);
  const size = new Map<string, number>();
  for (const u of urls) if (u.kind === 'page' && u.path !== '/') size.set(groupOf(u.path), (size.get(groupOf(u.path)) ?? 0) + 1);
  const largest = [...size].filter(([g, n]) => n >= COLLECTION_MIN && pages.some((p) => groupOf(p.path) === g)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  const entry = pages
    .filter((p) => largest !== undefined && groupOf(p.path) === largest)
    .sort((a, b) => (b.wordCount ?? 0) - (a.wordCount ?? 0) || (a.path < b.path ? -1 : 1))[0]?.path;

  const best = new Map<string, string>();
  for (const p of pages) {
    const seg = p.path.split('/').filter(Boolean)[0] ?? '';
    const cur = best.get(seg);
    if (!cur || depth(p.path) < depth(cur)) best.set(seg, p.path);
  }
  const root = best.get('') !== undefined ? [best.get('')!] : [];
  best.delete('');
  const ordered = [...root, ...(entry ? [entry] : []), ...[...best.values()].sort(byDepth), ...pages.map((p) => p.path).sort(byDepth)];
  return [...new Set(ordered)];
}

// ---------------------------------------------------------------------------
// MANIFEST.md
// ---------------------------------------------------------------------------

const esc = (s: string | number | null | undefined) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const tbl = (head: string[], rows: (string | number | null | undefined)[][]) =>
  rows.length ? [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`)].join('\n') : '_none_';

function manifest(f: AuditFile): string {
  const pages = f.urls.filter((u) => u.kind === 'page');
  const fetchedPages = pages.filter((p) => p.fetched);
  const counts = new Map<string, number>();
  for (const u of f.urls) counts.set(`${u.kind} ${u.status ?? '-'}`, (counts.get(`${u.kind} ${u.status ?? '-'}`) ?? 0) + 1);
  const shape = f.urlShape;
  const shapeSentence =
    `Pages are served ${shape.canonical}; the other form ${{ redirect: `answers with a redirect (${[...new Set(shape.samples.map((x) => x.status))].join(', ')})`, 'same-200': 'also answers 200 (duplicate URLs)', error: 'answers an error', unknown: 'was not probed' }[shape.other]}` +
    (shape.samples.length ? ` (${shape.samples.length} probed).` : '.') +
    ' The kit builds directory format with a trailing slash, so a kept path without the slash needs an exact 301 in public/_redirects, or it is answered by a 307 to the slashed form (docs/intake-formats.md in the kit, Legacy URL shape).';
  const viaJs = (fm: AuditForm) => !!fm.handler && fm.handler !== 'native';
  // Identical forms (a footer newsletter on every page) are one row, named after the first page that has one.
  const grouped = new Map<string, { form: AuditForm; on: string[] }>();
  for (const p of fetchedPages) {
    for (const fm of p.forms ?? []) {
      const key = fm.group ?? `${p.path}#${fm.index}`;
      const g = grouped.get(key) ?? { form: fm, on: [] };
      if (!g.on.includes(p.path)) g.on.push(p.path);
      grouped.set(key, g);
    }
  }
  const onPages = (on: string[]) => (on.length > 5 ? `${on.slice(0, 5).map((x) => `\`${x}\``).join(', ')} and ${on.length - 5} more` : on.map((x) => `\`${x}\``).join(', '));
  const decisions = [...grouped]
    .filter(([, { form: fm }]) => fm.postsTo === 'same-origin' || fm.fields.some((x) => x.type === 'file') || viaJs(fm))
    .map(([key, { form: fm, on }]) => [
      `\`${key}\``,
      on.length,
      fm.action,
      fm.method,
      fm.enctype,
      [fm.fields.some((x) => x.type === 'file') ? 'file input' : '', viaJs(fm) ? 'submits through JS; the action attribute is not where data goes' : ''].filter(Boolean).join('; '),
      fm.purpose,
      fm.fields.map((x) => x.name).join(', '),
    ]);
  const forms = [...grouped].map(([key, { form: fm, on }]) => [`\`${key}\``, on.length, onPages(on), fm.postsTo, fm.postsToHost, fm.method, fm.handler ?? '', fm.purpose, fm.fields.length]);
  const flagged = fetchedPages.flatMap((p) => {
    const flags = [
      p.status === 200 && !p.title ? 'empty title' : '',
      p.status === 200 && !(p.h1 ?? []).some(Boolean) ? 'no h1' : '',
      p.jsPagination ? 'JS-only pagination' : '',
      p.widgets?.length ? `widgets outside a form: ${p.widgets.join(', ')}` : '',
    ].filter(Boolean);
    return flags.length ? [[`\`${p.path}\``, flags.join('; ')]] : [];
  });
  // A truncated crawl cannot say "none": the pages that would have answered were never fetched.
  const unfetched = pages.filter((p) => !p.fetched && !p.excluded).length;
  const partial = (table: string) =>
    !f.crawl.truncated
      ? table
      : [`_partial: ${unfetched} inventoried URLs were not fetched, so this list is incomplete. See url-map.md rows with decision kit:unfetched._`, '', table === '_none_' ? `_none among the ${fetchedPages.length} fetched pages_` : table].join('\n');
  const hasSitemap = f.urls.some((u) => u.kind === 'sitemap');
  const linkOnly = hasSitemap ? f.urls.filter((u) => (u.kind === 'page' || u.kind === 'redirect') && u.sources.length > 0 && !u.sources.some((s) => s.startsWith('sitemap:') || s === 'seed')) : [];
  const broken = f.urls.filter((u) => u.kind === 'error' && u.sources.some((s) => s.startsWith('link:')));
  const errored = f.urls.filter((u) => u.kind === 'error');
  const codes = new Map<string, { name: string; content: string; on: string[] }>();
  for (const p of fetchedPages) {
    for (const v of p.verification ?? []) {
      const c = codes.get(`${v.name} ${v.content}`) ?? { ...v, on: [] };
      if (!c.on.includes(p.path)) c.on.push(p.path);
      codes.set(`${v.name} ${v.content}`, c);
    }
  }
  const noCodes = fetchedPages.filter((p) => p.html && !p.verification).length;
  const other = (k: AuditUrl['kind']) => f.urls.filter((u) => u.kind === k);

  return [
    `# Audit of ${f.origin}`,
    '',
    `Written by \`astro-kit audit\`; re-run it instead of editing. Crawled ${f.capturedAt} with astro-kit ${f.kitVersion}.`,
    '',
    `- fetched ${f.crawl.fetched} of at most ${f.crawl.maxPages} pages; crawl ${f.crawl.truncated ? '**truncated**, so URLs past the cap are inventoried without being fetched. Raise --max-pages, or re-run with --include <prefix> for a section that was not reached.' : 'complete'}`,
    `- seeds: ${f.crawl.seeds.map((s) => `\`${s}\``).join(', ')}`,
    `- ${f.urls.length} URLs, ${errored.length} errored`,
    '',
    '## Counts',
    '',
    tbl(['kind and status', 'count'], [...counts].sort().map(([k, n]) => [k, n])),
    '',
    '## URL shape',
    '',
    shapeSentence,
    '',
    '## Pages',
    '',
    tbl(['status', 'path', 'title', 'h1', 'forms', 'words'], pages.map((p) => [p.status ?? '-', `\`${p.path}\``, p.title, p.h1?.join(' / '), p.forms?.length ?? '', p.wordCount ?? ''])),
    '',
    '## Pages that need a look',
    '',
    'An empty title or a missing h1 is a gap the rebuild must fill, not copy. JS-only pagination means later pages are reachable only through script, so the crawl may not have seen them. A widget outside a form (a calculator, a filter) is a feature the forms list does not show.',
    '',
    tbl(['path', 'flags'], flagged),
    '',
    '## Primary navigation',
    '',
    'The labels of the main menu of `/`, in order.',
    '',
    tbl(['label', 'href'], f.nav.map((n) => [n.label, `\`${n.href}\``])),
    '',
    '## Redirects',
    '',
    partial(tbl(['path', 'status', 'location'], other('redirect').map((r) => [`\`${r.path}\``, r.status, r.location]))),
    '',
    '## Forms that need a decision',
    '',
    'A same-origin POST is a server-side write a static site cannot perform, and a file input needs somewhere to go. Say so to the owner before choosing Web3Forms.',
    '',
    partial(tbl(['form', 'pages', 'action', 'method', 'enctype', 'note', 'purpose', 'fields'], decisions)),
    '',
    '## All forms',
    '',
    'Forms with the same action, method and fields are one row, named after the first page that has one. One `spec/features.md` row naming that name in `replaces` covers every page.',
    '',
    tbl(['form', 'pages', 'on', 'posts to', 'host', 'method', 'handler', 'purpose', 'fields'], forms),
    '',
    '## Trackers',
    '',
    'None of these is carried into the rebuild without consent handling.',
    '',
    tbl(['host', 'kind', 'ids', 'pages'], f.trackers.map((t) => [t.host, t.kind, (t.ids ?? []).join(', '), t.pages])),
    '',
    '## Ownership codes',
    '',
    'Each tag proves someone owns the site in Search Console, Bing or a similar service. The new home page must carry every one, or that access can end when the old site is switched off. An HTML file, a DNS record or a Google Analytics or Tag Manager tag proves ownership too and cannot be listed here: ask the owner to open Settings, Ownership verification in Search Console and name every method in use.',
    '',
    ...(noCodes ? [`_incomplete: ${noCodes} page(s) come from an older audit and their file in live/ is missing. Re-run the audit without --include._`, ''] : []),
    partial(tbl(['name', 'content', 'on'], [...codes.values()].map((c) => [c.name, `\`${c.content}\``, onPages(c.on)]))),
    '',
    '## Cookies',
    '',
    'Cookie names the audited responses set, per host; values are never kept. Cookies a script sets in the browser are not seen here.',
    '',
    tbl(['host', 'cookie', 'pages'], (f.cookies ?? []).map((c) => [c.host, c.name, c.pages])),
    '',
    '## Found only by links',
    '',
    hasSitemap ? partial(tbl(['path', 'found on'], linkOnly.map((u) => [`\`${u.path}\``, u.sources.join(', ')]))) : '_no sitemap was found, so every page was reached by a link_',
    '',
    '## Broken links',
    '',
    tbl(['path', 'status', 'found on'], broken.map((u) => [`\`${u.path}\``, u.status ?? 'no response', u.sources.join(', ')])),
    '',
    '## Documents and feeds',
    '',
    tbl(['path', 'kind', 'found on'], [...other('file'), ...other('feed')].map((u) => [`\`${u.path}\``, u.kind, u.sources.join(', ')])),
    '',
    '## Not visited',
    '',
    tbl(['path', 'kind', 'found on'], [...f.urls.filter((u) => u.excluded && !u.fetched), ...other('disallowed'), ...other('query')].map((u) => [`\`${u.path}\``, u.excluded && !u.fetched ? 'excluded' : u.kind, u.sources.join(', ')])),
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// check-map
// ---------------------------------------------------------------------------

export type CheckRow = { row: MapRow; expected: string; got: string; ok: boolean };

const lands = (location: string | null, from: string, target: string, base: URL): boolean => {
  if (!location) return false;
  try {
    const u = new URL(location, new URL(from, base));
    return bare(u.hostname) === bare(base.hostname) && u.port === base.port && u.pathname + u.search === target;
  } catch {
    return false;
  }
};

function expectedOf(row: MapRow): string {
  switch (row.action) {
    case 'keep':
      return `200, or 301/307/308 to ${row.target} answering 200`;
    case 'redirect':
      return `301 -> ${row.target}`;
    case 'gone':
      return '404 or 410';
    default:
      return 'a decision (pending never passes)';
  }
}

type CheckLine = { legacy: string; action: string; expected: string; got: string; ok: boolean; on: string };

/** Rows of an earlier cutover-check.md, so a check run in --include slices adds up to the whole map. */
function previousChecks(file: string): CheckLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => /^\|\s*`\//.test(l))
    .flatMap((l) => {
      const c = l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, '|'));
      if (c.length < 5) return [];
      return [{ legacy: c[0].replace(/^`|`$/g, ''), action: c[1], expected: c[2], got: c[3], ok: c[4] === 'yes', on: c[5] ?? '' }];
    });
}

export async function checkMap(o: { origin: string; out: string; maxPages: number; include: string[]; pool: HostPool; log?: (m: string) => void }) {
  const log = o.log ?? info;
  const mapFile = join(o.out, 'url-map.md');
  if (!existsSync(mapFile)) throw new KitError(`${mapFile} does not exist; run 'astro-kit audit' first`);
  const base = new URL(o.origin);
  const rows = readUrlMap(readFileSync(mapFile, 'utf8')).rows;
  const inScope = (r: MapRow) => o.include.length === 0 || o.include.some((p) => r.legacy.startsWith(p));
  const scope = rows.filter(inScope);
  const checked = scope.slice(0, o.maxPages);
  const answers = new Map<string, Promise<number | null>>();
  const statusOf = (path: string) => {
    let p = answers.get(path);
    if (!p) answers.set(path, (p = o.pool.get(`${base.origin}${path}`).then((r) => r.status)));
    return p;
  };
  const now = today();
  const results = new Map<string, CheckLine>();
  for (const row of checked) {
    const r = await o.pool.get(`${base.origin}${row.legacy}`);
    const s = r.status;
    let ok = false;
    let got = s === null ? `no response (${r.error ?? 'unknown'})` : String(s);
    if (s !== null && s >= 300 && s < 400) got += ` -> ${r.location ?? '?'}`;
    switch (row.action) {
      case 'keep':
        if (s === 200) ok = true;
        else if ((s === 301 || s === 307 || s === 308) && lands(r.location, row.legacy, row.target, base)) {
          const t = await statusOf(row.target);
          ok = t === 200;
          got += ` (target answers ${t ?? 'nothing'})`;
        }
        break;
      case 'redirect':
        ok = s === 301 && lands(r.location, row.legacy, row.target, base);
        break;
      case 'gone':
        ok = s === 404 || s === 410;
        break;
    }
    results.set(row.legacy, { legacy: row.legacy, action: row.action, expected: expectedOf(row), got, ok, on: now });
  }
  // A row outside this run's --include keeps its earlier result while the map still asks the same of it.
  const reportFile = join(o.out, 'cutover-check.md');
  let carried = 0;
  for (const prev of previousChecks(reportFile)) {
    const row = rows.find((r) => r.legacy === prev.legacy);
    if (!row || inScope(row) || results.has(row.legacy) || prev.action !== row.action || prev.expected !== expectedOf(row)) continue;
    results.set(row.legacy, prev);
    carried++;
  }
  const lines = rows.flatMap((r) => results.get(r.legacy) ?? []);
  const unchecked = rows.length - lines.length;
  const failed = lines.filter((r) => !r.ok).length;
  const scopeNote = o.include.length ? ` This run checked the rows under ${o.include.map((p) => `\`${p}\``).join(', ')}; ${carried} row(s) keep the result of an earlier run, dated in the last column.` : '';
  write(
    reportFile,
    [
      `# Cutover check of ${base.origin}`,
      '',
      `Written by \`astro-kit check-map\` on ${now}. Every checked row of url-map.md was requested with redirects not followed.${scopeNote} ${failed === 0 && unchecked === 0 ? 'All rows pass.' : `${failed} row(s) do not pass${unchecked ? `, and ${unchecked} rows were not checked (--max-pages or --include)` : ''}.`}`,
      '',
      tbl(['legacy', 'action', 'expected', 'got', 'ok', 'checked on'], lines.map((r) => [`\`${r.legacy}\``, r.action, r.expected, r.got, r.ok ? 'yes' : 'NO', r.on])),
      '',
    ].join('\n'),
  );
  log(`checked ${checked.length} of ${rows.length} rows against ${base.origin}${o.include.length ? ` (${scope.length} under --include, ${carried} carried from an earlier run)` : ''}: ${checked.length - checked.filter((r) => !results.get(r.legacy)?.ok).length} pass, ${checked.filter((r) => !results.get(r.legacy)?.ok).length} do not`);
  return { failed, truncated: unchecked > 0, total: rows.length, checked: checked.length, carried };
}

// ---------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------

function originArg(raw: string | undefined, what: string): string {
  if (!raw) throw new KitError(`no ${what}: pass it as an argument`);
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new KitError(`not a URL: ${raw}`);
  }
  if (!/^https?:$/.test(u.protocol)) throw new KitError(`only http and https origins can be audited: ${raw}`);
  return u.origin;
}

async function runCheckMap(a: CheckMapArgs, cwd: string): Promise<number> {
  const out = resolveOut(cwd, a.out, 'audit');
  const { site_host } = siteAnswers(cwd);
  const host = typeof site_host === 'string' && site_host ? `https://${site_host}` : undefined;
  const origin = originArg(a.url ?? host, 'origin (no site_host in .astro-kit.yml)');
  info(`checking ${origin} against ${shown(cwd, join(out, 'url-map.md'))}`);
  const r = await checkMap({ origin, out, maxPages: a.maxPages, include: a.include, pool: new HostPool() });
  const unchecked = r.total - r.checked - r.carried;
  info(`${r.failed === 0 && !r.truncated ? 'every row passes' : `${r.failed} mismatch(es)${r.truncated ? `, ${unchecked} rows unchecked` : ''}`}; see ${shown(cwd, join(out, 'cutover-check.md'))}`);
  return r.failed > 0 || r.truncated ? 2 : 0;
}

export const cmdCheckMap = (argv: string[], cwd: string): Promise<number> => runCheckMap(parseCheckMap(argv), cwd);

export async function cmdAudit(argv: string[], cwd: string): Promise<number> {
  const a = parseAudit(argv);
  if (a.checkMap) return runCheckMap(a, cwd);
  const out = resolveOut(cwd, a.out, 'audit');
  const answers = siteAnswers(cwd);
  const pool = new HostPool();

  const legacy = typeof answers.legacy_url === 'string' ? answers.legacy_url : undefined;
  const origin = originArg(a.url ?? legacy, 'URL (no legacy_url in .astro-kit.yml)');
  info(`auditing ${origin} (at most ${a.maxPages} pages, ${userAgent()})`);
  let browser: Browser | undefined;
  try {
    // Launch first so a missing browser stops the run before a long crawl, and tell the user how to skip the capture.
    if (a.capture > 0) {
      try {
        browser = await launchBrowser();
      } catch (e) {
        if (e instanceof KitError) throw new KitError(`${e.message}\nOr audit without design capture: --capture 0`);
        throw e;
      }
    }
    const r = await runAudit({ origin, out, cwd, maxPages: a.maxPages, capture: a.capture, include: a.include, exclude: a.exclude, pool, browser });
    const at = shown(cwd, out);
    info(
      `fetched ${r.file.crawl.fetched} page(s), ${r.file.urls.length} URLs inventoried into ${at}/; url-map has ${r.mapRows} rows (${r.mapAdded} new, ${r.mapPending} pending)` +
        (a.capture > 0 ? `; design captured ${r.captured} of ${r.captureWanted} page(s)` : ''),
    );
    if (r.attention.length) info(`needs attention: ${r.attention.join('; ')}; see ${at}/MANIFEST.md`);
    else if (r.brokenLinks) info(`${r.brokenLinks} broken link(s) on the live site, listed in ${at}/MANIFEST.md`);
    return r.attention.length ? 2 : 0;
  } finally {
    if (browser) await closeBrowser(browser);
  }
}
