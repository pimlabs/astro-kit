// The bounds around waits that Playwright leaves unbounded. None of these relies on Chromium being slow: the hung
// close is a fake that never returns, and the stuck page is a renderer told to spin forever.
import { describe, expect, setDefaultTimeout, test } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright-core';
import { browserPid, chromiumLaunchOptions, closeBrowser, killGroup, launchBrowser, within } from '../../src/intake/browser.ts';
import { failure } from '../failure.ts';
import { hasChromium } from './fixture-server.ts';
import { decodeImage } from './internals.ts';
import { PROCESS_TEST_MS } from '../process-limit.ts';

setDefaultTimeout(PROCESS_TEST_MS);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Waits up to 3 s for `pid` to disappear; a killed orphan is reaped by init a moment after it dies. */
async function gone(pid: number): Promise<boolean> {
  for (const end = performance.now() + 3000; performance.now() < end; await Bun.sleep(50)) if (!alive(pid)) return true;
  return !alive(pid);
}

/** A detached `sh` (so it leads a new process group) with one `sleep` child; resolves with both pids. */
async function group() {
  const child = spawn('sh', ['-c', 'sleep 60 & echo $!; wait'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const exited = new Promise<NodeJS.Signals | null>((ok) => child.once('exit', (_code, signal) => ok(signal)));
  const grandchild = Number(await new Promise<string>((ok) => child.stdout!.once('data', (d) => ok(String(d).trim()))));
  return { leader: child.pid!, grandchild, exited };
}

const fakeBrowser = (close: () => Promise<void>) => ({ close }) as unknown as Browser;

describe('chromiumLaunchOptions', () => {
  test("launches the CHROME_PATH executable when that file exists, and playwright-core's own Chromium otherwise", () => {
    const dir = mkdtempSync(join(tmpdir(), 'astro-kit-chrome-'));
    try {
      const chrome = join(dir, 'chrome');
      writeFileSync(chrome, '');
      expect(chromiumLaunchOptions({ CHROME_PATH: chrome })).toEqual({ headless: true, executablePath: chrome });
      expect(chromiumLaunchOptions({ CHROME_PATH: join(dir, 'missing') })).toEqual({ headless: true });
      expect(chromiumLaunchOptions({ CHROME_PATH: '' })).toEqual({ headless: true });
      expect(chromiumLaunchOptions({})).toEqual({ headless: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('within', () => {
  test('passes a value or a rejection through, and rejects with the message once the time is up', async () => {
    expect(await within(Promise.resolve(3), 1000, 'late')).toBe(3);
    expect((await failure(within(Promise.reject(new Error('boom')), 1000, 'late')))?.message).toBe('boom');
    const t0 = performance.now();
    expect((await failure(within(new Promise(() => {}), 30, 'late')))?.message).toBe('late');
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('closeBrowser', () => {
  test('kills the whole process group when close never returns', async () => {
    const g = await group();
    try {
      const t0 = performance.now();
      await closeBrowser(fakeBrowser(() => new Promise(() => {})), { ms: 100, pid: g.leader });
      expect(performance.now() - t0).toBeLessThan(2000);
      expect(await g.exited).toBe('SIGKILL');
      expect(await gone(g.grandchild)).toBe(true);
    } finally {
      killGroup(g.leader);
    }
  });

  test('kills nothing when close returns in time', async () => {
    const g = await group();
    try {
      await closeBrowser(fakeBrowser(async () => {}), { ms: 100, pid: g.leader });
      await Bun.sleep(150);
      expect(alive(g.leader)).toBe(true);
      expect(alive(g.grandchild)).toBe(true);
    } finally {
      killGroup(g.leader);
    }
  });
});

describe.skipIf(!hasChromium)('browser bounds (headless Chromium)', () => {
  test('launch records the browser pid, and that pid leads the process group closeBrowser would kill', async () => {
    const browser = await launchBrowser();
    const pid = await browserPid(browser);
    try {
      expect(pid).toBeGreaterThan(0);
      const pgid = spawnSync('ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
      expect(pgid).toBe(String(pid));
    } finally {
      await closeBrowser(browser);
    }
    expect(await gone(pid!)).toBe(true);
  }, 30_000);

  test('a page that stops answering fails the decode with the file name, and the browser still closes', async () => {
    const browser = await launchBrowser();
    const pid = (await browserPid(browser))!;
    try {
      const page = await (await browser.newContext()).newPage();
      // The spin starts on the next task, so the decode below is queued behind it and its in-page timer never runs.
      await page.evaluate(() => void setTimeout(() => {
        for (;;) {}
      }, 0));
      await Bun.sleep(100);
      const t0 = performance.now();
      const err = await failure(decodeImage(page, 'data:image/png;base64,AAAA', 'stuck.png', { decode: 200, grace: 300 }));
      expect(err?.message).toBe('cannot decode stuck.png: the browser did not answer within 0.5 s');
      expect(performance.now() - t0).toBeLessThan(3000);
    } finally {
      await closeBrowser(browser, { ms: 3000 });
    }
    expect(await gone(pid)).toBe(true);
  }, 30_000);
});
