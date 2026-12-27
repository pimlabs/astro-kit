import { fields, singleton } from '@keystatic/core';
import settings from '../../src/data/site-settings.json';
import { counted } from '../../src/kit/admin-fields';
import { branchPreview } from '../../src/kit/branch-preview';

// The end of the title, as `searchTitle()` in `src/lib/seo.ts` writes it.
const AFTER_TITLE = ` | ${settings.identity.name}`;

// Read by `src/lib/editable-texts.ts` as a plain JSON import, so `format` must
// stay json. A form cannot compare pages: `editableSeo()` in `src/lib/seo.ts`
// replaces the text of another route, but knows no article.
export const contactSingletons = {
  contactPage: singleton({
    label: 'Contact page',
    path: 'src/data/contact-page',
    format: { data: 'json' },
    previewUrl: branchPreview('/contact/'),
    schema: {
      lead: fields.text({
        label: 'Opening text',
        description:
          'The paragraph under the heading. Say who answers and how soon. Email, phone and address are in Site settings. Empty: the page starts with the contact details.',
        multiline: true,
        validation: { length: { max: 300 } },
      }),
      seo: fields.object(
        {
          title: counted(
            fields.text({
              label: 'Title in search results',
              description:
                'Also the text in the browser tab. The site name is added after it, and the count includes it. Use a title no other page has. Cannot be saved empty.',
              validation: { isRequired: true, length: { max: 60 } },
            }),
            60,
            AFTER_TITLE
          ),
          description: counted(
            fields.text({
              label: 'Description in search results',
              description:
                'The grey text under the link, also shown when someone shares the page. Write it for this page only: two pages with the same text can stop the site from updating. Cannot be saved empty.',
              multiline: true,
              validation: { isRequired: true, length: { max: 160 } },
            }),
            155
          ),
        },
        { label: 'Search and sharing' }
      ),
    },
  }),
};
