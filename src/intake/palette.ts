// `astro-kit palette`: colour candidates from images, clustered in OKLab (docs/INTAKE.md 5.3).
// Images are decoded in headless Chromium, so the kit needs no image library.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { info, KitError } from '../util.ts';
import { parsePalette, resolveOut, shown } from './args.ts';
import { closeContext, within, withBrowser } from './browser.ts';
import { contrast, deltaE, luminance, oklch, parseHex, passes, rgbToOklab, round2, toHex, type Lab, type RGB } from './color.ts';

export type PaletteColor = {
  hex: string;
  share: number;
  oklch: { l: number; c: number; h: number };
  contrast: { white: number; black: number };
  perImage: Record<string, number>;
  role: 'background-candidate' | 'ink-candidate' | 'accent-candidate' | null;
};

export type PaletteFile = {
  name: string;
  createdAt: string;
  images: { file: string; width: number; height: number; sampled: number }[];
  colors: PaletteColor[];
  pairs: { fg: string; bg: string; ratio: number; passes: 'AA' | 'AA-large' | 'none' }[];
};

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const MAX_SIDE = 256;
const DECODE_MS = 30_000;
// Added to DECODE_MS for the wait on the page: a renderer whose main thread is stuck never runs the in-page timer.
const ANSWER_GRACE_MS = 5_000;
const MERGE_BELOW = 0.02;
const SEED = 82;

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

type Decoded = { file: string; width: number; height: number; pixels: Uint8Array };

/** Runs in the page: decode one data URL, downscale to MAX_SIDE, return RGBA bytes as base64. */
async function decodeInPage(arg: { url: string; max: number; ms: number }) {
  const img = new Image();
  // img.decode() can stay pending forever on bytes that are not an image (seen on CI), and
  // page.evaluate has no timeout of its own, so wait for load or error with a deadline instead.
  await new Promise<void>((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`no load or error event after ${arg.ms} ms`)), arg.ms);
    img.onload = () => {
      clearTimeout(timer);
      done();
    };
    img.onerror = () => {
      clearTimeout(timer);
      fail(new Error('the browser could not decode it'));
    };
    img.src = arg.url;
  });
  // An SVG with no intrinsic size reports 0 by 0.
  const w = img.naturalWidth || 300;
  const h = img.naturalHeight || 150;
  const scale = Math.min(1, arg.max / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, cw, ch);
  const data = g.getImageData(0, 0, cw, ch).data;
  let bin = '';
  for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { width: w, height: h, b64: btoa(bin) };
}

/**
 * Decodes one data URL in `page`. The in-page deadline covers an image that fires neither load nor error; the wait
 * here covers a page that stops answering at all, which once hung a CI run because page.evaluate has no timeout.
 */
export async function decodeImage(page: Page, url: string, label: string, ms = { decode: DECODE_MS, grace: ANSWER_GRACE_MS }) {
  const wait = ms.decode + ms.grace;
  try {
    return await within(page.evaluate(decodeInPage, { url, max: MAX_SIDE, ms: ms.decode }), wait, `the browser did not answer within ${wait / 1000} s`);
  } catch (e) {
    throw new KitError(`cannot decode ${label}: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`);
  }
}

// ---------------------------------------------------------------------------
// Clustering
// ---------------------------------------------------------------------------

type Point = { rgb: RGB; lab: Lab; w: number; img: number };
type Cluster = { lab: Lab; members: Point[] };

/** A small seeded generator, so the same images always give the same palette. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const d2 = (a: Lab, b: Lab) => (a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2;

export function kmeans(points: Point[], k: number): Cluster[] {
  const rand = mulberry32(SEED);
  const total = points.reduce((s, p) => s + p.w, 0);
  const pick = (weights: number[]) => {
    let r = rand() * weights.reduce((s, x) => s + x, 0);
    for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return i;
    return weights.length - 1;
  };
  // k-means++: the next centre is drawn with probability proportional to weight times squared distance.
  const centres: Lab[] = [points[pick(points.map((p) => p.w / total))].lab];
  const dist = points.map((p) => d2(p.lab, centres[0]));
  while (centres.length < k) {
    const i = pick(points.map((p, j) => p.w * dist[j]));
    if (dist[i] === 0) break;
    centres.push(points[i].lab);
    points.forEach((p, j) => (dist[j] = Math.min(dist[j], d2(p.lab, points[i].lab))));
  }
  const assign = new Int32Array(points.length).fill(-1);
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    points.forEach((p, i) => {
      let best = 0;
      let bd = Infinity;
      centres.forEach((c, j) => {
        const d = d2(p.lab, c);
        if (d < bd) {
          bd = d;
          best = j;
        }
      });
      if (assign[i] !== best) {
        assign[i] = best;
        moved = true;
      }
    });
    if (!moved) break;
    centres.forEach((_c, j) => {
      let w = 0;
      const sum = { L: 0, a: 0, b: 0 };
      points.forEach((p, i) => {
        if (assign[i] !== j) return;
        w += p.w;
        sum.L += p.lab.L * p.w;
        sum.a += p.lab.a * p.w;
        sum.b += p.lab.b * p.w;
      });
      if (w > 0) centres[j] = { L: sum.L / w, a: sum.a / w, b: sum.b / w };
    });
  }
  const clusters: Cluster[] = centres.map((lab) => ({ lab, members: [] }));
  points.forEach((p, i) => clusters[assign[i]].members.push(p));
  return clusters.filter((c) => c.members.length > 0);
}

const weightOf = (c: Cluster) => c.members.reduce((s, p) => s + p.w, 0);

/** Merge the closest pair of clusters until none is closer than MERGE_BELOW in deltaE. */
function mergeClose(clusters: Cluster[]): Cluster[] {
  const list = [...clusters];
  for (;;) {
    let bi = -1;
    let bj = -1;
    let bd = MERGE_BELOW;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const d = deltaE(list[i].lab, list[j].lab);
        if (d < bd) {
          bd = d;
          bi = i;
          bj = j;
        }
      }
    }
    if (bi < 0) return list;
    const [a, b] = [list[bi], list[bj]];
    const wa = weightOf(a);
    const wb = weightOf(b);
    list[bi] = {
      lab: { L: (a.lab.L * wa + b.lab.L * wb) / (wa + wb), a: (a.lab.a * wa + b.lab.a * wb) / (wa + wb), b: (a.lab.b * wa + b.lab.b * wb) / (wa + wb) },
      members: [...a.members, ...b.members],
    };
    list.splice(bj, 1);
  }
}

/** The member closest to the centroid, so a flat colour comes back exactly as it was drawn. */
function representative(c: Cluster): RGB {
  let best = c.members[0];
  let bd = Infinity;
  for (const p of c.members) {
    const d = d2(p.lab, c.lab);
    if (d < bd || (d === bd && toHex(p.rgb) < toHex(best.rgb))) {
      bd = d;
      best = p;
    }
  }
  return best.rgb;
}

export function buildPalette(name: string, decoded: Decoded[], colors: number, createdAt = new Date().toISOString()): PaletteFile {
  // Identical colours collapse into one weighted point per image; sorting fixes the order the seeding sees.
  const points: Point[] = [];
  const sampled: number[] = [];
  decoded.forEach((img, idx) => {
    const counts = new Map<number, number>();
    let kept = 0;
    for (let i = 0; i < img.pixels.length; i += 4) {
      if (img.pixels[i + 3] < 128) continue;
      const key = (img.pixels[i] << 16) | (img.pixels[i + 1] << 8) | img.pixels[i + 2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
      kept++;
    }
    sampled.push(kept);
    for (const [key, n] of counts) {
      const rgb: RGB = [key >> 16, (key >> 8) & 255, key & 255];
      points.push({ rgb, lab: rgbToOklab(rgb), w: n / kept / decoded.length, img: idx });
    }
  });
  if (points.length === 0) throw new KitError('the images have no opaque pixels to sample');
  points.sort((a, b) => (toHex(a.rgb) < toHex(b.rgb) ? -1 : toHex(a.rgb) > toHex(b.rgb) ? 1 : a.img - b.img));

  const distinct = new Set(points.map((p) => toHex(p.rgb))).size;
  const clusters = mergeClose(kmeans(points, Math.min(colors, distinct)));
  const total = clusters.reduce((s, c) => s + weightOf(c), 0);

  const files = decoded.map((d) => d.file);
  const white: RGB = [255, 255, 255];
  const black: RGB = [0, 0, 0];
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  const list: PaletteColor[] = clusters
    .map((c) => {
      const rgb = representative(c);
      const perImage: Record<string, number> = {};
      decoded.forEach((_d, i) => {
        const w = c.members.filter((p) => p.img === i).reduce((s, p) => s + p.w, 0) * decoded.length;
        if (w > 0) perImage[files[i]] = r4(w);
      });
      return {
        hex: toHex(rgb),
        share: r4(weightOf(c) / total),
        oklch: oklch(rgbToOklab(rgb)),
        contrast: { white: round2(contrast(rgb, white)), black: round2(contrast(rgb, black)) },
        perImage,
        role: null,
      } satisfies PaletteColor;
    })
    .sort((a, b) => b.share - a.share || (a.hex < b.hex ? -1 : 1));

  // Roles are candidates only: a human decides which colour does which job.
  const lightest = [...list].filter((c) => c.share > 0.15).sort((a, b) => luminance(parseHex(b.hex)) - luminance(parseHex(a.hex)))[0];
  if (lightest) lightest.role = 'background-candidate';
  const darkest = [...list].filter((c) => !c.role).sort((a, b) => luminance(parseHex(a.hex)) - luminance(parseHex(b.hex)))[0];
  if (darkest) darkest.role = 'ink-candidate';
  if (lightest) {
    const bg = parseHex(lightest.hex);
    const accent = list.filter((c) => !c.role && contrast(parseHex(c.hex), bg) >= 3).sort((a, b) => b.oklch.c - a.oklch.c)[0];
    if (accent) accent.role = 'accent-candidate';
  }

  const pairs: PaletteFile['pairs'] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const ratio = round2(contrast(parseHex(list[i].hex), parseHex(list[j].hex)));
      const darkFirst = luminance(parseHex(list[i].hex)) <= luminance(parseHex(list[j].hex));
      pairs.push({ fg: (darkFirst ? list[i] : list[j]).hex, bg: (darkFirst ? list[j] : list[i]).hex, ratio, passes: passes(ratio) });
    }
  }
  pairs.sort((a, b) => b.ratio - a.ratio || (a.fg < b.fg ? -1 : 1));

  return {
    name,
    createdAt,
    images: decoded.map((d, i) => ({ file: d.file, width: d.width, height: d.height, sampled: sampled[i] })),
    colors: list,
    pairs,
  };
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

export function paletteMarkdown(p: PaletteFile, dirShown: string): string {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const src = `${dirShown}/${p.name}.palette.json`;
  const usedFor: Record<string, string> = { 'background-candidate': 'page ground', 'ink-candidate': 'body text', 'accent-candidate': 'accent, calls to action' };
  return [
    `# Palette: ${p.name}`,
    '',
    `Written by \`astro-kit palette\` from ${p.images.map((i) => `\`${i.file}\``).join(', ')}. The same images always give the same colours; re-run the command instead of editing. Roles are candidates, not decisions. Swatches as a picture: \`${p.name}.swatch.png\`.`,
    '',
    '## Colours',
    '',
    '| hex | share | OKLCH | on white | on black | role |',
    '|---|---|---|---|---|---|',
    ...p.colors.map((c) => `| ${c.hex} | ${pct(c.share)} | ${c.oklch.l} ${c.oklch.c} ${c.oklch.h} | ${c.contrast.white}:1 | ${c.contrast.black}:1 | ${c.role ?? ''} |`),
    '',
    '## Contrast pairs',
    '',
    '| text | ground | ratio | passes |',
    '|---|---|---|---|',
    ...p.pairs.map((x) => `| ${x.fg} | ${x.bg} | ${x.ratio}:1 | ${x.passes} |`),
    '',
    '## Ready to paste into spec/design.md',
    '',
    'All rows are `proposed`.',
    '',
    '| token | value | source | status | used for |',
    '|---|---|---|---|---|',
    ...p.colors.map((c, i) => `| color-${c.role ? c.role.replace('-candidate', '') : `swatch-${i + 1}`} | ${c.hex} | ${src}, ${pct(c.share)} of sampled pixels | proposed | ${c.role ? usedFor[c.role] : 'unassigned'} |`),
    '',
  ].join('\n');
}

const textOn = (hex: string) => (contrast(parseHex(hex), [255, 255, 255]) >= contrast(parseHex(hex), [0, 0, 0]) ? '#ffffff' : '#000000');

export function swatchHtml(p: PaletteFile): string {
  const cells = p.colors
    .map((c) => `<div style="flex:${Math.max(c.share, 0.08)};background:${c.hex};color:${textOn(c.hex)}"><b>${c.hex}</b><span>${(c.share * 100).toFixed(1)}%</span>${c.role ? `<i>${c.role.replace('-candidate', '')}</i>` : ''}</div>`)
    .join('');
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0}body{width:960px;height:240px;display:flex;font:14px/1.3 system-ui,sans-serif}
div{display:flex;flex-direction:column;justify-content:flex-end;gap:2px;padding:10px;min-width:0;box-sizing:border-box}
b{font-size:15px}i{font-style:normal;opacity:.85}
</style>${cells}`;
}

// ---------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------

export async function cmdPalette(argv: string[], cwd: string): Promise<number> {
  const a = parsePalette(argv);
  const out = resolveOut(cwd, a.out, 'spec/references/palette');
  const files = a.images.map((f) => resolve(cwd, f));
  for (const [i, f] of files.entries()) {
    if (!existsSync(f)) throw new KitError(`no such image: ${a.images[i]}`);
    if (!MIME[extname(f).toLowerCase()]) throw new KitError(`cannot read ${a.images[i]}: supported types are ${Object.keys(MIME).join(' ')}`);
  }
  const labels = files.map((f) => basename(f));
  const names = labels.map((l, i) => (labels.indexOf(l) === i ? l : `${l}#${i + 1}`));
  // --per-image: one palette per image, for a moodboard that mixes sites; otherwise every image is pooled into one.
  const stems = files.map((f) => basename(f, extname(f)));
  const outputs = a.perImage
    ? files.map((_f, i) => ({ name: stems.indexOf(stems[i]) === i ? stems[i] : `${stems[i]}-${i + 1}`, images: [i] }))
    : [{ name: a.name ?? (files.length === 1 ? stems[0] : 'moodboard'), images: files.map((_f, i) => i) }];
  const palettes = await withBrowser(async (browser) => {
    const ctx = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 960, height: 240 } });
    try {
      const page = await ctx.newPage();
      const decoded: Decoded[] = [];
      for (const [i, f] of files.entries()) {
        const url = `data:${MIME[extname(f).toLowerCase()]};base64,${readFileSync(f).toString('base64')}`;
        const r = await decodeImage(page, url, a.images[i]);
        decoded.push({ file: names[i], width: r.width, height: r.height, pixels: new Uint8Array(Buffer.from(r.b64, 'base64')) });
      }
      mkdirSync(out, { recursive: true });
      const done: PaletteFile[] = [];
      for (const o of outputs) {
        const p = buildPalette(o.name, o.images.map((i) => decoded[i]), a.colors);
        writeFileSync(join(out, `${o.name}.palette.json`), `${JSON.stringify(p, null, 2)}\n`);
        writeFileSync(join(out, `${o.name}.palette.md`), paletteMarkdown(p, shown(cwd, out)));
        await page.setContent(swatchHtml(p));
        await page.screenshot({ path: join(out, `${o.name}.swatch.png`), type: 'png' });
        done.push(p);
      }
      return done;
    } finally {
      await closeContext(ctx);
    }
  });
  for (const p of palettes) info(`${p.colors.length} colour(s) from ${p.images.length} image(s) into ${shown(cwd, out)}/${p.name}.palette.{json,md} and ${p.name}.swatch.png`);
  return 0;
}
