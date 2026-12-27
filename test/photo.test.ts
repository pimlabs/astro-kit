// src/kit/photo.ts, the browser-side resize behind the `photo()` Keystatic field.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { closeBrowser, launchBrowser } from '../src/intake/browser.ts';
import { loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { hasChromium } from './intake/fixture-server.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const files = renderTree(join(ROOT, 'template'), resolveAnswers(loadKit(ROOT), {}, false).answers);
const dir = mkdtempSync(join(tmpdir(), 'astro-kit-photo-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const entry = join(dir, 'photo.ts');
writeFileSync(entry, files.get('src/kit/photo.ts')?.data ?? '');

test('fitWithin scales down to the long edge and never up', async () => {
  const { fitWithin } = await import(entry);
  expect(fitWithin(6000, 4500, 2400)).toEqual({ width: 2400, height: 1800 });
  expect(fitWithin(4500, 6000, 2400)).toEqual({ width: 1800, height: 2400 });
  expect(fitWithin(800, 600, 2400)).toEqual({ width: 800, height: 600 });
});

test('a light photo keeps its bytes and gets a lowercase extension', async () => {
  const { shrinkPhoto } = await import(entry);
  const data = new Uint8Array([1, 2, 3]);
  const out = await shrinkPhoto({ data, extension: 'JPG', filename: 'IMG_0001.v2.JPG' });
  expect(out.data).toBe(data);
  expect([out.extension, out.filename]).toEqual(['jpg', 'IMG_0001.v2.jpg']);
});

test('a photo inside a text never takes the name of another one, and its name is safe in an address', async () => {
  const { photoName } = await import(entry);
  expect(photoName('cover.webp')).toMatch(/^cover-[0-9a-f]{8}\.webp$/);
  expect(photoName('image.png')).not.toBe(photoName('image.png'));
  expect(photoName('Our Café (1).v2.JPG')).toMatch(/^our-cafe-1-v2-[0-9a-f]{8}\.jpg$/);
  expect(photoName('照片.png')).toMatch(/^photo-[0-9a-f]{8}\.png$/);
});

describe.skipIf(!hasChromium)('shrinkPhoto (headless Chromium)', () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    const built = await Bun.build({ entrypoints: [entry], format: 'esm' });
    const source = await built.outputs[0]!.text();
    browser = await launchBrowser();
    page = await browser.newPage();
    await page.addScriptTag({ type: 'module', content: `${source}\nwindow.shrinkPhoto = shrinkPhoto;` });
    await page.waitForFunction('window.shrinkPhoto');
  }, 30_000);
  afterAll(async () => {
    if (browser) await closeBrowser(browser);
  });

  /** Shrinks a generated 800x600 noise PNG, its left half cut out when `cut`, and decodes the result. */
  const shrink = (extension: string, cut: boolean, maxBytes: number) =>
    page.evaluate(`(async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
      const x = c.getContext('2d');
      const px = x.createImageData(800, 600);
      let n = 1;
      for (let i = 0; i < px.data.length; i++) {
        n = (n * 48271) % 2147483647;
        px.data[i] = i % 4 === 3 ? 255 : n & 255;
      }
      x.putImageData(px, 0, 0);
      if (${cut}) x.clearRect(0, 0, 400, 600);
      const png = await new Promise((r) => c.toBlob(r, 'image/png'));
      const data = new Uint8Array(await png.arrayBuffer());
      try {
        const out = await shrinkPhoto({ data, extension: '${extension}', filename: 'a.${extension}' }, { maxBytes: ${maxBytes}, maxEdge: 400 });
        const bitmap = await createImageBitmap(new Blob([out.data]));
        return { name: out.filename, light: out.data.length <= ${maxBytes}, size: [bitmap.width, bitmap.height] };
      } catch (e) { return { error: e.message }; }
    })()`);

  test('an opaque photo over the limit becomes a JPEG within both limits', async () => {
    expect(await shrink('PNG', false, 150_000)).toEqual({ name: 'a.jpg', light: true, size: [400, 300] });
  });
  test('a transparent one stays transparent, as WebP', async () => {
    expect(await shrink('png', true, 150_000)).toEqual({ name: 'a.webp', light: true, size: [400, 300] });
  });
  test('a light photo in a format browsers cannot show is converted', async () => {
    expect(await shrink('tiff', false, 50_000_000)).toEqual({ name: 'a.jpg', light: true, size: [400, 300] });
  });
  test('a photo that cannot get small enough, or a heavy GIF, is refused with a reason', async () => {
    expect(await shrink('png', false, 100)).toEqual({ error: expect.stringContaining('stays over') });
    expect(await shrink('gif', false, 100)).toEqual({ error: expect.stringContaining('This GIF is') });
  });
});
