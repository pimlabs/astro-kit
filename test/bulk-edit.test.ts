// The change of many articles at once: what is written, and what happens when it goes wrong. The
// calls to Keystatic Cloud are compared with the installed package by scripts/check-admin.mjs.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import type { AdminFiles } from '../template/src/kit/[% if use_bulk_edit %]admin-files.ts[% endif %]';

const ROOT = resolve(import.meta.dir, '..');
const render = (given: Record<string, unknown>) => renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), given, false).answers);
const site = render({ use_blog: true, use_bulk_edit: true });
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-bulk-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
for (const name of ['admin-files.ts', 'bulk-save.ts', 'article-rows.ts', 'blog.ts']) writeFileSync(join(dir, name), site.get(`src/kit/${name}`)!.data);
const { gitSha, NoAnswer, SignedOut } = await import(join(dir, 'admin-files.ts'));
const { changeArticle, changeArticles, undoChange } = await import(join(dir, 'bulk-save.ts'));
interface Chosen {
  slug: string;
  title: string;
  status: string | null;
  category: string | null;
}

test('it is off unless asked for, and then no file mentions it', () => {
  for (const given of [{ use_blog: true }, { use_bulk_edit: true }, { use_blog: true, use_keystatic: false, use_bulk_edit: true }]) {
    const wired = [...render(given)].filter(([path, file]) => /bulk-|admin-files/.test(path) || /allowBulkEdit|kit\/admin-bulk-edit/.test(file.data.toString()));
    expect(wired.map(([path]) => path).filter((path) => !/check-admin\.mjs$|README|keystatic\.md$/.test(path))).toEqual([]);
  }
  expect(site.get('keystatic.config.ts')!.data.toString()).toMatch(/^allowBulkEdit\(\);$/m);
});

test('a file has the name that git gives it', async () => {
  expect(await gitSha(new TextEncoder().encode('test content\n'))).toBe('d670460b4b4aece5915caf5c68d12f560a9fe3e4');
});

const encode = (text: string) => new TextEncoder().encode(text);
const article = (front: string, body = '\nText.\n') => `---\ntitle: "A: b"\n${front}---\n${body}`;
const row = (slug: string, more: Partial<Chosen> = {}): Chosen => ({ slug, title: 'A', status: 'published', category: 'news', ...more });
const LIVE = 'status: published\npublishDate: 2026-01-02\ncategory: "news"\n';

/** A repository in memory. `before` runs ahead of a save, as somebody else would. */
async function repository(texts: Record<string, string>) {
  const blobs = new Map<string, Uint8Array<ArrayBuffer>>();
  const files = new Map<string, string>();
  const put = async (path: string, bytes: Uint8Array<ArrayBuffer>) => {
    const sha = await gitSha(bytes);
    blobs.set(sha, bytes);
    files.set(path, sha);
  };
  for (const key of ['news', 'guides']) await put(`src/data/categories/${key}.json`, encode('{}'));
  for (const [slug, text] of Object.entries(texts)) await put(`src/content/posts/${slug}.md`, encode(text));
  const state = { commits: [] as string[], id: 0, before: null as null | (() => Promise<void>), after: null as null | (() => void) };
  const edit = async (slug: string, text: string) => {
    await put(`src/content/posts/${slug}.md`, encode(text));
    state.id++;
  };
  const admin: AdminFiles = {
    look: async (branch) => ({ id: String(state.id), branch, repo: 'o/n', files: new Map(files) }),
    read: async (sha) => blobs.get(sha)!,
    async save(at, message, additions) {
      const { before, after } = state;
      state.before = state.after = null;
      await before?.();
      if (at.id !== String(state.id)) return 'moved';
      for (const { path, bytes } of additions) await put(path, bytes);
      state.id++;
      state.commits.push(message);
      after?.();
      return 'saved';
    },
  };
  const read = (slug: string) => new TextDecoder().decode(blobs.get(files.get(`src/content/posts/${slug}.md`)!));
  return { admin, state, edit, read, files };
}

test('one line changes, and every other byte of the article stays', () => {
  const body = '\nstatus: published\n\n---\n\ncategory: x \t\n';
  expect(changeArticle(article(LIVE, body), row('a'), { status: 'archived' })).toEqual({ text: article(LIVE.replace('published', 'archived'), body) });
  expect(changeArticle(article(LIVE), row('a'), { status: 'draft', category: 'guides' })).toEqual({ text: article('status: draft\npublishDate: 2026-01-02\ncategory: guides\n') });
  // No line yet, and no body.
  expect(changeArticle('---\ntitle: A\n---', row('a', { status: null, category: null }), { category: 'guides' })).toEqual({ text: '---\ntitle: A\ncategory: guides\n---' });
});

test('a category that YAML would read as something else is in quotes', async () => {
  for (const slug of ['2026', '404', '2026-01-02', 'true', 'null', '1e3', '3d-scan']) {
    const next = changeArticle(article(LIVE), row('a'), { category: slug });
    expect(Bun.YAML.parse(next.text.split('---\n')[1])).toMatchObject({ category: slug, status: 'published' });
    // And it is known again at the next change.
    expect(changeArticle(next.text, row('a', { category: slug }), { category: 'news' })).toEqual({ text: article(LIVE.replace('"news"', 'news')) });
  }
});

test('an article is left as it is when that is safer', () => {
  const why = (text: string, change = { status: 'archived' } as object, more = {}) => changeArticle(text, row('a', more), change);
  expect(why(article(LIVE), { status: 'published' })).toEqual({ why: 'same' });
  expect(why(article(LIVE), { category: 'news' })).toEqual({ why: 'same' });
  expect(why(article(LIVE.replace('published', 'draft')))).toEqual({ why: 'changed' });
  expect(why(article(LIVE), { category: 'guides' }, { category: 'other' })).toEqual({ why: 'changed' });
  expect(why(article('status: draft\n'), { status: 'published' }, { status: 'draft' })).toEqual({ why: 'undated' });
  expect(why(article('publishDate: 2026-02-30\n'), { status: 'published' }, { status: 'draft' })).toEqual({ why: 'undated' });
  for (const odd of ['status: >-\n  published\n', 'status: published # x\n', 'status: published\nstatus: draft\n', 'status:\n- published\n']) {
    expect(why(article(odd)), odd).toEqual({ why: 'unreadable' });
  }
  // Each would get its new line in the wrong place.
  for (const text of [`---\ntitle: A\n--- \n\nText.\n\n---\n`, article('"status": published\n'), 'status: published\n', article(LIVE).replaceAll('\n', '\r\n')]) expect(why(text)).toEqual({ why: 'unreadable' });
});

test('many articles are one commit, and undo brings back the exact files', async () => {
  const { admin, state, read, files } = await repository({ a: article(LIVE), b: article(LIVE), c: article(LIVE) });
  const before = new Map(files);
  const result = await changeArticles(admin, 'main', [row('a'), row('b'), row('none')], { status: 'archived' }, 0);
  if (result.kind !== 'saved') throw new Error(result.kind);
  expect([result.saved.sort(), result.skipped]).toEqual([['a', 'b'], [{ slug: 'none', why: 'gone' }]]);
  expect(state.commits).toEqual(['Update 2 articles: status archived']);
  expect([read('a').includes('status: archived'), read('c')]).toEqual([true, article(LIVE)]);
  expect((await undoChange(admin, result.undo, 0)).kind).toBe('saved');
  expect(files).toEqual(before);
});

test('what somebody else saves in between stays', async () => {
  const { admin, state, edit, read } = await repository({ a: article(LIVE), b: article(LIVE) });
  state.before = async () => {
    await edit('a', article(LIVE, '\nNew text.\n'));
    await edit('b', article(LIVE.replace('published', 'draft')));
  };
  const result = await changeArticles(admin, 'main', [row('a'), row('b')], { status: 'archived' }, 0);
  if (result.kind !== 'saved') throw new Error(result.kind);
  expect(result.skipped).toEqual([{ slug: 'b', why: 'changed' }]);
  expect([read('a').includes('archived'), read('a').endsWith('\nNew text.\n'), read('b').includes('status: draft')]).toEqual([true, true, true]);
  // And undo leaves an article that was saved after the change.
  await edit('a', `${read('a')}Again.\n`);
  expect(await undoChange(admin, result.undo, 0)).toEqual({ kind: 'nothing', skipped: [{ slug: 'a', why: 'changed' }] });
  expect(read('a').endsWith('Again.\n')).toBe(true);
});

test('a save that fails is told as it is', async () => {
  const { admin, state, files } = await repository({ a: article(LIVE) });
  const before = new Map(files);
  const run = (change = { status: 'archived' } as object) => changeArticles(admin, 'main', [row('a')], change, 0);
  const fail = (error: Error) => async () => {
    throw error;
  };
  state.before = fail(new SignedOut());
  expect(await run()).toMatchObject({ kind: 'refused', why: 'signed-out' });
  state.before = fail(new Error('PersistedQueryNotFound'));
  expect(await run()).toMatchObject({ kind: 'refused', why: 'error', detail: 'PersistedQueryNotFound' });
  state.before = fail(new NoAnswer());
  expect(await run()).toEqual({ kind: 'unsure' });
  expect(await run({ category: 'deleted' })).toMatchObject({ kind: 'refused', why: 'no-category' });
  expect(files).toEqual(before);
  // The answer is lost, and the commit is there.
  state.after = () => {
    throw new NoAnswer();
  };
  expect(await run()).toMatchObject({ kind: 'saved', saved: ['a'] });
});
