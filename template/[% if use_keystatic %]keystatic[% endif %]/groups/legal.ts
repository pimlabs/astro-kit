import { fields, singleton } from '@keystatic/core';
import { branchPreview } from '../../src/kit/branch-preview';

// The legal pages are singletons, not a collection: their routes are fixed in
// src/lib/build-config.mjs, and a collection's rename-slug control would break
// them.
//
// Both keep the Markdown-with-frontmatter shape src/content.config.ts reads:
// `format.data: 'yaml'` with a `contentField` writes `<path>.md`, and
// `fields.markdoc({ extension: 'md' })` matches it. Change one side and the
// admin shows an empty entry while the site builds off the old file.

// The editor offers only what the page can show. The layout prints the one
// Heading 1; a pasted one still saves, and the layout prints it as Heading 2. A table is saved as a Markdoc
// tag, which Astro prints as raw text in a .md page. An image would need an
// asset folder for no reason. Before turning one of these off on a site with
// saved text, remove it from that text, or the admin refuses to open the page.
const bodyOptions = { image: false, table: false, heading: [2, 3] } as const;

const title = fields.text({
  label: 'Page title',
  description: 'The heading at the top of the page.',
  validation: { isRequired: true },
});

const lastUpdated = fields.date({
  label: 'Last updated',
  description:
    'Shown under the heading when set. Change it whenever the wording changes in a way that matters. Leave it empty while the page is still a draft.',
});

const draft = fields.checkbox({
  label: 'Draft',
  description:
    'Ticked: the page shows a draft notice, is kept out of search engines, and is left out of the sitemap. Untick it only when the text below is the final wording the owner approved.',
  defaultValue: true,
});

export const legalSingletons = {
  privacy: singleton({
    label: 'Privacy policy',
    path: 'src/content/pages/privacy',
    previewUrl: branchPreview('/privacy-policy/'),
    format: { data: 'yaml', contentField: 'content' },
    entryLayout: 'content',
    schema: {
      title,
      lastUpdated,
      draft,
      content: fields.markdoc({ label: 'Body', extension: 'md', options: bodyOptions }),
    },
  }),

  terms: singleton({
    label: 'Terms of use',
    path: 'src/content/pages/terms',
    previewUrl: branchPreview('/terms/'),
    format: { data: 'yaml', contentField: 'content' },
    entryLayout: 'content',
    schema: {
      title,
      lastUpdated,
      draft,
      content: fields.markdoc({ label: 'Body', extension: 'md', options: bodyOptions }),
    },
  }),
};
