import { expect, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../../src/kit.ts';
import { renderTree } from '../../src/render.ts';

const ROOT = resolve(import.meta.dir, '../..');
const kit = loadKit(ROOT);
const render = (given: Record<string, unknown>) =>
  renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);

// A stray delimiter means a template tag was never rendered; JSX braces and ${{ }} are legitimate.
const variants: Record<string, Record<string, unknown>> = {
  defaults: {},
  'no keystatic': { use_keystatic: false },
  'no analytics, no form': { use_analytics: false, use_web3forms: false },
  whatsapp: { use_whatsapp: true },
  'whatsapp, no keystatic, no analytics': { use_whatsapp: true, use_keystatic: false, use_analytics: false },
  blog: { use_blog: true },
  'blog, no keystatic': { use_blog: true, use_keystatic: false, language: 'id' },
  'blog, bulk edit': { use_blog: true, use_bulk_edit: true },
  'blog, approval': { use_blog: true, use_approval: true },
  widgets: { use_widgets: true },
  'blog, widgets, whatsapp': { use_blog: true, use_widgets: true, use_whatsapp: true },
  'blog, intake': { use_blog: true, intake: 'new' },
  'id, zone route': { language: 'id', site_host: 'www.contoh.example.com', route_mode: 'zone_route' },
  'intake new': { intake: 'new' },
  'intake rebuild': { intake: 'rebuild', legacy_url: 'https://www.contoh.example.com' },
};

for (const [name, given] of Object.entries(variants)) {
  test(`template renders with no leftover delimiters: ${name}`, () => {
    for (const [path, f] of render(given)) {
      if (f.data.subarray(0, 8000).includes(0)) continue;
      const text = f.data.toString('utf8');
      expect(/\[\[|\[%|\[#/.test(text) ? path : null).toBeNull();
    }
  });
}

test('a site_name with a line break is refused, and other text answers may hold one', () => {
  for (const site_name of ['Acme\nStudio', 'Acme\r\nStudio', 'Acme\rStudio', 'Acme\n']) {
    expect(() => render({ site_name })).toThrow('site_name: Keep it on one line.');
  }
  render({ site_description: 'One\ntwo', ci_build_command: 'bun run a\nbun run b' });
});

test.each(['site_host', 'zone_name'])('%s takes a full hostname and nothing else', (name) => {
  // worker_name is recorded in an existing site, so its own rule does not catch a bad host there.
  const given = (value: string) => ({ site_host: 'www.example.com', worker_name: 'w', route_mode: 'zone_route', [name]: value });
  for (const host of ['example.com', 'www.example.co.id', 'WWW.Example.com', 'xn--caf-dma.example', 'a_b.example.com']) {
    expect(render(given(host)).get('wrangler.jsonc')!.data.toString()).toContain(host);
  }
  for (const bad of ['null', '~', '"example.com"', "'example.com'", 'example', 'https://example.com', 'example.com/a', 'a b.com', 'example.com:80', 'example.com\n', '.example.com', 'example.com.']) {
    expect(() => render(given(bad))).toThrow(`${name}: Hostname only`);
  }
});

test('a feature that is off leaves no file behind', () => {
  const paths = [...render({ use_keystatic: false, use_analytics: false, use_web3forms: false }).keys()];
  expect(paths.filter((p) => /keystatic|analytics|ContactForm|forms\.ts/i.test(p))).toEqual([]);
});

test('the blog is off unless asked for, and then no rendered file mentions it', () => {
  const files = render({});
  expect([...files.keys()].filter((p) => /blog|article|posts|categories|unused-originals/i.test(p))).toEqual([]);
  // The managed rule and the styles of the admin are the same for every site.
  const wired = [...files].filter(([p, f]) => !/keystatic\.md$|admin\.css$/.test(p) && /\/blog\/'|kit\/blog|lib\/articles|UI\.blog|use_blog: true/.test(f.data.toString('utf8')));
  expect(wired.map(([p]) => p)).toEqual([]);
});

test('the image layout of a blog does not reach the share image', () => {
  // With a layout, getImage() writes sizes no page names, and check-dist-assets fails the deploy.
  expect(render({ use_blog: true }).get('astro.config.mjs')!.data.toString('utf8')).toContain("image: { layout: 'constrained' }");
  expect(render({ use_blog: true }).get('src/lib/share-image.ts')!.data.toString('utf8')).toMatch(/getImage\(\{.*layout: 'none'/);
});

test('a blog turns the daily rebuild on and dates its articles from their front matter', () => {
  const answers = (given: Record<string, unknown>) => resolveAnswers(kit, given, false).answers;
  expect(answers({}).daily_rebuild).toBe(false);
  expect(answers({}).lastmod_routes).toHaveLength(2);
  expect(answers({ use_blog: true }).daily_rebuild).toBe(true);
  expect((answers({ use_blog: true }).lastmod_routes as unknown[])[2]).toEqual({
    route: '^/blog/([^/]+)/$',
    file: 'src/content/posts/$1.md',
    date: ['updatedDate', 'publishDate'],
  });
});

test('WhatsApp is off unless asked for, and then no rendered file mentions its code', () => {
  const files = render({});
  expect([...files.keys()].filter((p) => /whatsapp/i.test(p))).toEqual([]);
  const wired = [...files].filter(([, f]) => /WhatsAppButton|WhatsAppLink|lib\/whatsapp|whatsapp_click/.test(f.data.toString('utf8')));
  expect(wired.map(([p]) => p)).toEqual([]);
  expect([...render({ use_whatsapp: true }).keys()].filter((p) => /whatsapp/i.test(p)).sort()).toEqual([
    'src/components/WhatsAppButton.astro',
    'src/components/WhatsAppLink.astro',
    'src/data/whatsapp.json',
    'src/lib/whatsapp-link.ts',
    'src/lib/whatsapp.test.ts',
    'src/lib/whatsapp.ts',
  ]);
});
