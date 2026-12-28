// Polite fetching: per-host limiter, manual redirects, robots.txt rules and the paths the kit never visits.
import { KitError } from '../util.ts';
import { selfKit } from '../kit.ts';

export const MAX_IN_FLIGHT = 2;
export const MIN_GAP_MS = 500;
export const TIMEOUT_MS = 30_000;

/** Paths the kit never requests: admin and account areas. Applied to the path, and `QUERY_SKIP` to the query. */
export const SKIP_PATH = /\/(wp-admin|wp-login|admin|login|logout|signin|signout|cart|checkout|account)(\/|$|\.)/i;
export const QUERY_SKIP = /logout|action=|replytocom/i;

export const isSkipped = (u: URL) => SKIP_PATH.test(u.pathname) || QUERY_SKIP.test(u.search);

let cachedVersion: string | undefined;
export function kitVersion(): string {
  if (cachedVersion) return cachedVersion;
  const r = Bun.spawnSync(['git', '-C', selfKit(), 'describe', '--tags', '--abbrev=0', '--match', 'v*']);
  cachedVersion = r.exitCode === 0 ? r.stdout.toString().trim() : 'dev';
  return cachedVersion;
}

export const userAgent = () => `astro-kit/${kitVersion()} (+site rebuild inventory)`;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** At most `inFlight` running, and consecutive starts at least `gapMs` apart. */
export class Limiter {
  private active = 0;
  private nextStart = 0;
  private turn: Promise<unknown> = Promise.resolve();
  private waiters: (() => void)[] = [];
  constructor(private gapMs: number, private inFlight = MAX_IN_FLIGHT) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    while (this.active >= this.inFlight) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
    try {
      // One wait at a time, and the gap counts from after the real start: a busy machine can start one late.
      const started = this.turn.then(async () => {
        // setTimeout can fire a millisecond early, so wait until the clock really says so.
        while (Date.now() < this.nextStart) await sleep(this.nextStart - Date.now());
        // The async wrapper keeps a throw in `fn` out of `turn`, which every later run waits for.
        const result = (async () => fn())();
        this.nextStart = Date.now() + this.gapMs;
        return { result };
      });
      this.turn = started;
      return await (await started).result;
    } finally {
      this.active--;
      this.waiters.shift()?.();
    }
  }
}

// ---------------------------------------------------------------------------
// robots.txt
// ---------------------------------------------------------------------------

export type Robots = { sitemaps: string[]; allowed(pathAndQuery: string): boolean };

const patternRegex = (p: string) => {
  const anchored = p.endsWith('$');
  const body = (anchored ? p.slice(0, -1) : p).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
};

/** Rules of the `*` group and of any group naming this tool; the longest matching pattern wins and Allow wins a tie. */
export function parseRobots(text: string | null): Robots {
  const sitemaps: string[] = [];
  const rules: { allow: boolean; len: number; re: RegExp }[] = [];
  let agents: string[] = [];
  let inRules = false;
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if (field === 'user-agent') {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
    } else if (field === 'allow' || field === 'disallow') {
      inRules = true;
      const applies = agents.some((a) => a === '*' || a.startsWith('astro-kit'));
      if (applies && value) rules.push({ allow: field === 'allow', len: value.length, re: patternRegex(value) });
    }
  }
  return {
    sitemaps,
    allowed(pathAndQuery) {
      let best: { allow: boolean; len: number } | undefined;
      for (const r of rules) {
        if (!r.re.test(pathAndQuery)) continue;
        if (!best || r.len > best.len || (r.len === best.len && r.allow)) best = r;
      }
      return best ? best.allow : true;
    },
  };
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

export type Fetched = {
  url: string;
  status: number | null;
  location: string | null;
  contentType: string | null;
  /** text of an HTML, XML or plain response; null for anything else or on error */
  text: string | null;
  /** raw bytes, only when `bytes: true` was asked for */
  bytes: Uint8Array | null;
  /** names of the cookies the response set, values never kept */
  cookies: string[];
  error?: string;
};

const TEXTUAL = /^(text\/|application\/(xml|xhtml\+xml|rss\+xml|atom\+xml|json))|\+xml/i;
const MAX_BODY = 8 * 1024 * 1024;

/** Limiters and robots caches, one set per run. `gapMs` exists so tests can run fast; the CLI never passes it. */
export class HostPool {
  private limiters = new Map<string, Limiter>();
  private robotsCache = new Map<string, Promise<{ rules: Robots; text: string | null }>>();
  readonly ua = userAgent();
  constructor(readonly gapMs = MIN_GAP_MS) {}

  limiter(host: string): Limiter {
    let l = this.limiters.get(host);
    if (!l) this.limiters.set(host, (l = new Limiter(this.gapMs)));
    return l;
  }

  /** One GET with manual redirects. Network errors come back as `status: null` plus `error`. */
  async get(url: string, opts: { bytes?: boolean } = {}): Promise<Fetched> {
    const host = new URL(url).host;
    return this.limiter(host).run(async () => {
      const out: Fetched = { url, status: null, location: null, contentType: null, text: null, bytes: null, cookies: [] };
      try {
        const res = await fetch(url, {
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'user-agent': this.ua, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5' },
        });
        out.status = res.status;
        out.location = res.headers.get('location');
        out.contentType = res.headers.get('content-type');
        out.cookies = [...new Set(res.headers.getSetCookie().map((c) => c.split('=')[0].trim()).filter(Boolean))];
        const wantBody = res.status >= 200 && res.status < 300;
        if (wantBody && opts.bytes) {
          const buf = new Uint8Array(await res.arrayBuffer());
          out.bytes = buf.length <= MAX_BODY ? buf : null;
        } else if (wantBody && (TEXTUAL.test(out.contentType ?? '') || !out.contentType)) {
          const text = await res.text();
          out.text = text.length <= MAX_BODY ? text : null;
        } else {
          await res.body?.cancel();
        }
      } catch (e) {
        out.error = e instanceof Error ? e.message : String(e);
      }
      return out;
    });
  }

  /** The robots.txt of an origin, fetched once. A missing or unreadable file allows everything. */
  robots(origin: string): Promise<{ rules: Robots; text: string | null }> {
    let p = this.robotsCache.get(origin);
    if (!p) {
      p = this.get(`${origin}/robots.txt`).then((r) => {
        if (r.status === null) throw new KitError(`cannot reach ${origin}: ${r.error}`);
        const text = r.status === 200 && r.text !== null ? r.text : null;
        return { rules: parseRobots(text), text };
      });
      this.robotsCache.set(origin, p);
    }
    return p;
  }
}

export const pathOf = (u: URL) => u.pathname + u.search;
