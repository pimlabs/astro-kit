// HTML facts for the audit: meta, headings, forms, trackers, and the main content as the sectioned Markdown of docs/intake-formats.md, audit/pages.
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';
// @ts-expect-error turndown-plugin-gfm ships no types
import { gfm } from 'turndown-plugin-gfm';

export type FormField = {
  name: string;
  type: string;
  required: boolean;
  label: string | null;
  options?: string[];
  /** set when the input has no name attribute and the name came from a framework binding or its id */
  nameFrom?: 'wire:model' | 'x-model' | 'v-model' | 'id';
};

export type AuditForm = {
  index: number;
  id: string | null;
  action: string;
  method: 'get' | 'post';
  enctype: string;
  postsTo: 'same-origin' | 'third-party' | 'none';
  postsToHost: string | null;
  fields: FormField[];
  /** livewire and js forms submit through script, so `action` is not where the data goes */
  handler: 'native' | 'livewire' | 'js';
  purpose: 'search' | 'newsletter' | 'contact' | 'login' | 'unknown';
  /** set by the audit: `<path>#<index>` of the first page with the same action, method and fields */
  group?: string;
};

export type Tracker = {
  host: string;
  kind: 'ga4' | 'gtm' | 'clarity' | 'meta_pixel' | 'other';
  /** measurement, container, pixel or site ids found in the page, sorted; absent when none was found */
  ids?: string[];
};

export type NavLink = { label: string; href: string };

export type PageFacts = {
  title: string;
  description: string;
  canonical: string | null;
  robots: string | null;
  lang: string | null;
  hreflang: { lang: string; href: string }[];
  og: { title?: string; description?: string; image?: string };
  jsonLdTypes: string[];
  /** meta tags that prove ownership to Search Console, Bing, Meta and the like */
  verification: { name: string; content: string }[];
  h1: string[];
  headings: { level: number; text: string }[];
  forms: AuditForm[];
  wordCount: number;
  /** every same-document link, absolute, hash removed */
  links: string[];
  /** feed URLs advertised by <link rel="alternate"> */
  feeds: string[];
  trackers: Tracker[];
  /** link labels of the primary navigation: the header nav, else the first nav */
  nav: NavLink[];
  /** a pager or load-more control with no real link, so later pages are reachable only through script */
  jsPagination: boolean;
  /** inputs, selects and textareas outside any form, as `<tag>[type=<type>] <name or id>` */
  widgets: string[];
  /** cleaned main-content HTML, input to `toSectionedMarkdown` */
  mainHtml: string;
};

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Text of a heading as a reader sees it. Themes split a headline into block spans or <br> lines, which
 * textContent glues into "once.Build"; a space goes in at a <br> and after sentence punctuation
 * that meets the next word directly.
 */
export function headingText(el: Node): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      const t = n.textContent ?? '';
      if (/[.!?;:,]$/.test(out) && /^[^\s.!?;:,)\]'"]/.test(t)) out += ' ';
      out += t;
    } else if ((n as Element).tagName === 'BR') out += ' ';
    else n.childNodes.forEach(walk);
  };
  walk(el);
  return squash(out);
}

/** Lowercase ASCII kebab-case, accents folded; empty input gives 'section'. */
export function kebab(text: string): string {
  const k = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return k || 'section';
}

/** The file stem under live/ and pages/ for a path: `/` is index, `/a/b/` is a/b, `/x.php` is x.php. */
export function slugFor(path: string): string {
  const clean = path.split('?')[0].replace(/^\/+|\/+$/g, '');
  if (!clean) return 'index';
  return clean
    .split('/')
    .map((seg) => (seg === '.' || seg === '..' ? '_' : seg.replace(/[^A-Za-z0-9._~%+@=,-]/g, '_')))
    .join('/');
}

// ---------------------------------------------------------------------------
// Trackers
// ---------------------------------------------------------------------------

// `ids` patterns capture the id in group 1. An id is what a rebuild must carry over, or deliberately drop.
const TRACKERS: { re: RegExp; host: string; kind: Tracker['kind']; ids?: RegExp[] }[] = [
  { re: /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,}/, host: 'googletagmanager.com', kind: 'gtm', ids: [/\b(GTM-[A-Z0-9]{4,10})\b/g] },
  {
    re: /googletagmanager\.com\/gtag\/js|google-analytics\.com|gtag\(\s*['"]config['"]/,
    host: 'googletagmanager.com',
    kind: 'ga4',
    ids: [/\b(G-[A-Z0-9]{6,12})\b/g, /\b(UA-\d{4,10}-\d{1,4})\b/g],
  },
  { re: /clarity\.ms|["']clarity["']\s*,\s*["']script["']/, host: 'clarity.ms', kind: 'clarity', ids: [/clarity\.ms\/tag\/([a-z0-9]{6,})/gi, /["']clarity["']\s*,\s*["']script["']\s*,\s*["']([a-z0-9]{6,})["']/gi] },
  { re: /connect\.facebook\.net|fbq\(\s*['"]init/, host: 'connect.facebook.net', kind: 'meta_pixel', ids: [/fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{6,20})/g] },
  { re: /static\.hotjar\.com/, host: 'static.hotjar.com', kind: 'other', ids: [/\bhjid\s*:\s*(\d{4,12})/g, /hotjar-(\d{4,12})\.js/g] },
  { re: /cdn\.segment\.com/, host: 'cdn.segment.com', kind: 'other' },
  { re: /cdn\.mxpnl\.com|api\.mixpanel\.com/, host: 'mixpanel.com', kind: 'other' },
  { re: /analytics\.tiktok\.com/, host: 'analytics.tiktok.com', kind: 'other' },
  { re: /snap\.licdn\.com/, host: 'snap.licdn.com', kind: 'other' },
  { re: /plausible\.io\/js/, host: 'plausible.io', kind: 'other' },
  { re: /doubleclick\.net|googleadservices\.com/, host: 'doubleclick.net', kind: 'other' },
  { re: /js\.hs-scripts\.com|js\.hsforms\.net/, host: 'js.hs-scripts.com', kind: 'other' },
];

export function detectTrackers(html: string): Tracker[] {
  const seen = new Map<string, Tracker>();
  for (const t of TRACKERS) {
    if (!t.re.test(html)) continue;
    const ids = [...new Set((t.ids ?? []).flatMap((re) => [...html.matchAll(re)].map((m) => m[1])))].sort();
    seen.set(`${t.host}|${t.kind}`, { host: t.host, kind: t.kind, ...(ids.length ? { ids } : {}) });
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

const NON_FIELD = new Set(['submit', 'button', 'reset', 'image']);

const BINDINGS: { prefix: string; from: NonNullable<FormField['nameFrom']> }[] = [
  { prefix: 'wire:model', from: 'wire:model' },
  { prefix: 'x-model', from: 'x-model' },
  { prefix: 'v-model', from: 'v-model' },
];

/** The field name of an input: its name attribute, else a framework model binding, else its id. */
function fieldName(el: Element): { name: string; from?: FormField['nameFrom'] } | null {
  const name = el.getAttribute('name');
  if (name) return { name };
  for (const b of BINDINGS) {
    const attr = Array.from(el.attributes).find((a) => a.name === b.prefix || a.name.startsWith(`${b.prefix}.`));
    if (attr?.value.trim()) return { name: attr.value.trim(), from: b.from };
  }
  const id = el.getAttribute('id');
  return id ? { name: id, from: 'id' } : null;
}

const SUBMIT_LISTENER = /^(onsubmit|@submit(\.|$)|x-on:submit(\.|$)|v-on:submit(\.|$))/i;

function formHandler(form: Element): AuditForm['handler'] {
  const all = [form, ...Array.from(form.querySelectorAll('*'))];
  const names = all.flatMap((el) => Array.from(el.attributes).map((a) => a.name.toLowerCase()));
  if (names.some((n) => n.startsWith('wire:submit'))) return 'livewire';
  return names.some((n) => SUBMIT_LISTENER.test(n)) ? 'js' : 'native';
}

function formPurpose(form: Element, fields: FormField[], action: string): AuditForm['purpose'] {
  const hint = `${form.getAttribute('id') ?? ''} ${form.getAttribute('class') ?? ''} ${action} ${form.getAttribute('role') ?? ''}`.toLowerCase();
  const names = fields.map((f) => `${f.name} ${f.type}`.toLowerCase()).join(' ');
  if (fields.some((f) => f.type === 'password') || /login|signin|sign-in/.test(hint)) return 'login';
  if (form.getAttribute('role') === 'search' || fields.some((f) => f.type === 'search') || /search/.test(hint) || (fields.length === 1 && /^(s|q|query|search)\b/.test(names))) return 'search';
  if (/newsletter|subscribe|mailchimp|mc4wp|sendinblue|brevo|klaviyo/.test(hint)) return 'newsletter';
  const visible = fields.filter((f) => f.type !== 'hidden');
  if (visible.length <= 2 && visible.some((f) => f.type === 'email')) return 'newsletter';
  if (fields.some((f) => f.type === 'textarea') || /message|contact|enquiry|inquiry/.test(`${hint} ${names}`)) return 'contact';
  return 'unknown';
}

export function extractForms(doc: Document, pageUrl: string, origin: string): AuditForm[] {
  const labelFor = new Map<string, string>();
  for (const l of Array.from(doc.querySelectorAll('label[for]'))) labelFor.set(l.getAttribute('for')!, squash(l.textContent));

  const labelOf = (el: Element): string | null => {
    const id = el.getAttribute('id');
    if (id && labelFor.get(id)) return labelFor.get(id)!;
    const wrap = el.closest('label');
    if (wrap) {
      const c = wrap.cloneNode(true) as Element;
      for (const n of Array.from(c.querySelectorAll('input, select, textarea'))) n.remove();
      if (squash(c.textContent)) return squash(c.textContent);
    }
    return squash(el.getAttribute('aria-label')) || squash(el.getAttribute('placeholder')) || null;
  };

  const originHost = new URL(origin).hostname.replace(/^www\./, '');
  return Array.from(doc.querySelectorAll('form')).map((form, index) => {
    const rawAction = (form.getAttribute('action') ?? '').trim();
    const inert = /^(javascript:|#|mailto:)/i.test(rawAction);
    let action = pageUrl;
    if (rawAction && !inert) {
      try {
        action = new URL(rawAction, pageUrl).href;
      } catch {
        action = pageUrl;
      }
    }
    const method = (form.getAttribute('method') ?? 'get').toLowerCase() === 'post' ? 'post' : 'get';
    const host = new URL(action).hostname;
    const postsTo = inert ? 'none' : host.replace(/^www\./, '') === originHost ? 'same-origin' : 'third-party';

    const fields: FormField[] = [];
    const groups = new Map<string, FormField>();
    for (const el of Array.from(form.querySelectorAll('input, select, textarea'))) {
      const named = fieldName(el);
      const tag = el.tagName.toLowerCase();
      const type = tag === 'input' ? (el.getAttribute('type') ?? 'text').toLowerCase() : tag;
      if (!named || NON_FIELD.has(type)) continue;
      const { name } = named;
      const from = named.from ? { nameFrom: named.from } : {};
      const required = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';
      if (type === 'hidden') {
        fields.push({ name, type, required: false, label: null, ...from });
      } else if (type === 'radio' || type === 'checkbox') {
        const opt = el.getAttribute('value') || labelOf(el) || 'on';
        const key = `${type}:${name}`;
        let g = groups.get(key);
        if (!g) {
          const legend = el.closest('fieldset')?.querySelector('legend');
          g = { name, type, required, label: legend ? squash(legend.textContent) : null, options: [], ...from };
          groups.set(key, g);
          fields.push(g);
        }
        g.required ||= required;
        if (!g.options!.includes(opt)) g.options!.push(opt);
      } else if (tag === 'select') {
        const options = Array.from(el.querySelectorAll('option')).map((o) => squash(o.textContent)).filter(Boolean);
        fields.push({ name, type, required, label: labelOf(el), options, ...from });
      } else {
        fields.push({ name, type, required, label: labelOf(el), ...from });
      }
    }
    return {
      index,
      id: form.getAttribute('id') || null,
      action,
      method,
      enctype: (form.getAttribute('enctype') || 'application/x-www-form-urlencoded').toLowerCase(),
      postsTo,
      postsToHost: postsTo === 'none' ? null : host,
      fields,
      handler: formHandler(form),
      purpose: formPurpose(form, fields, action),
    } satisfies AuditForm;
  });
}

// ---------------------------------------------------------------------------
// Page facts
// ---------------------------------------------------------------------------

function jsonLdTypes(doc: Document): string[] {
  const types = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    for (const t of [o['@type']].flat()) if (typeof t === 'string') types.add(t);
    if (o['@graph']) walk(o['@graph']);
  };
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      walk(JSON.parse(s.textContent ?? ''));
    } catch {
      // A malformed block is the live site's problem, not the audit's.
    }
  }
  return [...types];
}

/** The same names as `headFacts` in the parity gate, which fails when the new home page lacks one. */
const VERIFICATION = /verif|^msvalidate\.01$/i;

export const verificationIn = (html: string) => verificationTags(parseHTML(html).document);

function verificationTags(doc: Document): PageFacts['verification'] {
  return Array.from(doc.querySelectorAll('meta[content]')).flatMap((m) => {
    const name = m.getAttribute('name') ?? m.getAttribute('property') ?? '';
    const content = squash(m.getAttribute('content'));
    return content && VERIFICATION.test(name) ? [{ name, content }] : [];
  });
}

const FILE_SCHEME = /^(mailto:|tel:|javascript:|data:|sms:|whatsapp:)/i;
/** Cloudflare's own paths (email protection, challenge scripts): never a page of the site. */
const CDN_CGI = /^\/cdn-cgi\//;

/** Cloudflare email protection: the first byte is the XOR key of the rest. Null when the hex does not decode. */
export function decodeCfEmail(hex: string): string | null {
  if (!/^(?:[0-9a-f]{2}){2,}$/i.test(hex)) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return /^[^\s@]+@[^\s@]+$/.test(out) ? out : null;
}

/**
 * Cloudflare rewrites every email address into `[email protected]` plus a hex payload. The page as a reader sees it
 * shows the address, so the payload is decoded back in place; an anchor to /cdn-cgi/l/email-protection becomes mailto:.
 */
function restoreCfEmails(root: Element): void {
  for (const el of Array.from(root.querySelectorAll('[data-cfemail]'))) {
    const email = decodeCfEmail(el.getAttribute('data-cfemail') ?? '');
    if (email) el.replaceWith(root.ownerDocument.createTextNode(email));
    else el.remove();
  }
  for (const a of Array.from(root.querySelectorAll('a[href*="/cdn-cgi/l/email-protection"]'))) {
    const email = decodeCfEmail((a.getAttribute('href') ?? '').split('#')[1] ?? '');
    if (email) a.setAttribute('href', `mailto:${email}`);
    else a.replaceWith(...Array.from(a.childNodes));
  }
}

const BANNER = /banner|slider|carousel|swiper|slick|splide|glide|hero-bg|owl-/i;
const attrs = (el: Element) => `${el.getAttribute('id') ?? ''} ${el.getAttribute('class') ?? ''}`;

/** Images that are not content: an explicit empty alt (decorative), a banner file, or anything inside a slider or banner. */
function dropBannerImages(root: Element): void {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    let banner = img.getAttribute('alt') === '' || BANNER.test(`${attrs(img)} ${img.getAttribute('src') ?? ''}`);
    for (let p = img.parentElement; !banner && p && p !== root.parentElement; p = p.parentElement) banner = BANNER.test(attrs(p));
    if (banner) img.remove();
  }
}

/** Main content HTML: main, [role=main], article or body, minus page chrome, forms, scripts and banner images. */
export function cleanMain(doc: Document): { html: string; text: string } {
  const root = doc.querySelector('main') ?? doc.querySelector('[role="main"]') ?? doc.querySelector('article') ?? doc.body;
  if (!root) return { html: '', text: '' };
  const clone = root.cloneNode(true) as Element;
  for (const n of Array.from(clone.querySelectorAll('nav, aside, form, script, style, noscript, svg, template'))) n.remove();
  restoreCfEmails(clone);
  dropBannerImages(clone);
  // A <header> or <footer> inside an article or section is content (the post title lives there); only page-level ones are chrome.
  for (const n of Array.from(clone.querySelectorAll('header, footer'))) {
    if (!n.parentElement?.closest('article, main, section')) n.remove();
  }
  return { html: clone.innerHTML, text: squash(clone.textContent) };
}

/** The primary navigation: `header nav`, a nav labelled main or primary, `[role=navigation]`, then the first nav. */
function primaryNav(doc: Document, abs: (href: string | null) => string | null, origin: string): NavLink[] {
  const labelled = Array.from(doc.querySelectorAll('nav[aria-label]')).find((n) => /main|primary|utama/i.test(n.getAttribute('aria-label') ?? ''));
  const nav = doc.querySelector('header nav') ?? labelled ?? doc.querySelector('[role="navigation"]') ?? doc.querySelector('nav');
  if (!nav) return [];
  const out: NavLink[] = [];
  for (const a of Array.from(nav.querySelectorAll('a[href]'))) {
    const label = squash(a.textContent) || squash(a.getAttribute('aria-label'));
    const href = abs(a.getAttribute('href'));
    if (!label || !href || out.some((l) => l.label === label) || out.length >= 40) continue;
    const u = new URL(href);
    out.push({ label, href: u.origin === new URL(origin).origin ? u.pathname + u.search : href });
  }
  return out;
}

const PAGER = /pagination|pager|paging|load-?more|infinite/i;
const PAGER_EXEMPT = /swiper|slick|carousel|slider|glide|splide|owl-/i;
const MORE_LABEL = /^(load more|show more|more posts|view more|see more|muat lebih( banyak)?|lihat lebih banyak|tampilkan lebih banyak)$/i;
const realHref = (a: Element) => {
  const h = (a.getAttribute('href') ?? '').trim();
  return h !== '' && !h.startsWith('#') && !/^javascript:/i.test(h);
};

/** A pager container with no real link, or a load-more control that is a button or a dead anchor. */
function jsOnlyPagination(doc: Document): boolean {
  for (const el of Array.from(doc.querySelectorAll('[class], [id]'))) {
    const a = attrs(el);
    if (!PAGER.test(a) || PAGER_EXEMPT.test(a)) continue;
    if (el.tagName === 'A' ? !realHref(el) : !Array.from(el.querySelectorAll('a[href]')).some(realHref)) return true;
  }
  return Array.from(doc.querySelectorAll('button, a, [role="button"]')).some((el) => MORE_LABEL.test(squash(el.textContent)) && (el.tagName !== 'A' || !realHref(el)));
}

const WIDGET_SKIP = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

/** Inputs outside every form: a calculator, a filter or a search box that script reads, invisible to the forms list. */
function widgetsOutsideForms(doc: Document): string[] {
  const out: string[] = [];
  for (const el of Array.from(doc.querySelectorAll('input, select, textarea'))) {
    if (el.closest('form')) continue;
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? (el.getAttribute('type') ?? 'text').toLowerCase() : '';
    if (WIDGET_SKIP.has(type)) continue;
    const name = fieldName(el)?.name ?? '';
    const desc = `${tag}${type ? `[type=${type}]` : ''}${name ? ` ${name}` : ''}`;
    if (!out.includes(desc) && out.length < 20) out.push(desc);
  }
  return out;
}

export function extractPage(html: string, pageUrl: string, origin: string): PageFacts {
  const { document: doc } = parseHTML(html);
  const meta = (sel: string) => squash(doc.querySelector(sel)?.getAttribute('content')) || undefined;
  const baseHref = doc.querySelector('base[href]')?.getAttribute('href');
  const base = baseHref ? new URL(baseHref, pageUrl).href : pageUrl;
  const abs = (href: string | null | undefined): string | null => {
    if (!href || FILE_SCHEME.test(href.trim())) return null;
    try {
      const u = new URL(href.trim(), base);
      u.hash = '';
      if (CDN_CGI.test(u.pathname)) return null;
      return u.href;
    } catch {
      return null;
    }
  };

  const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    .map((h) => ({ level: Number(h.tagName[1]), text: headingText(h) }))
    .filter((h) => h.text);
  const canonicalHref = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  const og = { title: meta('meta[property="og:title"]'), description: meta('meta[property="og:description"]'), image: meta('meta[property="og:image"]') };
  const main = cleanMain(doc);

  const links = new Set<string>();
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const u = abs(a.getAttribute('href'));
    if (u) links.add(u);
  }
  const feeds = new Set<string>();
  for (const l of Array.from(doc.querySelectorAll('link[rel="alternate"]'))) {
    if (/rss|atom/i.test(l.getAttribute('type') ?? '')) {
      const u = abs(l.getAttribute('href'));
      if (u) feeds.add(u);
    }
  }

  return {
    title: squash(doc.querySelector('title')?.textContent),
    description: meta('meta[name="description"]') ?? '',
    canonical: canonicalHref ? abs(canonicalHref) : null,
    robots: meta('meta[name="robots"]') ?? null,
    lang: doc.documentElement?.getAttribute('lang') || null,
    hreflang: Array.from(doc.querySelectorAll('link[rel="alternate"][hreflang]')).flatMap((l) => {
      const href = abs(l.getAttribute('href'));
      return href ? [{ lang: l.getAttribute('hreflang')!, href }] : [];
    }),
    og: Object.fromEntries(Object.entries(og).filter(([, v]) => v)) as PageFacts['og'],
    jsonLdTypes: jsonLdTypes(doc),
    verification: verificationTags(doc),
    h1: headings.filter((h) => h.level === 1).map((h) => h.text),
    headings,
    forms: extractForms(doc, pageUrl, origin),
    wordCount: main.text ? main.text.split(' ').length : 0,
    links: [...links],
    feeds: [...feeds],
    trackers: detectTrackers(html),
    nav: primaryNav(doc, abs, origin),
    jsPagination: jsOnlyPagination(doc),
    widgets: widgetsOutsideForms(doc),
    mainHtml: main.html,
  };
}

// ---------------------------------------------------------------------------
// Sectioned Markdown (docs/intake-formats.md, audit/pages)
// ---------------------------------------------------------------------------

function turndown(): TurndownService {
  const t = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '_' });
  t.use(gfm);
  t.remove(['script', 'style', 'noscript', 'iframe']);
  // Headings become a role comment plus the plain text line, so a spec section never carries a Markdown heading of its own.
  t.addRule('specHeading', {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    replacement: (_c, node) => {
      const text = headingText(node);
      return text ? `\n\n<!-- ${node.nodeName.toLowerCase()} -->\n${text}\n\n` : '';
    },
  });
  return t;
}

export function toSectionedMarkdown(mainHtml: string): string {
  const md = turndown()
    .turndown(mainHtml)
    .replace(/^(\s*)-   /gm, '$1- ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  type Section = { id: string; lines: string[] };
  const sections: Section[] = [{ id: 'hero', lines: [] }];
  const used = new Map<string, number>();
  const lines = md.split('\n');
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line)) fence = !fence;
    if (!fence && line === '<!-- h2 -->') {
      const text = lines[i + 1] ?? '';
      let id = kebab(text);
      const n = (used.get(id) ?? 0) + 1;
      used.set(id, n);
      if (n > 1) id = `${id}-${n}`;
      sections.push({ id, lines: [line] });
      continue;
    }
    sections.at(-1)!.lines.push(line);
  }

  const body = (s: Section) => s.lines.join('\n').trim();
  // An empty lead-in before the first h2 would only be a gap marker for a section nobody wrote.
  const kept = sections.length > 1 && !body(sections[0]) ? sections.slice(1) : sections;
  return kept.map((s) => `## ${s.id}\n\n${body(s)}`.trimEnd()).join('\n\n') + '\n';
}

export function pageSpecMarkdown(o: { url: string; capturedOn: string; liveFile: string; title: string; description: string; mainHtml: string }): string {
  const q = (s: string) => JSON.stringify(s);
  return [
    '---',
    'status: draft',
    'source:',
    `  - ${o.liveFile}`,
    'seo:',
    `  title: ${q(o.title)}`,
    `  description: ${q(o.description)}`,
    '---',
    '',
    `<!-- captured from ${o.url} on ${o.capturedOn} -->`,
    '',
    toSectionedMarkdown(o.mainHtml),
  ].join('\n');
}
