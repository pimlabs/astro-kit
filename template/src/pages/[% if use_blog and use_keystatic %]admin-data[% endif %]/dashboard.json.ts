/**
 * The numbers on the front page of the admin. Anyone can open this file, so it
 * names no article that is not on the site. Not below /keystatic/: the fallback
 * in public/_redirects answers there with the admin instead of the file.
 */
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { type DashboardData, countArticles } from '../../kit/admin-data';
import { isLive, today } from '../../kit/blog';
import { getArticles, getCategories } from '../../lib/articles';
import { TIME_ZONE } from '../../lib/ui';

export const GET: APIRoute = async () => {
  const day = today(TIME_ZONE);
  // In dev and in a preview, getArticles() holds drafts too.
  const live = (await getArticles()).filter(({ entry }) => isLive(entry.data, day));
  const files = (await getCollection('posts')).map((entry) => entry.data);
  const data: DashboardData = {
    updated: new Date().toISOString(),
    timeZone: TIME_ZONE,
    ...countArticles(files, live.length, day),
    categories: Object.fromEntries((await getCategories()).map(({ key, name }) => [key, name])),
    latest: live.slice(0, 6).map(({ slug, title, publishDate }) => ({ slug, title, publishDate })),
  };
  return Response.json(data);
};
