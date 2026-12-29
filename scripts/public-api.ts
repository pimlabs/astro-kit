// What the public API reference says that the code cannot say for itself, and the readers that list
// what the code really exposes. scripts/gen-docs.ts joins the two into docs/reference/, and
// test/docs.test.ts fails when either side has an entry the other lacks. What counts as public, and
// which release a change needs, is in docs/public-api.md.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import YAML from 'yaml';
import { isStarter, type Kit, resolveAnswers } from '../src/kit.ts';
import { type RenderedFile, renderTree } from '../src/render.ts';

const ROOT = join(import.meta.dir, '..');
const source = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

type Flag = { value?: string; repeat?: boolean; text: string };
type Command = {
  usage: string[];
  where: string;
  text: string;
  flags: Record<string, Flag>;
  writes: string;
  exits: Record<number, string>;
  examples: string[];
  more: string;
};

const SET: Flag = { value: 'key=value', repeat: true, text: 'Answer a question. A `str` answer is kept exactly as typed; any other type is parsed as YAML. An unknown key is refused.' };
const DEFAULTS: Flag = { text: 'Ask nothing: every question not given with `--set` takes its default. The same happens when stdin is not a terminal.' };
const KIT: Flag = { value: 'path|url', text: 'Read the kit from this git repository instead. Only its `vX.Y.Z` tags are read.' };
const OUT = (dflt: string): Flag => ({ value: 'dir', text: `Output directory. Default ${dflt} in a site; required outside one.` });

export const COMMANDS: Record<string, Command> = {
  new: {
    usage: ['astro-kit new <dir> [--set key=value]... [--defaults] [--kit <path|url>]'],
    where: 'Anywhere. `<dir>` must be missing or empty.',
    text: 'Creates a site from the latest kit tag: every managed and starter file for the answers, `git init` on `main`, and a first commit.',
    flags: { '--set': SET, '--defaults': DEFAULTS, '--kit': KIT },
    writes: 'The whole of `<dir>`, `.astro-kit.yml` included, and one commit.',
    exits: { 0: 'the site exists and its first commit is made', 1: 'usage error, a target that is not empty, a refused answer, or a kit that cannot be read' },
    examples: ['astro-kit new acme-website --defaults --set site_name="Acme Co" --set site_host=www.acme.com'],
    more: '[guide 01](../guide/01-new-site.md)',
  },
  adopt: {
    usage: ['astro-kit adopt [--exclude <path>]... [--take <path>]... [--set key=value]... [--defaults] [--kit <path|url>]'],
    where: 'The root of an existing git repository with a clean tree and no `.astro-kit.yml`.',
    text: 'Puts an existing site under the kit: writes the managed files that are missing and records the answers. Never writes a starter file, never commits.',
    flags: {
      '--exclude': { value: 'path', repeat: true, text: 'Keep this path, and everything under it, out of the kit now and on every update. Recorded in `excluded`.' },
      '--take': { value: 'path', repeat: true, text: "Write the kit's version over this existing managed file, or over every managed file under this directory." },
      '--set': SET,
      '--defaults': DEFAULTS,
      '--kit': KIT,
    },
    writes: 'Missing managed files, files named by `--take`, and `.astro-kit.yml`. All uncommitted.',
    exits: { 0: 'adopted, uncommitted', 1: 'usage or precondition error, found before the first write' },
    examples: ['astro-kit adopt --defaults --exclude src/kit --take public/_headers --set site_name="Old Site"'],
    more: '[guide 02](../guide/02-adopt.md)',
  },
  update: {
    usage: ['astro-kit update [--to vX.Y.Z] [--set key=value]... [--defaults] [--kit <path|url>]'],
    where: 'The root of a site with a clean tree.',
    text: 'Three-way merges the managed files from the recorded kit version to the latest tag, or to `--to`. On the latest version already, `--set` alone re-renders with the new answers. Never touches a starter file, never commits.',
    flags: {
      '--to': { value: 'vX.Y.Z', text: 'Target this tag instead of the latest. An older tag merges backwards.' },
      '--set': SET,
      '--defaults': DEFAULTS,
      '--kit': { ...KIT, text: `${KIT.text} The site records it as its new \`kit_source\`.` },
    },
    writes: 'Managed files, and `.astro-kit.yml`, which moves to the target version even when there are conflicts. All uncommitted.',
    exits: { 0: 'merged, or already up to date', 1: 'usage or precondition error', 2: 'finished, with at least one `CONFLICT` or `ATTENTION` line that needs a person' },
    examples: ['astro-kit update', 'astro-kit update --set cloudflare_secrets_set=true'],
    more: '[guide 03](../guide/03-update.md)',
  },
  capture: {
    usage: ['astro-kit capture <url>... [--out <dir>] [--widths 390,1440] [--no-screens] [--no-dismiss]'],
    where: 'The root of a site, or anywhere with `--out`. Needs Chromium.',
    text: 'Measures up to 20 reference pages in headless Chromium: computed styles, outline and screenshots at each width.',
    flags: {
      '--out': { value: 'dir', text: 'Output directory for one host, or the parent of one directory per host. Default `spec/references/<host>/` in a site; required outside one.' },
      '--widths': { value: 'px,px', text: 'Viewport widths, each from 200 to 4000. Default `390,1440`.' },
      '--no-screens': { text: 'Take no screenshots.' },
      '--no-dismiss': { text: 'Do not close cookie banners and modals.' },
    },
    writes: '`capture.json`, token files and screenshots per host. Formats: [intake-formats.md](../intake-formats.md#capture-files).',
    exits: { 0: 'every page captured', 1: 'usage error, or no Chromium', 2: 'finished, with at least one page skipped or failed' },
    examples: ['astro-kit capture https://www.example.com/ https://www.example.com/about/'],
    more: '[guide 06](../guide/06-intake-new-site.md)',
  },
  audit: {
    usage: [
      'astro-kit audit [<url>] [--out <dir>] [--max-pages <n>] [--capture <n>] [--include <prefix>]... [--exclude <prefix>]...',
    ],
    where: 'The root of a site, or anywhere with `--out`. Needs Chromium unless `--capture 0`.',
    text: 'Inventories a live site, `legacy_url` by default.',
    flags: {
      '--out': OUT('`audit/`'),
      '--max-pages': { value: 'n', text: 'Stop after this many pages. Default 300.' },
      '--capture': { value: 'n', text: 'Pages to capture the design of. Default 6; 0 turns it off.' },
      '--include': { value: 'prefix', repeat: true, text: 'Only `/` and paths under this prefix, which starts with `/`.' },
      '--exclude': { value: 'prefix', repeat: true, text: 'Do not fetch paths under this prefix; they still get rows in `url-map.md`.' },
      '--check-map': { text: 'The old name of [`check-map`](#check-map), which it runs. Still works; takes the flags of that command only.' },
    },
    writes: '`urls.json`, `MANIFEST.md`, `url-map.md`, `live/`, `pages/` and `design/`. A rerun keeps the decisions in `url-map.md`. Formats: [intake-formats.md](../intake-formats.md#audit).',
    exits: {
      0: 'complete, also when a link on the site is broken',
      1: 'usage error, no origin, or no Chromium',
      2: 'a truncated crawl, a URL with no response, a 5xx, or a 4xx the sitemap or robots.txt lists',
    },
    examples: ['astro-kit audit https://www.example.com --capture 0'],
    more: '[guide 07](../guide/07-rebuild.md)',
  },
  'check-map': {
    usage: ['astro-kit check-map [<origin>] [--out <dir>] [--max-pages <n>] [--include <prefix>]...'],
    where: 'The root of a site, or anywhere with `--out`. Needs a `url-map.md`, which `audit` writes, and no browser.',
    text: 'Cutover proof: requests every legacy path of `url-map.md` against `<origin>`, by default `https://<site_host>`. Up to `v0.8.0` its name was `audit --check-map`, which still works.',
    flags: {
      '--out': { value: 'dir', text: 'The directory that holds `url-map.md`. Default `audit/` in a site; required outside one.' },
      '--max-pages': { value: 'n', text: 'Stop after this many rows. Default 300.' },
      '--include': { value: 'prefix', repeat: true, text: 'Only rows under this prefix, which starts with `/`; the others keep an earlier result.' },
    },
    writes: '`cutover-check.md`, next to `url-map.md`. Format: [intake-formats.md](../intake-formats.md#auditcutover-checkmd).',
    exits: { 0: 'every row passes', 1: 'usage error, no origin, or no `url-map.md`', 2: 'a mismatch or unchecked rows' },
    examples: ['astro-kit check-map', 'astro-kit check-map https://preview.example.com --include /blog/'],
    more: '[guide 07](../guide/07-rebuild.md)',
  },
  palette: {
    usage: ['astro-kit palette <image>... [--name <name> | --per-image] [--colors <n>] [--out <dir>]'],
    where: 'The root of a site, or anywhere with `--out`. Needs Chromium.',
    text: 'Clusters colour candidates from images (png, jpg, webp, avif, gif, svg).',
    flags: {
      '--name': { value: 'name', text: 'File name stem. Default: the image name, or `moodboard` for several images.' },
      '--per-image': { text: 'One palette per image instead of one pooled palette. Not with `--name`.' },
      '--colors': { value: 'n', text: 'Colours to keep, 2 to 32. Default 8.' },
      '--out': OUT('`spec/references/palette/`'),
    },
    writes: '`<name>.palette.json`, `<name>.palette.md` and `<name>.swatch.png`. Formats: [intake-formats.md](../intake-formats.md#palette-files).',
    exits: { 0: 'written', 1: 'usage error, an image that cannot be read, or no Chromium' },
    examples: ['astro-kit palette spec/references/moodboard/*.png --colors 6'],
    more: '[guide 06](../guide/06-intake-new-site.md)',
  },
  release: {
    usage: ['astro-kit release <patch|minor|major> [--push]'],
    where: 'The root of the kit repository, clean tree. Not for sites.',
    text: 'Runs the tests, moves the `Unreleased` lines of `CHANGELOG.md` under the next version, commits and tags.',
    flags: { '--push': { text: 'Also push the commit and the tag to `origin`.' } },
    writes: '`CHANGELOG.md`, one commit and one annotated tag.',
    exits: { 0: 'released locally, or pushed with `--push`', 1: 'usage or precondition error, or failing tests' },
    examples: ['astro-kit release minor'],
    more: '[guide 04](../guide/04-kit-maintenance.md#7-release)',
  },
  version: {
    usage: ['astro-kit version [--kit <path|url>]'],
    where: 'Anywhere. `astro-kit --version` is the same.',
    text: "Prints the version of the command itself, then the kit's latest tag and its source and, inside a site, the version the site records. The first line comes from the `CHANGELOG.md` of the checkout the command runs from; `+ unreleased changes` after it means that checkout has notes under `Unreleased`.",
    flags: { '--kit': KIT },
    writes: 'Nothing.',
    exits: { 0: 'printed, also when the source has no tag or cannot be reached', 1: 'a `--kit` that is not a directory or a git URL, or a `.astro-kit.yml` with no valid `kit_version`' },
    examples: ['astro-kit version'],
    more: '[guide 03](../guide/03-update.md)',
  },
  help: {
    usage: ['astro-kit help'],
    where: 'Anywhere. `astro-kit`, `astro-kit --help` and `astro-kit -h` are the same; `--help` after a command prints the part about that command.',
    text: 'Prints the usage of every command.',
    flags: {},
    writes: 'Nothing.',
    exits: { 0: 'printed' },
    examples: ['astro-kit help'],
    more: '',
  },
};

export const CLI_ENV: Record<string, string> = {
  ASTRO_KIT_SRC: 'Kit source, a path or a git URL, when neither `--kit` nor a recorded `kit_source` gives one.',
  CHROME_PATH: "Chrome or Chromium for `capture`, `palette` and `audit --capture`. Ignored when the file does not exist; playwright-core's own download is used then.",
  ASTRO_KIT_SKIP_TESTS: '`1` makes `release` skip the tests. Kit maintenance only, and never for a real release.',
};

/** Commands in the `switch` of src/cli.ts. Options and spelling aliases such as `-h` are left out. */
export function commandsInCode(): string[] {
  const body = source('src/cli.ts').split('export async function main')[1] ?? '';
  return [...body.matchAll(/case '([a-z][a-z-]*)':/g)].map((m) => m[1]);
}

/** The flags each command really reads: `Flags` fields for the engine, the parser specs for intake. */
export function flagsInCode(): Record<string, string[]> {
  const out: Record<string, string[]> = Object.fromEntries(commandsInCode().map((c) => [c, []]));
  for (const part of source('src/commands.ts').split(/^export async function cmd/m).slice(1)) {
    const name = /^\w+/.exec(part)![0].toLowerCase();
    const fields = [...part.matchAll(/\bf\.(\w+)/g)].map((m) => m[1]).filter((x) => x !== 'positional');
    if (part.includes('interactive(f)')) fields.push('defaults');
    out[name] = [...new Set(fields)].map((x) => `--${x}`);
  }
  for (const m of source('src/intake/args.ts').matchAll(/parse\(\s*'([\w-]+)',\s*argv,\s*\{([\s\S]*?)\},\s*[A-Z_]+_USAGE/g)) {
    out[m[1]] = [...new Set([...m[2].matchAll(/'(--[a-z-]+)'/g)].map((x) => x[1]))];
  }
  return out;
}

/** Every option src/cli.ts parses for the engine commands. */
export const engineFlagsInCode = () => [...source('src/cli.ts').split('export function parseFlags')[1].split('\n}\n')[0].matchAll(/case '(--[a-z-]+)':/g)].map((m) => m[1]);

export function cliEnvInCode(): string[] {
  const files = [...new Bun.Glob('src/**/*.ts').scanSync(ROOT)];
  return [...new Set(files.flatMap((f) => [...source(f).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1])))];
}

// ---------------------------------------------------------------------------
// What a site relies on
// ---------------------------------------------------------------------------

/** Every file a site can get, with every feature on: the widest surface the kit has. */
export function widestSite(kit: Kit, over: Record<string, unknown> = {}): { managed: Map<string, RenderedFile>; starter: Map<string, RenderedFile> } {
  const on = Object.fromEntries(kit.questions.filter((q) => q.type === 'bool').map((q) => [q.name, true]));
  const all = Object.fromEntries(kit.questions.filter((q) => q.type === 'multiselect').map((q) => [q.name, q.choices!.map((c) => c.value)]));
  const { answers } = resolveAnswers(kit, { ...on, ...all, site_host: 'www.example.com', intake: 'rebuild', ...over }, false);
  const files = [...renderTree(join(kit.dir, 'template'), answers)];
  return {
    managed: new Map(files.filter(([p]) => !isStarter(kit, p))),
    starter: new Map(files.filter(([p]) => isStarter(kit, p))),
  };
}

/** Managed modules a starter file imports, and what each export is for. */
export const MODULES: Record<string, Record<string, string>> = {
  'src/kit/Analytics.astro': { default: 'The `<head>` half of analytics. No props. Render it last in `<head>`; it renders nothing while no provider id is set.' },
  'src/kit/analytics.ts': {
    readAnalyticsConfig: 'The configuration of this build, resolved once.',
    hasAnyProvider: 'The gate. Any analytics or consent markup must render only while it is true.',
    CONSENT_SEAM: 'The `window` property with `grant()`, `deny()` and `getDecision()`.',
    CONSENT_GRANTED_EVENT: 'Fired on `window` when consent is granted or restored.',
    CONSENT_DENIED_EVENT: 'Fired on `window` when consent is denied.',
    TRACK_EVENT: 'The event a script dispatches on `window` to record a conversion.',
  },
  'src/kit/KeystaticApp.ts': {
    Keystatic: 'The admin as a component, for `client:only="react"`.',
    default: 'The same component.',
  },
  'src/kit/branch-preview.ts': {
    branchPreview: 'For `previewUrl`: the path of the page, with `{slug}` in a collection. The Preview button then opens the preview of the branch an editor works on, and the live page on `main`.',
  },
  'src/kit/keystatic-api.ts': {
    prerender: 'Always `false`: it is a server endpoint, mounted by `astro.config.mjs` under `astro dev` only.',
    ALL: "Keystatic's local storage API, at `/api/keystatic/[...params]`.",
  },
  'src/kit/admin-fields.ts': {
    section: 'A heading in a Keystatic form, for a schema key that starts with `_`. Stores nothing.',
    withLinks: 'Takes the schema of a long form and puts a row of links to its sections and groups on top. Not for `entryLayout: \'content\'`.',
    counted: 'A text field with a character count under it, compared with an ideal length. `after` is text the site adds behind it, counted too. Stored value unchanged.',
    pageLink: 'A `fields.text` that holds a slug (not `fields.slug()`), with a link to that page on the site under it. Stored value unchanged.',
  },
  'src/kit/admin-safe.ts': {
    OwnPart: 'Around a part of your own in the admin: when it fails, `fallback` or nothing stands in its place and the rest of the screen stays.',
    ownInput: "An `Input` of your own for a Keystatic field, with Keystatic's own in its place when it fails.",
  },
  'src/kit/keystatic-screen.ts': {
    at: "The elements at a named place on Keystatic's screen, in the order of the page. The names can change with a version of Keystatic.",
    showing: 'Notes on a field which element a part of yours adds to the form, so that `check-admin.mjs` looks for it.',
    showingInList: 'The same as `showing`, for what a part of yours adds to the list of the collection the field is in.',
    reportFailure: 'Writes the failure of a part to the console, where `check-admin.mjs` finds it.',
  },
  'src/kit/admin-menu.ts': {
    menuIconStyle: 'The style that gives the items of the admin menu their icons. `keystatic/menu-icons.ts` default-exports its result.',
  },
  'src/kit/admin-article.ts': {
    outlined: 'A body field with the length and the headings of its text above it. Stored value unchanged. The second argument replaces the English texts.',
    newestArticlesFirst: 'For `parseSlugForSort` of the articles: the list opens with the newest one. Needs `__ARTICLE_ORDER__` in `astro.config.mjs`.',
  },
  'src/kit/admin-dashboard.ts': {
    showDashboard: 'Puts the numbers and the newest articles above the cards on the front page of the admin. Called once, in `keystatic.config.ts`. Its argument replaces the English texts.',
  },
  'src/kit/admin-article-list.ts': {
    withArticleList: 'Around the collection of the articles (`posts`): filters, a search in the titles and a calendar above their list. Stored values unchanged. The second argument replaces the English texts.',
  },
  'src/kit/admin-panel.ts': {
    showPanel: 'Puts a panel of your own above an element of one screen of the admin, and takes it away on the next. A panel that fails leaves the screen as it was.',
  },
  'src/kit/article-rows.ts': {
    ArticleRow: 'Type of one article as `withArticleList()` knows it, drafts included.',
    stateOf: 'The state of such an article on a given day: `live`, `scheduled`, `draft`, `incomplete`, `archived` or `unreadable`.',
  },
  'src/kit/photo-library.ts': {
    withLibrary: 'A photo field with a button that offers the photos on the site. A choice is saved as a copy, like an upload. The second argument replaces the English texts.',
  },
  'src/kit/admin-data.ts': {
    DashboardData: 'Type of `/admin-data/dashboard.json`.',
    articleKey: 'Stands for the slug of an article in a public file, which must not name one that is not on the site.',
    LibraryPhoto: 'Type of one photo in `/admin-data/photos.json`.',
    PhotoPlace: 'Type of one article in the `usedIn` of a `LibraryPhoto`.',
    countArticles: 'How many articles are live, scheduled and draft. An archived one counts nowhere.',
    isSamePhoto: 'Whether two photos are one picture, from a small colour copy of each.',
    photosInText: 'The photos of a Markdown text, as paths below `src/assets/images/` with their alt text.',
  },
  'src/kit/article-sections.ts': {
    ArticleSection: 'Type of one ready-made block in the text of an article: the name of its tag and its attributes.',
    splitSections: 'The rendered HTML of an article, cut at its blocks. The page puts a component in the place of each.',
  },
  'src/kit/admin-sections.ts': {
    articleSection: 'A ready-made block for the text of an article, for `components` of a `fields.mdx` body: its fields, its icon, and what the editor sees in the text.',
  },
  'src/kit/admin-approval.ts': {
    approval: 'A field for `approvedAt` in the schema of the articles: says that an article waits, and lets an approver save it without another change. Its argument replaces the English texts.',
  },
  'src/kit/approval.ts': {
    readApproval: 'For `src/pages/admin-data/dashboard.json.ts`: whether anybody approves, and the articles that this build holds back.',
  },
  'src/kit/admin-bulk-edit.ts': {
    allowBulkEdit: 'Lets an editor tick articles in the list of `withArticleList()` and give them another status or category in one save, with a way back. Called once, in `keystatic.config.ts`. Its argument replaces the English texts.',
  },
  'src/kit/article-order.mjs': {
    articleOrder: 'The slugs of the articles on the site, newest first, for `__ARTICLE_ORDER__`.',
  },
  'src/kit/article-redirects.mjs': {
    articleRedirects: 'An Astro integration that adds to `dist/_redirects` a rule from the old address of each article or category that was renamed, deleted or archived. Its argument is the address of the blog, when it is not `/blog/`.',
  },
  'src/kit/blog.ts': {
    ARTICLE_STATUSES: 'The states of an article, `draft`, `published` and `archived`, as options of a Keystatic select.',
    SLUG: 'The pattern of a slug: lowercase letters and digits, with one hyphen or underscore between words.',
    today: 'The calendar day in a time zone, `YYYY-MM-DD`.',
    isLive: 'Whether an article is on the site on a given day: published, and its publish date has come.',
    newestFirst: 'Sorts articles by publish date, then by slug.',
    paginate: 'Splits a list into pages, at least one.',
    relatedTo: 'The articles that share most tags with one, then its category, then the newest.',
    plainText: 'The words of a Markdown text, without headings, tables, pictures and marks, and with `&#x20;` and the like as characters.',
    readingMinutes: 'Reading time at 200 words a minute, at least 1.',
  },
  'src/kit/unused-originals.mjs': {
    unusedOriginals: 'An Astro integration that removes from `dist/` the originals below `src/assets/images/` that no page shows, such as the photo of a draft.',
  },
  'src/kit/photo-field.ts': {
    photo: 'A Keystatic image field with the options and stored value of `fields.image()`. Shrinks a photo over `maxBytes` (1 MB) in the browser before the save, its long edge at most `maxEdge` (2400 px).',
  },
  'src/kit/photo.ts': {
    photoName: 'For `transformFilename` of the photo button inside a text: a file name of its own for every upload, safe in an address, so that none replaces another photo.',
  },
  'scripts/sitemap-lastmod.mjs': {
    withLastmod: 'The `serialize` hook for `@astrojs/sitemap`; adds `lastmod` when the route has one content file, from git or from the front matter fields its `date` names.',
  },
};

/** Exports that only other managed files use, so a site must not import them. */
export const INTERNAL_MODULES: Record<string, string> = {
  'scripts/check-spec.mjs': 'imported by `scripts/doctor.mjs`',
  'scripts/check-parity.mjs': 'imported by `scripts/doctor.mjs`',
  'scripts/spec-history.mjs': 'imported by `scripts/check-spec.mjs`',
  'src/kit/admin-files.ts': 'imported by `src/kit/admin-bulk-edit.ts`, and by `scripts/check-admin.mjs`',
  'src/kit/bulk-save.ts': 'imported by `src/kit/admin-bulk-edit.ts`',
  'src/kit/article-reader.ts': 'imported by `src/kit/admin-article-list.ts`',
  'src/pages/keystatic/[...params].astro': '`getStaticPaths`, called by Astro',
};

/** Exports of a public module that no starter file has ever imported: they serve managed files and the kit's tests. */
export const INTERNAL_EXPORTS: Record<string, string[]> = {
  'src/kit/article-redirects.mjs': ['chooseRules', 'addRules', 'readVersion', 'addHeaders', 'wantedRules'],
  'src/kit/approval.ts': ['HeldArticle', 'parseApprovers', 'savedBy', 'holdUnapproved', 'isWanted'],
  'src/kit/admin-bulk-edit.ts': ['BulkTexts', 'BulkBarProps'],
  'scripts/sitemap-lastmod.mjs': ['contentFileForRoute'],
  'src/kit/admin-data.ts': ['matches', 'extensionFor', 'dashboardData', 'isWaitingIn'],
  'src/kit/admin-article-list.ts': ['articleList'],
  'src/kit/article-rows.ts': ['ARTICLE_STATES', 'ArticleRowState', 'ArticleFilters', 'dayOf', 'filterArticles', 'weeksOf', 'shiftMonth'],
  'src/kit/keystatic-screen.ts': ['PLACES', 'HEADING_NODE', 'HOME', 'POSTS', 'POST', 'FAILED'],
  'src/kit/branch-preview.ts': ['previewAlias', 'BranchPreview', 'readPreview'],
  'src/kit/blog.ts': ['SECTION_TAG'],
  'src/kit/article-sections.ts': ['toOneLine', 'fromOneLine', 'onOneLine'],
  'src/kit/photo.ts': ['Photo', 'PhotoLimits', 'PHOTO_LIMITS', 'megabytes', 'withExtension', 'fitWithin', 'shrinkPhoto'],
  'src/kit/analytics.ts': ['ProviderKey', 'AnalyticsConfig', 'resolveAnalyticsConfig', 'consentVersion', 'CONSENT_STORAGE_KEY', 'CONSENT_MAX_AGE_MS'],
};

const exportsOf = (text: string) => [
  ...[...text.matchAll(/^export (?:async )?(?:const|function|interface|type|class) (\w+)/gm)].map((m) => m[1]),
  ...(/^export default /m.test(text) ? ['default'] : []),
];

/** Exports of the managed modules, by path. An Astro component's one public export is its default. */
export function modulesInCode(managed: Map<string, RenderedFile>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [path, f] of managed) {
    if (!/\.(ts|tsx|mjs|astro)$/.test(path) || path.endsWith('.test.ts')) continue;
    const names = path.startsWith('src/kit/') && path.endsWith('.astro') ? ['default'] : exportsOf(f.data.toString());
    if (names.length) out[path] = names;
  }
  return out;
}

/** One export's declaration as written, on one line, without its body. */
export function signature(text: string, name: string): string {
  if (name === 'default') return `default ${/^export default (.*?);/m.exec(text)?.[1] ?? 'component'}`;
  const one = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/,? \)/g, ')').trim();
  const fn = new RegExp(`^export (?:async )?(function ${name}(?:<[^\\n(]*>)?\\([\\s\\S]*?\\)(?:: [^\\n]*?)?) \\{$`, 'm').exec(text);
  if (fn) return one(fn[1]);
  const face = new RegExp(`^export (interface ${name}[^{]*\\{[\\s\\S]*?^\\})`, 'm').exec(text);
  if (face) return one(face[1]);
  const cls = new RegExp(`^export (class ${name}[^{]*(?:\\{[^}]*\\}>)?) \\{$`, 'm').exec(text);
  if (cls) return one(cls[1]);
  return one(new RegExp(`^export ((?:const|type) ${name}\\b[\\s\\S]*?);$`, 'm').exec(text)?.[1] ?? name);
}

type Script = { usage: string; via: string; text: string; exits: Record<number, string> };
const gate = (strict: string) => ({ 0: 'passes', 1: `a STRUCTURE finding or an unknown option; with \`--production\`, also ${strict} finding` });

export const SCRIPTS: Record<string, Script> = {
  'scripts/doctor.mjs': {
    usage: 'bun scripts/doctor.mjs [--github]',
    via: '`bun run doctor`',
    text: 'Launch report. Reads the site, never the network or an account; `--github` also asks GitHub, through `gh`, for the names of the Actions secrets on `origin`.',
    exits: { 0: 'nothing blocks launch', 1: 'something does', 2: 'cannot run, or an unknown option' },
  },
  'scripts/check.mjs': {
    usage: 'bun scripts/check.mjs [--dist [--production]]',
    via: '`bun run check` and `bun run check:dist`',
    text: 'Runs every `scripts/check-*.mjs` the site has: the ones that read source files, or with `--dist` the ones that read the build. `--production` goes to the spec and parity gates. `deploy.yml` runs the same checks as steps of their own.',
    exits: { 0: 'every check passes', 1: 'at least one does not; the others still ran', 2: 'no build to read, or an unknown option' },
  },
  'scripts/check-keystatic-data.mjs': {
    usage: 'bun scripts/check-keystatic-data.mjs',
    via: '`bun run check:data`, `deploy.yml`',
    text: "Opens every Keystatic entry through Keystatic's own reader.",
    exits: { 0: 'every entry opens', 1: 'one does not', 2: 'cannot run, or the config declares nothing' },
  },
  'scripts/check-keystatic-version.mjs': {
    usage: 'bun scripts/check-keystatic-version.mjs',
    via: '`bun run check`',
    text: 'Compares the versions of Keystatic in `package.json` with the ones this version of the kit was tested with, and prints the command that sets them.',
    exits: { 0: 'the same', 1: 'another version' },
  },
  'scripts/check-admin.mjs': {
    usage: 'bun scripts/check-admin.mjs [--keystatic-only] [screen...]',
    via: '`bun run check:admin`, and the CI of the kit',
    text: "Opens every screen of the admin in Chromium and uses each part the kit adds, without saving. Names the place on Keystatic's screen that is gone. Needs Playwright, which is no dependency of the site. `--keystatic-only` leaves the kit's own parts aside.",
    exits: { 0: 'every screen is in order', 1: 'at least one is not', 2: 'cannot run' },
  },
  'scripts/check-analytics-events.mjs': {
    usage: 'bun scripts/check-analytics-events.mjs',
    via: '`bun run check:events`, `deploy.yml` unless `ci_check_events` is false',
    text: 'Compares the event names the code fires with `src/lib/analytics-events.ts`.',
    exits: { 0: 'they agree', 1: 'drift, or a name GA4 would refuse', 2: 'cannot run' },
  },
  'scripts/check-design.mjs': {
    usage: 'bun scripts/check-design.mjs',
    via: '`bun run check:design`, `deploy.yml`',
    text: "Holds `src/` to the scale, budgets, contrast pairs and allowed names in `src/styles/global.css`. Only reports while that file has no `@contrast`, `@budget` or `@allow` line.",
    exits: { 0: 'clean, or report only', 1: 'a rule fails' },
  },
  'scripts/check-dist-assets.mjs': {
    usage: 'bun scripts/check-dist-assets.mjs [--dist <dir>]',
    via: '`bun run check:dist`, `deploy.yml`',
    text: 'Finds images in `dist/` that nothing references.',
    exits: { 0: 'none', 1: 'at least one', 2: 'no build to read' },
  },
  'scripts/check-dist-seo.mjs': {
    usage: 'bun scripts/check-dist-seo.mjs [--dist <dir>]',
    via: '`bun run check:dist`, `deploy.yml`',
    text: 'Checks the head and the one h1 of every indexable page, and the sitemap.',
    exits: { 0: 'clean', 1: 'a rule fails', 2: 'no build to read' },
  },
  'scripts/check-spec.mjs': {
    usage: 'bun scripts/check-spec.mjs [--dist] [--production]',
    via: '`bun run check:spec`, `bun run gate`, `deploy.yml`',
    text: 'The spec gate: only approved content ships.',
    exits: gate('an APPROVAL'),
  },
  'scripts/check-parity.mjs': {
    usage: 'bun scripts/check-parity.mjs [--dist] [--production]',
    via: '`bun run check:parity`, `bun run gate`, `deploy.yml`',
    text: 'The parity gate of a rebuild: no legacy URL, audited feature or head tag (ownership code, share image, structured data, large icon) is lost.',
    exits: gate('a PARITY'),
  },
  'scripts/publish-due.mjs': {
    usage: 'bun scripts/publish-due.mjs <since> [now]',
    via: 'the scheduled run of `deploy.yml`',
    text: 'Says whether a date in `publish_date_fields` falls after `<since>` and no later than `[now]`, each an ISO 8601 time.',
    exits: { 0: 'something is due', 1: 'nothing is', 2: 'cannot decide, and `deploy.yml` builds' },
  },
  'scripts/claude-cloud-setup.sh': {
    usage: 'bash scripts/claude-cloud-setup.sh',
    via: 'the `SessionStart` hook in `.claude/settings.json`',
    text: 'Installs bun and the dependencies in a Claude Code cloud session. Does nothing anywhere else.',
    exits: { 0: 'ready, or not a cloud session', 1: 'bun or the dependencies could not be installed' },
  },
};

/** Managed scripts a site or CI runs. sitemap-lastmod.mjs is a module, listed in MODULES, and spec-history.mjs an internal one. */
export const scriptsInCode = (managed: Map<string, RenderedFile>) => [...managed.keys()].filter((p) => p.startsWith('scripts/') && !MODULES[p] && p !== 'scripts/spec-history.mjs');

/** Names in the page that the analytics bootstrap answers to. `proof` must occur in the file that implements it. */
export const BROWSER: { name: string; text: string; file: string; proof: string }[] = [
  { name: '`data-track="<event>"`', text: 'On any element: a click on it, or inside it, records `<event>`.', file: 'src/kit/Analytics.astro', proof: "closest('[data-track]')" },
  { name: '`data-track-<name>="<value>"`', text: 'On the same element: a parameter of that event. `data-track-foo-bar` arrives as `foo_bar`.', file: 'src/kit/Analytics.astro', proof: "'data-track-'" },
  { name: '`window` event `<event_prefix>:track`', text: 'Dispatch it as a `CustomEvent` with `detail: { name, params }` to record an event from a script.', file: 'src/kit/analytics.ts', proof: "'site:track'" },
  { name: '`window` event `<event_prefix>:consent-granted`', text: 'Listen for it to start something that needs consent.', file: 'src/kit/analytics.ts', proof: "'site:consent-granted'" },
  { name: '`window` event `<event_prefix>:consent-denied`', text: 'Listen for it to stop.', file: 'src/kit/analytics.ts', proof: "'site:consent-denied'" },
  { name: '`window.__<event_prefix>Consent`', text: "`grant()`, `deny()` and `getDecision()`, which returns `'granted'`, `'denied'` or `null`.", file: 'src/kit/analytics.ts', proof: "'__siteConsent'" },
  { name: '`localStorage["<event_prefix>-consent"]`', text: 'The stored decision, `{"v": <version>, "c": "granted" or "denied", "t": <epoch ms>}`. Read it through `getDecision()`, never directly.', file: 'src/kit/analytics.ts', proof: "'site-consent'" },
];

type Env = { kind: 'variable' | 'secret' | 'local'; prefix?: boolean; text: string };
/** Keyed without `env_prefix`. */
export const SITE_ENV: Record<string, Env> = {
  SITE_URL: { kind: 'variable', prefix: true, text: 'Canonical origin, `https://<site_host>`. Empty: the fallback in `src/lib/build-config.mjs`.' },
  WEB3FORMS_KEY: { kind: 'variable', prefix: true, text: 'Web3Forms access key. Empty: the contact form renders disabled.' },
  PUBLIC_KEYSTATIC_CLOUD_PROJECT: { kind: 'variable', text: 'Keystatic Cloud project, `<team>/<project>`. Empty: nobody can sign in to the deployed admin.' },
  GA_MEASUREMENT_ID: { kind: 'variable', prefix: true, text: 'Google Analytics 4 id. A set id is the on switch.' },
  GTM_CONTAINER_ID: { kind: 'variable', prefix: true, text: 'Google Tag Manager id. A set id is the on switch.' },
  CLARITY_PROJECT_ID: { kind: 'variable', prefix: true, text: 'Microsoft Clarity id. A set id is the on switch.' },
  META_PIXEL_ID: { kind: 'variable', prefix: true, text: 'Meta Pixel id. A set id is the on switch.' },
  ANALYTICS_OFF: { kind: 'local', prefix: true, text: 'Any value builds with no analytics. `deploy.yml` sets it on every branch but `main`.' },
  ANALYTICS_DEV: { kind: 'local', prefix: true, text: 'Any value turns analytics on under `astro dev`, where it is otherwise silent.' },
  KEYSTATIC_DEFAULT_BRANCH: { kind: 'local', text: 'Branch the admin prerenders its URLs for. Default `main`. `deploy.yml` does not pass it to the build.' },
  CHROME_PATH: { kind: 'local', text: 'Chrome or Chromium for `scripts/check-admin.mjs`. Ignored when the file does not exist; the download of Playwright is used then.' },
  CLOUDFLARE_API_TOKEN: { kind: 'secret', text: 'Token that deploys the Worker: `Workers Scripts: Edit` on the account and `Workers Routes: Edit` on the domain, created with step 2 of the deploy runbook. Read by the `deploy` job only.' },
  CLOUDFLARE_ACCOUNT_ID: { kind: 'secret', text: 'The Cloudflare account to deploy to.' },
};

/** Set by GitHub, Vite or Node, not by the owner. */
const PLATFORM_ENV = new Set(['DEV', 'NODE_ENV', 'GITHUB_TOKEN', 'GITHUB_STEP_SUMMARY', 'GITHUB_REF']);

/** Variables the rendered site reads, by unprefixed name, with the kinds of place that name them. */
export function siteEnvInCode(kit: Kit): string[] {
  const names = new Set<string>();
  // One site per switched-off feature too: some lines render only while an answer is false.
  const off = kit.questions.filter((q) => q.type === 'bool').map((q) => ({ [q.name]: false }));
  const sites = [{}, { site_host: '', legacy_url: 'https://www.example.com' }, ...off].map((over) => widestSite(kit, over));
  for (const [path, f] of sites.flatMap((s) => [...s.managed, ...s.starter])) {
    if (path.endsWith('.md')) continue;
    const text = f.data.toString();
    for (const m of text.matchAll(/\b(?:vars|secrets|import\.meta\.env|process\.env)\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]);
    if (path === '.env.example') for (const m of text.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)) names.add(m[1]);
  }
  return [...new Set([...names].filter((n) => !PLATFORM_ENV.has(n)).map((n) => (SITE_ENV[n] ? n : n.replace(/^PUBLIC_/, ''))))];
}

/** Branch patterns whose push starts `deploy.yml`. */
export const BRANCHES: Record<string, string> = {
  main: 'Builds, runs every assert and deploys to production.',
  'preview/**': 'Builds, runs every assert and uploads a preview under an alias made from the branch name.',
  'content/**': 'The same, for branches Keystatic Cloud makes. Only with `use_keystatic`.',
};
export const branchesInCode = (managed: Map<string, RenderedFile>): string[] =>
  YAML.parse(managed.get('.github/workflows/deploy.yml')!.data.toString()).on.push.branches;

/** Starter files that managed code reads, so a site may edit them but has to keep this shape. */
export const READS: Record<string, string> = {
  '.env.example': 'One `NAME=` line per variable. `doctor` checks that `deploy.yml` passes each; the cloud setup copies it to `.env`.',
  'keystatic.config.ts': 'Default-exports the Keystatic config. The admin route, the dev API and the data check import it.',
  'keystatic/approvers.json': '`{ "approvers": [] }` with the e-mail addresses of the approvers. Without the file, or with an empty list, `approval.ts` holds back nothing.',
  'package.json': '`check-keystatic-version.mjs` reads the two versions of Keystatic.',
  'docs/decisions.md': 'A table whose rows start `| <number> | question | status | answer |`. `url-map.md` cites the numbers, and an answered row can waive a lost head tag. Format: [intake-formats.md](../intake-formats.md#docsdecisionsmd).',
  'public/_redirects': 'Exact rules, one a line. The parity gate reads them; `deploy.yml` asserts `critical_redirects` and the admin fallback.',
  'src/content.config.ts': '`doctor` reports an `image()` field without `.nullish()`.',
  'src/content/pages/privacy.md': 'Front matter `draft` and `lastUpdated`. Its git date is the default `lastmod` of `/privacy-policy/`.',
  'src/content/pages/terms.md': 'The same, for `/terms/`.',
  'src/data/analytics.json': '`{ "events": { "<name>": true or false } }`. Only an explicit `false` switches an event off.',
  'src/data/site-settings.json': '`contact.email`, for `doctor`; its strings, for the spec gate.',
  'src/data/whatsapp.json': '`enabled`, `contacts` with `name`, `number` and `id`, and `pageButton.label`. `doctor` names a contact the site cannot use.',
  'src/lib/analytics-events.ts': 'Exports `ANALYTICS_EVENTS`, objects with a `name`, and imports nothing.',
  'src/styles/global.css': 'Tokens in `@theme`, six-digit hex colours, and the `@budget`, `@contrast` and `@allow` comment lines, any of which lets the design check fail.',
  'src/lib/build-config.mjs': 'Exports `draftRoutes()`, which the spec gate calls.',
  'src/lib/whatsapp-link.ts': 'Exports `isWhatsAppNumber()`, the rule `doctor` checks numbers with, and imports nothing.',
  'spec/design.md': 'Token rows with a status. Format: [intake-formats.md](../intake-formats.md#specdesignmd).',
  'spec/features.md': 'Feature rows with `replaces`. Format: [intake-formats.md](../intake-formats.md#specfeaturesmd).',
  'spec/questions.md': 'Question rows. Format: [intake-formats.md](../intake-formats.md#specquestionsmd).',
  'spec/sitemap.md': 'Route rows and the approval. Format: [intake-formats.md](../intake-formats.md#specsitemapmd).',
  'audit/url-map.md': 'One row per legacy path. Format: [intake-formats.md](../intake-formats.md#auditurl-mapmd).',
};

/** Starter paths managed code imports or names in quotes, comments aside, each with its readers. */
export function readsInCode(site: ReturnType<typeof widestSite>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (starter: string, reader: string) => ((out[starter] ??= []).includes(reader) ? 0 : out[starter].push(reader));
  for (const [path, f] of site.managed) {
    if (path.endsWith('.md')) continue;
    // Line comments first: one that quotes a path such as /keystatic/* would open a block comment.
    const text = f.data.toString().split('\n').filter((l) => !/^\s*(\/\/|#)/.test(l)).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const s of site.starter.keys()) {
      if (s === 'README.md') continue; // only ever a file name to skip while walking spec/
      if (path.endsWith('.sh') ? text.includes(s) : text.includes(`'${s}'`) || text.includes(`"${s}"`)) add(s, path);
    }
    for (const m of text.matchAll(/(?:from |import\()'(\.[^']+)'/g)) {
      const to = posix.join(posix.dirname(path), m[1]);
      const hit = [to, `${to}.ts`].find((p) => site.starter.has(p));
      if (hit) add(hit, path);
    }
  }
  return out;
}

/** The package.json scripts of a new site. */
export const PACKAGE_SCRIPTS: Record<string, string> = {
  dev: 'Development server, with the Keystatic admin on local files.',
  build: 'Static build into `dist/`.',
  preview: 'Serves `dist/` without Cloudflare.',
  'preview:worker': "Builds, then serves through Cloudflare's own asset router, locally.",
  check: 'Types, then every check that reads source files. A kit update adds new ones.',
  'check:design': 'Styles stay on the design scale, and colour pairs meet their contrast.',
  'check:data': 'Keystatic entries open.',
  'check:admin': 'Every screen of the admin works, in a real browser. Needs Playwright with Chromium.',
  'check:events': 'The event catalogue matches the code.',
  'check:spec': 'The spec is well formed.',
  'check:parity': 'The URL map and redirects are complete.',
  gate: 'The spec gate, and the parity gate of a rebuild, on `dist/`. Takes `-- --production`.',
  'check:dist': 'After a build: every check that reads `dist/`, the gates included. Takes `-- --production`.',
  'audit:deps': 'Known advisories in the dependencies. Reads the npm registry.',
  test: 'Unit tests.',
  doctor: 'What still blocks launch.',
  'deploy:dry': 'What wrangler would deploy. Deploys nothing.',
  astro: 'The Astro CLI.',
};
export const packageScriptsInCode = (starter: Map<string, RenderedFile>): Record<string, string> => JSON.parse(starter.get('package.json')!.data.toString()).scripts;
