/**
 * The photos an editor can choose again: every photo of an article on the site,
 * newest first. Anyone can open this file, so it lists nothing that the pages do
 * not show. Add the photos of another collection only under that same rule.
 *
 * The photos are copies and never the uploaded files, which can carry the place
 * and the time they were taken.
 */
import type { APIRoute, ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';
import { join } from 'node:path';
import sharp from 'sharp';
import { isSamePhoto, type LibraryPhoto, photosInText } from '../../kit/admin-data';
import { isLive, today } from '../../kit/blog';
import { getArticles, imageAt } from '../../lib/articles';
import { TIME_ZONE } from '../../lib/ui';

/** As large as `photo()` keeps an upload. */
const COPY = 2400;
const THUMB = 240;

/**
 * Never enlarged. An SVG has no size to change and stays as it is. `layout: 'none'`, because a
 * layout set in astro.config.mjs makes more sizes, which nothing here names.
 */
const copyOf = async (image: ImageMetadata, width: number, quality: number) =>
  image.format === 'svg' ? image.src : (await getImage({ src: image, width: Math.min(width, image.width), format: 'webp', quality, layout: 'none' })).src;

/** The small copy that `isSamePhoto` compares. Read at full size, or a JPEG comes out unlike its WebP copy. */
const smallCopy = (path: string): Promise<Uint8Array> =>
  sharp(join(process.cwd(), 'src/assets/images', path))
    .rotate()
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .toColourspace('srgb')
    .resize(32, 32, { fit: 'fill', kernel: 'linear', fastShrinkOnLoad: false })
    .raw()
    .toBuffer();

const isSameShape = (a: ImageMetadata, b: ImageMetadata) => Math.abs((a.width * b.height) / (a.height * b.width) - 1) < 0.02;

export const GET: APIRoute = async () => {
  const day = today(TIME_ZONE);
  const live = (await getArticles()).filter(({ entry }) => isLive(entry.data, day));
  const uses = live.flatMap(({ slug, title, coverAlt, entry }) =>
    [{ path: entry.data.cover, alt: coverAlt }, ...photosInText(entry.body ?? '', entry.rendered?.metadata?.imagePaths)].map((use) => ({ ...use, slug, title }))
  );
  const files = await Promise.all(
    [...new Map([...uses].reverse().map((use) => [use.path, use])).values()].reverse().map(async ({ path, alt, slug, title }) => {
      const image = await imageAt(path, slug);
      // An animation is no photo: as a share image its frames stand under each other.
      if (!image || image.format === 'gif') return [];
      return [{ image, alt, title, small: image.format === 'svg' ? new Uint8Array() : await smallCopy(path) }];
    })
  );
  // The admin saves a photo once for each article that uses it. Here it is one photo, under the
  // newest of them and in the largest of their sizes.
  const photos: (typeof files)[number] = [];
  for (const file of files.flat()) {
    const same = photos.find(({ image, small }) => isSameShape(image, file.image) && isSamePhoto(small, file.small));
    if (!same) photos.push(file);
    else if (file.image.width > same.image.width) same.image = file.image;
  }
  return Response.json(
    await Promise.all(
      photos.map(async ({ image, alt, title }): Promise<LibraryPhoto> => ({ src: await copyOf(image, COPY, 90), thumb: await copyOf(image, THUMB, 75), alt, title }))
    )
  );
};
