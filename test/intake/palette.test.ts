import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cmdPalette, type PaletteFile } from '../../src/intake/palette.ts';
import { png } from './png.ts';
import { failure } from '../failure.ts';
import { hasChromium } from './fixture-server.ts';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'astro-kit-palette-'));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const NAVY: number[] = [10, 37, 64];
const CREAM: number[] = [246, 241, 233];
const RED: number[] = [230, 57, 70];
/** Left half cream with a red block in one corner, right half navy, plus a transparent strip that must be ignored. */
const board = () =>
  png(80, 60, (x, y) => (y < 4 ? [0, 255, 0, 0] : x >= 40 ? NAVY : x < 12 && y >= 40 ? RED : CREAM));

describe.skipIf(!hasChromium)('palette (headless Chromium)', () => {
  test('finds the colours drawn, shares, roles, contrast pairs and writes json, md and swatch', async () => {
    const work = tmp();
    writeFileSync(join(work, 'board.png'), board());
    const out = join(work, 'out');
    expect(await cmdPalette(['board.png', '--out', out, '--colors', '4'], work)).toBe(0);

    const p = JSON.parse(readFileSync(join(out, 'board.palette.json'), 'utf8')) as PaletteFile;
    expect(p.name).toBe('board');
    expect(p.images).toEqual([{ file: 'board.png', width: 80, height: 60, sampled: 80 * 56 }]);
    const byHex = Object.fromEntries(p.colors.map((c) => [c.hex, c]));
    expect(Object.keys(byHex).sort()).toEqual(['#0a2540', '#e63946', '#f6f1e9']);
    expect(byHex['#0a2540'].share).toBeCloseTo(0.5, 2);
    expect(byHex['#e63946'].share).toBeCloseTo((12 * 20) / (80 * 56), 2);
    expect(byHex['#f6f1e9'].share).toBeCloseTo(1 - 0.5 - (12 * 20) / (80 * 56), 2);
    expect(p.colors.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 3);
    expect(byHex['#f6f1e9'].role).toBe('background-candidate');
    expect(byHex['#0a2540'].role).toBe('ink-candidate');
    expect(byHex['#e63946'].role).toBe('accent-candidate');
    expect(byHex['#0a2540'].contrast.white).toBeGreaterThan(14);
    expect(byHex['#f6f1e9'].oklch.l).toBeGreaterThan(0.9);
    expect(p.pairs[0]).toMatchObject({ fg: '#0a2540', bg: '#f6f1e9', passes: 'AA' });
    expect(p.pairs).toHaveLength(3);

    const md = readFileSync(join(out, 'board.palette.md'), 'utf8');
    expect(md).toContain('| #0a2540 |');
    expect(md).toContain('| token | value | source | status | used for |');
    expect(md).toMatch(/\| color-background \| #f6f1e9 \|.*board\.palette\.json.*\| proposed \|/);
    const swatch = readFileSync(join(out, 'board.swatch.png'));
    expect([...swatch.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
  }, 60_000);

  test('the same images give identical JSON apart from createdAt', async () => {
    const work = tmp();
    writeFileSync(join(work, 'a.png'), board());
    writeFileSync(join(work, 'b.png'), png(64, 64, (x, y) => ((x + y) % 7 < 3 ? [200, 180, 40] : [30, 90, 60 + x])));
    const run = async (dir: string) => {
      await cmdPalette(['a.png', 'b.png', '--out', dir, '--colors', '5'], work);
      return JSON.parse(readFileSync(join(dir, 'moodboard.palette.json'), 'utf8')) as PaletteFile;
    };
    const one = await run(join(work, 'one'));
    const two = await run(join(work, 'two'));
    expect({ ...one, createdAt: '' }).toEqual({ ...two, createdAt: '' });
    expect(one.name).toBe('moodboard');
    expect(one.images.map((i) => i.file)).toEqual(['a.png', 'b.png']);
    // Each image is weighted equally, so both contribute to the shares.
    const perImage = new Set(one.colors.flatMap((c) => Object.keys(c.perImage)));
    expect([...perImage].sort()).toEqual(['a.png', 'b.png']);
    expect(one.colors.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 3);
  }, 60_000);

  test('--per-image writes one palette per image, named after it', async () => {
    const work = tmp();
    writeFileSync(join(work, 'site-a.png'), png(20, 20, () => NAVY));
    writeFileSync(join(work, 'site-b.png'), png(20, 20, (x) => (x < 10 ? RED : CREAM)));
    const out = join(work, 'out');
    expect(await cmdPalette(['site-a.png', 'site-b.png', '--per-image', '--out', out], work)).toBe(0);
    const read = (n: string) => JSON.parse(readFileSync(join(out, `${n}.palette.json`), 'utf8')) as PaletteFile;
    expect(read('site-a').colors.map((c) => c.hex)).toEqual(['#0a2540']);
    expect(read('site-b').colors.map((c) => c.hex).sort()).toEqual(['#e63946', '#f6f1e9']);
    expect(read('site-b').images.map((i) => i.file)).toEqual(['site-b.png']);
    for (const f of ['site-a.palette.md', 'site-a.swatch.png', 'site-b.palette.md', 'site-b.swatch.png']) expect(readFileSync(join(out, f)).length).toBeGreaterThan(0);
    expect(() => readFileSync(join(out, 'moodboard.palette.json'))).toThrow();
  }, 60_000);

  test('decodes an SVG and rejects a file that is not an image', async () => {
    const work = tmp();
    writeFileSync(join(work, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#336699"/></svg>');
    expect(await cmdPalette(['logo.svg', '--out', join(work, 'o'), '--name', 'logo'], work)).toBe(0);
    const p = JSON.parse(readFileSync(join(work, 'o', 'logo.palette.json'), 'utf8')) as PaletteFile;
    expect(p.colors.map((c) => c.hex)).toEqual(['#336699']);
    expect(p.colors[0].share).toBe(1);
    writeFileSync(join(work, 'broken.png'), 'not a png');
    expect((await failure(cmdPalette(['broken.png', '--out', join(work, 'o2')], work)))?.message).toContain('cannot decode broken.png');
    expect((await failure(cmdPalette(['nope.png', '--out', join(work, 'o3')], work)))?.message).toContain('no such image');
    expect(await failure(cmdPalette(['notes.txt', '--out', join(work, 'o4')], work))).toBeInstanceOf(Error);
  }, 60_000);
});
