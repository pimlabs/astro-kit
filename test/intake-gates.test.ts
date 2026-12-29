// Renders real sites with intake on, writes fixture spec/, audit/ and dist/ trees over
// them, and runs the two gate scripts and doctor. One case per check name.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { parseUrlMap } from '../src/intake/urlmap.ts';
import { renderTree } from '../src/render.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const kit = loadKit(ROOT);
const temps: string[] = [];
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const render = (given: Record<string, unknown>) => renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);

function siteFrom(given: Record<string, unknown>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-gates-')));
  temps.push(dir);
  for (const [path, f] of render(given)) {
    const abs = join(dir, path);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, f.data);
    if (f.exec) chmodSync(abs, 0o755);
  }
  return dir;
}

const put = (dir: string, files: Record<string, string | null>) => {
  for (const [p, c] of Object.entries(files)) {
    const abs = join(dir, p);
    if (c === null) rmSync(abs, { force: true });
    else {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, c);
    }
  }
};

type Run = { code: number; out: string };
const run = (dir: string, script: string, ...args: string[]): Run => {
  const r = Bun.spawnSync(['bun', join(dir, 'scripts', script), ...args], { cwd: dir, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' }, stdin: 'ignore' });
  return { code: r.exitCode ?? -1, out: r.stdout.toString() + r.stderr.toString() };
};

const front = (o: Record<string, unknown>) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n`;
const APPROVED = { status: 'approved', approvedBy: 'Sam Owner', approvedOn: '2026-09-01', source: ['spec/sources/narrative.md#L1-L2'] };
const seo = (title: string, description: string) => ({ seo: { title, description } });
const html = (title: string, description: string, body: string) =>
  `<!doctype html><html><head><title>${title}</title><meta name="description" content="${description}"></head><body>${body}</body></html>`;

const HOME_COPY = 'Calm software for small shops across the country.';
const CONTACT_COPY = 'Write to us and we will answer within two working days.';
// Lines 1 and 2 of spec/sources/narrative.md, which every approved fixture file cites: each copy line and SEO string occurs there.
const NARRATIVE = `The owner said: ${HOME_COPY} A studio for shops. Home title. Home description.\nThe owner said: ${CONTACT_COPY} Contact title. Contact description.`;

/** A site whose spec, legal pages and dist are all approved and consistent. */
function cleanSite(intake: 'new' | 'rebuild' = 'new'): string {
  const dir = siteFrom({ intake, ...(intake === 'rebuild' ? { legacy_url: 'https://www.example.com' } : {}) });
  put(dir, {
    'spec/sources/narrative.md': `${NARRATIVE}\n`,
    'spec/sitemap.md': readFileSync(join(dir, 'spec/sitemap.md'), 'utf8').replace(/^---[\s\S]*?---\n/, front(APPROVED)),
    'spec/content/_chrome.md': `${front(APPROVED)}\n## statement\n\nA studio for shops.\n`,
    'spec/content/index.md': `${front({ ...APPROVED, ...seo('Home title', 'Home description') })}\n## hero\n\n${HOME_COPY}\n`,
    'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n`,
    'src/content/pages/privacy.md': '---\ntitle: Privacy\ndraft: false\nlastUpdated: 2026-09-01\n---\n\nThe privacy text.\n',
    'src/content/pages/terms.md': '---\ntitle: Terms\ndraft: false\nlastUpdated: 2026-09-01\n---\n\nThe terms text.\n',
    'dist/index.html': html('Home title', 'Home description', `<h1>${HOME_COPY}</h1>`),
    'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1>`),
    'dist/privacy-policy/index.html': html('Privacy', 'Privacy', '<p>The privacy text.</p>'),
    'dist/terms/index.html': html('Terms', 'Terms', '<p>The terms text.</p>'),
    'dist/404.html': html('Not found', 'Not found', '<p>Nothing here.</p>'),
  });
  return dir;
}

const spec = (dir: string, ...args: string[]) => run(dir, 'check-spec.mjs', ...args);

describe('check-spec: the clean site', () => {
  test('passes every class, with and without --production', () => {
    const dir = cleanSite();
    for (const args of [[], ['--dist'], ['--dist', '--production']]) {
      const r = spec(dir, ...args);
      expect(r.out).toContain('0 failing, 0 reported');
      expect(r.code).toBe(0);
    }
  });

  test('an unknown option is a usage error', () => {
    expect(spec(cleanSite(), '--nope').code).toBe(1);
  });
});

type Case = { name: string; check: string; edit: Record<string, string | null> | ((dir: string) => Record<string, string | null>); args?: string[]; fails: boolean | 'production'; note?: string };

const sitemapWith = (dir: string, rows: string) => {
  const cur = readFileSync(join(dir, 'spec/sitemap.md'), 'utf8');
  return cur.replace(/\| `\/404\/` \| system \|.*\n/, (m) => `${m}${rows}`);
};

// fails: true means exit 1 in every mode (STRUCTURE); 'production' means exit 1 only with --production (APPROVAL).
const cases: Case[] = [
  { name: 'sitemap missing', check: 'sitemap-parse', edit: { 'spec/sitemap.md': null }, args: [], fails: true },
  { name: 'duplicate route', check: 'sitemap-parse', edit: (d) => ({ 'spec/sitemap.md': sitemapWith(d, '| `/contact/` | page | again | |\n') }), fails: true },
  { name: 'invalid kind', check: 'sitemap-parse', edit: (d) => ({ 'spec/sitemap.md': sitemapWith(d, '| `/x/` | blog | x | |\n') }), fails: true },
  { name: 'dynamic segment on a page row', check: 'sitemap-parse', edit: (d) => ({ 'spec/sitemap.md': sitemapWith(d, '| `/blog/[slug]/` | page | x | |\n') }), fails: true },
  { name: 'page row without a spec file', check: 'spec-files', edit: (d) => ({ 'spec/sitemap.md': sitemapWith(d, '| `/about/` | page | About | hero |\n') }), fails: true },
  { name: 'spec file without a page row', check: 'spec-files', edit: { 'spec/content/about.md': `${front({ status: 'draft' })}\n## hero\n` }, fails: true },
  { name: 'unknown status', check: 'front-matter', edit: { 'spec/content/contact.md': `${front({ status: 'done' })}\n## hero\n` }, fails: true },
  { name: 'approved without a name', check: 'front-matter', edit: { 'spec/content/contact.md': `${front({ ...APPROVED, approvedBy: '', ...seo('Contact title', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n` }, fails: true },
  { name: 'approved without seo', check: 'front-matter', edit: { 'spec/content/contact.md': `${front(APPROVED)}\n## hero\n\n${CONTACT_COPY}\n` }, fails: true },
  { name: 'source path that does not exist', check: 'front-matter', edit: { 'spec/content/contact.md': `${front({ ...APPROVED, source: ['spec/sources/missing.md#L1'], ...seo('Contact title', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n` }, fails: true },
  { name: 'owner source without a date', check: 'front-matter', edit: { 'spec/content/contact.md': `${front({ ...APPROVED, source: ['owner: Sam, by phone'], ...seo('Contact title', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n` }, fails: true },
  { name: 'draft with a target that does not exist', check: 'drafts', edit: { 'spec/drafts/x.md': `${front({ status: 'draft', target: 'spec/content/none.md' })}\n## hero\n` }, fails: true },
  { name: 'draft marked approved', check: 'drafts', edit: { 'spec/drafts/x.md': `${front({ status: 'approved', target: 'spec/content/index.md' })}\n## hero\n` }, fails: true },
  { name: 'built route missing from the sitemap', check: 'route-listed', edit: { 'dist/extra/index.html': html('x', 'x', 'x') }, args: ['--dist'], fails: true },
  { name: 'built page whose spec is a draft', check: 'approved', edit: { 'spec/content/contact.md': `${front({ status: 'draft' })}\n## hero\n\n${CONTACT_COPY}\n` }, args: ['--dist'], fails: 'production' },
  { name: 'draft legal text is built', check: 'approved', edit: { 'src/content/pages/privacy.md': '---\ntitle: Privacy\ndraft: true\n---\n\nThe privacy text.\n' }, args: ['--dist'], fails: 'production' },
  { name: 'a lab route is built', check: 'approved', edit: (d) => ({ 'spec/sitemap.md': sitemapWith(d, '| `/lab/a/` | lab | Direction A | |\n'), 'dist/lab/a/index.html': html('Lab', 'Lab', 'Direction A') }), args: ['--dist'], fails: 'production' },
  { name: 'sitemap not approved', check: 'approved', edit: (d) => ({ 'spec/sitemap.md': readFileSync(join(d, 'spec/sitemap.md'), 'utf8').replace('status: "approved"', 'status: "review"') }), args: ['--dist'], fails: 'production' },
  { name: '_chrome not approved', check: 'approved', edit: { 'spec/content/_chrome.md': `${front({ status: 'review' })}\n## statement\n` }, args: ['--dist'], fails: 'production' },
  { name: 'placeholder text in a built page', check: 'placeholder', edit: { 'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1><p>Replace this headline.</p>`) }, args: ['--dist'], fails: 'production' },
  { name: 'spec comment reaches a page', check: 'comment-leak', edit: { 'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title', 'Contact description') })}\n## hero\n\n<!-- the owner wants a warm tone here -->\n${CONTACT_COPY}\n`, 'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1><p>the owner wants a warm tone here</p>`) }, args: ['--dist'], fails: 'production' },
  { name: 'raw HTML comment in a built page', check: 'comment-leak', edit: { 'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1><!-- todo tone -->`) }, args: ['--dist'], fails: 'production' },
  { name: 'unplaced block reaches a page', check: 'comment-leak', edit: { 'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n\n## unplaced\n\nA sentence nobody has placed anywhere yet.\n`, 'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1><p>A sentence nobody has placed anywhere yet.</p>`) }, args: ['--dist'], fails: 'production' },
  { name: 'drafted line reaches a page', check: 'draft-leak', edit: { 'spec/drafts/home.md': `${front({ status: 'draft', target: 'spec/content/index.md' })}\n## hero\n\nWe are the calmest studio on the archipelago.\n`, 'dist/index.html': html('Home title', 'Home description', `<h1>${HOME_COPY}</h1><p>We are the calmest studio on the archipelago.</p>`) }, args: ['--dist'], fails: 'production' },
  { name: 'unapproved spec file reaches another page', check: 'draft-leak', edit: { 'spec/content/contact.md': `${front({ status: 'review' })}\n## hero\n\nA line that is still under review by the owner.\n`, 'dist/index.html': html('Home title', 'Home description', `<h1>${HOME_COPY}</h1><p>A line that is still under review by the owner.</p>`) }, args: ['--dist'], fails: 'production' },
  { name: 'built title differs from the spec', check: 'seo', edit: { 'dist/index.html': html('Another title', 'Home description', `<h1>${HOME_COPY}</h1>`) }, args: ['--dist'], fails: 'production' },
  { name: 'built description differs from the spec', check: 'seo', edit: { 'dist/index.html': html('Home title', 'Another description', `<h1>${HOME_COPY}</h1>`) }, args: ['--dist'], fails: 'production' },
];

describe('check-spec: one case per check', () => {
  for (const c of cases) {
    test(`${c.check}: ${c.name}`, () => {
      const dir = cleanSite();
      put(dir, typeof c.edit === 'function' ? c.edit(dir) : c.edit);
      const args = c.args ?? [];
      const plain = spec(dir, ...args);
      expect(plain.out).toContain(`[${c.check}]`);
      expect(plain.code).toBe(c.fails === true ? 1 : 0);
      if (c.fails === 'production') expect(plain.out).toContain('(fails with --production)');
      const prod = spec(dir, ...args, '--production');
      expect(prod.out).toContain(`[${c.check}]`);
      expect(prod.code).toBe(1);
    });
  }

  describe('seo: a string changed in the admin after approval', () => {
    const SETTINGS = 'src/data/site-settings.json';
    const settings = (name: string, defaultTitle: string, defaultDescription: string) => ({ [SETTINGS]: JSON.stringify({ identity: { name }, seo: { defaultTitle, defaultDescription } }) });
    // maintenance.auto: since 2.47, a commit leaves it running in the background, and it then changes .git while a test removes it.
    const git = (dir: string, ...args: string[]) => {
      const r = Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, stdin: 'ignore' });
      if (r.exitCode !== 0) throw new Error(r.stderr.toString());
    };
    const commit = (dir: string, files: Record<string, string | null>) => { put(dir, files); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'change'); };
    /** A clean site under git whose settings file holds the approved home strings. */
    const committed = () => {
      const dir = cleanSite();
      git(dir, 'init', '-q');
      commit(dir, settings('Shop', 'Home title', 'Home description'));
      return dir;
    };
    const home = (title: string, description: string) => ({ 'dist/index.html': html(title, description, `<h1>${HOME_COPY}</h1>`) });

    test('is reported and does not fail production', () => {
      const dir = committed();
      commit(dir, { ...settings('Shop', 'Shoes & "boots"', 'A new description'), ...home('Shoes &amp; &quot;boots&quot;', 'A new description') });
      const r = spec(dir, '--dist', '--production');
      expect(r.out).toContain('[seo-edited] SEO strings changed in the admin since the spec was approved: / title, / description.');
      expect(r.out).not.toContain('[seo]');
      expect(r.code).toBe(0);
    });

    describe('a description too long for the head', () => {
      const long = (word: string) => `Home description, ${`${word} `.repeat(40).trim()}`;
      const cut = (text: string) => `${text.slice(0, 150).replace(/\s+\S*$/, '')}\u2026`;
      const approve = (text: string) => ({ 'spec/content/index.md': `${front({ ...APPROVED, ...seo('Home title', text) })}\n## hero\n\n${HOME_COPY}\n` });
      const gate = (dir: string, built: string) => { put(dir, home('Home title', built)); return spec(dir, '--dist', '--production'); };

      test('passes when the page carries the beginning of the approved text', () => {
        const dir = cleanSite();
        put(dir, approve(long('calm')));
        const r = gate(dir, cut(long('calm')));
        expect(r.out).not.toContain('[seo');
        expect(r.code).toBe(0);
      });

      test('fails when the page carries another text, a few words, or a cut without its mark', () => {
        const dir = cleanSite();
        put(dir, approve(long('calm')));
        for (const built of [cut(long('loud')), 'Home description\u2026', cut(long('calm')).slice(0, -1)]) {
          const r = gate(dir, built);
          expect(r.out).toContain('[seo] Built SEO strings differ from the approved spec: / description.');
          expect(r.code).toBe(1);
        }
        // An approved text that fits is shown whole.
        const short = 'A studio for small shops, open every day of the week in the middle of the old town, with coffee.';
        put(dir, approve(short));
        expect(gate(dir, `${short.slice(0, 85)}\u2026`).out).toContain('[seo]');
      });

      test('an edit in the admin is reported when its beginning is what the page carries', () => {
        const dir = committed();
        commit(dir, settings('Shop', 'Home title', long('fresh')));
        const r = gate(dir, cut(long('fresh')));
        expect(r.out).toContain('[seo-edited]');
        expect(r.code).toBe(0);
        expect(gate(dir, cut(long('stale'))).code).toBe(1);
      });
    });

    test('works for front matter that YAML folded over two lines', () => {
      const dir = committed();
      const page = (d: string) => ({ 'src/content/pages/home.md': `---\nseoDescription: >-\n  ${d.replace(' ', '\n  ')}\n---\n` });
      commit(dir, page('Home description'));
      commit(dir, { ...page('Fresh description'), ...home('Home title', 'Fresh description') });
      const r = spec(dir, '--dist', '--production');
      expect(r.out).toContain('[seo-edited]');
      expect(r.code).toBe(0);
    });

    test('a new site name after the page title is an edit too', () => {
      const dir = committed();
      commit(dir, { 'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title | Shop', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n` });
      const contact = (title: string) => ({ 'dist/contact/index.html': html(title, 'Contact description', `<h1>${CONTACT_COPY}</h1>`) });
      commit(dir, { ...settings('Store', 'Home title', 'Home description'), ...contact('Contact title | Store') });
      expect(spec(dir, '--dist', '--production').code).toBe(0);
      put(dir, contact('Reach us | Store'));
      const r = spec(dir, '--dist', '--production');
      expect(r.out).toContain('[seo] Built SEO strings differ from the approved spec: /contact/ title.');
      expect(r.code).toBe(1);
    });

    for (const name of ['Shop - Harbour', 'Shop | Harbour']) {
      test(`a new page title is an edit when the site name is "${name}"`, () => {
        const dir = committed();
        const PAGE = 'src/data/contact-page.json';
        const contact = (title: string) => ({ [PAGE]: JSON.stringify({ seo: { title } }), 'dist/contact/index.html': html(`${title} | ${name}`, 'Contact description', `<h1>${CONTACT_COPY}</h1>`) });
        commit(dir, { ...settings(name, 'Home title', 'Home description'), ...contact('Contact'), 'spec/content/contact.md': `${front({ ...APPROVED, ...seo(`Contact | ${name}`, 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n` });
        commit(dir, contact('Visit - us'));
        const r = spec(dir, '--dist', '--production');
        expect(r.out).toContain('[seo-edited] SEO strings changed in the admin since the spec was approved: /contact/ title.');
        expect(r.code).toBe(0);
        put(dir, { [PAGE]: JSON.stringify({ seo: { title: 'Contact' } }) });
        expect(spec(dir, '--dist', '--production').code).toBe(1);
      });
    }

    test('approval and copy that meet in a merge commit count as approved together', () => {
      const dir = committed();
      const homeSpec = (status: string) => ({ 'spec/content/index.md': `${front({ ...APPROVED, status, ...seo('Home title', 'Merged description') })}\n## hero\n\n${HOME_COPY}\n` });
      commit(dir, homeSpec('review'));
      git(dir, 'checkout', '-qb', 'copy');
      commit(dir, settings('Shop', 'Home title', 'Merged description'));
      git(dir, 'checkout', '-q', '-');
      commit(dir, homeSpec('approved'));
      git(dir, 'merge', '-q', '--no-edit', 'copy');
      commit(dir, settings('Shop', 'Home title', 'Edited later'));
      put(dir, home('Home title', 'Edited later'));
      const r = spec(dir, '--dist', '--production');
      expect(r.out).toContain('[seo-edited]');
      expect(r.code).toBe(0);
    });

    test('many renamed pages read the git history once, in two git processes', () => {
      const dir = committed();
      const pages = Array.from({ length: 12 }, (_, i) => `p${i}`);
      const page = (name: string) => Object.fromEntries(pages.map((p) => [`dist/${p}/index.html`, html(`${p} | ${name}`, 'About it', '<p>x</p>')]));
      commit(dir, {
        'spec/sitemap.md': sitemapWith(dir, pages.map((p) => `| \`/${p}/\` | page | x | |\n`).join('')),
        ...Object.fromEntries(pages.map((p) => [`spec/content/${p}.md`, `${front({ ...APPROVED, ...seo(`${p} | Shop`, 'About it') })}\n## hero\n`])),
      });
      commit(dir, settings('Store', 'Home title', 'Home description'));
      put(dir, page('Store'));
      const log = join(dir, 'git-calls');
      put(dir, { 'bin/git': `#!/bin/sh\necho "$1" >> '${log}'\nexec '${Bun.which('git')}' "$@"\n` });
      chmodSync(join(dir, 'bin/git'), 0o755);
      const r = Bun.spawnSync(['bun', join(dir, 'scripts/check-spec.mjs'), '--dist', '--production'], { cwd: dir, env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}` } });
      expect(r.stdout.toString()).toContain('[seo-edited]');
      expect(r.exitCode).toBe(0);
      expect(readFileSync(log, 'utf8')).toBe('log\ncat-file\n');
    });

    // Random branches and merges, so the walk in spec-history.mjs keeps to what `git log -- a b` lists.
    for (const start of [7, 42, 12345]) {
      test(`the history equals git log and git show, seed ${start}`, async () => {
        let seed = start;
        const pick = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
        const site = siteFrom({ intake: 'new' });
        const dir = join(site, 'sub dir');
        mkdirSync(dir);
        const files = ['src/data/a.json', 'spec/content/b.md'];
        let stream = '';
        for (let i = 1; i <= 25; i++) {
          stream += `commit refs/heads/main\nmark :${i}\ncommitter Test <test@example.invalid> ${1700000000 + i * 60 - pick(3) * 200} +0000\ndata 1\nc\n`;
          const parents = new Set(i > 1 ? [Math.max(1, i - 1 - pick(5)), ...(pick(2) ? [1 + pick(i - 1)] : [])] : []);
          [...parents].forEach((p, k) => (stream += `${k ? 'merge' : 'from'} :${p}\n`));
          for (const f of files) if (!pick(3)) stream += !pick(6) && i > 1 ? `D "sub dir/${f}"\n` : `M 100644 inline "sub dir/${f}"\ndata 3\nv${pick(3)}\n\n`;
          stream += '\n';
        }
        git(site, 'init', '-q', '-b', 'main');
        expect(Bun.spawnSync(['git', 'fast-import', '--quiet', '--force'], { cwd: site, stdin: Buffer.from(stream) }).exitCode).toBe(0);
        const out = (...args: string[]) => { const r = Bun.spawnSync(['git', ...args], { cwd: dir }); return r.exitCode ? undefined : r.stdout.toString(); };
        const want = out('log', '--format=%H', '--', ...files)!.split('\n').filter(Boolean).map((sha) => files.map((f) => out('show', `${sha}:./${f}`) ?? null));
        const { readHistory } = await import(join(site, 'scripts/spec-history.mjs'));
        const got = readHistory(dir)(...files).map((pair: (string | undefined)[]) => pair.map((t) => t ?? null));
        const sorted = (list: unknown[]) => list.map((v) => JSON.stringify(v)).sort();
        expect(want.length).toBeGreaterThan(3);
        expect(sorted(got)).toEqual(sorted(want));
      });
    }

    const stillFails: [string, (dir: string) => void][] = [
      ['the approved string never reached the file', (dir) => {
        rmSync(join(dir, '.git'), { recursive: true });
        git(dir, 'init', '-q');
        commit(dir, { ...settings('Shop', 'Home title', 'Starter text'), ...home('Home title', 'Starter text') });
      }],
      ['the text changed before the copy was approved', (dir) => {
        const homeSpec = (status: string) => ({ 'spec/content/index.md': `${front({ ...APPROVED, status, ...seo('Home title', 'Shoes in grey') })}\n## hero\n\n${HOME_COPY}\n` });
        commit(dir, { ...homeSpec('review'), ...settings('Shop', 'Home title', 'Shoes in grey') });
        commit(dir, settings('Shop', 'Home title', 'Shoes in gray'));
        commit(dir, homeSpec('approved'));
        put(dir, home('Home title', 'Shoes in gray'));
      }],
      ['the string comes from code', (dir) => put(dir, home('Home title', 'Written in seo.ts'))],
      ['code writes a description while the 404 page shows the approved one', (dir) => put(dir, { ...home('Home title', 'Written in index.astro'), 'dist/404.html': html('Not found', 'Home description', '<h1>x</h1>') })],
      ['code writes a title and the home title is only the site name', (dir) => {
        commit(dir, { ...settings('Shop', 'Shop', 'Home description'), ...home('Shop', 'Home description'), 'spec/content/index.md': `${front({ ...APPROVED, ...seo('Shop', 'Home description') })}\n## hero\n\n${HOME_COPY}\n`, 'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title | Shop', 'Contact description') })}\n## hero\n\n${CONTACT_COPY}\n` });
        put(dir, { 'dist/contact/index.html': html('Visit us | Shop number one', 'Contact description', `<h1>${CONTACT_COPY}</h1>`) });
      }],
      ['a page falls back to the description of another page', (dir) => put(dir, { 'dist/contact/index.html': html('Contact title', 'Home description', `<h1>${CONTACT_COPY}</h1>`) })],
      ['the site has no admin', (dir) => commit(dir, { 'keystatic.config.ts': null, ...settings('Shop', 'Home title', 'New text'), ...home('Home title', 'New text') })],
      ['there is no git history to read', (dir) => {
        rmSync(join(dir, '.git'), { recursive: true });
        put(dir, { ...settings('Shop', 'Home title', 'New text'), ...home('Home title', 'New text') });
      }],
    ];
    for (const [name, edit] of stillFails) {
      test(`still fails when ${name}`, () => {
        const dir = committed();
        edit(dir);
        const r = spec(dir, '--dist', '--production');
        expect(r.out).toContain('[seo] Built SEO strings differ');
        expect(r.out).not.toContain('[seo-edited]');
        expect(r.code).toBe(1);
      });
    }
  });

  test('a line that also exists in an approved file is not a draft leak', () => {
    const dir = cleanSite();
    put(dir, { 'spec/drafts/home.md': `${front({ status: 'draft', target: 'spec/content/index.md' })}\n## hero\n\n${HOME_COPY}\n` });
    const r = spec(dir, '--dist', '--production');
    expect(r.out).not.toContain('[draft-leak]');
    expect(r.code).toBe(0);
  });

  test('the site name in a comment is not a leak when the header and footer print it', () => {
    const NAME = 'Example Organisation Name';
    const edit = {
      'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title', 'Contact description') })}\n## hero\n\n<!-- ${NAME} -->\n${CONTACT_COPY}\n`,
      'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1><footer>${NAME}</footer>`),
    };
    const withSettings = cleanSite();
    put(withSettings, { ...edit, 'src/data/site-settings.json': JSON.stringify({ identity: { name: NAME } }) });
    const ok = spec(withSettings, '--dist', '--production');
    expect(ok.out).not.toContain('[comment-leak]');
    expect(ok.code).toBe(0);
    const without = cleanSite();
    put(without, { ...edit, 'src/data/site-settings.json': null });
    expect(spec(without, '--dist', '--production').out).toContain('[comment-leak]');
  });

  test('a source: or role: comment is a note, not text that leaks', () => {
    const dir = cleanSite();
    put(dir, {
      'spec/content/contact.md': `${front({ ...APPROVED, ...seo('Contact title', 'Contact description') })}\n## hero\n\n<!-- source: Write to us and we will answer -->\n<!-- role: a long descriptive role marker -->\n${CONTACT_COPY}\n`,
      'dist/contact/index.html': html('Contact title', 'Contact description', `<h1>${CONTACT_COPY}</h1><p>source: Write to us and we will answer</p><p>role: a long descriptive role marker</p>`),
    });
    const r = spec(dir, '--dist', '--production');
    expect(r.out).not.toContain('[comment-leak]');
    expect(r.code).toBe(0);
  });

  test('sourced: a copy line or SEO string missing from the cited spec/sources lines is reported, never failed', () => {
    const dir = cleanSite();
    // Cites line 2 while the copy and the SEO strings are on line 1: the offset error the pilot let through.
    put(dir, { 'spec/content/index.md': `${front({ ...APPROVED, source: ['spec/sources/narrative.md#L2'], ...seo('Home title', 'Home description') })}\n## hero\n\n${HOME_COPY}\n` });
    const r = spec(dir, '--production');
    expect(r.out).toContain('[sourced] spec/content/index.md: 1 copy line(s) not in the cited spec/sources lines, first "Calm software for small shops');
    expect(r.out).toContain('seo.title, seo.description');
    expect(r.code).toBe(0);
    // A block-level source comment counts, and a site-name suffix on the title is allowed.
    put(dir, { 'spec/content/index.md': `${front({ ...APPROVED, source: ['spec/sources/narrative.md#L2'], ...seo('Home title | Shop Studio', 'Home description') })}\n## hero\n\n<!-- headline. source: spec/sources/narrative.md#L1 -->\n${HOME_COPY}\n` });
    expect(spec(dir).out).not.toContain('[sourced]');
    // A file that cites no spec/sources line is not checked.
    put(dir, { 'spec/sources/notes.md': 'x\n', 'spec/content/index.md': `${front({ ...APPROVED, source: ['owner: Sam, by phone, 2026-09-01'], ...seo('Other', 'Other') })}\n## hero\n\n${HOME_COPY}\n` });
    expect(spec(dir).out).not.toContain('[sourced]');
  });

  test('coverage and verbatim are only ever reported', () => {
    const dir = cleanSite();
    put(dir, { 'dist/contact/index.html': null, 'dist/index.html': html('Home title', 'Home description', '<h1>Different words on the page entirely.</h1>') });
    // /contact/ is no longer built, so /  is the only approved route with a page.
    const r = spec(dir, '--dist', '--production');
    expect(r.out).toContain('[coverage]');
    expect(r.out).toContain('[verbatim]');
    expect(r.code).toBe(0);
  });

  test('curly quotes and dashes in the page do not defeat matching', () => {
    const dir = cleanSite();
    const straight = 'It\'s "calm" software - built slowly for shops.';
    put(dir, {
      'spec/content/index.md': `${front({ ...APPROVED, ...seo('Home title', 'Home description') })}\n## hero\n\n${straight}\n`,
      'dist/index.html': html('Home title', 'Home description', '<h1>It\u2019s \u201Ccalm\u201D software \u2013 built slowly for shops.</h1>'),
    });
    const r = spec(dir, '--dist', '--production');
    expect(r.out).not.toContain('[verbatim]');
    expect(r.code).toBe(0);
  });

  test('a draft spec wired into a page fails production', () => {
    const dir = cleanSite();
    put(dir, {
      'spec/content/index.md': `${front({ status: 'draft' })}\n## hero\n\n${HOME_COPY}\n`,
    });
    expect(spec(dir, '--dist').code).toBe(0);
    const r = spec(dir, '--dist', '--production');
    expect(r.code).toBe(1);
    expect(r.out).toContain('[approved]');
  });

  test('dist/keystatic is skipped', () => {
    const dir = cleanSite();
    put(dir, { 'dist/keystatic/index.html': html('Admin', 'Admin', 'Replace this <!-- x -->') });
    expect(spec(dir, '--dist', '--production').code).toBe(0);
  });

  test('a missing dist is a structure failure', () => {
    const dir = cleanSite();
    rmSync(join(dir, 'dist'), { recursive: true });
    expect(spec(dir, '--dist').code).toBe(1);
  });

  test('the report is appended to GITHUB_STEP_SUMMARY', () => {
    const dir = cleanSite();
    put(dir, { 'spec/content/contact.md': `${front({ status: 'review' })}\n## hero\n` });
    const summary = join(dir, 'summary.md');
    const r = Bun.spawnSync(['bun', join(dir, 'scripts/check-spec.mjs'), '--dist'], { cwd: dir, env: { PATH: process.env.PATH ?? '', GITHUB_STEP_SUMMARY: summary } });
    expect(r.exitCode).toBe(0);
    expect(readFileSync(summary, 'utf8')).toContain('### check-spec');
  });
});

describe('the starter as rendered', () => {
  for (const intake of ['new', 'rebuild'] as const) {
    test(`intake ${intake}: the untouched starter has no structure failure and no comment leak`, () => {
      const dir = siteFrom({ intake, ...(intake === 'rebuild' ? { legacy_url: 'https://www.example.com' } : {}) });
      const r = spec(dir);
      expect(r.out).toContain('0 failing');
      expect(r.code).toBe(0);
    });
  }

  test('an intake site keeps /lab/ prototype routes out of the sitemap; intake none is unchanged', () => {
    const config = (intake: string) => new TextDecoder().decode(render({ intake, ...(intake === 'rebuild' ? { legacy_url: 'https://www.example.com' } : {}) }).get('astro.config.mjs')!.data);
    const lab = "if (pathname === '/lab' || pathname.startsWith('/lab/')) return false;";
    expect(config('new')).toContain(lab);
    expect(config('rebuild')).toContain(lab);
    expect(config('none')).not.toContain('/lab');
  });

  test('intake none renders no spec, no audit, no gate script and no intake rule', () => {
    const paths = [...render({}).keys()];
    expect(paths.filter((p) => /^(spec|audit)\/|check-spec|check-parity|intake\.md/.test(p))).toEqual([]);
  });

  test('intake new renders the spec skeleton and no audit', () => {
    const paths = [...render({ intake: 'new' }).keys()];
    expect(paths).toContain('spec/sitemap.md');
    expect(paths).toContain('spec/content/_TEMPLATE.md');
    expect(paths).toContain('scripts/check-spec.mjs');
    expect(paths).toContain('.claude/rules/intake.md');
    expect(paths.filter((p) => /^audit\/|check-parity/.test(p))).toEqual([]);
  });

  test('intake rebuild adds audit, the parity gate and a legacy host row', () => {
    const files = render({ intake: 'rebuild', legacy_url: 'https://www.example.com' });
    expect([...files.keys()]).toContain('audit/url-map.md');
    expect([...files.keys()]).toContain('scripts/check-parity.mjs');
    expect(files.get('docs/decisions.md')!.data.toString()).toContain('https://www.example.com');
  });
});

describe('wiring', () => {
  const read = (files: ReturnType<typeof render>, p: string) => files.get(p)!.data.toString();

  test('package.json scripts follow the intake path', () => {
    const scripts = (given: Record<string, unknown>) => JSON.parse(read(render(given), 'package.json')).scripts as Record<string, string>;
    expect(scripts({}).gate).toBeUndefined();
    expect(scripts({})['check:spec']).toBeUndefined();
    const n = scripts({ intake: 'new' });
    expect(n['check:spec']).toBe('bun scripts/check-spec.mjs');
    expect(n['check:parity']).toBeUndefined();
    expect(n.gate).toBe('bun scripts/check-spec.mjs --dist');
    const r = scripts({ intake: 'rebuild', legacy_url: 'https://www.example.com' });
    expect(r['check:parity']).toBe('bun scripts/check-parity.mjs');
  });

  test('bun run gate passes --production to both gates of a rebuild', () => {
    const dir = cleanSite('rebuild');
    put(dir, { 'spec/content/contact.md': `${front({ status: 'draft' })}\n## hero\n\n${CONTACT_COPY}\n` });
    const r = Bun.spawnSync(['bun', 'run', 'gate', '--', '--production'], { cwd: dir, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } });
    const out = r.stdout.toString() + r.stderr.toString();
    expect(out).toContain('check-spec (spec + dist + production)');
    expect(out).toContain('check-parity (parity + dist + production)');
    expect(r.exitCode).toBe(1);
  });

  test('deploy.yml is unchanged by intake none and carries the steps otherwise', () => {
    const none = read(render({}), '.github/workflows/deploy.yml');
    expect(none).not.toContain('check-spec');
    expect(none).not.toContain('check-parity');

    const reporting = read(render({ intake: 'rebuild', legacy_url: 'https://www.example.com' }), '.github/workflows/deploy.yml');
    expect(reporting).toContain('bun scripts/check-spec.mjs\n');
    expect(reporting).toContain('bun scripts/check-parity.mjs\n');
    expect(reporting).toContain('bun scripts/check-spec.mjs --dist\n');
    expect(reporting).toContain('bun scripts/check-parity.mjs --dist\n');
    expect(reporting).toContain('only REPORT');
    expect(reporting).not.toContain('--dist ${{');

    const launched = read(render({ intake: 'new', site_host: 'www.example.com', route_mode: 'zone_route' }), '.github/workflows/deploy.yml');
    expect(launched).toContain("bun scripts/check-spec.mjs --dist ${{ github.ref == 'refs/heads/main' && '--production' || '' }}");
    expect(launched).not.toContain('check-parity');
    expect(launched).not.toContain('only REPORT');
  });

  test('the spec steps run before the build and the dist steps after it', () => {
    const y = read(render({ intake: 'rebuild', legacy_url: 'https://www.example.com' }), '.github/workflows/deploy.yml');
    const at = (s: string) => y.indexOf(s);
    expect(at('Assert the spec is well formed')).toBeLessThan(at('run: "bun run build"'));
    expect(at('Assert the redirect map is complete')).toBeLessThan(at('run: "bun run build"'));
    expect(at('run: "bun run build"')).toBeLessThan(at('Assert only approved content ships'));
    expect(at('Assert no legacy URL is lost')).toBeLessThan(at('Assert the canonical host'));
  });

  test('route_mode defaults to none for an intake site with a host, and to custom_domain otherwise', () => {
    const mode = (given: Record<string, unknown>) => resolveAnswers(kit, given, false).answers.route_mode;
    expect(mode({ site_host: 'www.example.com' })).toBe('custom_domain');
    expect(mode({ site_host: 'www.example.com', intake: 'new' })).toBe('none');
    expect(mode({ site_host: 'www.example.com', intake: 'rebuild', legacy_url: 'https://www.example.com' })).toBe('none');
  });

  test('legacy_url is required for a rebuild and must be an origin', () => {
    expect(() => resolveAnswers(kit, { intake: 'rebuild' }, false)).toThrow();
    expect(() => resolveAnswers(kit, { intake: 'rebuild', legacy_url: 'https://www.example.com/blog' }, false)).toThrow();
    expect(resolveAnswers(kit, { intake: 'rebuild', legacy_url: 'https://www.example.com' }, false).answers.legacy_url).toBe('https://www.example.com');
  });
});

// ---------------------------------------------------------------------------
// Parity gate
// ---------------------------------------------------------------------------

const MAP_HEAD = '# URL map\n\n| legacy | status | action | target | decision | last seen |\n|---|---|---|---|---|---|\n';
const mapRow = (legacy: string, action: string, target = '', decision = '', status = '200') => `| \`${legacy}\` | ${status} | ${action} | ${target ? `\`${target}\`` : ''} | ${decision} | 2026-09-30 |\n`;
const urls = (list: object[]) => JSON.stringify({ origin: 'https://www.example.com', capturedAt: '2026-09-30T00:00:00Z', kitVersion: '9.9.9', urls: list }, null, 2);
const DECISIONS_HEAD = '# Decisions\n\n| id | question | status | answer | default if open | blocks |\n|---|---|---|---|---|---|\n';
const DECISIONS = `${DECISIONS_HEAD}| 7 | Drop the gone page | answered | Dropped by the owner. | | nothing |\n| 8 | Rename the old page | answered | Renamed. | | nothing |\n| 9 | Drop the about form | answered | Dropped. | | nothing |\n| 10 | Rename the team page | open | | | nothing |\n`;
const urlsWith = (list: object[], crawl: object) => JSON.stringify({ origin: 'https://www.example.com', capturedAt: '2026-09-30T00:00:00Z', kitVersion: '9.9.9', crawl, urls: list }, null, 2);
const REDIRECTS_NO_SLASH = '/old /new/ 301\n/old/ /new/ 301\n/sitemap.xml /sitemap-index.xml 301\n/keystatic/:section /keystatic/ 200\n';
// The kept unslashed /about-us gets its explicit 301, so html_handling's 307 never answers it.
const REDIRECTS = `/about-us /about-us/ 301\n${REDIRECTS_NO_SLASH}`;
const FEATURES_HEAD = '| form | route | fields | required | delivers to | file inputs | replaces |\n|---|---|---|---|---|---|---|\n';

function parityBase(): Record<string, string | null> {
  return {
    'audit/urls.json': urls([
      { path: '/', kind: 'page', status: 200, title: 'Home title', h1: [HOME_COPY], forms: [] },
      { path: '/about-us', kind: 'page', status: 200, title: 'About', h1: ['About'], forms: [{ index: 0, method: 'POST', postsTo: 'third-party', postsToHost: 'api.web3forms.com' }] },
      { path: '/old', kind: 'page', status: 200, title: 'Old', h1: ['Old'], forms: [] },
      { path: '/gone-page', kind: 'page', status: 200, title: 'Gone', h1: ['Gone'], forms: [] },
      { path: '/sitemap.xml', kind: 'sitemap', status: 200 },
      { path: '/missing', kind: 'error', status: 404 },
    ]),
    'audit/url-map.md': MAP_HEAD + mapRow('/', 'keep', '/') + mapRow('/about-us', 'keep', '/about-us/') + mapRow('/gone-page', 'gone', '', '7') + mapRow('/old', 'redirect', '/new/', '8') + mapRow('/sitemap.xml', 'redirect', '/sitemap-index.xml', 'kit:sitemap'),
    'public/_redirects': REDIRECTS,
    'docs/decisions.md': DECISIONS,
    'spec/features.md': `${FEATURES_HEAD}| contact | /about-us/ | name, email | name, email | inbox | no | /about-us#0 |\n`,
    'dist/index.html': html('Home title', 'd', `<h1>${HOME_COPY}</h1>`),
    'dist/about-us/index.html': html('About', 'd', '<h1>About</h1>'),
    'dist/new/index.html': html('New', 'd', '<h1>New</h1>'),
    'dist/sitemap-index.xml': '<sitemapindex/>',
  };
}

function paritySite(edit: Record<string, string | null> = {}): string {
  const dir = siteFrom({ intake: 'rebuild', legacy_url: 'https://www.example.com' });
  put(dir, { ...parityBase(), ...edit });
  return dir;
}
const parity = (dir: string, ...args: string[]) => run(dir, 'check-parity.mjs', ...args);

const pcases: { name: string; check: string; edit: Record<string, string | null>; args?: string[]; fails: boolean | 'production' }[] = [
  { name: 'audit/url-map.md missing', check: 'audit-present', edit: { 'audit/url-map.md': null }, fails: true },
  { name: 'audit/urls.json missing', check: 'audit-present', edit: { 'audit/urls.json': null }, fails: 'production' },
  { name: 'audit/urls.json does not parse', check: 'audit-present', edit: { 'audit/urls.json': '{ nope' }, fails: true },
  { name: 'a row with four cells', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']! + '| `/short` | 200 | gone | 7 |\n' }, fails: true },
  { name: 'a path without backticks', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']! + '| /plain | 200 | gone | | 7 | 2026-09-30 |\n' }, fails: true },
  { name: 'unknown action', check: 'map-rows', edit: { 'audit/url-map.md': MAP_HEAD + mapRow('/old', 'moved', '/new/') }, fails: true },
  { name: 'redirect with an unslashed page target', check: 'map-rows', edit: { 'audit/url-map.md': MAP_HEAD + mapRow('/old', 'redirect', '/new') }, fails: true },
  { name: 'gone without a decision', check: 'map-rows', edit: { 'audit/url-map.md': MAP_HEAD + mapRow('/gone-page', 'gone') }, fails: true },
  { name: 'duplicate legacy path', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']! + mapRow('/old', 'redirect', '/new/', '8') }, fails: true },
  { name: 'audited page with no row', check: 'map-complete', edit: { 'audit/urls.json': urls([{ path: '/', kind: 'page', status: 200 }, { path: '/about-us', kind: 'page', status: 200 }, { path: '/old', kind: 'page', status: 200 }, { path: '/gone-page', kind: 'page', status: 200 }, { path: '/sitemap.xml', kind: 'sitemap', status: 200 }, { path: '/brand-new', kind: 'page', status: 200 }]) }, fails: true },
  { name: 'redirect target is itself redirected', check: 'redirect-chain', edit: { 'public/_redirects': REDIRECTS + '/new/ /newer/ 301\n' }, fails: true },
  { name: 'a splat catches a legacy path', check: 'splat-covers-legacy', edit: { 'public/_redirects': REDIRECTS + '/gone-*  / 301\n' }, fails: true },
  { name: 'a placeholder rule catches a legacy path', check: 'splat-covers-legacy', edit: { 'public/_redirects': REDIRECTS + '/:page /new/ 301\n' }, fails: true },
  { name: 'pending row', check: 'pending', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']!.replace(mapRow('/old', 'redirect', '/new/', '8'), mapRow('/old', 'pending')) }, fails: 'production' },
  { name: 'redirect row without its rules', check: 'redirect-rule', edit: { 'public/_redirects': '/sitemap.xml /sitemap-index.xml 301\n' }, fails: 'production' },
  { name: 'redirect rule with the wrong status', check: 'redirect-rule', edit: { 'public/_redirects': REDIRECTS.replace('/old /new/ 301', '/old /new/ 302') }, fails: 'production' },
  { name: 'only one slash form has a rule', check: 'redirect-rule', edit: { 'public/_redirects': REDIRECTS.replace('/old/ /new/ 301\n', '') }, fails: 'production' },
  { name: 'a redirect source is a built page', check: 'shadowed', edit: { 'public/_redirects': REDIRECTS + '/about-us/ /new/ 301\n' }, args: ['--dist'], fails: true },
  { name: 'a gone path is built', check: 'gone-served', edit: { 'dist/gone-page/index.html': html('Gone', 'd', 'Gone') }, args: ['--dist'], fails: true },
  { name: 'a kept target is not built', check: 'keep-built', edit: { 'dist/about-us/index.html': null }, args: ['--dist'], fails: 'production' },
  { name: 'a redirect target is not built', check: 'target-built', edit: { 'dist/new/index.html': null }, args: ['--dist'], fails: 'production' },
  { name: 'an audited form has no features row', check: 'forms', edit: { 'spec/features.md': FEATURES_HEAD }, args: ['--dist'], fails: 'production' },
  { name: 'a dropped form cites a decision that does not exist', check: 'forms', edit: { 'spec/features.md': `${FEATURES_HEAD}| contact | /about-us/ | name | name | inbox | no | dropped: 999 (/about-us#0) |\n` }, args: ['--dist'], fails: 'production' },
  { name: 'a dropped form cites an unanswered decision', check: 'forms', edit: { 'spec/features.md': `${FEATURES_HEAD}| contact | /about-us/ | name | name | inbox | no | dropped: 10 (/about-us#0) |\n` }, args: ['--dist'], fails: 'production' },
  { name: 'a gone row cites a decision that does not exist', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']!.replace(mapRow('/gone-page', 'gone', '', '7'), mapRow('/gone-page', 'gone', '', '999')) }, fails: true },
  { name: 'a gone row cites an unanswered decision', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']!.replace(mapRow('/gone-page', 'gone', '', '7'), mapRow('/gone-page', 'gone', '', '10')) }, fails: true },
  { name: 'a renaming redirect has no decision', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']!.replace(mapRow('/old', 'redirect', '/new/', '8'), mapRow('/old', 'redirect', '/new/')) }, fails: true },
  { name: 'a renaming redirect cites a decision that does not exist', check: 'map-rows', edit: { 'audit/url-map.md': parityBase()['audit/url-map.md']!.replace(mapRow('/old', 'redirect', '/new/', '8'), mapRow('/old', 'redirect', '/new/', '24')) }, fails: true },
  { name: 'decisions.md is missing', check: 'map-rows', edit: { 'docs/decisions.md': null }, fails: true },
  { name: 'a kept page was never fetched', check: 'unfetched', edit: { 'audit/urls.json': (() => { const j = JSON.parse(parityBase()['audit/urls.json']!); j.urls.find((u: { path: string }) => u.path === '/about-us').fetched = false; return JSON.stringify(j); })() }, fails: 'production' },
  { name: 'a kept unslashed path has no 301 to its slashed form', check: 'slash-301', edit: { 'public/_redirects': REDIRECTS_NO_SLASH }, fails: 'production' },
  { name: 'the crawl was truncated with a non-collection page unfetched', check: 'audit-truncated', edit: { 'audit/urls.json': urlsWith([{ path: '/', kind: 'page', status: 200, fetched: true }, { path: '/goals', kind: 'page', status: null, fetched: false }], { truncated: true }), 'audit/url-map.md': MAP_HEAD + mapRow('/', 'keep', '/') + mapRow('/goals', 'pending', '', 'kit:unfetched', '-'), 'public/_redirects': '/keystatic/:section /keystatic/ 200\n' }, fails: 'production' },
];

describe('check-parity', () => {
  test('a gone path that only the build redirects is reported, and stops nothing', () => {
    const { code, out } = parity(paritySite({ 'dist/_redirects': `${REDIRECTS}/gone-page/ /new/ 301\n` }), '--dist', '--production');
    expect(out).toContain('[gone-redirected] Paths marked gone that the build redirects: /gone-page.');
    expect(code).toBe(0);
  });

  // The gate and `astro-kit audit` read url-map.md with separate code: a row that only one of them accepts loses its decision.
  test('reads the same rows as astro-kit audit', async () => {
    const gate = await import(join(paritySite(), 'scripts/check-parity.mjs'));
    const lines = {
      read: [
        '| `/full` | 200 | keep | `/full/` | | 2026-09-30 |',
        '| `/no-last-seen` | 200 | gone | | D7 |',
        '| `/empty-last-seen` | 200 | gone | | D7 | |',
        '| `/no-closing-bar` | 200 | gone | | D7',
        '  |`/spacing`|-|pending|||',
        '| `/extra-cell` | 200 | gone | | D7 | 2026-09-30 | a note |',
        '| `/old\\|x` | 200 | gone | | D7, see a \\| b | 2026-09-30 |',
        '| `/plain-target` | 200 | redirect | /new/ | D8 | 2026-09-30 |',
        '| `/windows` | 200 | gone | | D7 | 2026-09-30 |\r',
        '',
        '| `/after-a-blank-line` | 200 | gone | | D7 | 2026-09-30 |',
        '| `/ticks` | 200 | gone | | `D7` and `D8` | 2026-09-30 |',
      ],
      bad: ['| `/four-cells` | 200 | gone | D7 |', '| /no-backticks | 200 | gone | | D7 | 2026-09-30 |', '| `/raw|bar` | 200 | gone | | D7 | 2026-09-30 |', '| `/path` and a note | 200 | gone | | D7 | 2026-09-30 |'],
      prose: ['', 'Some prose with a | in it.', '', '| action | meaning |', '|---|---|', '| `gone` | dropped |'],
    };
    const text = MAP_HEAD + [...lines.read, ...lines.bad, ...lines.prose].join('\n');
    const site = gate.parseUrlMap(text);
    const cli = parseUrlMap(text);
    expect(site.rows.map(({ seen, ...r }: Record<string, string>) => ({ ...r, lastSeen: seen }))).toEqual(cli.rows);
    expect(site.bad).toEqual(cli.bad);
    expect(cli.rows).toHaveLength(lines.read.filter(Boolean).length);
    expect(cli.bad).toHaveLength(lines.bad.length);
  });

  test('the clean fixture passes, with and without --production', () => {
    const dir = paritySite();
    for (const args of [[], ['--dist'], ['--dist', '--production']]) {
      const r = parity(dir, ...args);
      expect(r.out).toContain('0 failing');
      expect(r.code).toBe(0);
    }
  });

  for (const c of pcases) {
    test(`${c.check}: ${c.name}`, () => {
      const dir = paritySite(c.edit);
      const args = c.args ?? [];
      const plain = parity(dir, ...args);
      expect(plain.out).toContain(`[${c.check}]`);
      expect(plain.code).toBe(c.fails === true ? 1 : 0);
      const prod = parity(dir, ...args, '--production');
      expect(prod.out).toContain(`[${c.check}]`);
      expect(prod.code).toBe(1);
    });
  }

  const unfetchedUrls = (decision: string, extra: object = {}) => ({
    'audit/urls.json': urlsWith([{ path: '/', kind: 'page', status: 200, fetched: true }, { path: '/goals', kind: 'page', status: null, fetched: false }], extra),
    'audit/url-map.md': MAP_HEAD + mapRow('/', 'keep', '/') + mapRow('/goals', 'keep', '/goals/', decision, '-'),
    'public/_redirects': '/keystatic/:section /keystatic/ 200\n',
    'spec/features.md': FEATURES_HEAD,
    'dist/goals/index.html': html('Goals', 'd', '<h1>Goals</h1>'),
  });

  test('an unfetched kept page is cleared by an answered decision id or by the collection-sample marker', () => {
    expect(parity(paritySite(unfetchedUrls('')), '--production').out).toContain('[unfetched]');
    expect(parity(paritySite(unfetchedUrls('kit:unfetched')), '--production').out).toContain('[unfetched]');
    for (const decision of ['8', 'D8', 'kit:collection-sample']) {
      const r = parity(paritySite(unfetchedUrls(decision)), '--dist', '--production');
      expect(r.out).not.toContain('[unfetched]');
    }
    expect(parity(paritySite(unfetchedUrls('999')), '--production').out).toContain('[unfetched]');
  });

  test('a truncated crawl with only sampled collection pages unfetched is not audit-truncated', () => {
    const edit = unfetchedUrls('kit:collection-sample', { truncated: true });
    const r = parity(paritySite(edit), '--dist', '--production');
    expect(r.out).not.toContain('[audit-truncated]');
    expect(r.out).not.toContain('[unfetched]');
    const cleared = unfetchedUrls('8', { truncated: true });
    expect(parity(paritySite(cleared), '--production').out).toContain('[audit-truncated]');
  });

  test('a features row naming a form group covers the same form on every page', () => {
    const j = JSON.parse(parityBase()['audit/urls.json']!);
    const shared = { method: 'post', postsTo: 'third-party', postsToHost: 'list.example.net', group: '/#0' };
    j.urls.find((u: { path: string }) => u.path === '/').forms = [{ index: 0, ...shared }];
    j.urls.find((u: { path: string }) => u.path === '/about-us').forms = [{ index: 0, ...shared }];
    const dir = paritySite({ 'audit/urls.json': JSON.stringify(j), 'spec/features.md': `${FEATURES_HEAD}| newsletter | all | email | email | list | no | /#0 |\n` });
    expect(parity(dir, '--dist', '--production').out).not.toContain('[forms]');
  });

  test('a dropped form with a decision id is accepted', () => {
    const dir = paritySite({ 'spec/features.md': `${FEATURES_HEAD}| contact | /about-us/ | name | name | inbox | no | dropped: 9 (/about-us#0) |\n` });
    expect(parity(dir, '--dist', '--production').code).toBe(0);
  });

  test('redirect-rule prints the missing rules as a paste-ready block', () => {
    const r = parity(paritySite({ 'public/_redirects': '/keystatic/:section /keystatic/ 200\n' }), '--production');
    expect(r.out).toContain('Paste above the Keystatic block in public/_redirects (it must stay last):');
    expect(r.out).toMatch(/\/old\s+\/new\/\s+301/);
    expect(r.out).toMatch(/\/old\/\s+\/new\/\s+301/);
    expect(r.out).toMatch(/\/sitemap\.xml\s+\/sitemap-index\.xml\s+301/);
  });

  test('an explicit unslashed rule for a built page is not shadowing it', () => {
    const dir = paritySite({ 'public/_redirects': REDIRECTS + '/about-us /about-us/ 301\n' });
    const r = parity(dir, '--dist', '--production');
    expect(r.out).not.toContain('[shadowed]');
    expect(r.code).toBe(0);
  });

  test('h1-title is only reported', () => {
    const dir = paritySite({ 'dist/index.html': html('Another title', 'd', '<h1>Another heading</h1>') });
    const r = parity(dir, '--dist', '--production');
    expect(r.out).toContain('[h1-title]');
    expect(r.code).toBe(0);
  });

  test('slash-301 prints the missing unslashed rules in the paste block', () => {
    const r = parity(paritySite({ 'public/_redirects': REDIRECTS_NO_SLASH }), '--production');
    expect(r.out).toContain('[slash-301] 1 kept legacy paths have no trailing slash and no exact 301 to their target: /about-us.');
    expect(r.out).toMatch(/Paste above the Keystatic block[\s\S]*\n\/about-us\s+\/about-us\/\s+301/);
    expect(r.out).not.toContain('[slash-307]');
  });

  test('unmapped-route reports a built route no url-map row keeps or redirects to', () => {
    const r = parity(paritySite({ 'dist/brand-new/index.html': html('New page', 'd', '<h1>New page</h1>') }), '--dist', '--production');
    expect(r.out).toContain('[unmapped-route] Built routes that no url-map row keeps or redirects to: /brand-new/.');
    expect(r.code).toBe(0);
    expect(parity(paritySite(), '--dist').out).not.toContain('[unmapped-route]');
  });

  describe('the head of the old site', () => {
    const CODE = '<meta name="google-site-verification" content="code-1">';
    const ICON = '<link rel="icon" href="/i.png" sizes="192x192">';
    const share = (src: string) => `<meta property="og:image" content="${src}">`;
    const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify({ '@graph': [o] })}</script>`;
    const org = (o: object = {}) => ld({ '@type': 'Organization', ...o });
    const post = (o: object = {}) => ld({ '@type': 'BlogPosting', image: '/p.jpg', datePublished: '2026-01-02T08:00:00+07:00', author: { '@type': 'Person', image: '/me.png' }, ...o });
    const PHOTO = share('https://www.example.com/photo.jpg');
    const OLD_HOME = CODE + '<meta content="code-2" name="msvalidate.01">' + ICON + org({ logo: { '@id': '#logo', url: '/l.png' }, image: { '@id': '#logo' } });
    const NEW_HOME = CODE + '<meta name="msvalidate.01" content="code-2">' + ICON + org({ logo: '/l.png' });
    const doc = (title: string, h1: string, head: string) => html(title, 'd', `<h1>${h1}</h1>`).replace('</head>', `${head}</head>`);
    /** Heads of the old and the new `/` and `/about-us`, over the clean fixture. */
    const heads = (oldHome: string, newHome: string, oldAbout = '', newAbout = '', decision = '') => {
      const base = parityBase();
      const j = JSON.parse(base['audit/urls.json']!);
      j.urls.find((u: { path: string }) => u.path === '/').html = 'live/index.html';
      j.urls.find((u: { path: string }) => u.path === '/about-us').html = 'live/about-us.html';
      return paritySite({
        'audit/urls.json': JSON.stringify(j),
        'audit/live/index.html': doc('Home title', HOME_COPY, oldHome),
        'audit/live/about-us.html': doc('About', 'About', oldAbout),
        'dist/index.html': doc('Home title', HOME_COPY, newHome),
        'dist/about-us/index.html': doc('About', 'About', newAbout),
        'docs/decisions.md': DECISIONS + decision,
      });
    };
    const strict = (dir: string) => parity(dir, '--dist', '--production');

    test('an old site with none of the tags asks for nothing', () => {
      const r = strict(heads('', ''));
      expect(r.out).toContain('0 failing');
      expect(r.code).toBe(0);
    });

    test('a head carried over in full passes; an avatar and a logo used as image are not a photo', () => {
      const noAvatar = post({ author: { '@type': 'Person' } });
      const r = strict(heads(OLD_HOME, NEW_HOME, PHOTO + post(), share('https://new.example.com/_astro/p.webp') + noAvatar));
      expect(r.out).toContain('0 failing');
      expect(r.code).toBe(0);
    });

    const lost: [string, string, string, string, string, string, string][] = [
      ['a code that is gone', 'verification', '<meta name="msvalidate.01" content="code-2">', OLD_HOME, NEW_HOME.replace('code-2', 'other'), '', ''],
      ['a code only in a comment', 'verification', 'content="code-1"', OLD_HOME, NEW_HOME.replace(CODE, `<!-- ${CODE} -->`), '', ''],
      ['a code only an inner page had', 'verification', 'content="code-1"', '', '', CODE, ''],
      ['a favicon.ico of any size in place of the large icon', 'large-icon', '96px', OLD_HOME, NEW_HOME.replace(ICON, '<link rel="icon" href="/favicon.ico" sizes="any">'), '', ''],
      ['a missing logo', 'structured-data', 'logo /', OLD_HOME, NEW_HOME.replace('"logo"', '"nologo"'), '', ''],
      ['a generated text card', 'share-image', '/about-us', '', '', PHOTO, share('https://new.example.com/open-graph/about-us.png')],
      ['no share image', 'share-image', '/about-us', '', '', PHOTO, ''],
      ['a missing photo', 'structured-data', 'Article.image /about-us', '', '', post(), post({ image: undefined })],
      ['a missing photo while the organisation has one', 'structured-data', ': Article.image /about-us.', '', '', post(), post({ image: undefined }) + org({ image: '/office.jpg' })],
      ['a missing organisation photo while the article has one', 'structured-data', ': Organization.image /about-us.', '', '', post() + org({ image: '/office.jpg' }), post() + org()],
      ['a missing publish time while the page node has one', 'structured-data', 'Article.datePublished /about-us', '', '', post(), post({ datePublished: undefined }) + ld({ '@type': 'WebPage', datePublished: '2026-01-02T08:00:00+07:00' })],
      ['a brand logo in place of the site logo', 'structured-data', 'logo /', OLD_HOME, NEW_HOME.replace('"logo"', '"nologo"') + ld({ '@type': 'Brand', logo: '/b.png' }), '', ''],
      ['JSON-LD only in a comment', 'structured-data', 'Article /about-us', '', '', post(), `<!-- ${post()} -->`],
      ['a code after the head', 'verification', 'content="code-1"', OLD_HOME, NEW_HOME.replace(CODE, '') + `</head><body>${CODE}`, '', ''],
      ['a code quoted in a script', 'verification', 'content="code-1"', OLD_HOME, NEW_HOME.replace(CODE, `<script>const t = '${CODE}'</script>`), '', ''],
      ['a publish time without its offset', 'structured-data', ': Article.datePublished-zone /about-us.', '', '', post(), post({ datePublished: '2026-01-02T08:00:00' })],
      ['a missing article', 'structured-data', 'Article /about-us', '', '', post(), org()],
    ];
    for (const [name, check, message, oldHome, newHome, oldAbout, newAbout] of lost) {
      test(`${check}: ${name}`, () => {
        const dir = heads(oldHome, newHome, oldAbout, newAbout);
        const plain = parity(dir, '--dist');
        expect(plain.out).toContain(`[${check}]`);
        expect(plain.out).toContain(message);
        expect(plain.code).toBe(0);
        const prod = strict(dir);
        expect(prod.out).toContain('1 failing');
        expect(prod.code).toBe(1);
      });
    }

    test('an answered decision naming each loss waives it, an open one does not', () => {
      const names = ['code-1', 'code-2', 'large-icon /', 'logo /', 'share-image /about*', 'Article /about-us', 'Article.image /about-us', 'Article.datePublished /*', 'Article.datePublished-zone /*'].map((w) => `\`dropped: ${w}\``).join(' ');
      const row = (answer: string) => `| 11 | Drop ${names} | x | ${answer} | | nothing |\n`;
      expect(strict(heads(OLD_HOME, '', PHOTO + post(), '', row('Yes.'))).code).toBe(0);
      expect(strict(heads(OLD_HOME, '', PHOTO + post(), '', row(''))).out).toContain('4 failing');
    });

    test('an article label or a FAQ that a plugin added is not asked back', () => {
      expect(strict(heads(post(), '')).out).toContain('0 failing');
      expect(strict(heads('', '', ld({ '@type': 'FAQPage' }), '')).out).toContain('0 failing');
    });

    test('a decision that names a code without dropping it waives nothing', () => {
      const r = strict(heads(CODE, '', '', '', '| 11 | Codes to keep | x | Keep `code-1`. | | nothing |\n'));
      expect(r.out).toContain('[verification]');
    });

    test('a page moved to a new path is compared, pages merged into one are not', () => {
      const j = (paths: string[]) => {
        const f = JSON.parse(parityBase()['audit/urls.json']!);
        for (const u of f.urls) if (paths.includes(u.path)) u.html = 'live/old.html';
        return JSON.stringify(f);
      };
      const files = { 'audit/live/old.html': doc('Old', 'Old', PHOTO), 'dist/new/index.html': doc('New', 'New', '') };
      expect(strict(paritySite({ ...files, 'audit/urls.json': j(['/old']) })).out).toContain('generated text card or missing: /old.');
      const map = parityBase()['audit/url-map.md']!.replace(mapRow('/gone-page', 'gone', '', '7'), mapRow('/gone-page', 'redirect', '/new/', '7'));
      const redirects = `/gone-page /new/ 301\n/gone-page/ /new/ 301\n${REDIRECTS}`;
      expect(strict(paritySite({ ...files, 'audit/urls.json': j(['/old', '/gone-page']), 'audit/url-map.md': map, 'public/_redirects': redirects })).out).toContain('0 failing');
    });

    test('legacy-head: a missing audit/live file is reported, not skipped', () => {
      const dir = heads(OLD_HOME, NEW_HOME);
      rmSync(join(dir, 'audit/live/index.html'));
      const r = strict(dir);
      expect(r.out).toContain('[legacy-head]');
      expect(r.code).toBe(1);
    });
  });

  describe('a mapped page that is not built, but redirected', () => {
    // An editor moved /about-us/ in the admin: the page is not in dist/, and the build put `rules` in dist/_redirects.
    const moved = (rules: string, edit: Record<string, string | null> = {}) =>
      parity(paritySite({ 'dist/about-us/index.html': null, 'dist/_redirects': `${rules}\n${REDIRECTS}`, ...edit }), '--dist', '--production');

    // The old site used /about-us/, so no rule in public/_redirects covers /about-us.
    const SLASHED = {
      'audit/urls.json': parityBase()['audit/urls.json']!.replace('"/about-us"', '"/about-us/"'),
      'audit/url-map.md': parityBase()['audit/url-map.md']!.replace('`/about-us`', '`/about-us/`'),
      'spec/features.md': parityBase()['spec/features.md']!.replace('/about-us#0', '/about-us/#0'),
    };

    const passes: [string, string, Record<string, string | null>?][] = [
      ['a renamed page', '/about-us/ /new/ 301'],
      ['an archived page, sent on for now', '/about-us/ /new/ 302'],
      ['both slash forms', '/about-us/ /new/ 301\n/about-us /new/ 301'],
      ['a page moved twice', '/about-us/ /team/ 301\n/team/ /new/ 301'],
      ['a part of a page', '/about-us/ /new/#team 301'],
      ['its own host, to a built page', '/about-us/ https://www.example.com/new/ 301'],
      ['another site', '/about-us/ https://booking.example.org/ 301'],
      ['both forms of a page the old site had with a slash', '/about-us/ /new/ 301\n/about-us /new/ 301', { ...SLASHED, 'public/_redirects': REDIRECTS_NO_SLASH }],
      ['the target of a redirect row', '/new/ /about-us/ 301\n/new /about-us/ 301', { 'dist/about-us/index.html': html('About', 'd', '<h1>About</h1>'), 'dist/new/index.html': null }],
    ];
    for (const [name, rules, edit] of passes) {
      test(`passes: ${name}`, () => {
        const r = moved(rules, edit);
        expect(r.out).toContain('[moved]');
        expect(r.code, r.out).toBe(0);
      });
    }

    const fails: [string, string, string, Record<string, string | null>?][] = [
      ['a page that does not exist', '/about-us/ /nowhere/ 301', '/about-us/ leads to /nowhere/, which is not built'],
      ['a missing page of the own host', '/about-us/ https://www.example.com/nowhere/ 301', '/about-us/ leads to /nowhere/, which is not built'],
      ['a missing page of the own host without www', '/about-us/ https://example.com/nowhere/ 301', '/about-us/ leads to /nowhere/, which is not built'],
      ['a missing page of the new host', '/about-us/ https://new.example.net/nowhere/ 301', '/about-us/ leads to /nowhere/, which is not built', { 'dist/index.html': html('Home title', 'd', `<link rel="canonical" href="https://new.example.net/"><h1>${HOME_COPY}</h1>`) }],
      ['an address that cannot be read', '/about-us/ https:// 301', '/about-us/ leads to https://, which is neither a path nor an https:// address'],
      ['a loop', '/about-us/ /new/ 301\n/new/ /about-us/ 301', '/about-us/ is redirected in a loop'],
      ['a loop through the own host', '/about-us/ https://www.example.com/about-us/ 301', '/about-us/ is redirected in a loop'],
      ['a loop through the other slash form', '/about-us/ /about-us 301', '/about-us/ is redirected in a loop'],
      ['a pattern rule', '/about-*  /new/ 301', '/about-us/ meets the rule /about-*, which is not an exact redirect'],
      ['a rewrite', '/about-us/ /new/ 200', '/about-us/ meets the rule /about-us/, which is not an exact redirect'],
      ['a rule of a developer', '/about-us/ /new/ 301\n/about-us /new/ 301', '/about-us/ is redirected in public/_redirects, not by the build, so it needs a decision', { ...SLASHED, 'public/_redirects': `/about-us/ /new/ 301\n/about-us /new/ 301\n${REDIRECTS_NO_SLASH}` }],
      ['only one slash form', '', '/about-us has no redirect', { ...SLASHED, 'public/_redirects': REDIRECTS_NO_SLASH, 'dist/_redirects': `/about-us/ /new/ 301\n${REDIRECTS_NO_SLASH}` }],
      ['a target that a pattern rule sends on', '/about-us/ /new/ 301\n/new/* / 301', '/about-us/ meets the rule /new/*, which is not an exact redirect'],
      ['a protocol-relative address', '/about-us/ //example.org/ 301', '/about-us/ leads to //example.org/, which is neither a path nor an https:// address'],
    ];
    for (const [name, rules, reason, edit] of fails) {
      test(`fails: ${name}`, () => {
        const r = moved(rules, edit);
        expect(r.out).toContain('[keep-built]');
        expect(r.out).toContain(`(${reason})`);
        expect(r.out).not.toContain('[moved]');
        expect(r.out).toContain('1 failing');
        expect(r.code).toBe(1);
      });
    }

    test('says that a page of another site was not checked', () => {
      expect(moved('/about-us/ https://booking.example.org/ 301').out).toContain('/about-us/ to https://booking.example.org/ (another site, not checked)');
    });

    test('fails: a redirect row whose target loops, with the reason', () => {
      const r = moved('/new/ /about-us/ 301\n/about-us/ /new/ 301', { 'dist/new/index.html': null });
      expect(r.out).toContain('[target-built]');
      expect(r.out).toContain('/old (/new/ is redirected in a loop)');
    });
  });

  test('the Keystatic fallback is not a splat failure', () => {
    expect(parity(paritySite()).out).not.toContain('[splat-covers-legacy]');
  });
});

// ---------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------

describe('doctor, intake group', () => {
  const doctor = (dir: string, answers: Record<string, unknown>) => {
    put(dir, { '.astro-kit.yml': `kit_version: v9.9.9\nanswers:\n${Object.entries(answers).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join('\n')}\n` });
    return run(dir, 'doctor.mjs');
  };

  test('a fresh new site: sitemap, pages and the launch mode are reported', () => {
    const dir = siteFrom({ intake: 'new' });
    const r = doctor(dir, { intake: 'new', route_mode: 'none' });
    expect(r.out).toContain('sitemap-approved');
    expect(r.out).toMatch(/pages-approved\s+2 of 2 page routes are not approved \(2 draft\)/);
    expect(r.out).toContain('route-mode');
    expect(r.out).not.toContain('url-map-pending');
  });

  test('an approved new site with an open launch question blocks launch', () => {
    const dir = cleanSite();
    put(dir, { 'spec/questions.md': readFileSync(join(dir, 'spec/questions.md'), 'utf8') + '| Q1 | Who is the founder? | spec/content/index.md hero | launch | open | | |\n| Q2 | Opening hours? | contact form | nothing | open | | |\n' });
    const r = doctor(dir, { intake: 'new', route_mode: 'custom_domain' });
    expect(r.out).toMatch(/sitemap-approved\s+spec\/sitemap.md is approved/);
    expect(r.out).toMatch(/pages-approved\s+all 2 page routes are approved/);
    expect(r.out).toMatch(/FAIL\s+questions\s+1 open question/);
    expect(r.out).not.toContain('route-mode');
  });

  test('a rebuild reports a missing audit, pending rows and an old audit', () => {
    const dir = siteFrom({ intake: 'rebuild', legacy_url: 'https://www.example.com' });
    expect(doctor(dir, { intake: 'rebuild', legacy_url: 'https://www.example.com' }).out).toMatch(/FAIL\s+audit\s+audit\/urls.json is missing/);

    put(dir, { 'audit/urls.json': urls([]).replace('2026-09-30', '2020-01-01'), 'audit/url-map.md': MAP_HEAD + mapRow('/a', 'pending') });
    const r = doctor(dir, { intake: 'rebuild', legacy_url: 'https://www.example.com' });
    expect(r.out).toMatch(/FAIL\s+url-map-pending\s+1 url-map row/);
    expect(r.out).toContain('audit-age');
    expect(r.out).toContain('cutover not done');
  });

  test('intake none has no intake group', () => {
    const dir = siteFrom({});
    put(dir, { '.astro-kit.yml': 'kit_version: v9.9.9\nanswers:\n  intake: "none"\n' });
    expect(run(dir, 'doctor.mjs').out).not.toContain('sitemap-approved');
  });
});
