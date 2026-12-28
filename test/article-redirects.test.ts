// Where the old address of an article leads, on real git repositories. The commits of an editor
// look like those of Keystatic Cloud as its public repository shows them.
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const site = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), { use_blog: true, use_approval: true }, false).answers);
const text = (path: string) => site.get(path)!.data.toString();
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-redirects-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
for (const name of ['article-redirects.mjs', 'approval.ts']) writeFileSync(join(dir, name), text(`src/kit/${name}`));
const { addHeaders, addRules, chooseRules, wantedRules } = await import(join(dir, 'article-redirects.mjs'));
const { holdUnapproved } = await import(join(dir, 'approval.ts'));

const BOT = 'keystatic-cloud[bot] <127914443+keystatic-cloud[bot]@users.noreply.github.com>';
const POSTS = 'src/content/posts';
const CATEGORIES = 'src/data/categories';

let root = '';
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const remove = (path: string) => rmSync(join(root, path));
const post = (slug: string, status = 'published', category = 'news', words = slug) =>
  write(`${POSTS}/${slug}.md`, `---\ntitle: ${slug}\nstatus: ${status}\npublishDate: 2026-01-01\ncategory: ${category}\n---\n${`${words} `.repeat(60)}\n`);
const move = (from: string, to: string) => renameSync(join(root, `${POSTS}/${from}.md`), join(root, `${POSTS}/${to}.md`));
const save = () => (git('add', '-A'), git('commit', '-qm', 'work'));
/** One save in the admin. */
const edit = () => (git('add', '-A'), git('commit', '-q', `--author=${BOT}`, '-m', 'Update\n\nCo-authored-by: Editor <editor@example.com>'));

const built = (...pages: string[]) => (path: string) => pages.includes(path);
const PAGES = ['/blog/', '/blog/category/news/'];
/** `<old address>` to `<new address> <status>`, with these articles on the site as well. */
const rulesFor = (...pages: string[]) =>
  Object.fromEntries(chooseRules('', wantedRules(root), built(...PAGES, ...pages)).rules.map((rule: { forms: string[]; to: string; status: number }) => [rule.forms[0], `${rule.to} ${rule.status}`]));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'redirects-'));
  git('init', '-qb', 'main');
  write(`${CATEGORIES}/news.json`, '{ "name": "News" }');
  write(`${POSTS}/.gitkeep`, '');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('an article', () => {
  test('that was deleted leads to its category, or else to the blog', () => {
    post('one');
    post('two', 'published', '"gone"');
    // The next line is not the category.
    write(`${POSTS}/three.md`, '---\nstatus: "published"\npublishDate: "2026-01-01"\ncategory:\ntags:\n  - x\n---\nText.\n');
    save();
    for (const slug of ['one', 'two', 'three']) remove(`${POSTS}/${slug}.md`);
    remove(`${POSTS}/.gitkeep`);
    save();
    expect(rulesFor()).toEqual({ '/blog/one/': '/blog/category/news/ 301', '/blog/two/': '/blog/ 301', '/blog/three/': '/blog/ 301' });
  });

  test('that was never on the site leaves nothing behind, and one set to Draft before it was deleted does', () => {
    post('never', 'draft');
    post('once');
    save();
    post('once', 'draft');
    edit();
    remove(`${POSTS}/never.md`);
    remove(`${POSTS}/once.md`);
    save();
    expect(rulesFor()).toEqual({ '/blog/once/': '/blog/category/news/ 301' });
  });

  test('that moved twice is one step away, and one that moved back has no rule', () => {
    post('a');
    post('x', 'published', 'news', 'other');
    save();
    for (const [from, to] of [['a', 'b'], ['b', 'c'], ['x', 'y'], ['y', 'x']] as const) (move(from, to), edit());
    expect(rulesFor('/blog/c/', '/blog/x/')).toEqual({ '/blog/a/': '/blog/c/ 301', '/blog/b/': '/blog/c/ 301', '/blog/y/': '/blog/x/ 301' });
  });

  test('that got a new slug and a new text in one save has moved; for a developer it is two articles', () => {
    for (const commit of [edit, save]) {
      post('old', 'published', 'news', 'first');
      save();
      remove(`${POSTS}/old.md`);
      post('new', 'published', 'news', 'something else');
      commit();
      expect(rulesFor('/blog/new/')).toEqual({ '/blog/old/': commit === edit ? '/blog/new/ 301' : '/blog/category/news/ 301' });
    }
  });

  test('that moved and was deleted then leads to its category from both addresses', () => {
    post('a');
    save();
    move('a', 'b');
    edit();
    remove(`${POSTS}/b.md`);
    edit();
    expect(rulesFor()).toEqual({ '/blog/a/': '/blog/category/news/ 301', '/blog/b/': '/blog/category/news/ 301' });
  });

  test('that is archived leads away for the time being, also from its older address', () => {
    post('a');
    save();
    move('a', 'b');
    edit();
    post('b', 'archived', 'news', 'a');
    edit();
    expect(rulesFor()).toEqual({ '/blog/a/': '/blog/category/news/ 302', '/blog/b/': '/blog/category/news/ 302' });
    post('b');
    edit();
    expect(rulesFor('/blog/b/')).toEqual({ '/blog/a/': '/blog/b/ 301' });
  });

  test('that is back under its address has no rule, and one that took the slug of another is not mistaken for it', () => {
    post('c', 'published', 'news', 'first');
    save();
    move('c', 'a');
    edit();
    remove(`${POSTS}/a.md`);
    edit();
    post('b', 'published', 'news', 'second');
    save();
    move('b', 'a');
    edit();
    expect(rulesFor('/blog/a/')).toEqual({ '/blog/c/': '/blog/category/news/ 301', '/blog/b/': '/blog/a/ 301' });
  });

  test('held back until it is approved keeps the address that was approved', () => {
    write('keystatic/approvers.json', '{ "approvers": ["approver@example.com"] }');
    post('live');
    save();
    move('live', 'renamed');
    edit();
    holdUnapproved(root);
    expect(rulesFor('/blog/live/')).toEqual({});
  });

  test('held back under its second slug is still found under its first', () => {
    write('keystatic/approvers.json', '{ "approvers": ["approver@example.com"] }');
    post('v1');
    save();
    move('v1', 'v2');
    save();
    move('v2', 'v3');
    edit();
    holdUnapproved(root);
    expect(rulesFor('/blog/v2/')).toEqual({ '/blog/v1/': '/blog/v2/ 302' });
    git('add', '-A');
    git('reset', '-q', '--hard');
    expect(rulesFor('/blog/v3/')).toEqual({ '/blog/v1/': '/blog/v3/ 301', '/blog/v2/': '/blog/v3/ 301' });
  });

  test('does not lead to another one that took its second slug', () => {
    post('v1');
    save();
    move('v1', 'v2');
    edit();
    move('v2', 'v3');
    edit();
    post('v3', 'draft', 'news', 'v1');
    post('v2', 'published', 'news', 'other');
    save();
    expect(rulesFor('/blog/v2/')).toEqual({});
  });

  test.each([true, false])('set to Draft, renamed and deleted leads to its category; separate saves: %p', (isSeparate) => {
    post('a');
    save();
    post('a', 'draft');
    if (isSeparate) edit();
    move('a', 'b');
    edit();
    remove(`${POSTS}/b.md`);
    edit();
    expect(rulesFor()).toEqual({ '/blog/a/': '/blog/category/news/ 301' });
  });

  test('whose deletion was taken back was never deleted, and one written anew under its address was', () => {
    post('x');
    save();
    move('x', 'a');
    edit();
    remove(`${POSTS}/a.md`);
    edit();
    git('revert', '--no-edit', 'HEAD');
    expect(rulesFor('/blog/a/')).toEqual({ '/blog/x/': '/blog/a/ 301' });
    remove(`${POSTS}/a.md`);
    edit();
    post('a', 'published', 'news', 'something else');
    save();
    expect(rulesFor('/blog/a/')).toEqual({ '/blog/x/': '/blog/category/news/ 301' });
  });

  test('that a merge brought and an editor deleted before it leads to its category', () => {
    post('other');
    save();
    git('branch', 'work');
    post('y');
    edit();
    remove(`${POSTS}/y.md`);
    edit();
    git('switch', '-q', 'work');
    post('other', 'published', 'news', 'changed');
    save();
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-edit', 'work');
    expect(rulesFor('/blog/other/')).toEqual({ '/blog/y/': '/blog/category/news/ 301' });
  });

  test('back under its first slug, but held back, leads from there to the second one for the time being', () => {
    write('keystatic/approvers.json', '{ "approvers": ["approver@example.com"] }');
    post('x');
    save();
    move('x', 'y');
    save();
    move('y', 'x');
    edit();
    holdUnapproved(root);
    expect(rulesFor('/blog/y/')).toEqual({ '/blog/x/': '/blog/y/ 302' });
  });

  test.each(['draft', 'archived'])('keeps its old address from a new one that was never published: %s', (status) => {
    post('a');
    save();
    move('a', 'c');
    edit();
    write(`${POSTS}/a.md`, `---\ntitle: Another\nstatus: ${status}\npublishDate: 2026-01-01\ncategory: news\n---\n`);
    edit();
    expect(rulesFor('/blog/c/')['/blog/a/']).toBe('/blog/c/ 302');
    move('a', 'b');
    edit();
    expect(rulesFor('/blog/c/')['/blog/a/']).toBe('/blog/c/ 301');
    write(`${POSTS}/b.md`, '---\ntitle: Another\nstatus: published\npublishDate: 2026-01-01\ncategory: news\n---\n');
    edit();
    expect(rulesFor('/blog/b/', '/blog/c/')).toEqual({ '/blog/a/': '/blog/c/ 301' });
  });

  test('keeps its old address from a new one that was never approved', () => {
    write('keystatic/approvers.json', '{ "approvers": ["approver@example.com"] }');
    post('a');
    save();
    move('a', 'c');
    save();
    post('a', 'published', 'news', 'another');
    edit();
    holdUnapproved(root);
    expect(rulesFor('/blog/c/')).toEqual({ '/blog/a/': '/blog/c/ 302' });
  });

  test('that is a draft now does not lead on to another one that had its new slug before', () => {
    post('c');
    save();
    move('c', 'b');
    edit();
    post('d', 'published', 'news', 'other');
    save();
    post('d', 'draft', 'news', 'other');
    move('d', 'c');
    edit();
    expect(rulesFor('/blog/b/')).toEqual({ '/blog/c/': '/blog/b/ 302' });
  });

  test('that a developer replaced by one that looks alike was deleted, and one with the same title moved', () => {
    const event = (slug: string, title: string, more = '') => write(`${POSTS}/${slug}.md`, `---\ntitle: ${title}\nstatus: published\npublishDate: 2026-01-01\ncategory: news\n---\n${'The same words. '.repeat(60)}${more}\n`);
    event('event-2025', 'Event 2025');
    event('one', '>-\n  A title that\n  goes on');
    save();
    remove(`${POSTS}/event-2025.md`);
    event('event-2026', 'Event 2026');
    remove(`${POSTS}/one.md`);
    event('two', '>-\n  A title that\n  goes on', 'More.');
    save();
    expect(rulesFor('/blog/event-2026/', '/blog/two/')).toEqual({ '/blog/event-2025/': '/blog/category/news/ 301', '/blog/one/': '/blog/two/ 301' });
  });

  test('keeps its old address from one with a later date, also after that one is deleted before its day', () => {
    const planned = (date: string) => write(`${POSTS}/a.md`, `---\ntitle: Planned\nstatus: published\npublishDate: ${date}\ncategory: news\n---\n`);
    const editOn = (day: string) => {
      process.env.GIT_COMMITTER_DATE = `${day}T12:00:00Z`;
      try {
        edit();
      } finally {
        delete process.env.GIT_COMMITTER_DATE;
      }
    };
    post('a');
    editOn('2026-01-01');
    move('a', 'c');
    editOn('2026-01-02');
    planned('2999-01-01');
    editOn('2026-01-03');
    expect(rulesFor('/blog/c/')).toEqual({ '/blog/a/': '/blog/c/ 302' });
    planned('2026-02-01');
    editOn('2026-01-04');
    remove(`${POSTS}/a.md`);
    editOn('2026-01-05');
    expect(rulesFor('/blog/c/')).toEqual({ '/blog/a/': '/blog/c/ 301' });
    // This one had its day.
    planned('2026-01-20');
    editOn('2026-01-06');
    remove(`${POSTS}/a.md`);
    editOn('2026-01-25');
    expect(rulesFor('/blog/c/')).toEqual({ '/blog/a/': '/blog/category/news/ 301' });
  });

  test.each(['renamed', 'deleted'])('that waited until the list of approvers was emptied was on the site: %s', (what) => {
    write('keystatic/approvers.json', '{ "approvers": ["approver@example.com"] }');
    save();
    post('a');
    edit();
    write('keystatic/approvers.json', '{ "approvers": [] }');
    save();
    if (what === 'renamed') move('a', 'b');
    else remove(`${POSTS}/a.md`);
    edit();
    expect(rulesFor('/blog/b/')).toEqual({ '/blog/a/': what === 'renamed' ? '/blog/b/ 301' : '/blog/category/news/ 301' });
  });

  test('that moved in the commit that gave its slug to another one, or beside one with the same title', () => {
    post('older', 'published', 'news', 'first');
    save();
    move('older', 'a');
    post('b', 'published', 'news', 'second');
    save();
    move('a', 'c');
    move('b', 'a');
    save();
    expect(rulesFor('/blog/a/', '/blog/c/')).toEqual({ '/blog/older/': '/blog/c/ 301', '/blog/b/': '/blog/a/ 301' });
    const twin = (slug: string, words: string) => write(`${POSTS}/${slug}.md`, `---\ntitle: Twin\nstatus: published\npublishDate: 2026-01-01\ncategory: news\n---\n${words}\n`);
    twin('t1', 'One.');
    twin('t2', 'Two.');
    save();
    remove(`${POSTS}/t1.md`);
    move('t2', 't3');
    save();
    expect(rulesFor('/blog/a/', '/blog/c/', '/blog/t3/')).toMatchObject({ '/blog/t1/': '/blog/category/news/ 301', '/blog/t2/': '/blog/t3/ 301' });
  });

  test('that the URL map calls gone stays gone', () => {
    post('dropped');
    post('kept');
    save();
    remove(`${POSTS}/dropped.md`);
    remove(`${POSTS}/kept.md`);
    save();
    write('audit/url-map.md', '| `/blog/dropped` | 200 | gone |  | 7 | 2026-01-01 |\n| `/blog/kept/` | 200 | keep | `/blog/kept/` |  | 2026-01-01 |\n');
    expect(rulesFor()).toEqual({ '/blog/kept/': '/blog/category/news/ 301' });
  });
});

test('a category that moved or was deleted takes its articles along', () => {
  write(`${CATEGORIES}/events.json`, '{ "name": "Events", "intro": "What happens, and where." }');
  write(`${CATEGORIES}/old.json`, '{ "name": "Old" }');
  post('one', 'published', 'events');
  post('two', 'published', 'old');
  save();
  remove(`${POSTS}/one.md`);
  remove(`${POSTS}/two.md`);
  save();
  renameSync(join(root, `${CATEGORIES}/events.json`), join(root, `${CATEGORIES}/agenda.json`));
  edit();
  remove(`${CATEGORIES}/old.json`);
  edit();
  expect(rulesFor('/blog/category/agenda/')).toEqual({
    '/blog/category/events/': '/blog/category/agenda/ 301',
    '/blog/one/': '/blog/category/agenda/ 301',
    '/blog/category/old/': '/blog/ 301',
    '/blog/two/': '/blog/ 301',
  });
});

test('a category needs no approval, so an editor can rename it twice and delete it', () => {
  write('keystatic/approvers.json', '{ "approvers": ["approver@example.com"] }');
  const move = (from: string, to: string) => renameSync(join(root, `${CATEGORIES}/${from}.json`), join(root, `${CATEGORIES}/${to}.json`));
  write(`${CATEGORIES}/x.json`, '{ "name": "X" }');
  edit();
  for (const [from, to] of [['x', 'y'], ['y', 'z']] as const) (move(from, to), edit());
  expect(rulesFor('/blog/category/z/')).toEqual({ '/blog/category/x/': '/blog/category/z/ 301', '/blog/category/y/': '/blog/category/z/ 301' });
  remove(`${CATEGORIES}/z.json`);
  edit();
  expect(Object.keys(rulesFor())).toHaveLength(3);
});

test('another category is not a new name of a deleted one, except in one save of the admin', () => {
  const category = (name: string) => `${JSON.stringify({ name, intro: '', seoTitle: '', seoDescription: '' }, null, 2)}\n`;
  for (const commit of [save, edit]) {
    write(`${CATEGORIES}/events.json`, category('Events'));
    save();
    remove(`${CATEGORIES}/events.json`);
    write(`${CATEGORIES}/recipes.json`, category('Recipes'));
    commit();
    expect(git('log', '-1', '-M', '--format=', '--name-status')).toMatch(/^R/);
    expect(rulesFor('/blog/category/recipes/')).toEqual({ '/blog/category/events/': commit === edit ? '/blog/category/recipes/ 301' : '/blog/ 301' });
    remove(`${CATEGORIES}/recipes.json`);
    save();
  }
});

test('another address of the blog, and a folder without git', () => {
  post('a', 'archived');
  expect(wantedRules(root, '/stories/')).toEqual([{ from: '/stories/a/', to: ['/stories/category/news/', '/stories/'], status: 302 }]);
  rmSync(join(root, '.git'), { recursive: true });
  expect(wantedRules(root)).toHaveLength(1);
  expect(wantedRules(join(root, 'nowhere'))).toEqual([]);
});

describe('which rules reach Cloudflare', () => {
  const rule = (from: string, ...to: string[]) => ({ from, to, status: 301 });

  test('never one that hides a page or a rule of public/_redirects, or leads nowhere or in a circle', () => {
    const wanted = [rule('/page/', '/new/'), rule('/taken/', '/new/'), rule('/old/x/', '/new/'), rule('/lost/', '/none/'), rule('/a/', '/b/'), rule('/b/', '/a/')];
    const { rules, skipped } = chooseRules('# /new/ is a comment\n/taken /new/ 301\n/old/* /new/ 301\n', wanted, built('/new/', '/page/'));
    expect(rules).toEqual([]);
    expect(skipped).toHaveLength(5);
  });

  test('never one that a rule of public/_redirects leads back', () => {
    const { rules } = chooseRules('/a/ /b/ 301\n/c /b 301\n/c/ /elsewhere/ 301\n', [rule('/b/', '/a/'), rule('/d/', '/c/')], built('/a/'));
    expect(rules).toEqual([{ forms: ['/d/', '/d'], to: '/c/', status: 301 }]);
  });

  test('beside the rule that adds the slash, which a rebuilt site may have', () => {
    const { rules } = chooseRules('/a /a/ 301\n/new /new/ 301\n', [rule('/a/', '/new/')], built('/new/'));
    expect(rules).toEqual([{ forms: ['/a/'], to: '/new/', status: 301 }]);
  });

  test('no more than Cloudflare takes, and the first ones stay', () => {
    const wanted = ['/a/', '/b/', '/c/'].map((from) => rule(from, '/new/'));
    const { rules, skipped } = chooseRules('/x/ /new/ 301\n', wanted, built('/new/'), 5);
    expect(rules.map(({ forms }: { forms: string[] }) => forms[0])).toEqual(['/a/', '/b/']);
    expect(skipped).toEqual(['/c/: Cloudflare takes 5 rules']);
  });

  test('no browser keeps a rule for good, and the headers of the site stay', () => {
    const headers = addHeaders(text('public/_headers'), '/stories/');
    expect(headers.startsWith(text('public/_headers').trimEnd())).toBe(true);
    expect(headers).toEndWith('\n/stories/*\n  Cache-Control: public, max-age=0, must-revalidate\n');
    expect(addHeaders(headers, '/stories/')).toBe(headers);
    expect(addHeaders('/x\n  A: b\n', '/')).toBe('/x\n  A: b\n');
  });

  test('both forms of an address, above the pattern rules of the admin', () => {
    const lines = addRules(text('public/_redirects'), [{ forms: ['/blog/a/', '/blog/a'], to: '/blog/', status: 301 }]).split('\n').filter((line: string) => line.startsWith('/'));
    expect(lines.map((line: string) => line.split(/\s+/).join(' '))).toEqual(['/blog/a/ /blog/ 301', '/blog/a /blog/ 301', '/keystatic/:section /keystatic/ 200', '/keystatic/:section/* /keystatic/ 200']);
    expect(addRules('/x /y 301\n', [])).toBe('/x /y 301\n');
  });
});

test('the build writes the rules, and says what it leaves out', () => {
  post('gone');
  save();
  remove(`${POSTS}/gone.md`);
  save();
  post('hidden', 'archived');
  for (const page of ['blog', 'blog/category/news']) write(`dist/${page}/index.html`, '');
  write('dist/_redirects', '/blog/hidden/ /blog/ 301\n');
  const run = `import { articleRedirects } from ${JSON.stringify(join(dir, 'article-redirects.mjs'))};
    const log = (line) => console.log(line);
    articleRedirects().hooks['astro:build:done']({ dir: new URL(${JSON.stringify(`${pathToFileURL(join(root, 'dist'))}/`)}), logger: { info: log, warn: log } });`;
  const r = Bun.spawnSync(['bun', '-e', run], { cwd: root, stdin: 'ignore' });
  expect(r.stderr.toString()).toBe('');
  expect(r.stdout.toString()).toBe('no redirect from /blog/hidden/: public/_redirects has a rule for it\n1 old address(es) of articles redirected\n');
  expect(readFileSync(join(root, 'dist/_redirects'), 'utf8')).toContain('/blog/gone /blog/category/news/ 301\n');
  expect(readFileSync(join(root, 'dist/_headers'), 'utf8')).toContain('/blog/*\n');
  rmSync(join(root, '.git'), { recursive: true });
  expect(Bun.spawnSync(['bun', '-e', run], { cwd: root, stdin: 'ignore' }).stdout.toString()).toContain('git gave no answer here');
});
