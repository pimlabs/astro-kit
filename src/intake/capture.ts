// `astro-kit capture`: computed styles, outline and screenshots of reference pages at fixed widths (docs/INTAKE.md 5.1).
// The audit reuses `captureUrls` for its design/ directory.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Browser } from 'playwright-core';
import { info } from '../util.ts';
import { parseCapture, resolveOut, shown } from './args.ts';
import { afterNavigation, browserUserAgent, closeModal, dismissConsent, settle, withBrowser, withPage, type Dismissed, type Modal } from './browser.ts';
import { blend, chroma, contrast, parseHex, round2, toHex, type RGB } from './color.ts';
import { HostPool, isSkipped, kitVersion, pathOf, TIMEOUT_MS } from './polite.ts';

export type WidthTokens = {
  meta: {
    title: string;
    description: string | null;
    canonical: string | null;
    lang: string | null;
    themeColor: string | null;
    ogImage: string | null;
    generator: string | null;
  };
  outline: { level: number; text: string }[];
  background: string;
  colors: {
    hex: string;
    alpha: number;
    count: number;
    props: ('color' | 'background-color' | 'border-color')[];
    samples: string[];
    contrastOnBackground: number;
  }[];
  fonts: { family: string; weights: number[]; count: number; source: 'google' | 'self-hosted' | 'system' | 'unknown'; href: string | null }[];
  type: Record<
    'body' | 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'small' | 'button',
    { family: string; size: number; lineHeight: number | null; weight: number; letterSpacing: number | null; color: string } | null
  >;
  typeScale: { size: number; count: number }[];
  spacing: {
    containerMaxWidth: { value: number; count: number }[];
    sectionPaddingY: { value: number; count: number }[];
    gap: { value: number; count: number }[];
  };
  radius: { value: string; count: number }[];
  buttons: { text: string; background: string; color: string; radius: string; paddingY: number; paddingX: number; fontSize: number; fontWeight: number }[];
  links: { color: string; decoration: string };
};

export type TokensFile = {
  url: string;
  host: string;
  path: string;
  capturedAt: string;
  browser: string;
  widths: Record<string, WidthTokens>;
};

// ---------------------------------------------------------------------------
// In-page measurement. Playwright serialises this with toString(), so it must not reach outside itself.
// It returns raw numbers and rgba tuples; hex, contrast and ordering happen in Node.
// ---------------------------------------------------------------------------

type RGBA = [number, number, number, number];
type Raw = {
  meta: WidthTokens['meta'];
  outline: WidthTokens['outline'];
  background: RGBA;
  colors: { rgba: RGBA; count: number; props: string[]; samples: string[] }[];
  fonts: { family: string; weights: number[]; count: number }[];
  fontFaces: { family: string; src: string }[];
  googleFamilies: string[];
  loadedFonts: string[];
  type: Record<string, { family: string; size: number; lineHeight: number | null; weight: number; letterSpacing: number | null; color: RGBA } | null>;
  typeScale: { size: number; count: number }[];
  containerMaxWidth: { value: number; count: number }[];
  sectionPaddingY: { value: number; count: number }[];
  gap: { value: number; count: number }[];
  radius: { value: string; count: number }[];
  buttons: { text: string; background: RGBA; color: RGBA; radius: string; paddingY: number; paddingX: number; fontSize: number; fontWeight: number }[];
  links: { color: RGBA; decoration: string };
  /** set when the body's own size was under 12px and the first paragraph's type was used instead */
  smallBody: { body: number; root: number } | null;
};

function measure(): Raw {
  const num = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const cache = new Map<string, RGBA>();
  // Computed colours can be rgb(), or oklch() and color() when the author wrote them so; the canvas resolves the rest.
  const parse = (s: string): RGBA => {
    const hit = cache.get(s);
    if (hit) return hit;
    let out: RGBA;
    const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
    if (m) {
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      out = [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3]), a];
    } else if (s === 'transparent') {
      out = [0, 0, 0, 0];
    } else {
      g.clearRect(0, 0, 1, 1);
      g.fillStyle = '#000';
      g.fillStyle = s;
      g.fillRect(0, 0, 1, 1);
      const d = g.getImageData(0, 0, 1, 1).data;
      out = [d[0], d[1], d[2], d[3] / 255];
    }
    cache.set(s, out);
    return out;
  };
  const visible = (el: Element, cs: CSSStyleDeclaration) => {
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const hasText = (el: Element) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
  const short = (el: Element) => {
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : '';
    return el.tagName.toLowerCase() + (c ? `.${c.slice(0, 32)}` : '');
  };
  const family = (cs: CSSStyleDeclaration) => cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
  const bump = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  const hist = <K>(m: Map<K, number>) => Array.from(m, ([value, count]) => ({ value, count }));

  const colorMap = new Map<string, { rgba: RGBA; count: number; props: Set<string>; samples: string[] }>();
  const addColor = (raw: string, prop: string, el: Element) => {
    const rgba = parse(raw);
    if (rgba[3] < 0.005) return;
    const a = Math.round(rgba[3] * 100) / 100;
    const key = `${rgba[0]},${rgba[1]},${rgba[2]},${a}`;
    let e = colorMap.get(key);
    if (!e) colorMap.set(key, (e = { rgba: [rgba[0], rgba[1], rgba[2], a], count: 0, props: new Set(), samples: [] }));
    e.count++;
    e.props.add(prop);
    const s = short(el);
    if (e.samples.length < 4 && !e.samples.includes(s)) e.samples.push(s);
  };

  const fontMap = new Map<string, { weights: Set<number>; count: number }>();
  const scale = new Map<number, number>();
  const maxW = new Map<number, number>();
  const padY = new Map<number, number>();
  const gaps = new Map<number, number>();
  const radii = new Map<string, number>();

  const all = Array.from(document.body.querySelectorAll('*')).slice(0, 4000);
  const vw = innerWidth;
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (!visible(el, cs)) continue;
    const text = hasText(el);
    if (text) {
      addColor(cs.color, 'color', el);
      const fam = family(cs);
      let f = fontMap.get(fam);
      if (!f) fontMap.set(fam, (f = { weights: new Set(), count: 0 }));
      f.count++;
      f.weights.add(Number(cs.fontWeight) || 400);
      const size = num(cs.fontSize);
      if (size) bump(scale, Math.round(size * 100) / 100);
    }
    if (parse(cs.backgroundColor)[3] > 0.005) addColor(cs.backgroundColor, 'background-color', el);
    if ((num(cs.borderTopWidth) ?? 0) > 0 && cs.borderTopStyle !== 'none') addColor(cs.borderTopColor, 'border-color', el);
    const r = cs.borderTopLeftRadius;
    if (r && r !== '0px') bump(radii, r);
    const mw = cs.maxWidth === 'none' ? null : num(cs.maxWidth);
    if (mw && cs.maxWidth.endsWith('px') && mw >= 320 && mw <= 2400) bump(maxW, Math.round(mw));
    if (cs.display.includes('flex') || cs.display.includes('grid')) {
      for (const v of [cs.rowGap, cs.columnGap]) {
        const n = v === 'normal' ? null : num(v);
        if (n && n > 0) bump(gaps, Math.round(n));
      }
    }
    const box = el.getBoundingClientRect();
    const block = /^(section|header|footer|main|div|article)$/i.test(el.tagName);
    const shallow = el.parentElement === document.body || el.parentElement?.parentElement === document.body;
    if (block && (shallow || /^(section|header|footer)$/i.test(el.tagName)) && box.width >= vw * 0.9) {
      for (const p of [cs.paddingTop, cs.paddingBottom]) {
        const n = num(p);
        if (n && n > 0) bump(padY, Math.round(n));
      }
    }
  }

  const bodyCs = getComputedStyle(document.body);
  const layers = [getComputedStyle(document.documentElement).backgroundColor, bodyCs.backgroundColor].map(parse);
  let bg: RGBA = [255, 255, 255, 1];
  for (const l of layers) {
    if (l[3] <= 0) continue;
    bg = [0, 1, 2].map((i) => Math.round(l[i] * l[3] + bg[i] * (1 - l[3]))).concat(1) as RGBA;
  }

  const typeOf = (el: Element | null) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const lh = num(cs.lineHeight);
    const ls = cs.letterSpacing === 'normal' ? null : num(cs.letterSpacing);
    return {
      family: family(cs),
      size: Math.round((num(cs.fontSize) ?? 0) * 100) / 100,
      lineHeight: cs.lineHeight === 'normal' || lh === null ? null : Math.round(lh * 100) / 100,
      weight: Number(cs.fontWeight) || 400,
      letterSpacing: ls === null ? null : Math.round(ls * 100) / 100,
      color: parse(cs.color),
    };
  };
  const firstVisible = (sel: string) => {
    for (const el of Array.from(document.querySelectorAll(sel))) if (visible(el, getComputedStyle(el))) return el;
    return null;
  };
  // A root of 62.5% (10px) leaves an unstyled body at 10px while every paragraph sets its own size, so a body under
  // 12px is not the body text size: the first visible paragraph is.
  const bodyType = typeOf(document.body);
  const rootSize = num(getComputedStyle(document.documentElement).fontSize) ?? 16;
  const para = bodyType && bodyType.size < 12 ? typeOf(firstVisible('main p, article p, p')) : null;
  const type: Raw['type'] = {
    body: para ?? bodyType,
    h1: typeOf(firstVisible('h1')),
    h2: typeOf(firstVisible('h2')),
    h3: typeOf(firstVisible('h3')),
    h4: typeOf(firstVisible('h4')),
    p: typeOf(firstVisible('p')),
    small: typeOf(firstVisible('small')),
    button: typeOf(firstVisible('button, input[type="submit"], a[class*="btn"], a[class*="button"], .btn, .button')),
  };

  const buttons: Raw['buttons'] = [];
  for (const el of Array.from(document.querySelectorAll('button, input[type="submit"], a[class*="btn"], a[class*="button"], .btn, .button'))) {
    const cs = getComputedStyle(el);
    if (!visible(el, cs) || buttons.length >= 5) continue;
    const text = ((el as HTMLInputElement).value || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    buttons.push({
      text,
      background: parse(cs.backgroundColor),
      color: parse(cs.color),
      radius: cs.borderTopLeftRadius,
      paddingY: num(cs.paddingTop) ?? 0,
      paddingX: num(cs.paddingLeft) ?? 0,
      fontSize: num(cs.fontSize) ?? 0,
      fontWeight: Number(cs.fontWeight) || 400,
    });
  }

  const link = firstVisible('p a, li a, main a:not([class*="btn"]):not([class*="button"])') ?? firstVisible('a');
  const lcs = link ? getComputedStyle(link) : null;

  const fontFaces: Raw['fontFaces'] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSFontFaceRule) {
        const src = rule.style.getPropertyValue('src');
        const url = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(src)?.[1] ?? '';
        fontFaces.push({ family: rule.style.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, ''), src: url ? new URL(url, sheet.href ?? location.href).href : '' });
      }
    }
  }
  const googleFamilies: string[] = [];
  for (const l of Array.from(document.querySelectorAll('link[href*="fonts.googleapis.com"]'))) {
    const u = new URL((l as HTMLLinkElement).href);
    for (const f of u.searchParams.getAll('family')) googleFamilies.push(f.split(':')[0].replace(/\+/g, ' '));
  }
  const loadedFonts: string[] = [];
  document.fonts.forEach((f) => {
    if (f.status === 'loaded') loadedFonts.push(f.family.replace(/^["']|["']$/g, ''));
  });

  const metaContent = (sel: string) => document.querySelector(sel)?.getAttribute('content')?.trim() || null;
  return {
    meta: {
      title: document.title.trim(),
      description: metaContent('meta[name="description"]'),
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
      lang: document.documentElement.getAttribute('lang'),
      themeColor: metaContent('meta[name="theme-color"]'),
      ogImage: metaContent('meta[property="og:image"]'),
      generator: metaContent('meta[name="generator"]'),
    },
    outline: Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .map((h) => ({ level: Number(h.tagName[1]), text: ((h as HTMLElement).innerText || h.textContent || '').replace(/\s+/g, ' ').trim() }))
      .filter((h) => h.text),
    background: bg,
    colors: Array.from(colorMap.values()).map((c) => ({ rgba: c.rgba, count: c.count, props: Array.from(c.props), samples: c.samples })),
    fonts: Array.from(fontMap, ([fam, f]) => ({ family: fam, weights: Array.from(f.weights).sort((a, b) => a - b), count: f.count })),
    fontFaces,
    googleFamilies,
    loadedFonts,
    type,
    typeScale: hist(scale).map(({ value, count }) => ({ size: value, count })),
    containerMaxWidth: hist(maxW),
    sectionPaddingY: hist(padY),
    gap: hist(gaps),
    radius: hist(radii),
    buttons,
    links: { color: lcs ? parse(lcs.color) : [0, 0, 0, 1], decoration: lcs ? lcs.textDecorationLine : 'none' },
    smallBody: para && bodyType ? { body: bodyType.size, root: Math.round(rootSize * 100) / 100 } : null,
  };
}

// ---------------------------------------------------------------------------
// Raw measurements to the published shape
// ---------------------------------------------------------------------------

const hexOf = (c: RGBA) => toHex([c[0], c[1], c[2]]);
const byCount = <T extends { count: number }>(a: T, b: T) => b.count - a.count;
const SYSTEM_FONT =
  /^(system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica( neue)?|arial|sans-serif|serif|monospace|cursive|fantasy|times( new roman)?|georgia|courier( new)?|verdana|tahoma|menlo|consolas)$/i;

function fontSource(family: string, raw: Raw): { source: WidthTokens['fonts'][number]['source']; href: string | null } {
  const face = raw.fontFaces.find((f) => f.family.toLowerCase() === family.toLowerCase());
  if (face) return { source: /fonts\.(gstatic|googleapis)\.com/.test(face.src) ? 'google' : 'self-hosted', href: face.src || null };
  if (raw.googleFamilies.some((f) => f.toLowerCase() === family.toLowerCase())) return { source: 'google', href: null };
  if (SYSTEM_FONT.test(family)) return { source: 'system', href: null };
  return { source: 'unknown', href: null };
}

export function toWidthTokens(raw: Raw): WidthTokens {
  const bgRgb: RGB = [raw.background[0], raw.background[1], raw.background[2]];
  const type = {} as WidthTokens['type'];
  for (const k of ['body', 'h1', 'h2', 'h3', 'h4', 'p', 'small', 'button'] as const) {
    const t = raw.type[k];
    type[k] = t ? { ...t, color: hexOf(t.color) } : null;
  }
  return {
    meta: raw.meta,
    outline: raw.outline,
    background: toHex(bgRgb),
    colors: raw.colors
      .map((c) => ({
        hex: hexOf(c.rgba),
        alpha: c.rgba[3],
        count: c.count,
        props: c.props as WidthTokens['colors'][number]['props'],
        samples: c.samples,
        contrastOnBackground: round2(contrast(blend([c.rgba[0], c.rgba[1], c.rgba[2]], c.rgba[3], bgRgb), bgRgb)),
      }))
      .sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1))
      .slice(0, 40),
    fonts: raw.fonts
      .map((f) => ({ ...f, ...fontSource(f.family, raw) }))
      .sort(byCount),
    type,
    typeScale: [...raw.typeScale].sort((a, b) => a.size - b.size),
    spacing: {
      containerMaxWidth: [...raw.containerMaxWidth].sort(byCount).slice(0, 8),
      sectionPaddingY: [...raw.sectionPaddingY].sort(byCount).slice(0, 8),
      gap: [...raw.gap].sort(byCount).slice(0, 8),
    },
    radius: [...raw.radius].sort(byCount).slice(0, 8),
    buttons: raw.buttons.map((b) => ({ ...b, background: b.background[3] < 0.005 ? 'transparent' : hexOf(b.background), color: hexOf(b.color) })),
    links: { color: hexOf(raw.links.color), decoration: raw.links.decoration },
  };
}

// ---------------------------------------------------------------------------
// Running captures
// ---------------------------------------------------------------------------

export type CaptureOpts = {
  urls: string[];
  /** directory for a host (`URL.host`); the audit maps every host to its design/ directory */
  dirFor(host: string): string;
  widths: number[];
  screens: boolean;
  dismiss: boolean;
  pool: HostPool;
  cwd: string;
  log?: (msg: string) => void;
};

export type CaptureResult = {
  captured: { url: string; dir: string; page: string }[];
  skipped: { url: string; reason: string }[];
  failed: { url: string; reason: string }[];
};

/** `index` for `/`, otherwise the path segments joined with `--`. */
export function pageName(u: URL): string {
  const segs = u.pathname.split('/').filter(Boolean).map((s) => s.replace(/[^A-Za-z0-9._~-]/g, '_'));
  return segs.length ? segs.join('--') : 'index';
}

const bareHost = (host: string) => host.replace(/^www\./, '');

async function captureOne(browser: Browser, o: CaptureOpts, url: string, ua: string, dir: string) {
  const u = new URL(url);
  const name = pageName(u);
  const widths: Record<string, WidthTokens> = {};
  const dismissed: Record<string, Dismissed> = {};
  const modal: Record<string, Modal> = {};
  const notes: string[] = [];
  const files: string[] = [];
  let finalUrl = url;
  for (const w of o.widths) {
    await withPage(browser, { width: w, userAgent: ua }, async (page) => {
      const res = await o.pool.limiter(u.host).run(() => page.goto(url, { waitUntil: 'load', timeout: TIMEOUT_MS }));
      if (!res || res.status() >= 400) throw new Error(`HTTP ${res?.status() ?? 'no response'}`);
      finalUrl = page.url();
      dismissed[w] = o.dismiss ? await dismissConsent(page) : null;
      const raw = await afterNavigation(page, async () => {
        await settle(page);
        // After settle, because a newsletter popup usually opens on a timer or on scroll.
        modal[w] = await closeModal(page, o.dismiss);
        return page.evaluate(measure);
      });
      if (raw.smallBody) notes.push(`body font-size is ${raw.smallBody.body}px at ${w} (root ${raw.smallBody.root}px), under 12px; body type was read from the first visible p`);
      if (modal[w] && !modal[w]!.closed) notes.push(`an open modal (${modal[w]!.selector}) covers the page at ${w}; the screenshot shows it`);
      widths[w] = toWidthTokens(raw);
      if (o.screens) {
        const file = `${name}@${w}.jpg`;
        try {
          await page.screenshot({ path: join(dir, file), fullPage: true, type: 'jpeg', quality: 80 });
          files.push(file);
        } catch (e) {
          notes.push(`screenshot at ${w} failed: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`);
        }
      }
    });
  }
  const capturedAt = new Date().toISOString();
  const tokens: TokensFile = { url, host: u.host, path: u.pathname, capturedAt, browser: `Chromium ${browser.version()}`, widths };
  writeFileSync(join(dir, `${name}.tokens.json`), `${JSON.stringify(tokens, null, 2)}\n`);
  files.push(`${name}.tokens.json`);
  return { name, provenance: { url, finalUrl, capturedAt, browser: tokens.browser, userAgent: ua, viewports: o.widths.map((w) => ({ width: w, height: 900, deviceScaleFactor: 1 })), dismissed, modal, files, notes } };
}

function appendProvenance(dir: string, entries: unknown[]) {
  const file = join(dir, 'capture.json');
  let doc: { captures: unknown[] } = { captures: [] };
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(doc.captures)) doc = { captures: [] };
  } catch {
    // First run in this directory, or a file a human broke: start the log again.
  }
  doc.captures.push(...entries);
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

/** Captures every URL. Pages of one host go one at a time; at most two hosts run at once. */
export async function captureUrls(browser: Browser, o: CaptureOpts): Promise<CaptureResult> {
  const result: CaptureResult = { captured: [], skipped: [], failed: [] };
  const log = o.log ?? info;
  const groups = new Map<string, string[]>();
  for (const url of o.urls) {
    const host = new URL(url).host;
    groups.set(host, [...(groups.get(host) ?? []), url]);
  }
  const ua = await browserUserAgent(browser, `astro-kit/${kitVersion()} (+site rebuild inventory)`);

  const runHost = async (host: string, urls: string[]) => {
    const dir = o.dirFor(host);
    const existed = existsSync(dir);
    const provenance: unknown[] = [];
    for (const url of urls) {
      const u = new URL(url);
      if (isSkipped(u)) {
        result.skipped.push({ url, reason: 'admin, login or account path' });
        log(`skipped ${url} (admin, login or account path)`);
        continue;
      }
      const { rules } = await o.pool.robots(u.origin);
      if (!rules.allowed(pathOf(u))) {
        result.skipped.push({ url, reason: 'disallowed by robots.txt' });
        log(`skipped ${url} (disallowed by robots.txt)`);
        continue;
      }
      try {
        // Created at the first capture, so a host where every URL fails leaves no empty directory behind.
        mkdirSync(dir, { recursive: true });
        const done = await captureOne(browser, o, url, ua, dir);
        provenance.push(done.provenance);
        result.captured.push({ url, dir, page: done.name });
        log(`captured ${url} at ${o.widths.join(', ')}`);
      } catch (e) {
        const reason = (e instanceof Error ? e.message : String(e)).split('\n')[0];
        result.failed.push({ url, reason });
        log(`failed ${url}: ${reason}`);
      }
    }
    if (provenance.length) appendProvenance(dir, provenance);
    if (!existsSync(dir)) return;
    if (readdirSync(dir).some((f) => f.endsWith('.tokens.json'))) writeFileSync(join(dir, 'tokens.md'), tokensMarkdown(dir, o.cwd));
    else if (!existed && readdirSync(dir).length === 0) rmdirSync(dir);
  };

  const queue = [...groups];
  await Promise.all(
    [0, 1].map(async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await runHost(...next);
    }),
  );
  return result;
}

// ---------------------------------------------------------------------------
// tokens.md
// ---------------------------------------------------------------------------

const cell = (v: string | number | null | undefined) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const table = (head: string[], rows: (string | number | null)[][]) =>
  rows.length ? [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n') : '_none measured_';

function designRows(f: TokensFile, dir: string): string[] {
  const widths = Object.keys(f.widths).map(Number).sort((a, b) => a - b);
  const wide = String(widths.at(-1));
  const narrow = String(widths[0]);
  const W = f.widths[wide];
  const N = f.widths[narrow];
  const file = `${dir}/${pageName(new URL(f.url))}.tokens.json`;
  const rows: string[] = [];
  const row = (token: string, value: string, what: string, usedFor: string) => rows.push(`| ${token} | ${value} | ${file}, ${what} | proposed | ${usedFor} |`);

  row('color-background', W.background, `body background at ${wide}`, 'page ground');
  if (W.type.body) row('color-ink', W.type.body.color, `body color at ${wide}`, 'body text');
  // A colour painted as a background (a button, a band) says more about a brand than the browser's default link blue.
  const saturated = W.colors.filter((c) => c.alpha === 1 && chroma(parseHex(c.hex)) > 0.06);
  const filled = saturated.filter((c) => c.props.includes('background-color'));
  const accent = (filled.length ? filled : saturated).sort((a, b) => chroma(parseHex(b.hex)) - chroma(parseHex(a.hex)) || b.count - a.count)[0];
  if (accent) row('color-accent', accent.hex, `most saturated ${filled.length ? 'background' : 'colour'} of the ${W.colors.length} measured at ${wide}, used ${accent.count} times as ${accent.props.join(' and ')}`, `accent, contrast ${accent.contrastOnBackground}:1 on the ground`);
  if (W.type.body) row('font-body', W.type.body.family, `body font-family at ${wide}`, 'body text');
  if (W.type.h1 && W.type.h1.family !== W.type.body?.family) row('font-heading', W.type.h1.family, `h1 font-family at ${wide}`, 'headings');
  if (W.type.body) row('text-body', `${W.type.body.size}px`, `body font-size at ${wide}, ${N.type.body?.size ?? '?'}px at ${narrow}`, 'body text');
  if (W.type.h1) row('text-h1', `${W.type.h1.size}px`, `h1 font-size at ${wide}, ${N.type.h1?.size ?? '?'}px at ${narrow}`, 'page title');
  if (W.type.h2) row('text-h2', `${W.type.h2.size}px`, `h2 font-size at ${wide}, ${N.type.h2?.size ?? '?'}px at ${narrow}`, 'section heading');
  const cw = W.spacing.containerMaxWidth[0];
  if (cw) row('container-max', `${cw.value}px`, `most common max-width at ${wide} (${cw.count} elements)`, 'content width');
  const sp = W.spacing.sectionPaddingY[0];
  if (sp) row('section-padding-y', `${sp.value}px`, `most common vertical padding of full-width blocks at ${wide} (${sp.count})`, 'section rhythm');
  const rad = W.radius[0];
  row('radius', rad ? rad.value : '0', rad ? `most common non-zero border-radius at ${wide} (${rad.count})` : `no rounded element at ${wide}`, 'corners');
  return rows;
}

export function tokensMarkdown(dir: string, cwd: string): string {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.tokens.json'))
    .sort((a, b) => (a === 'index.tokens.json' ? -1 : b === 'index.tokens.json' ? 1 : a < b ? -1 : 1))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as TokensFile);
  const shownAt = shown(cwd, dir);
  const out: string[] = [
    `# Tokens: ${basename(dir)}`,
    '',
    `Written by \`astro-kit capture\`; re-run the command instead of editing. Every value below is a computed style read from the live page, and the \`.tokens.json\` beside this file holds the same data. A full-page screenshot resizes the viewport, so a site that moves things on \`resize\` can differ between the image and the numbers.`,
  ];
  for (const f of files) {
    const widths = Object.keys(f.widths).sort((a, b) => Number(a) - Number(b));
    const wide = f.widths[widths.at(-1)!];
    out.push('', `## ${f.url}`, '', `Captured ${f.capturedAt} with ${f.browser}.`, '');
    out.push('### Meta', '', table(['field', 'value'], Object.entries(wide.meta)), '');
    out.push('### Outline', '', wide.outline.length ? wide.outline.map((h) => `- h${h.level} ${cell(h.text)}`).join('\n') : '_no headings_', '');
    for (const w of widths.slice().reverse()) {
      const t = f.widths[w];
      out.push(`### Colours at ${w}`, '', `Ground ${t.background}.`, '');
      out.push(table(['hex', 'alpha', 'count', 'used as', 'contrast on ground', 'samples'], t.colors.slice(0, 14).map((c) => [c.hex, c.alpha, c.count, c.props.join(', '), `${c.contrastOnBackground}:1`, c.samples.join(', ')])), '');
    }
    out.push('### Fonts', '', table(['family', 'weights', 'count', 'source', 'href'], wide.fonts.map((x) => [x.family, x.weights.join(', '), x.count, x.source, x.href])), '');
    const roles = ['body', 'h1', 'h2', 'h3', 'h4', 'p', 'small', 'button'] as const;
    out.push(
      '### Type',
      '',
      table(
        ['role', 'family', ...widths.map((w) => `size at ${w}`), 'line height', 'weight', 'letter spacing', 'colour'],
        roles.flatMap((r) => {
          const t = wide.type[r];
          return t ? [[r, t.family, ...widths.map((w) => f.widths[w].type[r]?.size ?? ''), t.lineHeight ?? 'normal', t.weight, t.letterSpacing ?? 'normal', t.color]] : [];
        }),
      ),
      '',
    );
    const sizes = [...new Set(widths.flatMap((w) => f.widths[w].typeScale.map((s) => s.size)))].sort((a, b) => a - b);
    out.push('### Type scale', '', table(['font-size', ...widths.map((w) => `count at ${w}`)], sizes.map((s) => [`${s}px`, ...widths.map((w) => f.widths[w].typeScale.find((x) => x.size === s)?.count ?? 0)])), '');
    out.push(
      '### Spacing and radius',
      '',
      table(
        ['measure', 'value', 'count'],
        [
          ...wide.spacing.containerMaxWidth.map((v) => ['container max-width', `${v.value}px`, v.count]),
          ...wide.spacing.sectionPaddingY.map((v) => ['section padding-y', `${v.value}px`, v.count]),
          ...wide.spacing.gap.map((v) => ['gap', `${v.value}px`, v.count]),
          ...wide.radius.map((v) => ['radius', v.value, v.count]),
        ],
      ),
      '',
    );
    if (wide.buttons.length) out.push('### Buttons', '', table(['text', 'background', 'colour', 'radius', 'padding y', 'padding x', 'font size', 'weight'], wide.buttons.map((b) => [b.text, b.background, b.color, b.radius, b.paddingY, b.paddingX, b.fontSize, b.fontWeight])), '');
    out.push(`Links: ${wide.links.color}, ${wide.links.decoration}.`);
  }
  out.push('', '## Ready to paste into spec/design.md', '', 'All rows are `proposed`. Copy the ones you want, then get them approved before they reach `src/styles/global.css`.', '');
  const first = files[0];
  out.push(first ? ['| token | value | source | status | used for |', '|---|---|---|---|---|', ...designRows(first, shownAt)].join('\n') : '_no pages captured_', '');
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------

export async function cmdCapture(argv: string[], cwd: string): Promise<number> {
  const a = parseCapture(argv);
  const hosts = new Set(a.urls.map((u) => new URL(u).host));
  // A single host writes straight into --out; several hosts need a directory each under it.
  const base = a.out && hosts.size === 1 ? resolve(cwd, a.out) : resolveOut(cwd, a.out, 'spec/references');
  const dirFor = (host: string) => (a.out && hosts.size === 1 ? base : join(base, bareHost(host.replace(/:\d+$/, ''))));
  const pool = new HostPool();
  const res = await withBrowser((b) => captureUrls(b, { urls: a.urls, dirFor, widths: a.widths, screens: a.screens, dismiss: a.dismiss, pool, cwd }));
  const dirs = [...new Set(res.captured.map((c) => shown(cwd, c.dir)))];
  const attention = res.skipped.length + res.failed.length;
  info(`captured ${res.captured.length} page(s) at ${a.widths.join(', ')}${dirs.length ? ` into ${dirs.join(', ')}` : ''}${attention ? `; ${res.skipped.length} skipped, ${res.failed.length} failed` : ''}`);
  return attention ? 2 : 0;
}
