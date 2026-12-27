// Crawl order for a capped audit (docs/INTAKE.md 5.2): a cap must sample the whole site, not the first 60 sitemap lines.

/** A directory with this many pages is a collection (posts, dictionary entries), not a set of structural pages. */
export const COLLECTION_MIN = 8;
/** Samples a collection may take before every non-collection page has been fetched. */
export const COLLECTION_SAMPLES = 3;

const segments = (path: string) => path.split('/').filter(Boolean);

/**
 * The crawl group of a path: its parent directory, so `/blog/a/` is `blog`. A top-level page is a group of its own,
 * because a flat set of `/about`, `/goals`, `/app` is a set of distinct pages, and counting them as one directory
 * would sample three of them and default the rest to keep.
 */
export const groupOf = (path: string) => {
  const segs = segments(path);
  return segs.length <= 1 ? `#${segs[0] ?? ''}` : segs.slice(0, -1).join('/');
};

type Entry = { path: string; group: string; depth: number; tier: number; order: number };

/**
 * Pick order: `/` first; then paths not fetched by the previous run; then round-robin over parent directories,
 * shallowest first, so each group contributes its first member before any contributes a second. A collection is
 * held to COLLECTION_SAMPLES members until nothing else is left. Discovery keeps feeding it, so a page found only
 * by a link joins round 0 of its own group instead of queueing behind a whole sitemap.
 */
export class CrawlQueue {
  private entries: Entry[] = [];
  private known = new Set<string>();
  private members = new Map<string, number>();
  private taken = new Map<string, number>();
  private order = 0;

  /** `fetchedBefore`: path to the `fetched` flag of the previous urls.json; absent means never seen. */
  constructor(private fetchedBefore: Map<string, boolean> = new Map()) {}

  has(path: string) {
    return this.known.has(path);
  }

  get size() {
    return this.entries.length;
  }

  remaining(): string[] {
    return this.entries.map((e) => e.path);
  }

  add(path: string): boolean {
    if (this.known.has(path)) return false;
    this.known.add(path);
    const group = groupOf(path);
    this.members.set(group, (this.members.get(group) ?? 0) + 1);
    this.entries.push({ path, group, depth: group.startsWith('#') ? 0 : segments(group).length, tier: this.fetchedBefore.get(path) === true ? 1 : 0, order: this.order++ });
    return true;
  }

  private key(e: Entry): number[] {
    const collection = (this.members.get(e.group) ?? 0) >= COLLECTION_MIN;
    const round = this.taken.get(e.group) ?? 0;
    return [e.path === '/' ? 0 : 1, e.tier, collection && round >= COLLECTION_SAMPLES ? 1 : 0, round, e.depth, e.order];
  }

  next(): string | undefined {
    let best = -1;
    let bestKey: number[] = [];
    for (let i = 0; i < this.entries.length; i++) {
      const k = this.key(this.entries[i]);
      if (best === -1 || less(k, bestKey)) {
        best = i;
        bestKey = k;
      }
    }
    if (best === -1) return undefined;
    const [e] = this.entries.splice(best, 1);
    this.taken.set(e.group, (this.taken.get(e.group) ?? 0) + 1);
    return e.path;
  }
}

const less = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};
