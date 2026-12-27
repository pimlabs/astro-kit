import { cmdAdopt, cmdNew, cmdRelease, cmdUpdate, cmdVersion, type Flags } from './commands.ts';
import { cleanupTemps, KitError } from './util.ts';

const USAGE = `Usage: astro-kit <command> [args]

  new <dir>                    Create a site in <dir> from the latest kit tag: every file, then
                               git init and a first commit.
  adopt [--exclude <path>]... [--take <path>]...
                               In an existing repo (root, clean tree), write the MANAGED files that do
                               not exist yet, plus .astro-kit.yml. An existing file is kept as it is,
                               unless --take hands it to the kit: then the kit's version is written over
                               it, so later updates merge cleanly. Starter files are never touched.
                               Left uncommitted.
  update [--to vX.Y.Z]         Three-way merge the MANAGED files to the latest (or given) kit tag.
                               Never commits. Exit 2 when a conflict or an attention item needs you.
  release <patch|minor|major> [--push]
                               Kit repo only: run bun test, stamp CHANGELOG.md, commit, annotated tag.
                               Pushes the commit and tag to origin only with --push.
  capture <url>... [--out <dir>] [--widths 390,1440] [--no-screens] [--no-dismiss]
                               Measure reference pages in headless Chromium: computed styles, outline and
                               screenshots at each width. Up to 20 URLs. Default output
                               spec/references/<host>/; --out is that directory for one host, or the
                               parent of one directory per host.
  audit [<url>] [--out <dir>] [--max-pages <n>] [--capture <n>] [--include <prefix>]... [--exclude <prefix>]...
                               Inventory a live site into audit/ (default): urls.json, MANIFEST.md, url-map.md,
                               live/, pages/, design/. <url> defaults to legacy_url. --max-pages defaults to 300
                               (pass 60 under the 60-page rule), --capture to 6 (0 turns design capture off).
                               --exclude skips fetching a prefix; its paths still get url-map rows.
  check-map [<origin>] [--out <dir>] [--max-pages <n>] [--include <prefix>]...
                               Cutover proof: request every legacy path in url-map.md against <origin>
                               (default https://<site_host>) and write cutover-check.md. --include checks a
                               slice; rows outside it keep an earlier run's result. The old name,
                               audit --check-map, still works.
  palette <image>... [--name <name> | --per-image] [--colors <n>] [--out <dir>]
                               Colour candidates from images (png jpg webp avif gif svg): palette.json, .md and
                               a swatch.png. Default output spec/references/palette/, 8 colours. --per-image
                               writes one palette per image instead of pooling them.
  version                      Print the version of this command, the kit's latest tag and, inside a site,
                               the version the site records.
  help                         Show this text. <command> --help shows one command.

capture, audit, check-map and palette run on the laptop and never become site dependencies. Outside a site (no
.astro-kit.yml) they need --out. They fetch at most 2 requests at a time per host, 500 ms apart, honour
robots.txt, never submit a form and never touch admin, login or account paths. Chromium is needed for
capture, palette and audit --capture: bunx playwright-core install chromium-headless-shell.

Common flags (new, adopt and update; version takes --kit only):
  --set key=value   Answer a question (text as typed, any other type as YAML). Repeatable.
  --defaults        Ask nothing; unanswered questions take their defaults.
  --kit <path|url>  Kit source. Otherwise: the site's recorded kit_source (update), then
                    $ASTRO_KIT_SRC, then the origin remote of the repo holding this script,
                    then that repo itself.

Exit codes: 0 ok, 1 usage or precondition error, 2 needs attention (update conflict, or a capture, audit
or check-map that finished with skipped pages, errors, a truncated crawl or a mismatch).`;

/** The flags each engine command reads. Any other flag is refused, so a misplaced one never passes unnoticed. */
const ENGINE_FLAGS: Record<string, string[]> = {
  new: ['--set', '--defaults', '--kit'],
  adopt: ['--exclude', '--take', '--set', '--defaults', '--kit'],
  update: ['--to', '--set', '--defaults', '--kit'],
  release: ['--push'],
  version: ['--kit'],
};

const COMMANDS = [...Object.keys(ENGINE_FLAGS), 'capture', 'audit', 'check-map', 'palette'];

/** The part of USAGE about one command: its own entries, the common flags it takes, and the exit codes. */
export function commandHelp(cmd: string): string {
  const [entries, intake, common, exits] = USAGE.slice(USAGE.indexOf('\n\n') + 2).split('\n\n');
  // An entry starts at two spaces; its continuation lines are indented further.
  const pick = (block: string, keep: (name: string) => boolean) =>
    block
      .split(/\n(?=  \S)/)
      .filter((e) => keep(e.trim().split(' ')[0]))
      .join('\n');
  const parts = [`Usage: astro-kit ${cmd} [args]`, pick(entries, (n) => n === cmd)];
  const flags = ENGINE_FLAGS[cmd];
  if (flags) parts.push(pick(common, (n) => flags.includes(n)));
  else parts.push(intake);
  return [...parts, exits].filter(Boolean).join('\n\n');
}

export function parseFlags(cmd: string, argv: string[]): Flags {
  const f: Flags = { set: [], defaults: false, exclude: [], take: [], positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [name, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, undefined];
    const value = () => {
      if (inline !== undefined) return inline;
      const v = argv[++i];
      if (v === undefined) throw new KitError(`${name} needs a value`);
      return v;
    };
    const on = () => {
      if (inline !== undefined) throw new KitError(`${name} takes no value`);
      return true;
    };
    if (a.startsWith('-') && !ENGINE_FLAGS[cmd].includes(name)) throw new KitError(`unknown option ${name} for '${cmd}'\n\n${commandHelp(cmd)}`);
    switch (name) {
      case '--set':
        f.set.push(value());
        break;
      case '--defaults':
        f.defaults = on();
        break;
      case '--kit':
        f.kit = value();
        break;
      case '--to':
        f.to = value();
        break;
      case '--exclude':
        f.exclude.push(value());
        break;
      case '--take':
        f.take.push(value());
        break;
      case '--push':
        f.push = on();
        break;
      default:
        f.positional.push(a);
    }
  }
  return f;
}

export async function main(argv: string[]): Promise<number> {
  const [cmd = 'help', ...rest] = argv;
  const cwd = process.cwd();
  try {
    const named = cmd === '--version' ? 'version' : cmd;
    if (COMMANDS.includes(named) && rest.some((a) => a === '--help' || a === '-h')) {
      console.log(commandHelp(named));
      return 0;
    }
    switch (cmd) {
      case 'help':
      case '-h':
      case '--help':
        console.log(USAGE);
        return 0;
      case 'new':
        await cmdNew(parseFlags('new', rest), cwd);
        return 0;
      case 'adopt':
        await cmdAdopt(parseFlags('adopt', rest), cwd);
        return 0;
      case 'update':
        return await cmdUpdate(parseFlags('update', rest), cwd);
      case 'capture':
        return await (await import('./intake/capture.ts')).cmdCapture(rest, cwd);
      case 'audit':
        return await (await import('./intake/audit.ts')).cmdAudit(rest, cwd);
      case 'check-map':
        return await (await import('./intake/audit.ts')).cmdCheckMap(rest, cwd);
      case 'palette':
        return await (await import('./intake/palette.ts')).cmdPalette(rest, cwd);
      case 'release':
        await cmdRelease(parseFlags('release', rest), cwd);
        return 0;
      case 'version':
      case '--version':
        await cmdVersion(parseFlags('version', rest), cwd);
        return 0;
      default:
        console.error(USAGE);
        throw new KitError(`unknown command '${cmd}'`);
    }
  } catch (e) {
    if (e instanceof KitError) {
      console.error(`astro-kit: ${e.message}`);
      return e.code;
    }
    throw e;
  } finally {
    cleanupTemps();
  }
}
