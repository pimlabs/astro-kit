#!/usr/bin/env bun
// Holds src/ to the design scale declared in src/styles/global.css, and computes
// the contrast of the colour pairs it can see.
//
// Managed by astro-kit. Sites in this lineage reached launch with 35 spacing
// steps, 13 font sizes, 38 colours and white button text at 2:1. None of it
// fails a build, and an off-scale class can also fail silently: once a namespace
// is cleared, Tailwind generates nothing for `mt-7` or `text-sm` and says nothing.
//
// global.css is the site's own file and carries the rules:
//   comment lines          @contrast <text token> on <ground token> <min ratio>
//                          @budget <spacing|text|color> <max tokens>
//                          @allow <weight|text-color|line-height|radius> <names>
//                          One of these turns the check on. Without any (a site
//                          older than the check, or with a scale of its own) the
//                          findings are printed and the exit code stays 0.
//   --spacing-*: initial;  then one --spacing-<name> per step. Spacing is held to
//                          the steps only when this line is there.
//
//   @allow                 the only names that kind may use, in a class and in CSS.
//                          Each kind is checked only when it has a line, so a site
//                          takes them one at a time. No name after the kind means
//                          none: `@allow line-height` leaves line height to the
//                          text size tokens.
//
// It fails on: a spacing step that is not a multiple of 4px; body text under
// 16px; a paragraph gap no larger than the gap between lines; more tokens than
// the budget; a pair below its minimum, declared or found as `bg-x text-y` in one
// class string (4.5, or 3 when that string sets a text size of 24px or more); and, in src/, a colour literal, an arbitrary
// length or colour, a utility whose token does not exist, a margin, padding, gap
// or font-size off the scale, and what an @allow line leaves out.
//
// IT DOES NOT COVER text over a photo or gradient, a colour with an opacity
// modifier, or text whose ground is set on another element, unless the pair is
// declared. Look at those.
//
// A line that must break a rule carries, on it or on the line above, a comment
// with `design-ok: <reason>`. src/kit, the admin route and src/pages/lab are skipped.
//
//   bun scripts/check-design.mjs
//   exit 0 clean or report only, 1 a rule fails
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSS = 'src/styles/global.css';
const SKIP = /^src\/(kit|pages\/keystatic|pages\/lab)\/|\.(test|spec)\.[tj]sx?$|\.d\.ts$/;
const SCANNED = /\.(astro|css|html|[mc]?[jt]sx?)$/;

if (!existsSync(join(ROOT, CSS))) {
  console.log(`check-design: no ${CSS}, so there is no scale to check against. Skipped.`);
  process.exit(0);
}

const problems = [];
const fail = (where, msg) => problems.push(`${where}: ${msg}`);
const blank = (s) => s.replace(/[^\n]/g, ' ');
/** Comments become spaces, so offsets and line numbers still hold. A trailing `//` counts only after `;`, `,` or a bracket, so a URL stays. */
const strip = (s) => s.replace(/(?<=^|[\s{};,>)])\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^[ \t]*\/\/.*$|(?<=[;,{(][ \t]*)\/\/ .*$/gm, blank);

/** End offset of the bracketed block that opens at `open`. */
function closing(s, open) {
  const a = s[open];
  const b = a === '{' ? '}' : ')';
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === a) depth++;
    else if (s[i] === b && --depth === 0) return i;
  }
  return s.length;
}

// --- tokens -----------------------------------------------------------------
const rawCss = readFileSync(join(ROOT, CSS), 'utf8');
let css = strip(rawCss);
const tokens = new Map();
const cleared = new Set();
for (let m; (m = /@theme\b[^{]*\{/.exec(css)); ) {
  const end = closing(css, m.index + m[0].length - 1);
  for (const [, name, value] of css.slice(m.index + m[0].length, end).matchAll(/--([\w-]+\*?)\s*:\s*([^;]+);/g)) {
    if (value.trim() !== 'initial') tokens.set(name, value.trim());
    else if (name.endsWith('-*')) cleared.add(name.slice(0, -2));
  }
  css = css.slice(0, m.index) + blank(css.slice(m.index, end + 1)) + css.slice(end + 1);
}
const RULES = [...rawCss.matchAll(/^[ \t]*(?:\/?\*+)?[ \t]*@(budget|contrast|allow)\b(.*)$/gm)];
const strict = RULES.length > 0;

const resolve = (value, depth = 0) => {
  const ref = /^var\(--([\w-]+)\)$/.exec(value ?? '');
  return ref && depth < 5 ? resolve(tokens.get(ref[1]), depth + 1) : value;
};
/** Pixels of a px or rem length, or of the smallest value of a clamp(). */
const px = (value) => {
  const m = /^(?:clamp\(\s*)?(-?\d*\.?\d+)(px|rem)?\s*(?:,|$)/.exec(resolve(value) ?? '');
  return m && (m[2] || Number(m[1]) === 0) ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : null;
};
const names = (ns) => [...tokens.keys()].filter((k) => k.startsWith(`${ns}-`) && !k.slice(ns.length + 1).includes('--')).map((k) => k.slice(ns.length + 1));

const steps = new Set([0]);
for (const n of names('spacing')) {
  const v = px(tokens.get(`spacing-${n}`));
  if (v === null) fail(CSS, `--spacing-${n} is not a px or rem length`);
  else if (v % 4) fail(CSS, `--spacing-${n} is ${v}px; every step is a multiple of 4px`);
  steps.add(v);
}
const body = px(tokens.get('text-body'));
if (body !== null && body < 16) fail(CSS, `--text-body is ${body}px; running text is at least 16px`);
const line = px(tokens.get('text-body--line-height'));
const para = px(tokens.get('spacing-paragraph'));
if (body !== null && line !== null && para !== null && para <= line - body) {
  fail(CSS, `--spacing-paragraph is ${para}px, no more than the ${line - body}px between two lines, so paragraphs run together`);
}

// --- allowed names ----------------------------------------------------------
/** What an @allow line can name besides the site's own tokens, with the value it has in CSS. */
const ALLOWABLE = {
  weight: { ns: 'font-weight', values: { thin: 100, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 } },
  'text-color': { ns: 'color', values: {} },
  'line-height': { ns: 'leading', values: { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 } },
  radius: { ns: 'radius', values: { none: 0, full: '50%' } },
};
const allowed = new Map();
const valueOf = (kind, name) => {
  const { ns, values } = ALLOWABLE[kind];
  return resolve(tokens.get(`${ns}-${name}`)) ?? (name in values ? String(values[name]) : undefined);
};
/** Says what is wrong with a name, or nothing when it is allowed or its kind has no @allow line. */
const refused = (kind, name) => {
  const names = allowed.get(kind);
  if (!names || names.has(name)) return null;
  return `${name} is not an allowed ${kind} (${[...names].join(', ') || 'none is'}); see @allow in ${CSS}`;
};
/** The same for a value in CSS: a token by its name, a literal by its value. */
function refusedValue(kind, raw) {
  const names = allowed.get(kind);
  const value = raw.trim().toLowerCase();
  if (!names || /^(?:inherit|initial|unset|revert|revert-layer)$/.test(value)) return null;
  const ref = /^var\(--([\w-]+)/.exec(value)?.[1];
  // A custom property that is no theme token is the site's own plumbing: it is checked where it is set.
  if (ref && !tokens.has(ref) && !ref.startsWith(`${ALLOWABLE[kind].ns}-`)) return null;
  // The line height and weight a text size carries are part of that size.
  if (ref && new RegExp(`^text-[\\w-]+--${kind === 'weight' ? 'font-weight' : kind}$`).test(ref)) return null;
  const { ns } = ALLOWABLE[kind];
  if (ref?.startsWith(`${ns}-`)) return refused(kind, ref.slice(ns.length + 1));
  const literal = kind === 'weight' ? { normal: '400', bold: '700' }[value] ?? value : value;
  // `full` is written as 50% or as any length no box reaches.
  if (kind === 'radius' && (px(literal) === 0 || (names.has('full') && (px(literal) >= 999 || /^calc\(infinity\b/.test(literal))))) return null;
  if ([...names].some((n) => valueOf(kind, n) === literal)) return null;
  return `${value} is not an allowed ${kind} (${[...names].join(', ') || 'none is'}); see @allow in ${CSS}`;
}

// --- contrast ---------------------------------------------------------------
const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
function luminance(name) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(resolve(tokens.get(`color-${name}`)) ?? '');
  if (!m) return null;
  const [r, g, b] = m.slice(1).map((h) => linear(parseInt(h, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
let declared = 0;
const measured = new Set();
function pair(where, text, ground, min) {
  const [a, b] = [luminance(text), luminance(ground)];
  if (a === null || b === null) return fail(where, `${text} on ${ground}: not two six-digit hex tokens, so the contrast is unknown`);
  measured.add(`${text} on ${ground}`);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  // Rounded down: 4.499 must not read as a pass.
  if (ratio < min) fail(where, `${text} on ${ground} is ${(Math.floor(ratio * 100) / 100).toFixed(2)}:1, below ${min}:1`);
}

for (const [, kind, rest] of RULES) {
  const spec = rest.replace(/\*\/.*$/, '').trim();
  if (kind === 'budget') {
    const m = /^(spacing|text|color) (\d+)$/.exec(spec);
    if (!m) fail(CSS, `cannot read "@budget ${spec}"; write "@budget spacing 15"`);
    else {
      // Zero is not a step.
      const n = names(m[1]).filter((k) => k !== '0').length;
      if (n > Number(m[2])) fail(CSS, `${n} ${m[1]} tokens, over the budget of ${m[2]}; reuse one, or raise the budget on purpose`);
    }
    continue;
  }
  if (kind === 'allow') {
    const [what, ...list] = spec.split(/[\s,]+/);
    if (!Object.hasOwn(ALLOWABLE, what)) {
      fail(CSS, `cannot read "@allow ${spec}"; write "@allow weight normal semibold", or one of ${Object.keys(ALLOWABLE).join(', ')}`);
      continue;
    }
    if (!allowed.has(what)) allowed.set(what, new Set());
    for (const name of list) {
      if (valueOf(what, name) === undefined) fail(CSS, `@allow ${what} ${name}: there is no --${ALLOWABLE[what].ns}-${name}`);
      allowed.get(what).add(name);
    }
    continue;
  }
  const m = /^([\w-]+) on ([\w-]+) (\d+(?:\.\d+)?)$/.exec(spec);
  if (!m) fail(CSS, `cannot read "@contrast ${spec}"; write "@contrast foreground on background 4.5"`);
  else if (Number(m[3]) < 3) fail(CSS, `@contrast ${spec}: 3 is the lowest minimum (large text and control outlines)`);
  else {
    declared++;
    pair(CSS, m[1], m[2], Number(m[3]));
  }
}
for (const [name, value] of tokens) {
  const bad = /^text-[\w-]+--font-weight$/.test(name) && refusedValue('weight', value);
  if (bad) fail(CSS, `--${name}: ${bad}`);
}
if (strict && !declared) fail(CSS, 'no @contrast line, so no declared colour pair is checked');

// --- class strings ----------------------------------------------------------
const SIDE = '[xytrblse]?';
const SPACED = new RegExp(`^(?:p${SIDE}|m${SIDE}|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left|start|end|w|h|size|min-w|min-h|max-w|max-h|basis|scroll-[mp]${SIDE}|translate(?:-[xy])?|indent|leading)-(\\d+(?:\\.\\d+)?)$`);
const SHIRT = '(\\d?xs|sm|md|base|lg|\\d?xl)';
const COLOURED = '(?:bg|text|border(?:-[xytrblse])?|ring|outline|fill|stroke|from|via|to|divide|decoration|caret|placeholder|accent|shadow)';
/** Utilities that name a token: [namespace, pattern capturing the token]. */
const NAMED = [
  ['spacing', SPACED],
  ['text', new RegExp(`^text-${SHIRT}$`)],
  ['radius', new RegExp(`^rounded(?:-[trblse]{1,2})?-${SHIRT}$`)],
  ['shadow', new RegExp(`^shadow-${SHIRT}$`)],
  ['container', new RegExp(`^(?:w|min-w|max-w|basis|columns)-${SHIRT}$`)],
  ['color', new RegExp(`^${COLOURED}-((?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}|white|black)$`)],
];
const LENGTH_OR_COLOUR = /-\[(?:[^\]])*(?:\d(?:px|rem|em)\b|#[0-9a-f]{3,8}\b|(?:rgb|hsl|oklch|oklab|lab|lch)a?\()[^\]]*\]/i;

/** What the @allow lines say about one utility: the finding, null when it is fine, undefined when none of them covers it. */
function checkAllowed(u) {
  if (allowed.has('weight')) {
    const name = /^font-(\[\d+\]|[\w-]+)$/.exec(u)?.[1];
    // font-sans and font-display are families, unless a weight token has that name.
    if (name && (name[0] === '[' || valueOf('weight', name) !== undefined)) return refused('weight', name);
  }
  if (allowed.has('line-height')) {
    const name = /^leading-(.+)$/.exec(u)?.[1];
    if (name) return refused('line-height', name);
    const size = /^text-([\w-]+)\/(.+)$/.exec(u);
    if (size && tokens.has(`text-${size[1]}`)) return refused('line-height', size[2]);
  }
  if (allowed.has('radius')) {
    const m = /^rounded(?:-(?:[trblse]|[trbl][rl]|[se][se]))?(?:-(.+))?$/.exec(u);
    if (m) return m[1] ? refused('radius', m[1]) : refused('radius', 'the default step');
  }
  if (allowed.has('text-color')) {
    const m = /^text-([\w-]+)(\/.+)?$/.exec(u);
    if (m && tokens.has(`color-${m[1]}`)) return refused('text-color', m[1]) ?? (m[2] ? 'a faded text colour has no contrast to compute; use a solid token' : null);
  }
  return undefined;
}

/** `md:hover:-mt-4!` gives ['md:hover', 'mt-4']; a colon inside brackets does not split. */
function utility(word) {
  const parts = word.split(/:(?![^[]*\])/);
  return [parts.slice(0, -1).join(':'), parts.at(-1).replace(/^!|!$/g, '').replace(/^-/, '')];
}

function checkClasses(text, report) {
  const ground = new Map();
  const colour = new Map();
  let large = false;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const [variant, u] = utility(word);
    if (LENGTH_OR_COLOUR.test(u)) report(`${word} is an arbitrary value; use a token`);
    else {
      const bad = checkAllowed(u);
      if (bad) report(`${word}: ${bad}`);
    }
    const plain = u.replace(/\/[\d.]+$/, '');
    for (const [ns, re] of NAMED) {
      const name = re.exec(ns === 'color' ? plain : u)?.[1];
      if (name && cleared.has(ns) && !tokens.has(`${ns}-${name}`)) report(`${word} generates nothing: there is no --${ns}-${name}`);
    }
    if (/^text-[\w-]+$/.test(u) && px(tokens.get(u)) >= 24) large = true;
    const c = /^(bg|text)-([\w-]+)$/.exec(u);
    if (c && tokens.has(`color-${c[2]}`)) (c[1] === 'bg' ? ground : colour).set(variant, c[2]);
  }
  for (const v of new Set([...ground.keys(), ...colour.keys()])) {
    // The ground of a ::before or a child selector is not what this element's own text sits on.
    const other = /(?:^|:)(?:before|after|backdrop|file|selection|\*{1,2}|\[.*&.*\])(?:$|:)/.test(v);
    const [t, g] = [colour.get(v) ?? (other ? undefined : colour.get('')), ground.get(v) ?? (other ? undefined : ground.get(''))];
    if (t && g) report([t, g, large ? 3 : 4.5]);
  }
}

/** Words that read like a line height or radius class but are copy, such as "leading-edge" and "rounded-up". */
const PROSE = new RegExp(`^(?:leading|rounded)-(?!(?:[trblse]{1,2}-)?(?:[\\d[(]|${SHIRT}$|${[...['line-height', 'radius'].flatMap((k) => [...Object.keys(ALLOWABLE[k].values), ...names(ALLOWABLE[k].ns)])].join('$|')}$))`);

/** [offset, text] of every class string: class attributes, then literals that hold two or more known utilities. */
function classStrings(src) {
  const found = new Map();
  const literals = (from, to, keep) => {
    for (const m of src.slice(from, to).matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)) {
      const text = (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, blank);
      if (keep(text)) found.set(from + m.index + 1, text);
    }
  };
  for (const m of src.matchAll(/\b\w*[cC]lass(?:Name|:list)?\s*=\s*(?=(["'{]))/g)) {
    const at = m.index + m[0].length;
    if (m[1] === '{') literals(at, closing(src, at), () => true);
    else found.set(at + 1, src.slice(at + 1, src.indexOf(m[1], at + 1)));
  }
  const known = (w) => {
    const u = utility(w)[1].replace(/\/[\d.]+$/, '');
    const c = /^(?:bg|text)-([\w-]+)$/.exec(u);
    return NAMED.some(([, re]) => re.test(u)) || (checkAllowed(utility(w)[1]) !== undefined && !PROSE.test(utility(w)[1])) || LENGTH_OR_COLOUR.test(u) || (c && (tokens.has(`color-${c[1]}`) || tokens.has(`text-${c[1]}`)));
  };
  literals(0, src.length, (t) => !/[<>={}"'`]/.test(t) && t.split(/\s+/).filter(known).length > 1);
  return found;
}

// --- files ------------------------------------------------------------------
function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else out.push(relative(ROOT, abs).split(sep).join('/'));
  }
  return out;
}

const HEX = /(?<![&\w/]|url\(["']?|href=\{?["'`]|querySelector(?:All)?\(["'`])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
const page = resolve(tokens.get('color-background'))?.toLowerCase();
let files = 0;
for (const file of walk(join(ROOT, 'src'))) {
  if (SKIP.test(file) || !SCANNED.test(file)) continue;
  files++;
  const raw = file === CSS ? rawCss : readFileSync(join(ROOT, file), 'utf8');
  const src = file === CSS ? css : strip(raw);
  const lines = raw.split('\n');
  const seen = new Set();
  const report = (offset, finding) => {
    const n = src.slice(0, offset).split('\n').length;
    if (/design-ok:\s*\w/.test(lines.slice(Math.max(0, n - 2), n).join('\n'))) return;
    const key = `${n} ${finding}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (Array.isArray(finding)) pair(`${file}:${n}`, ...finding);
    else fail(`${file}:${n}`, finding);
  };

  const classes = file.endsWith('.css') ? new Map() : classStrings(src);
  for (const [offset, text] of classes) {
    // A class string can span lines, so each word is located, not only the start.
    checkClasses(text, (f) => report(offset + (Array.isArray(f) ? 0 : Math.max(0, text.indexOf(f.split(/:? /)[0]))), f));
  }

  const inClass = (i) => [...classes].some(([o, t]) => i >= o && i < o + t.length);
  const styles = file.endsWith('.css')
    ? [{ at: 0, text: src }]
    : [...src.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/g), ...src.matchAll(/(\sstyle=["'])([^"'\n]*)/g)].map((m) => ({ at: m.index + m[1].length, text: m[2] }));
  const inStyle = (i) => styles.some(({ at, text }) => i >= at && i < at + text.length);
  for (const m of src.matchAll(HEX)) {
    if (inClass(m.index)) continue;
    // Outside CSS a colour is a value of its own; "Order #123" and "#400 Main Street" are copy.
    if (!inStyle(m.index) && !(/["'`[(,]$/.test(src.slice(0, m.index)) && /^["'`\]),;]/.test(src.slice(m.index + m[0].length)))) continue;
    const meta = /<meta\b[^>]*$/.exec(src.slice(0, m.index))?.[0];
    if (meta && /theme-color/.test(meta + src.slice(m.index).split('>')[0])) {
      if (page && m[0].toLowerCase() !== page) report(m.index, `theme-color ${m[0]} is not --color-background (${page}); change the two together`);
    } else report(m.index, `${m[0]} is a colour literal; use a token`);
  }

  for (const { at, text } of styles) {
    for (const m of text.matchAll(/(?<![\w-])((?:margin|padding|gap|row-gap|column-gap)(?:-[a-z-]+)?|font-size)\s*:\s*([^;}]+)/g)) {
      for (const [len, n, unit] of m[2].replace(/var\([^)]*\)/g, '').matchAll(/(?<![\w.-])-?(\d*\.?\d+)(px|rem)\b/g)) {
        const v = Number(n) * (unit === 'rem' ? 16 : 1);
        if (m[1] === 'font-size') report(at + m.index, `font-size ${len} is a literal; use var(--text-*)`);
        // 1px is a hairline or the visually-hidden pattern, not a spacing decision.
        else if (cleared.has('spacing') && v !== 1 && !steps.has(v)) report(at + m.index, `${m[1]} ${len} is not a spacing step`);
      }
    }
    // In @font-face a weight says what the file holds, often as a range, and styles nothing.
    const rules = text.replace(/@font-face\s*\{[^}]*\}/g, blank);
    for (const m of rules.matchAll(/(?<![\w-])(font-weight|line-height|border(?:-[a-z]+-[a-z]+)?-radius|color)\s*:\s*([^;}]+)/g)) {
      const kind = { 'font-weight': 'weight', 'line-height': 'line-height', color: 'text-color' }[m[1]] ?? 'radius';
      // A literal colour is reported below, as a literal.
      if (kind === 'text-color' && !/^var\(--color-/.test(m[2])) continue;
      const value = m[2].replace(/\s*!\s*important\s*$/i, '');
      for (const part of kind === 'radius' ? value.split(/[\s/]+(?![^(]*\))/).filter(Boolean) : [value]) {
        const bad = refusedValue(kind, part);
        if (bad) report(at + m.index, `${m[1]}: ${bad}`);
      }
    }
    for (const m of text.matchAll(/(?<![\w-])(?:rgb|hsl|oklch|oklab|lab|lch)a?\([^)]*\)/g)) report(at + m.index, `${m[0]} is a colour literal; use a token`);
  }
}

// --- report -----------------------------------------------------------------
if (!problems.length) {
  console.log(`check-design: ${files} file(s) on the scale, ${measured.size} colour pair(s) meet their contrast. Text over a photo is not checked.`);
} else if (strict) {
  console.error(`check-design: ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
} else {
  console.log(`check-design: report only, because ${CSS} has no @contrast, @budget or @allow line. ${problems.length} finding(s):`);
  for (const p of problems.slice(0, 20)) console.log(`  ${p}`);
  if (problems.length > 20) console.log(`  ... and ${problems.length - 20} more`);
}
