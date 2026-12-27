/**
 * /llms.txt: a plain-Markdown map of the site for a language model that has
 * been handed this domain and must decide what to read. A convention, not a
 * standard; it costs one small file.
 *
 * Built here rather than in public/ so the host comes from `Astro.site` and
 * the page list from ROUTE_SEO, and neither can drift. Every line is derived:
 * the heading is the site name, the blockquote is the default description,
 * and each page line is that route's own title and description. Draft legal
 * pages and the 404 are left out.
 */
import type { APIRoute } from 'astro';
import { FALLBACK_SITE_URL, draftRoutes } from '../lib/build-config.mjs';
import { ROUTE_SEO, SITE_NAME } from '../lib/seo';
import { SITE_SETTINGS } from '../lib/site-settings';

export const GET: APIRoute = ({ site }) => {
  const origin = new URL(site ?? FALLBACK_SITE_URL).origin;
  const hidden = new Set(['/404/', ...draftRoutes()]);

  // '/' first, then path order, which groups a section's routes together.
  const pages = Object.entries(ROUTE_SEO)
    .filter(([path]) => !hidden.has(path))
    .sort(([a], [b]) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)));

  const lines = [`# ${SITE_NAME}`, '', `> ${SITE_SETTINGS.seo.defaultDescription}`, '', '## Pages', ''];
  for (const [path, seo] of pages) {
    const title = path === '/' ? SITE_NAME : seo.title;
    lines.push(`- [${title}](${origin}${path}): ${seo.description}`);
  }
  lines.push('');

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
