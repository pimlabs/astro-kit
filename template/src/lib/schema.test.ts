import { describe, expect, test } from 'bun:test';
import { buildSchemaGraph, serializeJsonLd, type JsonLdNode } from './schema';
import { resolveSeo, type SeoInput } from './seo';

const ORIGIN = 'https://example.test';
const graph = (path: string, input: SeoInput = {}) =>
  buildSchemaGraph(resolveSeo(path, input, ORIGIN), input)['@graph'] as JsonLdNode[];
const node = (nodes: JsonLdNode[], type: string) => nodes.find((entry) => entry['@type'] === type);
const types = (nodes: JsonLdNode[]) => nodes.map((entry) => entry['@type']);

describe('buildSchemaGraph', () => {
  test('a plain page carries the organisation, the home page the site too', () => {
    expect(types(graph('/contact/'))).toEqual(['Organization']);
    expect(types(graph('/'))).toEqual(['Organization', 'WebSite']);
  });

  test('an article carries its real values, and the organisation as author', () => {
    const article = node(
      graph('/a/', {
        title: 'Search title',
        description: 'About A.',
        image: '/_astro/a.jpeg',
        article: { headline: 'Heading', publishedDate: '2026-01-02', modifiedDate: '2026-01-03' },
      }),
      'Article'
    );
    expect(article).toMatchObject({
      headline: 'Heading',
      description: 'About A.',
      datePublished: '2026-01-02',
      dateModified: '2026-01-03',
      image: `${ORIGIN}/_astro/a.jpeg`,
      mainEntityOfPage: `${ORIGIN}/a/`,
      author: { '@id': `${ORIGIN}/#organization` },
    });
  });

  test('a missing date or photo is left out, and a generated card is not a photo', () => {
    const article = node(graph('/contact/', { article: { headline: 'H', publishedDate: 'soon' } }), 'Article');
    for (const key of ['datePublished', 'dateModified', 'image']) expect(article).not.toHaveProperty(key);
    expect(node(graph('/a/', { article: { headline: 'H' } }), 'Article')).not.toHaveProperty('image');
  });

  test('each author is a person of its own', () => {
    const authors = [{ name: 'A', url: '/team/a/' }, { name: 'B' }, { name: ' ' }];
    expect(node(graph('/a/', { article: { headline: 'H', authors } }), 'Article')?.['author']).toEqual([
      { '@type': 'Person', name: 'A', url: `${ORIGIN}/team/a/` },
      { '@type': 'Person', name: 'B' },
    ]);
  });

  test('a trail needs two steps', () => {
    const home = { label: 'Home', href: '/' };
    expect(node(graph('/a/', { crumbs: [home] }), 'BreadcrumbList')).toBeUndefined();
    expect(node(graph('/a/', { crumbs: [home, { label: 'A', href: '/a/' }] }), 'BreadcrumbList')?.['itemListElement']).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: 'A', item: `${ORIGIN}/a/` },
    ]);
  });

  test("a page's own node joins the one graph", () => {
    expect(types(graph('/a/', { schema: [{ '@type': 'Event', name: 'E' }] }))).toEqual(['Organization', 'Event']);
  });
});

test('serializeJsonLd cannot end the script element early', () => {
  const text = serializeJsonLd({ name: '</script><b>&' });
  expect(text).not.toMatch(/[<>&]/);
  expect(JSON.parse(text)).toEqual({ name: '</script><b>&' });
});
