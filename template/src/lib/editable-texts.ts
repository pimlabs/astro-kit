/**
 * The texts of the header and of the Contact page that an editor may change:
 * parse permissive, normalise strict, like site-settings.ts. An emptied text is
 * undefined here, and the place that shows it says what happens then.
 *
 * Unit tests read this through seo.ts, so it must not import `astro:*`.
 */
import { z } from 'astro/zod';
import contactRaw from '../data/contact-page.json';
import headerRaw from '../data/header.json';

const text = z
  .string()
  .nullish()
  .transform((value) => value?.replace(/\s+/g, ' ').trim() || undefined);

export const HEADER = z.object({ buttonLabel: text }).parse(headerRaw);

export const CONTACT_PAGE = z
  .object({ lead: text, seo: z.object({ title: text, description: text }).nullish() })
  .parse(contactRaw);
