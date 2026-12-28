// Which saves of an editor stay off the site, on real git repositories. The commits look like
// those of Keystatic Cloud as its public repository shows them.
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const render = (given: Record<string, unknown>) => renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), given, false).answers);
const site = render({ use_blog: true, use_approval: true });
const text = (path: string) => site.get(path)!.data.toString();
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-approval-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
for (const name of ['approval.ts', 'admin-data.ts', 'article-rows.ts', 'blog.ts']) writeFileSync(join(dir, name), text(`src/kit/${name}`));
const { holdUnapproved, isWanted, parseApprovers, readApproval, savedBy } = await import(join(dir, 'approval.ts'));
const { articleKey, isWaitingIn } = await import(join(dir, 'admin-data.ts'));
const { stateOf } = await import(join(dir, 'article-rows.ts'));

const EDITOR = 'editor@example.com';
const MODERATOR = 'moderator@example.com';
const BOT = 'keystatic-cloud[bot] <127914443+keystatic-cloud[bot]@users.noreply.github.com>';
const POSTS = 'src/content/posts';
const PHOTOS = 'src/assets/images/posts';

let root = '';
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = (path: string) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null);
const article = (status: string, text: string) => `---\ntitle: "T"\nstatus: ${status}\n---\n\n${text}\n\nA text long enough for git to see that a renamed file is the same file.\n`;
const post = (slug: string, status: string, text: string) => write(`${POSTS}/${slug}.md`, article(status, text));
const develop = () => (git('add', '-A'), git('commit', '-qm', 'work'));
/** A save in the admin. */
const save = (...people: string[]) => {
  git('add', '-A');
  git('commit', '-q', `--author=${BOT}`, '-m', `Update src/content/posts/x\n\n${people.map((email) => `Co-authored-by: Name <${email}>`).join('\n')}`);
};
const approve = (...approvers: string[]) => write('keystatic/approvers.json', JSON.stringify({ approvers }));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'approval-'));
  git('init', '-qb', 'main');
  approve(MODERATOR);
  post('live', 'published', 'v1');
  write(`${PHOTOS}/live/cover.webp`, 'photo 1');
  develop();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('an editor saves', () => {
  test('a new article: it is a draft', () => {
    post('new', 'published', 'v1');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'new', hasApproved: false }]);
    expect(read(`${POSTS}/new.md`)).toBe(article('draft', 'v1'));
  });

  test('a live article, twice: the approved version stays, with its photo', () => {
    post('live', 'published', 'v2');
    write(`${PHOTOS}/live/cover.webp`, 'photo 2');
    save(EDITOR);
    rmSync(join(root, `${PHOTOS}/live/cover.webp`));
    write(`${PHOTOS}/live/cover.png`, 'photo 3');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'live', hasApproved: true }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v1'));
    expect(read(`${PHOTOS}/live/cover.webp`)).toBe('photo 1');
  });

  test('only a photo: the approved one stays', () => {
    write(`${PHOTOS}/live/cover.webp`, 'photo 2');
    save(EDITOR);
    expect(holdUnapproved(root)).toHaveLength(1);
    expect(read(`${PHOTOS}/live/cover.webp`)).toBe('photo 1');
  });

  test('another slug: the approved address stays', () => {
    git('mv', `${POSTS}/live.md`, `${POSTS}/moved.md`);
    git('mv', `${PHOTOS}/live`, `${PHOTOS}/moved`);
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'moved', hasApproved: true }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v1'));
    expect(read(`${PHOTOS}/live/cover.webp`)).toBe('photo 1');
    expect(read(`${POSTS}/moved.md`)).toBeNull();
  });

  test('an archived article: it may be taken down, and published again it is the approved version', () => {
    post('live', 'archived', 'v1');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([]);
    expect(read(`${POSTS}/live.md`)).toBe(article('archived', 'v1'));
    post('live', 'published', 'v2');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'live', hasApproved: true }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v1'));
  });

  // Keystatic writes a file its own way at the first save, so one that a developer wrote never comes back byte for byte.
  test.each(['draft', 'archived'])('an imported article, %s and published again in the form: the site keeps the page', (status) => {
    const rewritten = (status: string) => article(status, 'v1').replace('\n---\n', '\ntags: []\n---\n');
    write(`${POSTS}/live.md`, rewritten(status));
    save(EDITOR);
    write(`${POSTS}/live.md`, rewritten('published'));
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'live', hasApproved: true }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v1'));
  });

  test('a new article, taken down and published again: nobody ever approved it, so it is a draft', () => {
    post('new', 'published', 'v1');
    save(EDITOR);
    post('new', 'archived', 'v1');
    save(EDITOR);
    post('new', 'published', 'v2');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'new', hasApproved: false }]);
    expect(read(`${POSTS}/new.md`)).toBe(article('draft', 'v2'));
  });

  test('another slug while it was down: the approved address comes back', () => {
    post('live', 'archived', 'v1');
    save(EDITOR);
    git('mv', `${POSTS}/live.md`, `${POSTS}/moved.md`);
    git('mv', `${PHOTOS}/live`, `${PHOTOS}/moved`);
    save(EDITOR);
    post('moved', 'published', 'v2');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'moved', hasApproved: true }]);
    expect([read(`${POSTS}/live.md`), read(`${POSTS}/moved.md`)]).toEqual([article('published', 'v1'), null]);
    expect(read(`${PHOTOS}/live/cover.webp`)).toBe('photo 1');
  });

  test('another slug and another text in one save: the approved address and text stay', () => {
    rmSync(join(root, `${POSTS}/live.md`));
    write(`${POSTS}/moved.md`, `---\ntitle: "Other"\nstatus: published\n---\n\n${'Not a word of it is the same. '.repeat(20)}\n`);
    git('mv', `${PHOTOS}/live`, `${PHOTOS}/moved`);
    save(EDITOR);
    expect(git('show', '--format=', '--name-status', '-M', 'HEAD')).toContain('D\t');
    expect(holdUnapproved(root)).toEqual([{ slug: 'moved', hasApproved: true }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v1'));
    expect(read(`${PHOTOS}/live/cover.webp`)).toBe('photo 1');
    expect(read(`${POSTS}/moved.md`)).toBeNull();
  });

  test('slugs in turn: each approved address stays', () => {
    post('beta', 'published', 'beta');
    post('gamma', 'published', 'gamma');
    develop();
    git('mv', `${POSTS}/beta.md`, `${POSTS}/alpha.md`);
    save(EDITOR);
    git('mv', `${POSTS}/gamma.md`, `${POSTS}/beta.md`);
    save(EDITOR);
    expect(holdUnapproved(root)).toHaveLength(2);
    expect([read(`${POSTS}/beta.md`), read(`${POSTS}/gamma.md`), read(`${POSTS}/alpha.md`)]).toEqual([article('published', 'beta'), article('published', 'gamma'), null]);
  });

  test('a new article on the slug that another one has left: the approved one stays there', () => {
    git('mv', `${POSTS}/live.md`, `${POSTS}/moved.md`);
    save(EDITOR);
    post('live', 'published', 'new');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual(expect.arrayContaining([{ slug: 'live', hasApproved: false }, { slug: 'moved', hasApproved: true }]));
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v1'));
  });

  test.each(['draft', 'archived'])('%s, and then published as it was: it is back on the site', (status) => {
    post('live', status, 'v1');
    save(EDITOR);
    post('live', 'published', 'v1');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([]);
    // With another photo, the approved one.
    write(`${PHOTOS}/live/cover.webp`, 'photo 2');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'live', hasApproved: true }]);
    expect(read(`${PHOTOS}/live/cover.webp`)).toBe('photo 1');
  });

  test('what an approver took down stays down', () => {
    post('live', 'archived', 'v1');
    save(MODERATOR);
    post('live', 'published', 'v1');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'live', hasApproved: false }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('archived', 'v1'));
  });

  test('without a name in the commit, or together with an approver: held', () => {
    post('live', 'published', 'v2');
    save();
    expect(holdUnapproved(root)).toHaveLength(1);
    git('checkout', '-q', '.');
    post('live', 'published', 'v3');
    save(MODERATOR, EDITOR);
    expect(holdUnapproved(root)).toHaveLength(1);
  });
});

describe('approved', () => {
  test('a save by an approver after the editor', () => {
    post('new', 'published', 'v1');
    save(EDITOR);
    post('new', 'published', 'v2');
    save('Moderator@Example.com');
    expect(holdUnapproved(root)).toEqual([]);
    expect(read(`${POSTS}/new.md`)).toBe(article('published', 'v2'));
  });

  test('a commit of a developer, and the merge of a pull request with saves of an editor', () => {
    post('live', 'published', 'v2');
    develop();
    git('checkout', '-qb', 'content/x');
    post('new', 'published', 'v1');
    save(EDITOR);
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'Merge pull request', 'content/x');
    expect(holdUnapproved(root)).toEqual([]);
  });

  test('what was saved before the list, or by somebody who has left it', () => {
    approve();
    develop();
    post('live', 'published', 'v2');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([]);
    approve(MODERATOR);
    develop();
    expect(holdUnapproved(root)).toEqual([]);
    post('live', 'published', 'v3');
    save(MODERATOR);
    approve('other@example.com');
    develop();
    expect(holdUnapproved(root)).toEqual([]);
  });

  test('what was saved before the list was empty for a while', () => {
    post('live', 'published', 'v2');
    save(EDITOR);
    approve();
    develop();
    approve(MODERATOR);
    develop();
    expect(holdUnapproved(root)).toEqual([]);
    post('live', 'published', 'v3');
    save(EDITOR);
    expect(holdUnapproved(root)).toEqual([{ slug: 'live', hasApproved: true }]);
    expect(read(`${POSTS}/live.md`)).toBe(article('published', 'v2'));
  });

  test('a save of an approver while the list could not be read, once it is corrected', () => {
    write('keystatic/approvers.json', '{"approvers":["Mo <moderator@example.com>"]}');
    develop();
    post('live', 'published', 'v2');
    save(MODERATOR);
    post('new', 'published', 'v1');
    save(EDITOR);
    expect(() => holdUnapproved(root)).toThrow();
    approve(MODERATOR);
    develop();
    expect(holdUnapproved(root)).toEqual([{ slug: 'new', hasApproved: false }]);
  });

  test('everything while nobody is listed', () => {
    post('new', 'published', 'v1');
    save(EDITOR);
    approve();
    develop();
    expect(holdUnapproved(root)).toEqual([]);
  });
});

test('reads the list and the names', () => {
  expect(parseApprovers('{"approvers":[" A@B.com "]}')).toEqual(['a@b.com']);
  for (const wrong of ['Ann <a@b.com>', 'a@b.com, c@d.com', 'a', '', 1, null]) expect(() => parseApprovers(JSON.stringify({ approvers: [wrong] }))).toThrow('is not an e-mail address');
  expect(() => parseApprovers('{"approvers":"a@b.com"}')).toThrow();
  expect(savedBy('Update x\n\nCo-authored-by: A B <A@b.com>\nCo-Authored-By: C <c@d.com>')).toEqual(['a@b.com', 'c@d.com']);
});

test('a site that has no list yet holds back nothing, and a list that cannot be read stops the build', () => {
  rmSync(join(root, 'keystatic/approvers.json'));
  expect(holdUnapproved(root)).toEqual([]);
  expect(readApproval(root)).toEqual({ isOn: false, held: [] });
  write('keystatic/approvers.json', '{');
  expect(() => holdUnapproved(root)).toThrow();
});

test('runs in GitHub Actions only, and not for a branch made in the admin', () => {
  expect(isWanted({})).toBe(false);
  expect(isWanted({ GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main' })).toBe(true);
  expect(isWanted({ GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/content/x' })).toBe(false);
});

test('it is off unless asked for, and then no file mentions it', () => {
  for (const given of [{ use_blog: true }, { use_approval: true }, { use_blog: true, use_keystatic: false, use_approval: true }]) {
    const wired = [...render(given)].filter(([path, file]) => /approv/.test(path) || /kit\/(admin-)?approval/.test(file.data.toString()));
    expect(wired.map(([path]) => path).filter((path) => !/README|keystatic\.md$/.test(path))).toEqual([]);
  }
});

test('a new site lists nobody, and holds back before the build and after the checks', () => {
  expect(JSON.parse(text('keystatic/approvers.json'))).toEqual({ approvers: [] });
  const { jobs } = Bun.YAML.parse(text('.github/workflows/deploy.yml')) as { jobs: { build: { steps: { run?: string }[] } } };
  const runs = jobs.build.steps.map(({ run = '' }) => run);
  const at = runs.indexOf('bun src/kit/approval.ts');
  expect(at).toBeGreaterThan(runs.indexOf('bun scripts/check-keystatic-data.mjs'));
  expect(runs[at + 1]).toBe('bun run build');
});

test('an article that waits has a state of its own while it is published, and only its key is public', () => {
  const article = { slug: 'a', title: 'T', status: 'published', publishDate: '2026-01-01', category: null, tags: [], isWaiting: true };
  expect(stateOf(article, '2026-03-02')).toBe('waiting');
  expect(stateOf({ ...article, status: 'draft' }, '2026-03-02')).toBe('draft');
  const site = { approval: { isOn: true, waiting: [articleKey('a-slug')] } };
  expect(JSON.stringify(site)).not.toContain('slug');
  expect([isWaitingIn(site, 'a-slug'), isWaitingIn(site, 'b-slug'), isWaitingIn({}, 'a-slug')]).toEqual([true, false, false]);
});
