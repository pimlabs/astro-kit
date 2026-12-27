import { describe, expect, test } from 'bun:test';
import {
  ROUTE_SEO,
  SITE_NAME,
  absoluteUrl,
  editableSeo,
  generatedOgImagePath,
  machineDate,
  metaDescription,
  normalizePath,
  ogImageKey,
  resolveSeo,
} from './seo';
import { FALLBACK_SITE_URL, siteUrl } from './build-config.mjs';
import { SITE_SETTINGS } from './site-settings';

describe('normalizePath', () => {
  test('adds the trailing slash and roots at /', () => {
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('')).toBe('/');
    expect(normalizePath('/contact')).toBe('/contact/');
    expect(normalizePath('/contact/')).toBe('/contact/');
    expect(normalizePath('contact?x=1#top')).toBe('/contact/');
  });
});

describe('siteUrl', () => {
  test('a bare host gets https, a full URL stays', () => {
    expect(siteUrl('www.example.com')).toBe('https://www.example.com');
    expect(siteUrl(' https://www.example.com ')).toBe('https://www.example.com');
    expect(siteUrl('http://localhost:4321')).toBe('http://localhost:4321');
  });
  test('nothing set gives the fallback', () => {
    expect(siteUrl(undefined)).toBe(FALLBACK_SITE_URL);
    expect(siteUrl('  ')).toBe(FALLBACK_SITE_URL);
  });
});

describe('ogImageKey', () => {
  test('home is the literal key', () => {
    expect(ogImageKey('/')).toBe('home');
  });
  test('slashed and unslashed paths give the same key', () => {
    expect(ogImageKey('/contact/')).toBe('contact');
    expect(ogImageKey('/contact')).toBe('contact');
    expect(ogImageKey('/a/b/')).toBe('a/b');
  });
});

describe('generatedOgImagePath', () => {
  test('every ROUTE_SEO key has a card at /open-graph/<key>.png', () => {
    for (const path of Object.keys(ROUTE_SEO)) {
      expect(generatedOgImagePath(path)).toBe(`/open-graph/${ogImageKey(path)}.png`);
    }
  });
  test('a route outside the table has none', () => {
    expect(generatedOgImagePath('/nowhere/')).toBeNull();
  });
});

describe('ROUTE_SEO', () => {
  // Drafts are included: an editor publishes one without touching this table. A page
  // the site adds is left to scripts/check-dist-seo.mjs, which knows the noindex pages
  // and names the two that share a text.
  test("the starter's pages do not share a description", () => {
    const descriptions = ['/', '/contact/', '/privacy-policy/', '/terms/'].flatMap((path) => ROUTE_SEO[path]?.description ?? []);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });
});

describe('editableSeo', () => {
  const others = {
    '/': { title: `Contact | ${SITE_NAME}`, description: 'What we do.' },
    '/terms/': { title: 'Terms', description: 'The terms.' },
  };
  const row = (title: string | null, description: string | null) =>
    editableSeo('/contact/', { title: [title, 'Contact', 'Get in touch'], description: [description, 'How to reach us.'] }, others);
  test('the saved text wins, on one line', () => {
    expect(row(' Visit us ', 'Open\nevery day.')).toEqual({ title: 'Visit us', description: 'Open every day.' });
  });
  test('an empty text, or one another page shows, gives the next one', () => {
    const standard = { title: 'Get in touch', description: 'How to reach us.' };
    expect(row(null, '')).toEqual(standard);
    expect(row('Terms', 'What we do.')).toEqual(standard);
    expect(row('Contact', ' The  terms. ')).toEqual(standard);
  });
  test('a row already in the table is not its own twin', () => {
    const table = { ...others, '/contact/': { title: 'Visit us', description: 'Open every day.' } };
    const seo = editableSeo('/contact/', { title: ['Visit us'], description: ['Open every day.'] }, table);
    expect(seo).toEqual(table['/contact/']);
  });
  test('without any description the row has none, and the head shows the site default', () => {
    expect(editableSeo('/about/', { title: ['About'], description: ['', null] }, others)).toEqual({ title: 'About', description: '' });
    ROUTE_SEO['/row-for-this-test/'] = { title: 'About', description: '' };
    expect(resolveSeo('/row-for-this-test/').description).toBe(metaDescription(SITE_SETTINGS.seo.defaultDescription));
    delete ROUTE_SEO['/row-for-this-test/'];
  });
  test('when every text is taken, the row is still its own', () => {
    const description = `The terms. ${'word '.repeat(40)}`;
    const taken = { '/a/': { title: 'Services', description: metaDescription(description) } };
    const seo = editableSeo('/services/', { title: ['Services'], description: [description] }, taken);
    expect(seo.title).toBe('Services (services)');
    expect(seo.description).toStartWith('Services (services): The terms.');
    expect(seo.description.length).toBeLessThanOrEqual(160);
  });
});

describe('metaDescription', () => {
  test('a text that fits stays', () => {
    expect(metaDescription(' Opening hours. ')).toBe('Opening hours.');
    expect(metaDescription('x'.repeat(160))).toBe('x'.repeat(160));
  });
  test('a longer one ends after a word, never after an abbreviation', () => {
    const text = `Your first visit is with dr. Sam Example in room No. 4, ${'who explains each step '.repeat(8)}`;
    expect(metaDescription(text)).toMatch(/^Your first visit is with dr\. Sam Example in room No\. 4, .*[a-z]\u2026$/);
    const atTheDot = `${'word '.repeat(30)}dr. ${'Sam '.repeat(10)}`;
    expect(metaDescription(atTheDot)).toEndWith('word dr. Sam\u2026');
    for (const long of [text, 'tooth '.repeat(40), 'x'.repeat(200), `a ${'x'.repeat(200)}`]) {
      const cut = metaDescription(long);
      expect(cut.length).toBeLessThanOrEqual(160);
      expect(cut.length).toBeGreaterThan(80);
      expect(long.startsWith(cut.slice(0, -1))).toBe(true);
    }
  });
  test('an emoji is never cut in half', () => {
    const smile = String.fromCodePoint(0x1f600);
    expect(metaDescription(`x${smile.repeat(100)}`)).toBe(`x${smile.repeat(79)}\u2026`);
    expect(metaDescription(smile.repeat(100))).toBe(`${smile.repeat(79)}\u2026`);
  });
});

describe('machineDate', () => {
  test('keeps a day, and a time that names its zone', () => {
    expect(machineDate('2026-01-31')).toBe('2026-01-31');
    expect(machineDate('2026-01-31T08:00:00+07:00')).toBe('2026-01-31T08:00:00+07:00');
    expect(machineDate(new Date('2026-01-31'))).toBe('2026-01-31');
  });
  test('a time without a zone keeps its day', () => {
    expect(machineDate('2026-01-31T08:00')).toBe('2026-01-31');
    expect(machineDate('2026-01-31T99:00Z')).toBe('2026-01-31');
    // How YAML hands over an unquoted 2026-01-31T08:00:00.
    expect(machineDate(new Date('2026-01-31T08:00:00Z'))).toBe('2026-01-31');
  });
  test('anything else is left out', () => {
    for (const value of [null, undefined, '', '31 January', '2026-02-30', new Date('no')]) expect(machineDate(value)).toBeUndefined();
  });
});

describe('resolveSeo', () => {
  test('the home title is the site default title, without a suffix', () => {
    expect(resolveSeo('/').title).toBe(SITE_SETTINGS.seo.defaultTitle);
  });
  test('every other route is "<title> | <site name>"', () => {
    const seo = resolveSeo('/contact/');
    expect(seo.title).toBe(`${ROUTE_SEO['/contact/']?.title} | ${SITE_NAME}`);
  });
  test('an explicit title is used as given', () => {
    expect(resolveSeo('/contact/', { title: 'Exactly this' }).title).toBe('Exactly this');
  });
  test('the canonical carries the trailing slash', () => {
    const seo = resolveSeo('/contact', {}, 'https://example.test/');
    expect(seo.canonical).toBe('https://example.test/contact/');
    expect(seo.path).toBe('/contact/');
  });
  test('a noindex page is not indexable', () => {
    const seo = resolveSeo('/404/', { noindex: true });
    expect(seo.indexable).toBe(false);
    expect(seo.robots).toBe('noindex, nofollow');
    expect(resolveSeo('/').indexable).toBe(true);
  });
  test('og:image is the generated card, and the home card for a route outside the table', () => {
    const home = resolveSeo('/', {}, 'https://example.test');
    expect(home.ogImage).toBe('https://example.test/open-graph/home.png');
    expect(home.ogImageWidth).toBe(1200);
    const unknown = resolveSeo('/nowhere/');
    expect(unknown.ogImage).toEndWith('/open-graph/home.png');
    expect([unknown.ogImageAlt, unknown.ogImageWidth]).toEqual([SITE_SETTINGS.seo.defaultTitle, 1200]);
    expect(unknown.title).toBe(SITE_SETTINGS.seo.defaultTitle);
  });
});

describe('resolveSeo, what a page passes', () => {
  test('a cleared field falls back like one that was never set', () => {
    const cleared = { title: '', description: null, image: '', imageAlt: null, imageWidth: 10 };
    expect(resolveSeo('/contact/', cleared)).toEqual(resolveSeo('/contact/'));
  });
  test("a page's own photo replaces the card, with its own size", () => {
    const seo = resolveSeo('/', { image: '/_astro/x.jpeg', imageWidth: 900, imageHeight: 600 }, 'https://example.test');
    expect([seo.ogImage, seo.ogImageWidth, seo.ogImageHeight]).toEqual(['https://example.test/_astro/x.jpeg', 900, 600]);
  });
  test('an article sets og:type and drops a change before publication', () => {
    const article = { headline: 'H', publishedDate: '2026-01-02T08:00:00+07:00', modifiedDate: '2026-01-01' };
    const seo = resolveSeo('/a/', { article });
    expect(seo.ogType).toBe('article');
    expect(seo.article?.published).toBe('2026-01-02T08:00:00+07:00');
    expect(seo.article?.modified).toBeUndefined();
    expect(resolveSeo('/').article).toBeUndefined();
  });
});

test('a change on the day of publication stays, an earlier one goes', () => {
  const modified = (publishedDate: string | Date, modifiedDate: string | Date) =>
    resolveSeo('/a/', { article: { headline: 'H', publishedDate, modifiedDate } }).article?.modified;
  expect(modified('2026-01-02T08:00:00+07:00', '2026-01-02')).toBe('2026-01-02');
  expect(modified('2026-01-02T08:00:00+07:00', new Date('2026-01-02'))).toBe('2026-01-02');
  expect(modified('2026-01-02', '2026-01-02')).toBe('2026-01-02');
  expect(modified('2026-01-02', '2026-01-02T00:30:00+07:00')).toBe('2026-01-02T00:30:00+07:00');
  expect(modified('2026-01-02T08:00:00+07:00', '2026-01-02T07:00:00+07:00')).toBeUndefined();
  expect(modified('2026-01-02', '2026-01-01')).toBeUndefined();
});

describe('absoluteUrl', () => {
  test('joins on the origin and passes absolute URLs through', () => {
    expect(absoluteUrl('/x/', 'https://example.test/')).toBe('https://example.test/x/');
    expect(absoluteUrl('x', 'https://example.test')).toBe('https://example.test/x');
    expect(absoluteUrl('https://other.test/y')).toBe('https://other.test/y');
  });
});
