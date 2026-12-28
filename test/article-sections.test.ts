// The ready-made blocks in the text of an article, and the widgets of the footer.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';

const ROOT = resolve(import.meta.dir, '..');
const render = (given: Record<string, unknown>) => renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), given, false).answers);
const files = render({ use_blog: true });
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-sections-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
for (const name of ['blog.ts', 'article-sections.ts']) writeFileSync(join(dir, name), files.get(`src/kit/${name}`)!.data);
const { onOneLine, splitSections, toOneLine, fromOneLine } = await import(join(dir, 'article-sections.ts'));
const { plainText } = await import(join(dir, 'blog.ts'));

test('the page finds every block that Markdown left alone', () => {
  // As Astro renders what the editor saves: a tag on one line stands alone, a longer one is in a paragraph.
  const html = '<p>Before.</p>\n<ReadAlso post="other" />\n<p><Note\n  title="It\'s &#x22;big&#x22;"\n  text="Two > one &amp; <b>\\n\\nLast \\\\n" /></p>\n<Contact heading="" text="" />\n<p>After.</p>';
  expect(splitSections(html).filter((part: unknown) => typeof part !== 'string' || part.trim())).toEqual([
    '<p>Before.</p>\n',
    { name: 'ReadAlso', props: { post: 'other' } },
    { name: 'Note', props: { title: 'It\'s "big"', text: 'Two > one & <b>\n\nLast \\n' } },
    { name: 'Contact', props: { heading: '', text: '' } },
    '\n<p>After.</p>',
  ]);
});

test('HTML and a tag shown as code are no block', () => {
  for (const html of ['<p><img src="a.png" /><br /></p>', '<code>&lt;Note text="a" /&gt;</code>', '<Note text="a">']) expect(splitSections(html)).toEqual([html]);
});

test('a text of several lines is saved on one and comes back', () => {
  for (const text of ['a\n\nb', 'a\\nb', 'a\\', '\\\n\\n']) {
    expect(toOneLine(text)).not.toContain('\n');
    expect(fromOneLine(toOneLine(text))).toBe(text);
  }
  expect(toOneLine('a\r\nb')).toBe('a\\nb');
});

test('every field of a block comes back on the page as it was typed, whatever its name', () => {
  const typed = 'Open C:\\new\n\\n';
  // What fields.text does, and a field that saves no text.
  const field = onOneLine({ label: 'x', parse: (value: unknown) => value ?? '', serialize: (value: unknown) => ({ value }) });
  const { value } = field.serialize(typed);
  expect(field.parse(value)).toBe(typed);
  expect(field.serialize(3)).toEqual({ value: 3 });
  // A photo field gets the slug and the other files with it, and gives back more than its value.
  const photo = onOneLine({ parse: () => null, serialize: (_value: unknown, extra: { suggestedFilenamePrefix: string }) => ({ value: `${extra.suggestedFilenamePrefix}.jpg`, asset: 1 }) });
  expect(photo.serialize({}, { suggestedFilenamePrefix: 'a' })).toEqual({ value: 'a.jpg', asset: 1 });
  const [part] = splitSections(`<Own title_2="${value}" sub-title="${value}" _a="" />`);
  expect(part).toEqual({ name: 'Own', props: { title_2: typed, 'sub-title': typed, _a: '' } });
  // articleSection() does it for all of them, so a block of a site cannot forget it.
  expect(files.get('src/kit/admin-sections.ts')!.data.toString()).toContain('[key, onOneLine(field)]');
});

test('the summary and the reading time leave the blocks out', () => {
  expect(plainText('One.\n\n<Note title="x" text="a > b" />\n\nTwo.')).toBe('One. Two.');
  // Typed by an editor, who sees it on the page.
  expect(plainText('A \\<Note /> here')).toContain('<Note');
});

test('every block of the form is printed by the page', () => {
  const text = (path: string) => files.get(path)!.data.toString();
  const names = [...text('keystatic/sections.ts').matchAll(/^ {2}([A-Z]\w+): articleSection\(/gm)].map((match) => match[1]);
  expect(names).toEqual(['Note', 'ReadAlso', 'Contact']);
  for (const name of names) expect(text('src/components/ArticleSection.astro')).toContain(`name === '${name}'`);
});

test('every widget of the form is filled by the page, and the data starts with known ones', () => {
  for (const use_blog of [true, false]) {
    const site = render({ use_blog, use_widgets: true });
    const text = (path: string) => site.get(path)!.data.toString();
    const filled = [...text('src/lib/widgets.ts').matchAll(/case '(\w+)':/g)].map((match) => match[1]);
    expect(filled.sort()).toEqual(use_blog ? ['contact', 'latest', 'pages', 'related', 'text', 'topics'] : ['contact', 'pages', 'text']);
    for (const kind of filled) expect(text('keystatic/groups/widgets.ts')).toMatch(new RegExp(`^ +${kind}(:|,)`, 'm'));
    const data = JSON.parse(text('src/data/widgets.json'));
    expect(Object.keys(data)).toEqual(use_blog ? ['footer', 'sidebar'] : ['footer']);
    expect(data.footer.map((widget: { discriminant: string }) => widget.discriminant)).toEqual(['contact', 'pages']);
  }
});

test('widgets are off unless asked for, and need the admin', () => {
  for (const given of [{}, { use_blog: true }, { use_keystatic: false, use_widgets: true }]) {
    const site = render(given);
    const wired = [...site].filter(([path, file]) => /widget|FooterBlock|ArticleSidebar/i.test(path) || /lib\/widgets|FooterBlock|ArticleSidebar/.test(file.data.toString()));
    expect(wired.map(([path]) => path)).toEqual([]);
  }
});
