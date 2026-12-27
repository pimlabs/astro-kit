import { expect, test } from 'bun:test';
import { pyJson, renderString } from '../../src/render.ts';

// Jinja behaviours the kit's templates rely on, which plain nunjucks gets wrong.
test('empty lists and dicts are false', () => {
  expect(renderString('[% if [] %]y[% else %]n[% endif %][% if {} %]y[% else %]n[% endif %]', {})).toBe('nn');
  expect(renderString("[[ x or 'fallback' ]] [[ 'a' if not x else 'b' ]]", { x: [] })).toBe('fallback a');
});

test('list + list concatenates and namespace attributes can be set in a loop', () => {
  const t = "[% set ns = namespace(xs=[]) %][% for p in ['a','b','a'] %][% if p not in ns.xs %][% set ns.xs = ns.xs + [p] %][% endif %][% endfor %][[ ns.xs | join('|') ]]";
  expect(renderString(t, {})).toBe('a|b');
});

test('tojson matches Jinja: sorted keys, Python separators, html-safe escapes', () => {
  expect(pyJson([{ route: "^/a<'&", file: 'f' }])).toBe('[{"file": "f", "route": "^/a\\u003c\\u0027\\u0026"}]');
  expect(renderString('[[ v | tojson ]]', { v: { b: true, a: null } })).toBe('{"a": null, "b": true}');
});

test('regex_search returns the match or none', () => {
  expect(renderString("[[ 'www.x.io' | regex_search('^w+') ]]|[% if not ('x' | regex_search('^y')) %]none[% endif %]", {})).toBe('www|none');
});

test('raw blocks keep delimiter text', () => {
  expect(renderString('[% raw %][[ x ]][% endraw %]', { x: 1 })).toBe('[[ x ]]');
});

test('raw blocks nest and allow whitespace control', () => {
  expect(renderString('a[%- raw %] [[ x ]] [% raw %][% endraw %][% endraw %]b', { x: 1 })).toBe('a [[ x ]] [% raw %][% endraw %]b');
});

test('slugify keeps Worker names valid', () => {
  expect(renderString('[[ n | slugify ]]', { n: 'Situs Contoh! (Beta)' })).toBe('situs-contoh-beta');
  expect(renderString('[[ n | slugify ]]', { n: 'x'.repeat(80) }).length).toBe(55);
});
