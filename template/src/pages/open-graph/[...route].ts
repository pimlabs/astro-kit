/**
 * Build-time Open Graph cards, one 1200x630 PNG per key of ROUTE_SEO.
 * astro-og-canvas draws each at build time with CanvasKit: no browser and no
 * request-time work, so this is safe on a static build with no adapter.
 *
 * THE KEY CONVENTION IS ogImageKey() FROM src/lib/seo.ts, imported rather than
 * retyped: the card path Seo.astro emits (generatedOgImagePath) and the path
 * this route writes are then the same function of the same table, and cannot
 * disagree. If they ever did, every social preview would 404 and the build
 * would still pass.
 *
 * COLOURS ARE TOKENS read out of global.css by name, so the card follows the
 * pages. A missing token fails the build here by name instead of drawing in a
 * guessed colour.
 */
import { OGImageRoute } from 'astro-og-canvas';
import { ROUTE_SEO, ogImageKey } from '../../lib/seo';
import { colorTokenRgb } from '../../lib/tokens';
import globalCss from '../../styles/global.css?raw';

const pages = Object.fromEntries(
  Object.entries(ROUTE_SEO).map(([path, seo]) => [
    ogImageKey(path),
    { title: seo.title, description: seo.description },
  ]),
);

function token(name: string) {
  const rgb = colorTokenRgb(globalCss, name);
  if (!rgb) {
    throw new Error(`src/pages/open-graph/[...route].ts: --color-${name} is not a hex token in src/styles/global.css.`);
  }
  return rgb;
}
const background = token('background');
const foreground = token('foreground');
const muted = token('muted');
const accent = token('accent');

export const { getStaticPaths, GET } = await OGImageRoute({
  pages,

  getImageOptions: (_path, page) => ({
    title: page.title,
    description: page.description,

    // A single-entry bgGradient is astro-og-canvas's way to ask for a solid ground.
    bgGradient: [background],

    // The accent as one rule along the bottom edge, the only place it appears.
    border: { color: accent, width: 12, side: 'block-end' },

    padding: 80,

    font: {
      title: { color: foreground, size: 60, lineHeight: 1.15, weight: 'Normal', families: ['Geist'] },
      description: { color: muted, size: 30, lineHeight: 1.4, weight: 'Normal', families: ['Geist'] },
    },

    // CanvasKit cannot parse the woff2 files Astro's `fonts` config writes, so
    // the card reads a raw TTF straight off disk, relative to the project
    // root. Geist (OFL, licence beside it) is a placeholder: swap in the brand
    // face and update `families` above to the family name its name table says.
    fonts: ['./src/assets/og/Geist-Regular.ttf'],
  }),
});
