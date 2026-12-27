/**
 * A photo as the share image of a page:
 *
 *   <Layout {...await shareImage(photo, 'What the photo shows')}>
 *
 * Without a photo the result is empty, and the page keeps a generated card: its
 * own when it has a row in ROUTE_SEO, otherwise the one of the home page.
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import globalCss from '../styles/global.css?raw';
import { GENERATED_OG_IMAGE_HEIGHT, GENERATED_OG_IMAGE_WIDTH, type SeoInput } from './seo';
import { colorTokenRgb } from './tokens';

/**
 * `photo` is an imported image. It becomes a JPEG of at most 1200x630, the one
 * format every share preview reads. `position` is the part a taller photo
 * keeps: 'top' for people, whose heads the centre would cut.
 *
 * An SVG or a GIF counts as no photo, with a warning in the build: Astro refuses
 * to draw the first, and stacks every frame of the second in one picture. It
 * stacks an animated WebP too, which looks like a still one here, so never pass one.
 */
export async function shareImage(
  photo: ImageMetadata | null | undefined,
  alt = '',
  position = 'center'
): Promise<Pick<SeoInput, 'image' | 'imageAlt' | 'imageWidth' | 'imageHeight'>> {
  if (!photo) return {};
  if (photo.format === 'svg' || photo.format === 'gif') {
    // Not photo.src: Astro ships the original of an image whose src was read, and check-dist-assets fails on it.
    console.warn(`share-image: the photo "${alt}" is a ${photo.format.toUpperCase()}, so this page shares its generated card. Use a JPEG, PNG or WebP.`);
    return {};
  }
  // The image service never enlarges, so the stated size must not either.
  const width = Math.min(GENERATED_OG_IMAGE_WIDTH, photo.width);
  const height = Math.min(GENERATED_OG_IMAGE_HEIGHT, photo.height);
  // JPEG has no transparency: without a ground, a transparent photo turns black.
  const ground = colorTokenRgb(globalCss, 'background');
  const background = ground ? `rgb(${ground.join(', ')})` : 'white';
  // `layout: 'none'`: a layout from astro.config.mjs would write sizes that no page names.
  const { src } = await getImage({ src: photo, width, height, fit: 'cover', position, background, format: 'jpeg', layout: 'none' });
  return { image: src, imageAlt: alt, imageWidth: width, imageHeight: height };
}
