// A local static site for the intake tests: Bun.serve on a random port, never the internet.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { chromiumLaunchOptions } from '../../src/intake/browser.ts';

const SITE = join(import.meta.dir, '..', 'fixtures', 'intake', 'site');

export type Hit = { path: string; ua: string; at: number };
export type Fixture = { origin: string; hits: Hit[]; maxInFlight: () => number; stop(): void };

const FILES: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/about': ['about.html', 'text/html; charset=utf-8'],
  '/services/': ['services.html', 'text/html; charset=utf-8'],
  '/contact': ['contact.html', 'text/html; charset=utf-8'],
  '/blog/post-1': ['blog-post-1.html', 'text/html; charset=utf-8'],
  '/team': ['team.html', 'text/html; charset=utf-8'],
  '/kontak': ['kontak.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css'],
  '/robots.txt': ['robots.txt', 'text/plain'],
  '/sitemap.xml': ['sitemap.xml', 'application/xml'],
  '/sitemap-pages.xml': ['sitemap-pages.xml', 'application/xml'],
};

/** `delayMs` keeps each response open long enough for overlapping requests to be seen. */
export function startFixture(opts: { delayMs?: number } = {}): Fixture {
  const hits: Hit[] = [];
  let inFlight = 0;
  let max = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const origin = `http://${req.headers.get('host')}`;
      hits.push({ path: url.pathname + url.search, ua: req.headers.get('user-agent') ?? '', at: Date.now() });
      inFlight++;
      max = Math.max(max, inFlight);
      try {
        if (opts.delayMs) await Bun.sleep(opts.delayMs);
        const p = url.pathname;
        const file = FILES[p];
        if (file) {
          const body = readFileSync(join(SITE, file[0]), 'utf8').replaceAll('{{ORIGIN}}', origin);
          return new Response(body, { headers: { 'content-type': file[1] } });
        }
        if (p === '/old-page') return new Response(null, { status: 301, headers: { location: '/about' } });
        if (/^\/(about|team|contact|blog\/post-1|p\/\d+)\/$/.test(p)) return new Response(null, { status: 301, headers: { location: p.slice(0, -1) } });
        if (p === '/services') return new Response(null, { status: 301, headers: { location: '/services/' } });
        if (p === '/files/brochure.pdf') return new Response('%PDF-1.4 fixture', { headers: { 'content-type': 'application/pdf' } });
        const n = /^\/p\/(\d+)$/.exec(p)?.[1];
        if (n) {
          return new Response(`<!doctype html><html lang="en"><head><title>Page ${n}</title></head><body><main><h1>Page ${n}</h1><p>Generated.</p></main></body></html>`, {
            headers: { 'content-type': 'text/html' },
          });
        }
        if (p === '/private/secret' || p.startsWith('/wp-admin') || p === '/logout' || p === '/search') {
          return new Response('should never be requested', { headers: { 'content-type': 'text/html' } });
        }
        return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
      } finally {
        inFlight--;
      }
    },
  });
  return { origin: `http://127.0.0.1:${server.port}`, hits, maxInFlight: () => max, stop: () => void server.stop(true) };
}

/** True when playwright-core can start a headless Chromium here, as the kit launches it; browser tests skip when it cannot, except in CI, where that is an error. */
export const hasChromium: boolean = await (async () => {
  try {
    const b = await chromium.launch(chromiumLaunchOptions());
    await b.close();
    return true;
  } catch (e) {
    if (process.env.CI) throw new Error('no headless Chromium starts here, and in CI the browser tests must run', { cause: e });
    console.log('astro-kit: no headless Chromium installed, browser tests are skipped (bunx playwright-core install chromium-headless-shell)');
    return false;
  }
})();
