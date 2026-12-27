// The trust boundary in the managed deploy.yml, tested by evaluating its job and step
// conditions against the event contexts GitHub would pass, not by matching their spelling.
import { describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import YAML from 'yaml';
import { loadKit, parseSets, resolveAnswers } from '../../src/kit.ts';
import { renderTree } from '../../src/render.ts';
import { evaluate } from './actions-expression.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const ROOT = resolve(import.meta.dir, '../..');
const kit = loadKit(ROOT);

type Job = { if?: string; needs?: string | string[]; permissions?: Record<string, string>; env?: Record<string, string>; steps: Step[] };
type Step = { name?: string; id?: string; if?: string; run?: string; uses?: string; env?: Record<string, string>; with?: Record<string, unknown> };
type Trigger = { branches?: string[]; 'paths-ignore'?: string[] };
type Workflow = { on: Record<string, Trigger | null>; env?: Record<string, string>; permissions?: Record<string, string>; jobs: Record<string, Job> };

function workflow(given: Record<string, unknown>): Workflow {
  const tree = renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);
  return YAML.parse(tree.get('.github/workflows/deploy.yml')!.data.toString('utf8'));
}

type Event = { event_name: string; ref?: string; sender?: 'User' | 'Bot'; login?: string; due?: string };
function context(e: Event) {
  const ref = e.ref ?? 'refs/heads/main';
  const due = e.due ?? '';
  return {
    github: {
      event_name: e.event_name,
      repository: 'owner/site-website',
      ref,
      ref_name: ref.replace(/^refs\/heads\//, ''),
      event: { sender: { type: e.sender ?? 'User', login: e.login ?? (e.sender === 'Bot' ? 'some-app[bot]' : 'someone') } },
    },
    steps: { due: { outputs: { build: due } } },
    needs: { build: { outputs: { due } } },
    env: { HAS_CLOUDFLARE_TOKEN: 'true' },
  };
}

const push = (branch: string, sender: Event['sender'] = 'User', login?: string): Event => ({ event_name: 'push', ref: `refs/heads/${branch}`, sender, login });
const KEYSTATIC_BOT = 'keystatic-cloud[bot]';

const UNTRUSTED: Record<string, Event> = {
  'an app pushing to preview/': push('preview/fix', 'Bot'),
  'Keystatic Cloud pushing to preview/': push('preview/fix', 'Bot', KEYSTATIC_BOT),
  'an app pushing to content/': push('content/new-post', 'Bot'),
  'a person pushing to a feature branch': push('feat/home'),
  'a dispatch on a feature branch': { event_name: 'workflow_dispatch', ref: 'refs/heads/agent/fix', sender: 'Bot' },
  'a dispatch on a preview branch': { event_name: 'workflow_dispatch', ref: 'refs/heads/preview/home' },
};
const TRUSTED: Record<string, Event> = {
  'a push to main': push('main'),
  'the daily schedule': { event_name: 'schedule', due: 'true' },
  'a dispatch on main': { event_name: 'workflow_dispatch' },
  "a person's push to preview/": push('preview/home'),
};
const CONTENT: Record<string, Event> = {
  "a person's push to content/": push('content/new-post'),
  "Keystatic Cloud's push to content/": push('content/new-post', 'Bot', KEYSTATIC_BOT),
};

const VARIANTS: Record<string, Record<string, unknown>> = {
  'secrets set': { cloudflare_secrets_set: true, site_host: 'www.example.com' },
  'secrets not set yet': { cloudflare_secrets_set: false },
  'Keystatic and the daily rebuild on': { cloudflare_secrets_set: true, use_keystatic: true, daily_rebuild: true },
  'no production hostname': { cloudflare_secrets_set: true, route_mode: 'none' },
  'a launched intake site': { cloudflare_secrets_set: true, intake: 'new', site_host: 'www.example.com', route_mode: 'zone_route' },
};

const CF = /secrets\.CLOUDFLARE_/;
const holdsCloudflare = (job: Job) => CF.test(JSON.stringify(job));
const runs = (job: Job, cmd: string) => job.steps.some((s) => s.run?.includes(cmd));
const deploysTo = (job: Job, command: RegExp) => job.steps.find((s) => command.test(String(s.with?.command ?? '')));

for (const [variant, given] of Object.entries(VARIANTS)) {
  describe(`deploy.yml, ${variant}`, () => {
    const wf = workflow(given);
    const jobs = Object.entries(wf.jobs);
    const holders = jobs.filter(([, j]) => holdsCloudflare(j));
    const builder = jobs.find(([, j]) => runs(j, 'bun run build'));
    const keystatic = resolveAnswers(kit, given, false).answers.use_keystatic === true;
    const untrusted = keystatic ? UNTRUSTED : { ...UNTRUSTED, ...CONTENT };
    const trusted = keystatic ? { ...TRUSTED, ...CONTENT } : TRUSTED;

    test('a pull request runs nothing, and preview branches push', () => {
      expect(Object.keys(wf.on)).not.toContain('pull_request');
      expect(Object.keys(wf.on)).not.toContain('pull_request_target');
      const branches = wf.on.push!.branches!;
      expect(branches).toContain('main');
      expect(branches).toContain('preview/**');
      expect(branches.includes('content/**')).toBe(keystatic);
      expect(wf.on.push!['paths-ignore']).toContain('*.md');
    });

    test('no secret is set at workflow level, where every job would receive it', () => {
      expect(JSON.stringify(wf.env ?? {})).not.toMatch(/secrets\./);
    });

    test('the job that runs the build holds no Cloudflare secret and no write token', () => {
      expect(builder).toBeDefined();
      const [, job] = builder!;
      expect(holdsCloudflare(job)).toBe(false);
      expect(Object.values(job.permissions ?? wf.permissions ?? {})).not.toContain('write');
    });

    test('every run that starts builds and runs the checks', () => {
      const [, job] = builder!;
      for (const e of [...Object.values(UNTRUSTED), ...Object.values(TRUSTED), ...Object.values(CONTENT)]) {
        expect(job.if === undefined || evaluate(job.if, context(e))).toBe(true);
      }
      expect(runs(job, 'bun install --frozen-lockfile')).toBe(true);
    });

    test('a job holding the Cloudflare secrets never starts for an untrusted run', () => {
      expect(holders.length).toBeGreaterThan(0);
      for (const [name, job] of holders) {
        expect(job.if, `${name} has no job-level if`).toBeDefined();
        for (const [label, e] of Object.entries(untrusted)) {
          expect(evaluate(job.if!, context(e)) ? `${name} starts for ${label}` : null).toBeNull();
        }
      }
    });

    test('production and every preview branch still reach the Cloudflare job', () => {
      for (const [label, e] of Object.entries(trusted)) {
        expect(holders.some(([, j]) => evaluate(j.if!, context(e))) ? null : `nothing deploys for ${label}`).toBeNull();
      }
    });

    test('a preview never reaches production, and main never uploads a preview', () => {
      for (const [, job] of holders) {
        const production = deploysTo(job, /^deploy\b/)!;
        const preview = deploysTo(job, /^versions upload --preview-alias /)!;
        expect(production).toBeDefined();
        expect(preview).toBeDefined();
        const previews = Object.values(trusted).filter((e) => e.ref?.startsWith('refs/heads/') && e.ref !== 'refs/heads/main');
        for (const e of previews) {
          expect(evaluate(production.if!, context(e))).toBe(false);
          expect(evaluate(preview.if!, context(e))).toBe(true);
        }
        expect(evaluate(production.if!, context(TRUSTED['a push to main']))).toBe(true);
        expect(evaluate(preview.if!, context(TRUSTED['a push to main']))).toBe(false);
      }
    });

    test('the Cloudflare job ships the dist/ the build job checked, without rebuilding', () => {
      const [buildName, build] = builder!;
      const upload = build.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
      expect(upload.with).toMatchObject({ path: 'dist', 'include-hidden-files': true, 'if-no-files-found': 'error', overwrite: true });
      for (const e of Object.values(trusted)) expect(evaluate(upload.if!, context(e))).toBe(true);
      for (const e of Object.values(untrusted)) expect(evaluate(upload.if!, context(e))).toBe(false);
      for (const [, job] of holders) {
        expect([job.needs].flat()).toContain(buildName);
        expect(runs(job, 'bun run build')).toBe(false);
        const download = job.steps.find((s) => s.uses?.startsWith('actions/download-artifact@'));
        expect(download?.with).toMatchObject({ name: upload.with!.name, path: 'dist' });
      }
    });

    test('analytics stay off on every branch but main', () => {
      const [, build] = builder!;
      const off = build.steps.find((s) => s.run === 'bun run build')!.env!.PUBLIC_ANALYTICS_OFF;
      if (off === undefined) return;
      expect(evaluate(off, context(TRUSTED['a push to main']))).toBe(false);
      for (const e of [TRUSTED["a person's push to preview/"], CONTENT["a person's push to content/"]]) {
        expect(evaluate(off, context(e))).toBe(true);
      }
    });

    test('every action is pinned to a commit', () => {
      for (const [, job] of jobs) {
        for (const s of job.steps) if (s.uses) expect(s.uses).toMatch(/@[0-9a-f]{40}$/);
      }
    });
  });
}

describe('the preview alias', () => {
  const given = { cloudflare_secrets_set: true, use_keystatic: true };
  const worker = resolveAnswers(kit, given, false).answers.worker_name as string;
  const step = Object.values(workflow(given).jobs)
    .flatMap((j) => j.steps)
    .find((s) => s.id === 'alias')!;
  const alias = (branch: string) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-alias-')));
    try {
      const out = join(dir, 'output');
      writeFileSync(out, '');
      const r = Bun.spawnSync(['sh', '-c', step.run!], { env: { PATH: process.env.PATH, RAW: branch, GITHUB_OUTPUT: out } });
      if (r.exitCode !== 0) return null;
      return /^alias=(.*)$/m.exec(readFileSync(out, 'utf8'))![1];
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test('comes from the branch name through env, never from the script text', () => {
    expect(step.env?.RAW).toBe('${{ github.ref_name }}');
    expect(step.run).not.toContain('github.ref');
  });

  test('gives two preview branches two stable URLs, and a content branch its own', () => {
    expect(alias('preview/a')).toBe('preview-a');
    expect(alias('preview/b')).toBe('preview-b');
    expect(alias('content/a')).toBe('content-a');
    expect(alias('preview/Home_Hero.v2')).toBe('preview-home-hero-v2');
  });

  test('fits a DNS label once the worker name is appended', () => {
    const long = alias(`preview/${'release-bundle-'.repeat(8)}`)!;
    expect(`${long}-${worker}`.length).toBeLessThanOrEqual(63);
    expect(long).not.toMatch(/-$/);
  });

  test('is the one the Preview button of the admin links to', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-preview-')));
    try {
      const tree = renderTree(join(ROOT, 'template'), resolveAnswers(kit, given, false).answers);
      writeFileSync(join(dir, 'branch-preview.ts'), tree.get('src/kit/branch-preview.ts')!.data);
      const { branchPreview, readPreview } = await import(join(dir, 'branch-preview.ts'));
      const open = (branch: string, path = '/blog/a/', subdomain = 'acme') =>
        readPreview(`https://www.acme.com${branchPreview(path).replace('{branch}', branch)}`, subdomain);

      const branches = ['content/a', 'content/Home_Hero.v2', 'content/-a--b-', 'content/a&b=c', 'content/a#b', 'content/50%', 'content/50%25', 'content/a%2Fb', 'content/%FF', "content/don't", 'content/a"<b>`', 'content/café-É', 'content/a+b', `content/${'release-bundle-'.repeat(8)}`, `content/${'x-'.repeat(60)}`];
      for (const branch of branches) {
        const got = open(branch);
        expect(got.branch, branch).toBe(branch);
        expect(got.preview, branch).toBe(`https://${alias(branch)}-${worker}.acme.workers.dev/blog/a/`);
      }
      expect(open('main')).toMatchObject({ state: 'live', live: 'https://www.acme.com/blog/a/', preview: null });
      expect(open('').state).toBe('live');
      for (const branch of ['feature', 'preview/a']) expect(open(branch).state, branch).toBe('none');
      expect(open('content/a', '/', '').state).toBe('unset');
      expect(open('content/a', '//evil.example/')).toBeNull();
      expect(open('content/a', 'https://evil.example/')).toBeNull();
      expect(readPreview('https://www.acme.com/keystatic/branch/main', 'acme')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('knows the subdomain of a site that lives on workers.dev', () => {
    const subdomain = (given: Record<string, unknown>) => resolveAnswers(kit, given, false).answers.workers_subdomain;
    expect(subdomain({ site_host: 'acme-website.acme.workers.dev' })).toBe('acme');
    expect(subdomain({ site_host: 'www.acme.com' })).toBe('');
    expect(subdomain({})).toBe('');
  });
});

describe('the daily rebuild', () => {
  const build = (given: Record<string, unknown>) => Object.values(workflow({ cloudflare_secrets_set: true, ...given }).jobs).find((j) => runs(j, 'bun run build'))!;

  test('checks for a due date before the install and before the cache restore', () => {
    const steps = build({ daily_rebuild: true }).steps;
    const at = (p: (s: Step) => boolean) => steps.findIndex(p);
    const due = at((s) => s.id === 'due');
    expect(due).toBeGreaterThan(-1);
    expect(due).toBeLessThan(at((s) => s.run === 'bun install --frozen-lockfile'));
    expect(due).toBeLessThan(at((s) => !!s.uses?.startsWith('actions/cache@')));
    expect(steps[due].run).toContain('bun scripts/publish-due.mjs');
    expect(evaluate(steps[due].if!, context(TRUSTED['a push to main']))).toBe(false);
    expect(evaluate(steps[due].if!, context(TRUSTED['the daily schedule']))).toBe(true);
  });

  test('a scheduled run with nothing due runs no later step and starts no deploy', () => {
    const wf = workflow({ cloudflare_secrets_set: true, daily_rebuild: true });
    const [, job] = Object.entries(wf.jobs).find(([, j]) => runs(j, 'bun run build'))!;
    const idle = context({ event_name: 'schedule', due: 'false' });
    const later = job.steps.slice(job.steps.findIndex((s) => s.id === 'due') + 1);
    for (const s of later) expect(s.if ? evaluate(s.if, idle) : `${s.name ?? s.run ?? s.uses} has no if`).toBe(false);
    for (const [, j] of Object.entries(wf.jobs).filter(([, j]) => holdsCloudflare(j))) {
      expect(evaluate(j.if!, idle)).toBe(false);
      expect(evaluate(j.if!, context({ event_name: 'schedule', due: 'true' }))).toBe(true);
    }
  });

  test('without it, nothing checks a date and the schedule builds as before', () => {
    expect(build({}).steps.some((s) => s.id === 'due')).toBe(false);
    const tree = renderTree(join(ROOT, 'template'), resolveAnswers(kit, { cloudflare_secrets_set: true }, false).answers);
    expect(tree.has('scripts/publish-due.mjs')).toBe(false);
  });

  test('publish_date_fields takes field names only', () => {
    const fields = (v: unknown) => resolveAnswers(kit, { daily_rebuild: true, publish_date_fields: v }, false).answers.publish_date_fields;
    expect(resolveAnswers(kit, { daily_rebuild: true }, false).answers.publish_date_fields).toEqual(['publishDate']);
    expect(fields(['publishDate', 'start_date'])).toEqual(['publishDate', 'start_date']);
    for (const bad of [[], ['publish-date'], ['a b'], ["x'|y"]]) expect(() => fields(bad)).toThrow();
  });
});

describe('answers reach the workflow as typed', () => {
  const TYPED = ['bun run build --note "a: b"', 'bun run build # full', "bun run it's", '!x', '*x', '- x', '{a: b}', 'true', '1.10', 'a \\n b', 'one\ntwo: 2', ' padded ', 'bun a && bun b > "$X"'];
  const parse = (given: Record<string, unknown>) => {
    const wf = workflow({ use_analytics: false, use_keystatic: false, ...given });
    return { wf, runs: wf.jobs.build.steps.filter((s) => s.run && !s.name).map((s) => s.run!) };
  };

  for (const daily_rebuild of [false, true]) {
    test(`commands, with the daily rebuild ${daily_rebuild ? 'on' : 'off'}`, () => {
      for (const cmd of TYPED) {
        const { runs } = parse({ daily_rebuild, ci_checks_before_build: [cmd, 'bun test'], ci_build_command: cmd, ci_checks_after_build: [cmd] });
        expect(runs).toEqual(['bun install --frozen-lockfile', cmd, 'bun test', cmd, cmd]);
      }
    });
  }

  test('bun_version is text in both jobs', () => {
    for (const v of ['1.10', '1.4.0', 'latest', '1.x', '>=1.4 <2']) {
      const versions = Object.values(workflow({ bun_version: v }).jobs).map((j) => j.steps.find((s) => s.uses?.startsWith('oven-sh/setup-bun@'))!.with!['bun-version']);
      expect(versions).toEqual([v, v]);
    }
  });

  test('ignored paths', () => {
    const paths = ["it's/**", '# x', 'a: b', '*.md', '!keep.md'];
    expect(workflow({ ci_paths_ignore: paths }).on.push!['paths-ignore']).toEqual(paths);
  });

  test('a list entry that YAML read as a map is refused, not run as [object Object]', () => {
    for (const q of ['ci_checks_before_build', 'ci_checks_after_build']) {
      const given = parseSets([`${q}=["bun test", echo a: b]`], kit);
      expect(() => resolveAnswers(kit, given, false)).toThrow(/Entry 2 is not text/);
    }
  });
});

describe('critical_redirects names the first column of a rule, exactly', () => {
  /** Runs the rendered step on a dist/ holding this _redirects; returns the ::error:: lines. */
  function shipped(critical_redirects: unknown[], redirects: string) {
    const step = workflow({ use_keystatic: false, critical_redirects }).jobs.build.steps.find((s) => s.name === 'Assert the asset router config shipped')!;
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-redirects-')));
    try {
      mkdirSync(join(dir, 'dist'));
      writeFileSync(join(dir, 'dist/_headers'), 'https://:version.:subdomain.workers.dev/*\n  X-Robots-Tag: noindex\n');
      writeFileSync(join(dir, 'dist/_redirects'), redirects);
      // GitHub runs a step without a `shell:` as `bash -e`.
      const r = Bun.spawnSync(['bash', '-e', '-c', step.run!], { cwd: dir });
      const errors = r.stdout.toString().split('\n').filter((l) => l.startsWith('::error::'));
      expect(r.stderr.toString()).toBe('');
      expect(r.exitCode).toBe(errors.length ? 1 : 0);
      return errors;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const PATHS = ['/old-page/', '/blog/*', '/a+b', '/a.b', '/page(1)', '/x[1]', '/c$', '/$HOME', '/`id`', "/it's", '/a\\b', '/blog/:slug', '/a%20b', '/a"b'];

  test('a rule that is there passes, whatever characters its path holds', () => {
    for (const p of PATHS) expect({ p, errors: shipped([p], `# comment\n${p}  /new/  301\n`) }).toEqual({ p, errors: [] });
    expect(shipped(PATHS, PATHS.map((p) => `${p}\t/new/\t301`).join('\n'))).toEqual([]);
    expect(shipped(['/old/'], '  /old/ /new/ 301\r\n')).toEqual([]);
  });

  test('a rule that is gone fails, even when a similar one is left', () => {
    const lost: [string, string][] = [
      ['/blog/*', '/blog /new/ 301'],
      ['/blog/*', '/blog/ /new/ 301'],
      ['/a.b', '/aXb /new/ 301'],
      ['/old/', '/old /new/ 301'],
      ['/old', '/older /new/ 301'],
      ['/old/', '# /old/ /new/ 301'],
      ['/old/', '/other/ /old/ 301'],
      ['/old/', '/old/'],
      ['/old/', ''],
    ];
    for (const [p, rule] of lost) {
      const errors = shipped([p], `${rule}\n`);
      expect({ p, rule, n: errors.length }).toEqual({ p, rule, n: 1 });
      expect(errors[0]).toContain(`the rule for ${p},`);
    }
    for (const p of PATHS) expect(shipped([p], '/other/ /new/ 301\n')[0]).toContain(`the rule for ${p},`);
  });

  test('every lost rule is named, not only the first', () => {
    expect(shipped(['/a/', '/b/', '/c/'], '/b/ /new/ 301\n')).toHaveLength(2);
  });
});

test('the TRAPS.md check passes the rendered workflow and catches a step-gated one', () => {
  const entry = readFileSync(join(ROOT, 'TRAPS.md'), 'utf8')
    .split(/^### /m)
    .find((s) => s.startsWith('pr-code-beside-deploy-token'));
  expect(entry).toBeDefined();
  const check = /^- Check: `(.+)`\s*$/m.exec(entry!)![1];
  const tree = renderTree(join(ROOT, 'template'), resolveAnswers(kit, { cloudflare_secrets_set: true, use_keystatic: true }, false).answers);
  const good = tree.get('.github/workflows/deploy.yml')!.data.toString('utf8');
  const stepGated = good.replace(/^ {4}if: >-\n(?: {6}.*\n)+/m, '');
  const leaked = good.replace(/^permissions:/m, 'env:\n  T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n\npermissions:');
  const run = (yml: string) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'astro-kit-trap-')));
    try {
      mkdirSync(join(dir, '.github/workflows'), { recursive: true });
      writeFileSync(join(dir, '.github/workflows/deploy.yml'), yml);
      return Bun.spawnSync(['sh', '-c', check], { cwd: dir }).stdout.toString().trim();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  expect(stepGated).not.toBe(good);
  expect(run(good)).toBe('');
  expect(run(stepGated)).toContain('AFFECTED');
  expect(run(leaked)).toContain('AFFECTED');
  expect(run(good.replaceAll("github.event.sender.type != 'Bot'", 'true'))).toContain('AFFECTED');
});
