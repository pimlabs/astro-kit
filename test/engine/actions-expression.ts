// A GitHub Actions expression evaluator for the subset the managed workflows use: literals, property
// paths, ! && || == != and parentheses, startsWith. String comparison ignores case, as on GitHub.
export function evaluate(src: string, ctx: Record<string, unknown>): boolean {
  const text = src.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1');
  const tokens = text.match(/'(?:[^']|'')*'|&&|\|\||==|!=|[!(),]|[A-Za-z_][\w.-]*/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const take = (t?: string) => {
    if (t && tokens[i] !== t) throw new Error(`expected ${t} at ${tokens[i]} in: ${text}`);
    return tokens[i++];
  };
  const truthy = (v: unknown) => !(v === null || v === undefined || v === false || v === '' || v === 0);
  const eq = (a: unknown, b: unknown) =>
    typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : (a ?? null) === (b ?? null);
  const primary = (): unknown => {
    const t = take();
    if (t === '(') {
      const v = or();
      take(')');
      return v;
    }
    if (t === '!') return !truthy(primary());
    if (t.startsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
    if (t === 'true' || t === 'false') return t === 'true';
    if (t === 'null') return null;
    if (t === 'startsWith') {
      take('(');
      const a = or();
      take(',');
      const b = or();
      take(')');
      return String(a ?? '').toLowerCase().startsWith(String(b ?? '').toLowerCase());
    }
    return t.split('.').reduce<unknown>((o, k) => (o == null ? null : (o as Record<string, unknown>)[k]), ctx);
  };
  const compare = (): unknown => {
    const a = primary();
    if (peek() === '==' || peek() === '!=') {
      const op = take();
      const b = primary();
      return op === '==' ? eq(a, b) : !eq(a, b);
    }
    return a;
  };
  const and = (): unknown => {
    let v = compare();
    while (peek() === '&&') {
      take();
      const r = compare();
      v = truthy(v) ? r : v;
    }
    return v;
  };
  const or = (): unknown => {
    let v = and();
    while (peek() === '||') {
      take();
      const r = and();
      v = truthy(v) ? v : r;
    }
    return v;
  };
  const v = or();
  if (i !== tokens.length) throw new Error(`unparsed ${tokens.slice(i).join(' ')} in: ${text}`);
  return truthy(v);
}

