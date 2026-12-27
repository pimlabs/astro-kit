// The design scale in the starter's global.css and the managed check that holds a site to it.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { isStarter, loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const SCRIPT = 'scripts/check-design.mjs';
const CSS = 'src/styles/global.css';
const kit = loadKit(ROOT);
const temps: string[] = [];
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const render = (given: Record<string, unknown> = {}) => renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);
const files = render();
const text = (path: string, from = files) => from.get(path)?.data.toString('utf8') ?? '';
const css = text(CSS);

/** Runs the check on a rendered site's src/ with `change` written over it; null leaves a file out. */
function check(change: Record<string, string | null> = {}, from = files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-design-')));
  temps.push(dir);
  const all = new Map<string, string | Buffer>([...from].filter(([p]) => p.startsWith('src/') || p === SCRIPT).map(([p, f]) => [p, f.data]));
  for (const [p, c] of Object.entries(change)) c === null ? all.delete(p) : all.set(p, c);
  for (const [p, c] of all) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
  const r = Bun.spawnSync(['bun', join(dir, SCRIPT)], { cwd: dir, env: { PATH: process.env.PATH ?? '' }, stdin: 'ignore' });
  return { code: r.exitCode ?? -1, out: r.stdout.toString() + r.stderr.toString() };
}
const PAGE = 'src/components/Extra.astro';
const swap = (from: string, to: string) => {
  expect(css).toContain(from);
  return { [CSS]: css.replace(from, to) };
};
/** global.css as a site made before the scale has it. */
const OLD_CSS = css.replace(/^ \* @.*\n/gm, '').replace(/^ {2}--spacing[^\n]*\n/gm, '');

describe('check-design', () => {
  test('every starter variant is on its own scale', () => {
    for (const given of [{}, { use_keystatic: false, use_analytics: false, use_web3forms: false }, { intake: 'rebuild', legacy_url: 'https://www.example.com' }, { use_whatsapp: true }, { use_blog: true }]) {
      const r = check({}, render(given));
      expect(r.out).toMatch(/1[0-9] colour pair\(s\) meet their contrast/);
      expect(r.code).toBe(0);
    }
  });

  const broken: [string, Record<string, string>, string][] = [
    ['white button text on yellow', swap('--color-accent: #1d4ed8', '--color-accent: #facc15'), 'accent-foreground on accent is 1.53:1, below 4.5:1'],
    ['a step off the 4px grid', swap('--spacing-5: 1.25rem', '--spacing-5: 1.125rem'), '--spacing-5 is 18px; every step is a multiple of 4px'],
    ['more steps than the budget', swap('--spacing-40: 10rem;', '--spacing-40: 10rem; --spacing-28: 7rem; --spacing-32: 8rem;'), '16 spacing tokens, over the budget of 15'],
    ['body text under 16px', swap('--text-body: 1rem', '--text-body: 0.9375rem'), '--text-body is 15px'],
    ['a paragraph gap like the line gap', swap('--spacing-paragraph: 1.25rem', '--spacing-paragraph: 0.5rem'), 'paragraphs run together'],
    ['a pair that names no token', swap('@contrast danger on background', '@contrast dangr on background'), 'dangr on background: not two six-digit hex tokens'],
    ['a contrast line it cannot read', swap('@contrast danger on background 4.5', '@contrast danger/background'), 'cannot read "@contrast danger/background"'],
    ['a budget for something that is not a token namespace', swap('@budget color 18', '@budget colour 18'), 'cannot read "@budget colour 18"'],
    ['more colours than the budget', swap('@budget color 18', '@budget color 9'), '10 color tokens, over the budget of 9'],
    ['more text sizes than the budget', swap('@budget text 7', '@budget text 5'), '6 text tokens, over the budget of 5'],
    ['no contrast line at all', { [CSS]: css.replace(/^ \* @contrast.*\n/gm, '') }, 'no @contrast line'],
    ['an undeclared pair in one class string', { [PAGE]: '<p class="bg-border text-background">x</p>' }, `${PAGE}:1: background on border is 3.24:1, below 4.5:1`],
    ['a pair completed by a hover state', { [PAGE]: '<p class="bg-background text-foreground hover:text-border">x</p>' }, 'border on background is 3.24:1, below 4.5:1'],
    ['an off-scale step', { [PAGE]: '<p\n  class="mt-6\n  md:-mt-7">x</p>' }, `${PAGE}:3: md:-mt-7 generates nothing`],
    ['a zero step that was removed', { ...swap('  --spacing-0: 0px;\n', '') }, 'ml-0 generates nothing'],
    ['a cleared Tailwind name', { [PAGE]: "---\nconst A = 'text-sm rounded-lg';\n---\n" }, 'text-sm generates nothing'],
    ['a cleared palette colour', { [PAGE]: "<p class:list={['bg-white/50', x && 'mt-4']}>x</p>" }, 'bg-white/50 generates nothing'],
    ['an arbitrary length', { [PAGE]: '<p class="mt-[13px]">x</p>' }, 'mt-[13px] is an arbitrary value'],
    ['a colour literal', { [PAGE]: '<svg fill="#25d366"></svg>' }, '#25d366 is a colour literal'],
    ['a loose value in a style block', { [PAGE]: '<style>\n  .a { margin: 0 13px; font-size: 17px; }\n</style>' }, `${PAGE}:2: margin 13px is not a spacing step`],
    ['a theme-color that no longer matches', swap('--color-background: #ffffff', '--color-background: #fffffe'), 'theme-color #ffffff is not --color-background (#fffffe)'],
    ['a weight the site does not use', { [PAGE]: '<p\n  class="text-body\n  md:font-black">x</p>' }, `${PAGE}:3: md:font-black: black is not an allowed weight (normal, semibold)`],
    ['an arbitrary weight', { [PAGE]: '<p class="font-[650]">x</p>' }, '[650] is not an allowed weight'],
    ['a weight in a style block', { [PAGE]: '<style>\n  .a { font-weight: bold; }\n</style>' }, `${PAGE}:2: font-weight: bold is not an allowed weight`],
    ['a weight a text size carries', swap('--text-lead: 1.125rem;', '--text-lead: 1.125rem; --text-lead--font-weight: 300;'), '--text-lead--font-weight: 300 is not an allowed weight'],
    ['a border colour used for text', { [PAGE]: '<p class="hover:text-border">x</p>' }, 'border is not an allowed text-color'],
    ['a faded text colour', { [PAGE]: '<p class="text-muted/50">x</p>' }, 'a faded text colour has no contrast to compute'],
    ['a border colour for text in a style block', { [PAGE]: '<style>.a { color: var(--color-border); }</style>' }, 'color: border is not an allowed text-color'],
    ['a line height of its own', { [PAGE]: "---\nconst A = 'font-semibold leading-tight';\n---\n" }, 'tight is not an allowed line-height (none is)'],
    ['a line height beside a text size', { [PAGE]: '<p class="text-body/8">x</p>' }, 'text-body/8: 8 is not an allowed line-height'],
    ['a line height in a style block', { [PAGE]: '<style>.a { line-height: 1.4; }</style>' }, 'line-height: 1.4 is not an allowed line-height'],
    ['the radius without a name', { [PAGE]: '<p class="rounded">x</p>' }, 'the default step is not an allowed radius'],
    ['a radius of its own', { [PAGE]: '<style>.a { border-radius: 4px 6px; }</style>' }, 'border-radius: 6px is not an allowed radius'],
    ['a refused radius with !important', { [PAGE]: '<style>.a { border-radius: 0 6px !important }</style>' }, 'border-radius: 6px is not an allowed radius'],
    ['a refused weight after a @font-face', { [PAGE]: '<style>@font-face { font-weight: 100 900; } .a { font-weight: 300 !important }</style>' }, 'font-weight: 300 is not an allowed weight'],
    ['a round radius where full is left out', { ...swap('@allow radius none control full', '@allow radius none control'), [PAGE]: '<style>.a { border-radius: 9999px; }</style>' }, 'border-radius: 9999px is not an allowed radius'],
    ['a radius in a class list outside a class attribute', { [PAGE]: "---\nconst A = 'leading-6 rounded-t-xl';\n---\n" }, 'leading-6: 6 is not an allowed line-height'],
    ['an allowed name that is no token', swap('@allow radius none control full', '@allow radius none control pill'), '@allow radius pill: there is no --radius-pill'],
    ['an allow line it cannot read', swap('@allow weight normal', '@allow wieght normal'), 'cannot read "@allow wieght normal semibold"'],
  ];
  for (const [name, change, message] of broken) {
    test(`fails on ${name}`, () => {
      const r = check(change);
      expect(r.out).toContain(message);
      expect(r.code).toBe(1);
    });
  }

  test('leaves alone what is not a style decision', () => {
    const r = check({
      // text-border shows that 3:1 is enough for large text.
      ...swap('@allow text-color foreground', '@allow text-color border foreground'),
      [PAGE]: [
        '---',
        "const slug = 'top-10 tips'; // was '#fff'",
        "const copy = 'Our leading-edge studio has rounded-up prices and rounded corners';",
        '---',
        '<a href="#add">The top-10 list, don\'t miss it</a>',
        '<p>Order #123, #400 Main Street</p>',
        '<p class="before:bg-border [&>i]:bg-border text-background">x</p>',
        '<div class="grid-cols-[1fr_2fr] w-1/2 z-50 min-[400px]:mt-4 bg-foreground/60 text-background max-w-[65ch]"></div>',
        '<h2 class="text-display bg-background text-border">x</h2>',
        '{/* design-ok: the brand mark has its own colour */}',
        '<svg fill="#25d366"></svg>',
        '<style>.a { margin: 0.75rem auto; border: 1px solid; }</style>',
        '<b class="font-semibold font-sans rounded-full rounded-t-control text-center text-current">x</b>',
        '<style>.b { font-weight: normal; line-height: var(--text-body--line-height); border-radius: 0 var(--radius-control); color: var(--own); }</style>',
        '<style>.d { border-radius: 0 !important; font-weight: 600 !important }',
        '.e { border-radius: var(--radius-control)!important; border-radius: 9999px; border-radius: calc(infinity * 1px); font-weight: 600 !important',
        '}',
        "@font-face { font-family: 'Own'; font-weight: 100 900; src: url('/own.woff2'); }</style>",
        '<style>.c { font-weight: 600; line-height: inherit; border-radius: 50%; color: currentColor; }</style>',
      ].join('\n'),
    });
    expect(r.out).toContain('meet their contrast');
    expect(r.code).toBe(0);
  });

  test('a site older than the scale gets a report and never a failure', () => {
    expect(OLD_CSS).not.toContain('--spacing');
    const r = check({ [CSS]: OLD_CSS.replace('--color-accent: #1d4ed8', '--color-accent: #facc15'), [PAGE]: '<p class="mt-7 pt-[13px]">x</p>' });
    expect(r.out).toContain('report only');
    expect(r.out).toContain('accent-foreground on accent is 1.53:1');
    expect(r.out).toContain('pt-[13px]');
    // Tailwind's own spacing still generates mt-7 there.
    expect(r.out).not.toContain('mt-7');
    expect(r.code).toBe(0);
  });

  test('a site with a spacing scale of its own but no rule lines is not made to fail', () => {
    const r = check({ [CSS]: css.replace(/^ \* @.*\n/gm, ''), [PAGE]: '<p class="mt-7">x</p>' });
    expect(r.out).toContain('report only');
    expect(r.out).toContain('mt-7 generates nothing');
    expect(r.code).toBe(0);
  });

  test('a site that has rule lines but no allow line keeps passing, and takes the kinds one at a time', () => {
    const page = { [PAGE]: '<p class="font-black text-border/50 leading-loose rounded">x</p><style>.a { font-weight: 300; line-height: 1; border-radius: 3px; }</style>' };
    const without = css.replace(/^ \* @allow.*\n/gm, '');
    expect(check({ ...page, [CSS]: without })).toMatchObject({ code: 0 });
    const r = check({ ...page, [CSS]: without.replace(' * @budget', ' * @allow weight normal semibold\n * @budget') });
    expect(r.out).toContain('2 problem(s)');
    expect(r.code).toBe(1);
  });

  test('a site with no global.css is skipped', () => {
    const r = check({ [CSS]: null });
    expect(r.out).toContain('Skipped');
    expect(r.code).toBe(0);
  });

  test('it is managed, and runs before the build and in bun run check', () => {
    expect(isStarter(kit, SCRIPT)).toBe(false);
    for (const given of [{}, { use_keystatic: false, use_analytics: false, use_web3forms: false }]) {
      const site = render(given);
      const wf = text('.github/workflows/deploy.yml', site);
      expect(wf.indexOf(`run: bun ${SCRIPT}`)).toBeGreaterThan(0);
      expect(wf.indexOf(`run: bun ${SCRIPT}`)).toBeLessThan(wf.indexOf('- run: "bun run build"'));
      expect(JSON.parse(text('package.json', site)).scripts.check).toBe('astro check && bun scripts/check.mjs');
    }
  });
});
