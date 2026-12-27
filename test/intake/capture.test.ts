import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAudit } from '../../src/intake/audit.ts';
import { captureUrls, type TokensFile } from '../../src/intake/capture.ts';
import { dismissConsent, withBrowser, withPage } from '../../src/intake/browser.ts';
import { HostPool } from '../../src/intake/polite.ts';
import { hasChromium, startFixture, type Fixture } from './fixture-server.ts';

let fx: Fixture;
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'astro-kit-capture-'));
  dirs.push(d);
  return d;
};
const quiet = () => {};

beforeAll(() => {
  fx = startFixture();
});
afterAll(() => {
  fx.stop();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe.skipIf(!hasChromium)('capture (headless Chromium)', () => {
  test('writes screenshots, tokens, tokens.md and provenance, and measures the page', async () => {
    const out = tmp();
    const res = await withBrowser((b) =>
      captureUrls(b, { urls: [`${fx.origin}/`, `${fx.origin}/private/secret`, `${fx.origin}/wp-admin/x`], dirFor: () => out, widths: [390, 1440], screens: true, dismiss: true, pool: new HostPool(0), cwd: out, log: quiet }),
    );
    expect(res.captured.map((c) => c.page)).toEqual(['index']);
    expect(res.skipped.map((s) => s.url).sort()).toEqual([`${fx.origin}/private/secret`, `${fx.origin}/wp-admin/x`].sort());
    expect(fx.hits.some((h) => h.path === '/private/secret' || h.path.startsWith('/wp-admin'))).toBe(false);
    expect(readdirSync(out).sort()).toEqual(['capture.json', 'index.tokens.json', 'index@1440.jpg', 'index@390.jpg', 'tokens.md']);
    for (const w of [390, 1440]) {
      const jpg = readFileSync(join(out, `index@${w}.jpg`));
      expect([jpg[0], jpg[1]]).toEqual([0xff, 0xd8]);
    }

    const t = JSON.parse(readFileSync(join(out, 'index.tokens.json'), 'utf8')) as TokensFile;
    expect(t).toMatchObject({ url: `${fx.origin}/`, path: '/' });
    expect(t.browser).toMatch(/^Chromium /);
    expect(Object.keys(t.widths)).toEqual(['390', '1440']);
    const wide = t.widths['1440'];
    const narrow = t.widths['390'];
    expect(wide.meta).toMatchObject({ title: 'Fixture Studio | Home', description: 'A fixture site for the astro-kit tests.', lang: 'en', themeColor: '#f9423a' });
    expect(wide.outline.map((h) => `${h.level} ${h.text}`)).toEqual(['1 Fixture Studio', '2 What we do', '2 How we work']);
    expect(wide.background).toBe('#f2f2f3');
    expect(wide.type.body).toMatchObject({ size: 16, color: '#1d1f20', family: 'Fixture Sans' });
    expect(wide.type.h1?.size).toBe(56);
    expect(narrow.type.h1?.size).toBe(36);
    expect(wide.type.h2?.size).toBe(32);
    expect(wide.type.button).toMatchObject({ color: '#ffffff' });
    expect(wide.buttons[0]).toMatchObject({ text: 'Talk to us', background: '#f9423a', color: '#ffffff', paddingY: 12, paddingX: 24 });
    const accent = wide.colors.find((c) => c.hex === '#f9423a');
    expect(accent).toMatchObject({ alpha: 1, props: ['background-color'] });
    expect(accent!.contrastOnBackground).toBeGreaterThan(3);
    expect(wide.colors.find((c) => c.hex === '#1d1f20')!.contrastOnBackground).toBeGreaterThan(12);
    expect(wide.fonts[0]).toMatchObject({ family: 'Fixture Sans', source: 'self-hosted', href: `${fx.origin}/fonts/fixture.woff2` });
    expect(wide.typeScale.map((s) => s.size)).toEqual(expect.arrayContaining([16, 32, 56]));
    expect(wide.spacing.containerMaxWidth[0]).toMatchObject({ value: 1120 });
    expect(wide.spacing.sectionPaddingY[0]).toMatchObject({ value: 96 });
    expect(wide.spacing.gap[0]).toMatchObject({ value: 24 });
    expect(wide.radius.map((r) => r.value)).toEqual(['8px']);
    expect(wide.links.decoration).toBe('underline');

    const md = readFileSync(join(out, 'tokens.md'), 'utf8');
    expect(md).toContain('| token | value | source | status | used for |');
    expect(md).toMatch(/\| color-background \| #f2f2f3 \|.*index\.tokens\.json, body background at 1440 \| proposed \|/);
    expect(md).toMatch(/\| color-accent \| #f9423a \|/);
    expect(md).toMatch(/\| text-h1 \| 56px \|.*36px at 390 \| proposed \|/);
    expect(md).not.toMatch(/\| (approved|rejected) \|/);

    const prov = JSON.parse(readFileSync(join(out, 'capture.json'), 'utf8')).captures;
    expect(prov).toHaveLength(1);
    expect(prov[0].url).toBe(`${fx.origin}/`);
    expect(prov[0].userAgent).toMatch(/astro-kit\/\S+ \(\+site rebuild inventory\)$/);
    expect(prov[0].viewports).toEqual([{ width: 390, height: 900, deviceScaleFactor: 1 }, { width: 1440, height: 900, deviceScaleFactor: 1 }]);
    expect(prov[0].dismissed['1440']).toMatchObject({ text: 'Accept' });
  }, 60_000);

  test('--no-screens and --no-dismiss, and provenance is appended per run', async () => {
    const out = tmp();
    const run = () =>
      withBrowser((b) => captureUrls(b, { urls: [`${fx.origin}/about`], dirFor: () => out, widths: [390], screens: false, dismiss: false, pool: new HostPool(0), cwd: out, log: quiet }));
    await run();
    await run();
    expect(readdirSync(out).sort()).toEqual(['about.tokens.json', 'capture.json', 'tokens.md']);
    const prov = JSON.parse(readFileSync(join(out, 'capture.json'), 'utf8')).captures;
    expect(prov).toHaveLength(2);
    expect(prov[0].dismissed['390']).toBeNull();
  }, 60_000);

  test('a 404 is reported as failed, not written', async () => {
    const out = tmp();
    const res = await withBrowser((b) =>
      captureUrls(b, { urls: [`${fx.origin}/missing`], dirFor: () => out, widths: [390], screens: false, dismiss: true, pool: new HostPool(0), cwd: out, log: quiet }),
    );
    expect(res.failed).toEqual([{ url: `${fx.origin}/missing`, reason: 'HTTP 404' }]);
    expect(existsSync(join(out, 'missing.tokens.json'))).toBe(false);
  }, 60_000);

  test('audit --capture writes the same files into design/', async () => {
    const out = tmp();
    const r = await withBrowser((browser) =>
      runAudit({ origin: fx.origin, out, cwd: out, maxPages: 300, capture: 3, include: [], exclude: [], pool: new HostPool(0), browser, log: quiet }),
    );
    expect(r.captured).toBe(3);
    const files = readdirSync(join(out, 'design'));
    expect(files).toEqual(expect.arrayContaining(['index.tokens.json', 'index@390.jpg', 'index@1440.jpg', 'tokens.md', 'capture.json']));
    // '/' first, then the shallowest page of each other first segment, by depth and path.
    expect(files.filter((f) => f.endsWith('.tokens.json')).sort()).toEqual(['about.tokens.json', 'contact.tokens.json', 'index.tokens.json']);
  }, 120_000);

  test('a banner with a reject button gets the reject click; accept is only the fallback', async () => {
    const both = `<div id="cookie-banner"><button id="acc" onclick="document.body.dataset.clicked='accept'">Accept all</button><button id="rej" onclick="document.body.dataset.clicked='reject'">Reject all</button></div>`;
    const onlyAccept = `<div class="cookie-consent"><button onclick="document.body.dataset.clicked='accept'">Accept</button></div>`;
    const outside = `<button onclick="document.body.dataset.clicked='reject'">Decline</button><div class="hero"><button onclick="document.body.dataset.clicked='accept'">OK</button></div>`;
    const clicked = (html: string) =>
      withBrowser((b) =>
        withPage(b, { width: 1000 }, async (page) => {
          await page.setContent(`<html><body>${html}</body></html>`);
          const hit = await dismissConsent(page);
          return { hit, clicked: await page.evaluate(() => document.body.dataset.clicked ?? null) };
        }),
      );
    expect(await clicked(both)).toEqual({ hit: { text: 'Reject all', container: 'div#cookie-banner', kind: 'reject' }, clicked: 'reject' });
    expect(await clicked(onlyAccept)).toMatchObject({ hit: { text: 'Accept', kind: 'accept' }, clicked: 'accept' });
    expect(await clicked(outside)).toEqual({ hit: null, clicked: null });
  }, 60_000);

  test('a consent click that navigates does not kill the capture', async () => {
    const srv = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname } = new URL(req.url);
        const page = (body: string) => new Response(`<!doctype html><html lang="en"><head><title>T</title></head><body><main><h1>${pathname}</h1></main>${body}</body></html>`, { headers: { 'content-type': 'text/html' } });
        if (pathname === '/robots.txt') return new Response('', { status: 404 });
        return pathname === '/after' ? page('') : page(`<div id="cookie-banner"><button onclick="setTimeout(() => location.assign('/after'), 700)">Accept all</button></div>`);
      },
    });
    try {
      const out = tmp();
      const res = await withBrowser((b) =>
        captureUrls(b, { urls: [`http://127.0.0.1:${srv.port}/`], dirFor: () => out, widths: [390, 1440], screens: false, dismiss: true, pool: new HostPool(0), cwd: out, log: quiet }),
      );
      expect(res.failed).toEqual([]);
      expect(res.captured).toHaveLength(1);
      const prov = JSON.parse(readFileSync(join(out, 'capture.json'), 'utf8')).captures;
      expect(prov[0].dismissed['1440']).toMatchObject({ text: 'Accept all', kind: 'accept' });
    } finally {
      srv.stop(true);
    }
  }, 60_000);

  test('a root under 12px: the body size comes from the first paragraph, and the provenance says so', async () => {
    const srv = Bun.serve({
      port: 0,
      fetch(req) {
        if (new URL(req.url).pathname === '/robots.txt') return new Response('', { status: 404 });
        return new Response('<!doctype html><html lang="en" style="font-size:62.5%"><head><title>T</title><style>p{font-size:1.6rem}</style></head><body><main><h1>Small root</h1><p>Body copy at sixteen pixels.</p></main></body></html>', { headers: { 'content-type': 'text/html' } });
      },
    });
    try {
      const out = tmp();
      await withBrowser((b) => captureUrls(b, { urls: [`http://127.0.0.1:${srv.port}/`], dirFor: () => out, widths: [390], screens: false, dismiss: true, pool: new HostPool(0), cwd: out, log: quiet }));
      const t = JSON.parse(readFileSync(join(out, 'index.tokens.json'), 'utf8')) as TokensFile;
      expect(t.widths['390'].type.body?.size).toBe(16);
      const prov = JSON.parse(readFileSync(join(out, 'capture.json'), 'utf8')).captures[0];
      expect(prov.notes.join('\n')).toContain('body font-size is 10px at 390 (root 10px), under 12px; body type was read from the first visible p');
    } finally {
      srv.stop(true);
    }
  }, 60_000);

  test('an open modal is detected before the screenshot, closed by its close button, and recorded', async () => {
    const modal = (close: string) => `<div class="newsletter-modal" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#000c;z-index:50">Join our list${close}</div>`;
    const srv = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname } = new URL(req.url);
        if (pathname === '/robots.txt') return new Response('', { status: 404 });
        const close = pathname === '/closable' ? '<button aria-label="Close" onclick="this.parentElement.remove()">x</button>' : '';
        return new Response(`<!doctype html><html lang="en"><head><title>T</title></head><body><main><h1>Page</h1></main>${modal(close)}</body></html>`, { headers: { 'content-type': 'text/html' } });
      },
    });
    try {
      const out = tmp();
      const origin = `http://127.0.0.1:${srv.port}`;
      const res = await withBrowser((b) => captureUrls(b, { urls: [`${origin}/closable`, `${origin}/stuck`], dirFor: () => out, widths: [390], screens: false, dismiss: true, pool: new HostPool(0), cwd: out, log: quiet }));
      expect(res.captured).toHaveLength(2);
      const [closable, stuck] = JSON.parse(readFileSync(join(out, 'capture.json'), 'utf8')).captures;
      expect(closable.modal['390']).toEqual({ selector: 'div.newsletter-modal', closed: true });
      expect(closable.notes).toEqual([]);
      expect(stuck.modal['390']).toEqual({ selector: 'div.newsletter-modal', closed: false });
      expect(stuck.notes).toContain('an open modal (div.newsletter-modal) covers the page at 390; the screenshot shows it');
      const quietRun = tmp();
      await withBrowser((b) => captureUrls(b, { urls: [`${origin}/closable`], dirFor: () => quietRun, widths: [390], screens: false, dismiss: false, pool: new HostPool(0), cwd: quietRun, log: quiet }));
      // --no-dismiss clicks nothing, but the modal is still reported.
      expect(JSON.parse(readFileSync(join(quietRun, 'capture.json'), 'utf8')).captures[0].modal['390']).toEqual({ selector: 'div.newsletter-modal', closed: false });
    } finally {
      srv.stop(true);
    }
  }, 60_000);

  test('a host where every URL fails leaves no directory, and an existing one is left alone', async () => {
    const root = tmp();
    const made = join(root, 'spec', 'references', 'host');
    const failed = await withBrowser((b) =>
      captureUrls(b, { urls: [`${fx.origin}/missing`], dirFor: () => made, widths: [390], screens: false, dismiss: true, pool: new HostPool(0), cwd: root, log: quiet }),
    );
    expect(failed.failed).toHaveLength(1);
    expect(existsSync(made)).toBe(false);
    const kept = join(root, 'kept');
    mkdirSync(kept);
    await withBrowser((b) => captureUrls(b, { urls: [`${fx.origin}/missing`], dirFor: () => kept, widths: [390], screens: false, dismiss: true, pool: new HostPool(0), cwd: root, log: quiet }));
    expect(existsSync(kept)).toBe(true);
  }, 60_000);

  test('audit --capture n replaces a page that fails with the next candidate', async () => {
    const srv = Bun.serve({
      port: 0,
      fetch(req) {
        const { pathname, origin } = new URL(req.url);
        if (pathname === '/robots.txt') return new Response('', { status: 404 });
        if (pathname === '/sitemap.xml') return new Response(`<urlset>${['/', '/a', '/b', '/c', '/d'].map((l) => `<url><loc>${origin}${l}</loc></url>`).join('')}</urlset>`, { headers: { 'content-type': 'application/xml' } });
        // Only a browser navigation carries this header, so the crawl reads /b and the design capture does not.
        if (pathname === '/b' && req.headers.get('sec-fetch-mode') === 'navigate') return new Response('boom', { status: 500 });
        return new Response(`<!doctype html><html lang="en"><head><title>${pathname}</title></head><body><main><h1>${pathname}</h1><p>Text.</p></main></body></html>`, { headers: { 'content-type': 'text/html' } });
      },
    });
    try {
      const out = tmp();
      const r = await withBrowser((browser) =>
        runAudit({ origin: `http://127.0.0.1:${srv.port}`, out, cwd: out, maxPages: 50, capture: 3, include: [], exclude: [], pool: new HostPool(0), browser, log: quiet }),
      );
      expect(r.captureWanted).toBe(3);
      expect(r.captured).toBe(3);
      const names = readdirSync(join(out, 'design')).filter((f) => f.endsWith('.tokens.json')).sort();
      expect(names).toEqual(['a.tokens.json', 'c.tokens.json', 'index.tokens.json']);
    } finally {
      srv.stop(true);
    }
  }, 120_000);
});
