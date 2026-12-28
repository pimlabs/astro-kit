// Random work on a blog, by editors in the admin and by developers with branches, against a few
// plain rules. Every article carries an id that only this test reads.
//
//   REDIRECT_SEEDS=1000-1200 bun test ./test/article-redirects-random.test.ts
import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const site = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), { use_blog: true, use_approval: true }, false).answers);
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-random-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
for (const name of ['article-redirects.mjs', 'approval.ts']) writeFileSync(join(dir, name), site.get(`src/kit/${name}`)!.data.toString());
const { chooseRules, wantedRules } = await import(join(dir, 'article-redirects.mjs'));
const { holdUnapproved } = await import(join(dir, 'approval.ts'));

const BOT = 'keystatic-cloud[bot] <127914443+keystatic-cloud[bot]@users.noreply.github.com>';
const POSTS = 'src/content/posts';
const SLUGS = ['a', 'b', 'c', 'd', 'e'];
const LISTS = ['/blog/', '/blog/category/news/'];
/** `planned`: published, with a date that has not come. */
const STATUSES = ['published', 'published', 'published', 'draft', 'archived', 'planned'];
type Article = { id: string; status: string; title: string };

function play(seed: number) {
  // mulberry32
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(items: T[]) => items[Math.floor(random() * items.length)]!;

  const root = mkdtempSync(join(dir, 'site-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.com', '-c', 'commit.gpgsign=false', '-c', 'gc.auto=0', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  const tried = (...args: string[]) => {
    try {
      return git(...args), true;
    } catch {
      return false;
    }
  };
  const steps: string[] = [];
  const file = (slug: string) => join(root, POSTS, `${slug}.md`);
  const articles = () =>
    new Map(
      readdirSync(join(root, POSTS)).filter((name) => name.endsWith('.md')).map((name): [string, Article] => {
        const words = readFileSync(join(root, POSTS, name), 'utf8');
        const field = (key: string) => new RegExp(`^${key}: (.*)$`, 'm').exec(words)![1]!;
        return [name.slice(0, -3), { id: field('id'), status: field('publishDate') > '2900' ? 'planned' : field('status'), title: field('title') }];
      })
    );
  // Each in its own length: git can miss that two files of one length changed places within a second.
  const write = (slug: string, { id, status, title }: Article) => writeFileSync(file(slug), `---\ntitle: ${title}\nstatus: ${status === 'planned' ? 'published' : status}\npublishDate: ${status === 'planned' ? 2999 : 2026}-01-01\ncategory: news\n---\nid: ${id}\n${`Words of ${id}. `.repeat(20 + Number(id.slice(1)))}\n`);

  let made = 0;
  let isUnsure = false;
  const hasApproval = seed % 2 === 1;
  const commit = (who: string, what: string) => {
    git('add', '-A');
    const author = who === 'dev' ? [] : [`--author=${BOT}`];
    if (tried('commit', '-q', ...author, '-m', `${what}\n\nCo-authored-by: Someone <${who}@example.com>`)) steps.push(`${who}: ${what}`);
  };
  /** One change of one article, as a save in the admin or as a commit. */
  const change = () => {
    const now = articles();
    const free = SLUGS.filter((slug) => !now.has(slug));
    const who = pick(['editor', 'editor', 'approver', 'dev']);
    const slug = now.size > 0 ? pick([...now.keys()]) : '';
    const kind = pick(['new', 'new', 'status', 'status', 'move', 'move', 'delete']);
    if (kind === 'new' || !slug) {
      if (free.length === 0) return;
      const to = pick(free);
      const status = pick(STATUSES);
      made += 1;
      write(to, { id: `n${made}`, status, title: `Title ${made}` });
      return commit(who, `new ${to} n${made} ${status}`);
    }
    const article = now.get(slug)!;
    if (kind === 'status') {
      const status = pick(STATUSES);
      write(slug, { ...article, status });
      return commit(who, `${slug} ${status}`);
    }
    if (kind === 'delete') {
      rmSync(file(slug));
      return commit(who, `delete ${slug}`);
    }
    if (free.length === 0) return;
    const to = pick(free);
    renameSync(file(slug), file(to));
    const other = pick([...now.keys()]);
    if (who === 'dev' && other !== slug && random() < 0.4) {
      renameSync(file(other), file(slug));
      return commit(who, `move ${slug} ${to}, and ${other} ${slug}`);
    }
    // The admin saves all that the editor changed at once.
    if (who !== 'dev' && random() < 0.3) write(to, { ...article, title: `${article.title}+`, status: pick(STATUSES) });
    commit(who, `move ${slug} ${to}`);
  };

  /** Address to the ids that had their page there, on any version of the site. The last one is last. */
  const seen = new Map<string, string[]>();
  /** What a visitor meets on the site of this moment. */
  const visit = () => {
    const saves = articles();
    const held: { slug: string; hasApproved: boolean }[] = hasApproval ? holdUnapproved(root) : [];
    const now = articles();
    const pages = new Map([...now].flatMap(([slug, { id, status }]): [string, string][] => (status === 'published' ? [[`/blog/${slug}/`, id]] : [])));
    // Two articles had one address and one of them waits: approval.ts may give it back later, and git does not say so.
    isUnsure ||= held.some(({ slug, hasApproved }) => !hasApproved && [...seen].some(([page, ids]) => ids.includes(saves.get(slug)!.id) && pages.has(page)));
    for (const [page, id] of pages) seen.set(page, [...(seen.get(page) ?? []).filter((other) => other !== id), id]);
    const { rules, skipped } = chooseRules('', wantedRules(root), (path: string) => LISTS.includes(path) || pages.has(path));
    const to = new Map<string, string>(rules.map((rule: { forms: string[]; to: string }) => [rule.forms[0], rule.to]));
    git('checkout', '-q', '--', '.');
    git('clean', '-fdq');
    const saved = articles();
    const story = `seed ${seed}\n${steps.join('\n')}\nrules ${JSON.stringify(rules)}\nskipped ${JSON.stringify(skipped)}\n`;

    for (const [from, target] of to) {
      if (pages.has(from)) throw new Error(`${story}${from} has a page and a rule`);
      if (!LISTS.includes(target) && !pages.has(target)) throw new Error(`${story}${from} leads to ${target}, which has no page`);
    }
    for (const [from, ids] of seen) {
      if (pages.has(from)) continue;
      const id = ids.at(-1)!;
      const target = to.get(from);
      // Two, when git brought it back under an older name as well.
      const own = [...pages].filter(([, other]) => other === id).map(([page]) => page);
      // git does not tell which of two articles was on the site under one name after `git pull`,
      // and nothing tells two copies apart, which a revert can leave.
      if (isUnsure || [...saved.values()].filter((article) => article.id === id).length > 1) {
        if (!target && !skipped.some((line: string) => line.startsWith(`${from}:`))) throw new Error(`${story}${from} is a 404, and nothing says so`);
        continue;
      }
      if (own.length > 0 && !own.includes(target ?? '')) throw new Error(`${story}${from} leads to ${target}, and its article is at ${own}`);
      if (target && pages.has(target) && pages.get(target) !== id) throw new Error(`${story}${from} was ${id}, and leads to ${pages.get(target)}`);
      if (!target) {
        if (!skipped.some((line: string) => line.startsWith(`${from}:`))) throw new Error(`${story}${from} is a 404, and nothing says so`);
        const isThere = [...now.values(), ...saved.values()].some((article) => article.id === id && ['draft', 'planned'].includes(article.status));
        if (!isThere) throw new Error(`${story}${from} is a 404, although ${id} is no draft`);
      }
    }
  };

  git('init', '-qb', 'main');
  mkdirSync(join(root, POSTS), { recursive: true });
  mkdirSync(join(root, 'keystatic'));
  writeFileSync(join(root, POSTS, '.gitkeep'), '');
  if (hasApproval) writeFileSync(join(root, 'keystatic/approvers.json'), '{ "approvers": ["approver@example.com"] }');
  commit('dev', 'start');
  for (let step = 0; step < 14; step += 1) {
    const kind = random();
    if (kind < 0.12) {
      const count = Number(git('rev-list', '--count', '--first-parent', 'HEAD'));
      const back = Math.floor(random() * Math.min(4, count - 1));
      const isMerge = git('rev-list', '--parents', '-n1', `HEAD~${back}`).trim().split(' ').length > 2;
      if (count - back > 1 && tried('revert', '--no-edit', ...(isMerge ? ['-m', '1'] : []), `HEAD~${back}`)) steps.push(`dev: revert HEAD~${back}`);
      else tried('revert', '--abort');
    } else if (kind < 0.3) {
      const count = Number(git('rev-list', '--count', '--first-parent', 'HEAD'));
      const back = Math.floor(random() * Math.min(5, count));
      git('switch', '-qc', `work-${step}`, `HEAD~${back}`);
      steps.push(`branch from HEAD~${back}`);
      for (let n = random() * 3; n > 0; n -= 1) change();
      // As `git pull` does it: the site becomes the branch that is merged.
      const isPull = random() < 0.15;
      if (!isPull) git('switch', '-q', 'main');
      isUnsure ||= isPull;
      if (isPull) {
        if (tried('merge', '-q', '--no-edit', 'main')) steps.push('merge main, and push that');
        else (tried('merge', '--abort'), git('reset', '-q', '--hard', 'main'), steps.push('conflict, no merge'));
        git('switch', '-qC', 'main');
      } else if (tried('merge', '-q', '--no-ff', '--no-edit', `work-${step}`)) steps.push('merge');
      else (tried('merge', '--abort'), steps.push('conflict, no merge'));
    } else if (hasApproval && kind < 0.36) {
      const list = join(root, 'keystatic/approvers.json');
      const isEmpty = !readFileSync(list, 'utf8').includes('@');
      writeFileSync(list, isEmpty ? '{ "approvers": ["approver@example.com"] }' : '{ "approvers": [] }');
      commit('dev', isEmpty ? 'fill the list of approvers' : 'empty the list of approvers');
    } else change();
    visit();
  }
  rmSync(root, { recursive: true, force: true });
}

const [first = 1, last = 6] = (process.env.REDIRECT_SEEDS ?? '').split('-').filter(Boolean).map(Number);
test.each(Array.from({ length: last - first + 1 }, (_, i) => first + i))(
  'an address that was on the site leads to its article or away from it, never in a circle or to another one: %d',
  (seed) => {
    expect(() => play(seed)).not.toThrow();
  },
  60_000
);
