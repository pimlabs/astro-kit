/**
 * JSON-LD for every page, built from site settings and from what the page
 * passes to <Layout>: `article`, `crumbs`, and `schema` for any other node.
 *
 * ONE SCRIPT, ONE GRAPH. Everything goes into a single
 * `{ "@context": ..., "@graph": [...] }` block whose nodes carry `@id`s and
 * refer to each other by `@id`; sibling scripts would parse, but nothing could
 * then point at anything else.
 *
 * NOTHING IS EMITTED FOR AN EMPTY FIELD, and there is no logo or photo until
 * ORGANIZATION_IMAGES names a real file. A node built from a guess is a machine-readable
 * claim about a real organisation, so a field appears here only once the
 * owner has filled it in site settings. Pure: no astro:* imports.
 *
 * MARK UP ONLY WHAT THE PAGE SHOWS, and only what a search engine uses. There
 * is no FAQ builder: Google stopped showing FAQ results in May 2026. There is
 * no rating or review one either: Google ignores what a business says about
 * itself.
 */
import { absoluteUrl, type Crumb, type ResolvedSeo } from './seo';
import { SITE_SETTINGS } from './site-settings';
import { LANG } from './ui';

export type JsonLdNode = Record<string, unknown>;

/** Root-relative paths of files in public/, such as '/logo.png'. The logo is at least 112px on each side. */
export const ORGANIZATION_IMAGES: { logo: string; photo: string } = { logo: '', photo: '' };

const orgId = (origin: string) => `${origin}/#organization`;
const websiteId = (origin: string) => `${origin}/#website`;

function organizationNode(origin: string): JsonLdNode {
  const { identity, seo, contact, address, social } = SITE_SETTINGS;
  const postal = address.postal;
  return {
    '@type': 'Organization',
    '@id': orgId(origin),
    name: identity.name,
    ...(identity.legalName ? { legalName: identity.legalName } : {}),
    ...(identity.alternateName ? { alternateName: identity.alternateName } : {}),
    url: `${origin}/`,
    ...(ORGANIZATION_IMAGES.logo ? { logo: `${origin}${ORGANIZATION_IMAGES.logo}` } : {}),
    ...(ORGANIZATION_IMAGES.photo ? { image: `${origin}${ORGANIZATION_IMAGES.photo}` } : {}),
    ...(seo.defaultDescription ? { description: seo.defaultDescription } : {}),
    ...(contact.email ? { email: contact.email } : {}),
    ...(contact.phone ? { telephone: contact.phone } : {}),
    ...(postal
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: postal.streetAddress,
            addressLocality: postal.addressLocality,
            ...(postal.addressRegion ? { addressRegion: postal.addressRegion } : {}),
            ...(postal.postalCode ? { postalCode: postal.postalCode } : {}),
            addressCountry: postal.addressCountry,
          },
        }
      : {}),
    ...(social.length > 0 ? { sameAs: social.map((entry) => entry.url) } : {}),
  };
}

/** Homepage only. */
function webSiteNode(origin: string): JsonLdNode {
  const { identity, seo } = SITE_SETTINGS;
  return {
    '@type': 'WebSite',
    '@id': websiteId(origin),
    url: `${origin}/`,
    name: identity.name,
    ...(identity.alternateName ? { alternateName: identity.alternateName } : {}),
    ...(seo.defaultDescription ? { description: seo.defaultDescription } : {}),
    publisher: { '@id': orgId(origin) },
    inLanguage: LANG,
    // No SearchAction: the site has no search endpoint, and declaring one that
    // 404s is worse than declaring none.
  };
}

function articleNode(page: ResolvedSeo, article: NonNullable<ResolvedSeo['article']>): JsonLdNode {
  const organization = { '@id': orgId(page.origin) };
  return {
    '@type': 'Article',
    '@id': `${page.canonical}#article`,
    headline: article.headline,
    description: page.description,
    mainEntityOfPage: page.canonical,
    ...(article.published ? { datePublished: article.published } : {}),
    ...(article.modified ? { dateModified: article.modified } : {}),
    ...(article.image ? { image: article.image } : {}),
    author: article.authors.length > 0 ? article.authors.map((author) => ({ '@type': 'Person', ...author })) : organization,
    publisher: organization,
    inLanguage: LANG,
  };
}

function breadcrumbNode(origin: string, crumbs: readonly Crumb[]): JsonLdNode {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.label,
      item: absoluteUrl(crumb.href, origin),
    })),
  };
}

/** The Organization node, WebSite on '/', then what the page itself is about. */
export function buildSchemaGraph(
  page: ResolvedSeo,
  own: { crumbs?: readonly Crumb[]; schema?: readonly JsonLdNode[] } = {}
): JsonLdNode {
  const graph: JsonLdNode[] = [organizationNode(page.origin)];
  if (page.path === '/') graph.push(webSiteNode(page.origin));
  // A trail of one step is no trail: search engines ask for two.
  if (own.crumbs && own.crumbs.length > 1) graph.push(breadcrumbNode(page.origin, own.crumbs));
  if (page.article) graph.push(articleNode(page, page.article));
  graph.push(...(own.schema ?? []));
  return { '@context': 'https://schema.org', '@graph': graph };
}

/**
 * Body for `<script type="application/ld+json">`. `<`, `>` and `&` become JSON
 * unicode escapes, so copy containing `</script>` cannot end the element
 * early; the result still parses back to the same strings.
 */
export function serializeJsonLd(graph: JsonLdNode): string {
  return JSON.stringify(graph)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}
