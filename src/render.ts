// Nunjucks configured to render the kit's templates the way Jinja2 did, so a
// template written for Copier renders byte for byte the same here.
import nunjucks from 'nunjucks';
import runtimeModule from 'nunjucks/src/runtime.js';
import compilerModule from 'nunjucks/src/compiler.js';
import parserModule from 'nunjucks/src/parser.js';
import nodesModule from 'nunjucks/src/nodes.js';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export type Answers = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Jinja semantics nunjucks lacks. Compiled templates receive the runtime
// module as `runtime`, so helpers hung on it are reachable from emitted code.
// ---------------------------------------------------------------------------

/** Jinja truthiness: an empty list or dict is false (JS says true). */
export function truthy(v: unknown): boolean {
  if (Array.isArray(v)) return v.length > 0;
  if (v instanceof String) return v.length > 0;
  if (v && typeof v === 'object') return Object.keys(v).length > 0;
  return !!v;
}

const rt = runtimeModule as Record<string, unknown>;
rt.jTruthy = truthy;
rt.jOr = (a: unknown, b: () => unknown) => (truthy(a) ? a : b());
rt.jAnd = (a: unknown, b: () => unknown) => (truthy(a) ? b() : a);
// JS `[] + [x]` is a string; Jinja concatenates lists.
rt.jAdd = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? [...a, ...b] : (a as number) + (b as number);
rt.jSetAttr = (obj: Record<string, unknown>, key: string, value: unknown) => {
  obj[key] = value;
};

type Emitter = {
  _emit(s: string): void;
  _emitLine(s: string): void;
  compile(node: unknown, frame: unknown): void;
  _compileExpression(node: unknown, frame: unknown): void;
};
const proto = (compilerModule as { Compiler: { prototype: Record<string, unknown> } }).Compiler.prototype;
const origIf = proto.compileIf as (this: Emitter, node: { cond: unknown }, frame: unknown, async?: boolean) => void;
const origSet = proto.compileSet as (this: Emitter, node: SetNode, frame: unknown) => void;

type Node = { typename: string; target?: Node; val?: Node; value?: unknown };
type SetNode = { targets: Node[]; value?: Node; body?: Node };

// A wrapper node that compiles its child inside runtime.jTruthy(...).
class TruthyNode {
  typename = 'JTruthy';
  constructor(public inner: unknown) {}
}
proto.compileJTruthy = function (this: Emitter, node: TruthyNode, frame: unknown) {
  this._emit('runtime.jTruthy(');
  this.compile(node.inner, frame);
  this._emit(')');
};
const origExpr = proto._compileExpression as (this: Emitter, node: unknown, frame: unknown) => void;
proto._compileExpression = function (this: Emitter, node: unknown, frame: unknown) {
  if (node instanceof TruthyNode) return this.compile(node, frame);
  return origExpr.call(this, node, frame);
};
proto.compileIf = function (this: Emitter, node: { cond: unknown }, frame: unknown, async?: boolean) {
  return origIf.call(this, { ...node, cond: new TruthyNode(node.cond) } as typeof node, frame, async);
};
proto.compileInlineIf = function (this: Emitter, node: { cond: unknown; body: unknown; else_: unknown }, frame: unknown) {
  this._emit('(runtime.jTruthy(');
  this.compile(node.cond, frame);
  this._emit(')?');
  this.compile(node.body, frame);
  this._emit(':');
  if (node.else_ !== null) this.compile(node.else_, frame);
  else this._emit('""');
  this._emit(')');
};
proto.compileNot = function (this: Emitter, node: { target: unknown }, frame: unknown) {
  this._emit('!runtime.jTruthy(');
  this.compile(node.target, frame);
  this._emit(')');
};
for (const [method, helper] of [
  ['compileOr', 'jOr'],
  ['compileAnd', 'jAnd'],
] as const) {
  proto[method] = function (this: Emitter, node: { left: unknown; right: unknown }, frame: unknown) {
    this._emit(`runtime.${helper}(`);
    this.compile(node.left, frame);
    this._emit(', () => (');
    this.compile(node.right, frame);
    this._emit('))');
  };
}
proto.compileAdd = function (this: Emitter, node: { left: unknown; right: unknown }, frame: unknown) {
  this._emit('runtime.jAdd(');
  this.compile(node.left, frame);
  this._emit(', ');
  this.compile(node.right, frame);
  this._emit(')');
};
// `set ns.attr = value`, the Jinja namespace idiom. Nunjucks only sets names.
proto.compileSet = function (this: Emitter, node: SetNode, frame: unknown) {
  const [target] = node.targets;
  if (node.targets.length !== 1 || target.typename !== 'LookupVal' || !node.value) {
    return origSet.call(this, node, frame);
  }
  this._emit('runtime.jSetAttr(');
  this.compile(target.target, frame);
  this._emit(', ');
  this.compile(target.val, frame);
  this._emit(', ');
  this._compileExpression(node.value, frame);
  this._emitLine(');');
};

// Nunjucks finds the end of a raw block with a regex hardcoded to {% %}, so
// with [% %] delimiters `[% endraw %]` is never found. Same code, our tags.
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
type Tokens = { tags: Record<string, string>; _extractRegex(re: RegExp): RegExpMatchArray | null; backN(n: number): void };
const parserProto = (parserModule as { Parser: { prototype: Record<string, unknown> } }).Parser.prototype;
parserProto.parseRaw = function (this: { tokens: Tokens; advanceAfterBlockEnd(): { lineno: number; colno: number } }, tagName = 'raw') {
  const end = `end${tagName}`;
  const bs = reEsc(this.tokens.tags.BLOCK_START);
  const be = reEsc(this.tokens.tags.BLOCK_END);
  const re = new RegExp(`([\\s\\S]*?)${bs}-?\\s*(${tagName}|${end})\\s*-?(?=${be})${be}`);
  let level = 1;
  let str = '';
  let m: RegExpMatchArray | null;
  const begun = this.advanceAfterBlockEnd();
  while ((m = this.tokens._extractRegex(re)) && level > 0) {
    const [all, pre, name] = m;
    level += name === tagName ? 1 : -1;
    if (level === 0) {
      str += pre;
      this.tokens.backN(all.length - pre.length);
    } else str += all;
  }
  return new nodesModule.Output(begun.lineno, begun.colno, [new nodesModule.TemplateData(begun.lineno, begun.colno, str)]);
};

// ---------------------------------------------------------------------------
// Filters and globals
// ---------------------------------------------------------------------------

/** Python json.dumps(sort_keys=True) plus Jinja's htmlsafe escaping, as Jinja's tojson does. */
export function pyJson(v: unknown): string {
  const esc = (s: string) =>
    JSON.stringify(s)
      .replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
      .replace(/[<>&']/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const dump = (x: unknown): string => {
    if (x === null || x === undefined) return 'null';
    if (typeof x === 'string' || x instanceof String) return esc(String(x));
    if (typeof x === 'boolean') return x ? 'true' : 'false';
    if (typeof x === 'number') return Number.isInteger(x) ? String(x) : String(x);
    if (Array.isArray(x)) return '[' + x.map(dump).join(', ') + ']';
    const o = x as Record<string, unknown>;
    return '{' + Object.keys(o).sort().map((k) => esc(k) + ': ' + dump(o[k])).join(', ') + '}';
  };
  return dump(v);
}

function makeEnv(): nunjucks.Environment {
  const env = new nunjucks.Environment(null, {
    autoescape: false,
    tags: {
      blockStart: '[%',
      blockEnd: '%]',
      variableStart: '[[',
      variableEnd: ']]',
      commentStart: '[#',
      commentEnd: '#]',
    },
  });
  env.addFilter('regex_search', (value: unknown, pattern: string) => {
    const m = new RegExp(pattern).exec(value == null ? '' : String(value));
    return m ? m[0] : null;
  });
  env.addFilter('tojson', (v: unknown) => pyJson(v));
  // Capped at 55 so "<slug>-website" stays inside the 63-character Worker name limit.
  env.addFilter('slugify', (v: unknown) =>
    String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 55).replace(/-+$/, ''),
  );
  env.addGlobal('namespace', (...args: unknown[]) => {
    const last = args[args.length - 1] as Record<string, unknown> | undefined;
    if (!last || !last.__keywords) return {};
    const { __keywords, ...rest } = last;
    return rest;
  });
  return env;
}

const env = makeEnv();

export function renderString(src: string, context: Answers, name = 'template'): string {
  try {
    return new nunjucks.Template(src, env, name, true).render(context);
  } catch (err) {
    throw new Error(`cannot render ${name}: ${(err as Error).message}`);
  }
}

/** Render a template expression (a `when`) to a boolean. */
export function renderCondition(expr: string, context: Answers, name: string): boolean {
  const out = renderString(expr, context, name).trim();
  return !['', 'false', 'False', 'no', '0', 'none', 'None', 'null', 'undefined'].includes(out);
}

// ---------------------------------------------------------------------------
// Template tree
// ---------------------------------------------------------------------------

const SUFFIX = '.jinja';

function walk(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(dir, rel)).sort()) {
    const r = rel ? `${rel}/${name}` : name;
    if (statSync(join(dir, r)).isDirectory()) out.push(...walk(dir, r));
    else out.push(r);
  }
  return out;
}

/**
 * Render every file under templateDir. Returns rendered path -> content.
 * Path segments are rendered too; one that renders empty drops the file.
 */
export type RenderedFile = { data: Buffer; exec: boolean };

export function renderTree(templateDir: string, answers: Answers): Map<string, RenderedFile> {
  const files = new Map<string, RenderedFile>();
  for (const src of walk(templateDir)) {
    const segments = src.split('/');
    const outSegs: string[] = [];
    let skip = false;
    segments.forEach((seg, i) => {
      if (skip) return;
      let name = renderString(seg, answers, `path ${src}`);
      if (i === segments.length - 1 && seg.endsWith(SUFFIX) && name.endsWith(SUFFIX)) {
        name = name.slice(0, -SUFFIX.length);
      }
      if (name === '') skip = true;
      else outSegs.push(name);
    });
    if (skip) continue;
    const out = outSegs.join('/');
    const abs = join(templateDir, src);
    const raw = readFileSync(abs);
    const data = src.endsWith(SUFFIX) ? Buffer.from(renderString(raw.toString('utf8'), answers, src)) : raw;
    files.set(out, { data, exec: (statSync(abs).mode & 0o111) !== 0 });
  }
  return files;
}
