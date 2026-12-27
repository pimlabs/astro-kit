// What must be visible before the first merge that publishes: a named Cloudflare account and both
// deploy secrets. Runs the rendered doctor against a stub `gh`, so nothing reaches GitHub.
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { isStarter, loadKit, resolveAnswers } from '../src/kit.ts';
import { renderTree } from '../src/render.ts';
import { PROCESS_TEST_MS } from './process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '..');
const kit = loadKit(ROOT);
const files = renderTree(join(ROOT, 'template'), resolveAnswers(kit, {}, false).answers);
const temps: string[] = [];
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

type Gh = { repo?: string[] | 'fail'; org?: string[] | 'fail' } | 'missing';
type Opts = { gh?: Gh; origin?: string; secretsSet?: boolean; account?: [status: string, answer: string]; args?: string[] };

function doctor({ gh = {}, origin = 'git@github.com:owner/site-website.git', secretsSet = false, account, args = ['--github'] }: Opts) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-preflight-')));
  temps.push(dir);
  for (const [path, f] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), f.data);
  }
  writeFileSync(join(dir, '.astro-kit.yml'), `kit_version: v9.9.9\nanswers:\n  cloudflare_secrets_set: ${secretsSet}\n`);
  if (account) {
    const p = join(dir, 'docs/decisions.md');
    const rows = readFileSync(p, 'utf8');
    const next = rows.replace(/^(\| 6 \|[^|]*\|)[^|]*\|[^|]*\|/m, `$1 ${account[0]} | ${account[1]} |`);
    expect(next).not.toBe(rows);
    writeFileSync(p, next);
  }
  // Only bun and git on PATH, plus the stub, so a real gh on this machine is never reached.
  const bin = join(dir, 'stub-bin');
  mkdirSync(bin);
  for (const tool of ['bun', 'git']) writeFileSync(join(bin, tool), `#!/bin/sh\nexec "${Bun.which(tool)}" "$@"\n`);
  if (gh !== 'missing') {
    const answer = (v: string[] | 'fail' = []) => (v === 'fail' ? 'echo "gh: Not Found (HTTP 404)" >&2; exit 1' : `printf '%s\\n' ${v.join(' ')}`);
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho "$@" >> "${dir}/gh-calls"\ncase "$*" in\n*organization-secrets*) ${answer(gh.org)};;\n*) ${answer(gh.repo)};;\nesac\n`);
    chmodSync(join(bin, 'gh'), 0o755);
  }
  for (const tool of ['bun', 'git']) chmodSync(join(bin, tool), 0o755);
  Bun.spawnSync(['git', 'init', '-q'], { cwd: dir });
  Bun.spawnSync(['git', 'remote', 'add', 'origin', origin], { cwd: dir });
  const r = Bun.spawnSync([join(bin, 'bun'), 'scripts/doctor.mjs', ...args], { cwd: dir, env: { PATH: bin }, stdin: 'ignore' });
  const calls = join(dir, 'gh-calls');
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString(), calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
}

const BOTH = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'];

describe('doctor --github', () => {
  test('without the flag gh is never called', () => {
    const r = doctor({ args: [] });
    expect(r.calls).toBe('');
    expect(r.out).toMatch(/SKIP\s+github-secrets/);
  });

  test('passes when both secrets exist, asking the origin repository for names only', () => {
    const r = doctor({ gh: { repo: BOTH } });
    expect(r.out).toMatch(/PASS\s+github-secrets/);
    expect(r.calls).toContain('repos/owner/site-website/actions/secrets?per_page=100 --jq .secrets[].name');
  });

  test('an https origin with a credential in it resolves to the same repository', () => {
    const r = doctor({ gh: { repo: BOTH }, origin: 'https://x:hunter2@github.com/owner/site.website' });
    expect(r.calls).toContain('repos/owner/site.website/actions/secrets');
    expect(r.out).not.toContain('hunter2');
  });

  test('every way to write a github.com origin resolves, and a lookalike host does not', () => {
    for (const origin of ['git@github.com-work:owner/site.git', 'ssh://git@ssh.github.com:443/owner/site.git', 'ssh://git@github.com/owner/site']) {
      expect(doctor({ gh: { repo: BOTH }, origin }).calls).toContain('repos/owner/site/actions/secrets');
    }
    const r = doctor({ gh: { repo: BOTH }, origin: 'https://notgithub.com/owner/site.git' });
    expect(r.calls).toBe('');
    expect(r.out).toMatch(/FAIL\s+github-secrets\s+origin is not/);
  });

  test('an organization secret counts', () => {
    expect(doctor({ gh: { repo: ['CLOUDFLARE_ACCOUNT_ID'], org: ['CLOUDFLARE_API_TOKEN'] } }).out).toMatch(/PASS\s+github-secrets/);
  });

  test('a missing token with the flag off is the silent case, and says so', () => {
    const r = doctor({ gh: { repo: [] } });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL\s+github-secrets\s+owner\/site-website has no CLOUDFLARE_API_TOKEN and no CLOUDFLARE_ACCOUNT_ID/);
    expect(r.out).toContain('publishes NOTHING');
  });

  test('a missing account id, or a missing token with the flag on, fails the deploy job instead', () => {
    for (const r of [doctor({ gh: { repo: ['CLOUDFLARE_API_TOKEN'] } }), doctor({ gh: { repo: [] }, secretsSet: true })]) {
      expect(r.out).toMatch(/FAIL\s+github-secrets/);
      expect(r.out).toContain('fails in the deploy job');
    }
  });

  test('a list that cannot be read is a failure, never a pass', () => {
    expect(doctor({ gh: { repo: 'fail' } }).out).toMatch(/FAIL\s+github-secrets\s+could not list[^\n]*\n\s+gh: Not Found/);
    expect(doctor({ gh: 'missing' }).out).toContain('gh is not installed');
    expect(doctor({ gh: { repo: [], org: 'fail' } }).out).toContain('Organization secrets could not be read');
    expect(doctor({ gh: { repo: BOTH }, origin: 'https://gitlab.com/owner/site.git' }).out).toMatch(/FAIL\s+github-secrets\s+origin is not/);
  });

  test('an unknown argument stops it', () => {
    const r = doctor({ args: ['--gihub'] });
    expect(r.code).toBe(2);
    expect(r.out).toContain('--gihub');
  });
});

describe('doctor, the Cloudflare account decision', () => {
  test('open, partly answered, or answered with nothing written blocks', () => {
    expect(doctor({ args: [] }).out).toMatch(/FAIL\s+cloudflare-decision\s+[^\n]*decision 6 is open/);
    expect(doctor({ args: [], account: ['partly answered', 'another org for now'] }).out).toMatch(/FAIL\s+cloudflare-decision/);
    expect(doctor({ args: [], account: ['answered', ''] }).out).toMatch(/FAIL\s+cloudflare-decision/);
  });

  test('answered passes, and the answer is not printed', () => {
    const r = doctor({ args: [], account: ['answered', 'example-account-0123'] });
    expect(r.out).toMatch(/PASS\s+cloudflare-decision/);
    expect(r.out).not.toContain('example-account-0123');
  });
});

describe('one deploy guide', () => {
  const text = (p: string) => files.get(p)!.data.toString('utf8');

  test('the roadmap warns when the first hand deploy already attaches the hostname', () => {
    const roadmap = (data: Record<string, unknown>) => renderTree(join(ROOT, 'template'), resolveAnswers(kit, data, false).answers).get('ROADMAP.md')!.data.toString('utf8');
    expect(roadmap({ site_host: 'www.example.com' })).toContain('this deploy already attaches the hostname');
    expect(roadmap({})).toContain('with `route_mode` still `none`');
  });

  test('update carries the runbook and the rule to existing sites, and the rule loads in every session', () => {
    for (const p of ['deploy/RUNBOOK-cloudflare-workers.md', '.claude/rules/deploy-guide.md']) expect(isStarter(kit, p)).toBe(false);
    expect(text('.claude/rules/deploy-guide.md')).not.toMatch(/^---/);
  });

  test('the redirect in step 6 starts from the other host, never from the canonical one', () => {
    const step6 = (site_host: string) =>
      /Wildcard pattern\n> (.*), status 301/.exec(renderTree(join(ROOT, 'template'), resolveAnswers(kit, { site_host }, false).answers).get('deploy/RUNBOOK-cloudflare-workers.md')!.data.toString('utf8'))?.[1];
    expect(step6('example.com')).toBe('`https://www.example.com/*` to `https://example.com/${1}`');
    expect(step6('www.example.com')).toBe('`https://example.com/*` to `https://www.example.com/${1}`');
  });

  test('the runbook and the Workers rule name the same two permissions', () => {
    expect(text('deploy/RUNBOOK-cloudflare-workers.md')).toMatch(/Workers Scripts: Edit \|[^]*Workers Routes: Edit \|/);
    expect(text('.claude/rules/cloudflare-workers.md')).toMatch(/`Workers Scripts: Edit`[^]*`Workers Routes: Edit`/);
  });
});
