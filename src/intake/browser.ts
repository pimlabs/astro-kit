// Headless Chromium through playwright-core. Never headed, never a browser MCP tool.
import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type LaunchOptions, type Page } from 'playwright-core';
import pw from 'playwright-core/package.json' with { type: 'json' };
import { info, KitError } from '../util.ts';

export const MISSING_BROWSER = `no headless Chromium for playwright-core ${pw.version}. Install it once: bunx playwright-core install chromium-headless-shell`;

/**
 * Headless, with the Chrome that `CHROME_PATH` names when that file exists, as in a Claude Code cloud image; otherwise
 * playwright-core's own download. Running as root needs nothing extra: playwright-core passes --no-sandbox unless
 * `chromiumSandbox` is true.
 */
export function chromiumLaunchOptions(env: Record<string, string | undefined> = process.env): LaunchOptions {
  const chrome = env.CHROME_PATH;
  return chrome && existsSync(chrome) ? { headless: true, executablePath: chrome } : { headless: true };
}

/**
 * How long a close may take before the kit kills the browser. Killing a browser the kit is done with loses nothing,
 * so this stays short, and palette's decode wait plus every close still fits in a 60 s test. A field, not a constant,
 * so tests can shorten it.
 */
export const limits = { closeMs: 5_000 };

/**
 * Settles as `p` does, or rejects with `message` after `ms`. The timer is cleared either way, so a settled race never
 * keeps the process alive. `p` itself keeps running: this bounds the wait, not the work.
 */
export async function within<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(message)), ms);
  });
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
}

const pids = new WeakMap<Browser, Promise<number | undefined>>();

/** The browser process id, as Chromium reports it. Playwright spawns it detached, so it also leads its process group. */
export async function browserPid(browser: Browser): Promise<number | undefined> {
  return pids.get(browser);
}

async function lookUpPid(browser: Browser): Promise<number | undefined> {
  try {
    const cdp = await browser.newBrowserCDPSession();
    try {
      const { processInfo } = (await cdp.send('SystemInfo.getProcessInfo')) as { processInfo: { type: string; id: number }[] };
      return processInfo.find((p) => p.type === 'browser')?.id;
    } finally {
      await cdp.detach().catch(() => {});
    }
  } catch {
    return undefined;
  }
}

export async function launchBrowser(): Promise<Browser> {
  let browser: Browser;
  try {
    browser = await chromium.launch(chromiumLaunchOptions());
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/executable doesn't exist|browser.*not (found|installed)|please run the following command/i.test(msg)) throw new KitError(MISSING_BROWSER);
    throw new KitError(`could not start headless Chromium: ${msg.split('\n')[0]}`);
  }
  // Looked up while the caller works, so launch waits for nothing extra. Without a pid a hung close can only be
  // abandoned, not killed, so a failed lookup is not an error.
  pids.set(browser, lookUpPid(browser));
  return browser;
}

/** SIGKILL to the whole process group `pid` leads, or to `pid` alone when it leads none. Never throws. */
export function killGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL');
    return;
  } catch {}
  try {
    process.kill(pid, 'SIGKILL');
  } catch {}
}

/**
 * Closes the browser, and kills its process group when close has not returned after `ms`. Playwright's close waits
 * for the browser process to exit with no deadline of its own, and once held a CI run until the job timeout.
 */
export async function closeBrowser(browser: Browser, opts: { ms?: number; pid?: number } = {}): Promise<void> {
  const ms = opts.ms ?? limits.closeMs;
  const closing = browser.close().catch(() => {});
  try {
    await within(closing, ms, 'close timed out');
    return;
  } catch {}
  const pid = opts.pid ?? (await within(browserPid(browser), 1000, 'pid lookup timed out').catch(() => undefined));
  info(`headless Chromium did not close within ${ms / 1000} s; ${pid ? `killed its process group ${pid}` : 'its pid is unknown, so it may still be running'}`);
  if (pid) killGroup(pid);
  // Playwright notices the exit and settles; bounded once more in case it does not.
  await within(closing, ms, 'close timed out').catch(() => {});
}

/** Closes a context, giving up after `ms`; a hung context is left to `closeBrowser`, which can kill it. */
export async function closeContext(ctx: BrowserContext, ms = limits.closeMs): Promise<void> {
  await within(ctx.close(), ms, 'context close timed out').catch(() => {});
}

/** Runs `fn` with a browser and closes it in a finally, whatever `fn` does. */
export async function withBrowser<T>(fn: (b: Browser) => Promise<T>): Promise<T> {
  const browser = await launchBrowser();
  try {
    return await fn(browser);
  } finally {
    await closeBrowser(browser);
  }
}

/** Runs `fn` with a page at `width`, device scale 1, and closes both the page and its context in a finally. */
export async function withPage<T>(
  browser: Browser,
  opts: { width: number; height?: number; userAgent?: string },
  fn: (page: Page, ctx: BrowserContext) => Promise<T>,
): Promise<T> {
  const ctx = await browser.newContext({
    viewport: { width: opts.width, height: opts.height ?? 900 },
    deviceScaleFactor: 1,
    userAgent: opts.userAgent,
  });
  try {
    const page = await ctx.newPage();
    return await fn(page, ctx);
  } finally {
    await closeContext(ctx);
  }
}

/** The browser's own user agent with the kit's token appended, so a site owner can tell who visited. */
export async function browserUserAgent(browser: Browser, kitToken: string): Promise<string> {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const ua = await page.evaluate(() => navigator.userAgent);
    return `${ua} ${kitToken}`;
  } finally {
    await closeContext(ctx);
  }
}

/** Scroll to the bottom in steps so lazy images and scroll reveals load, then back to the top, then wait for fonts. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const step = Math.max(200, Math.floor(innerHeight * 0.8));
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 60000); y += step) {
      scrollTo(0, y);
      await wait(100);
    }
    scrollTo(0, document.documentElement.scrollHeight);
    await wait(200);
    scrollTo(0, 0);
    await wait(150);
    await document.fonts.ready;
  });
  await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
}

export type Dismissed = { text: string; container: string; kind: 'reject' | 'accept' } | null;

const DESTROYED = /execution context was destroyed/i;

/**
 * Runs `fn`; when a click's navigation destroyed the page under it, waits for the new page and runs it again, up to
 * twice more. The old page still reports `load` until the new one commits, hence the short pause after the wait.
 */
export async function afterNavigation<T>(page: Page, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= 2 || !DESTROYED.test(e instanceof Error ? e.message : String(e))) throw e;
      await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(300);
    }
  }
}

/**
 * Clicks at most one button that sits inside an element whose id or class names a cookie, consent, gdpr or banner
 * container. A reject-like button wins over an accept-like one, because a capture must not grant a third party's
 * tracking consent; accept is the fallback only when the banner offers no reject. Nothing else is hidden or restyled.
 */
export async function dismissConsent(page: Page): Promise<Dismissed> {
  const hit = await page.evaluate(() => {
    const reject = /^(reject all|reject|decline|necessary only|only necessary|deny|tolak)$/i;
    const accept = /^(accept|accept all|agree|allow all|ok|got it|terima|setuju)$/i;
    const zone = /cookie|consent|gdpr|banner/i;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const label = (el: Element) => ((el as HTMLInputElement).value || el.textContent || '').replace(/\s+/g, ' ').trim();
    const found: { btn: Element; kind: 'reject' | 'accept'; text: string; container: string }[] = [];
    for (const btn of Array.from(document.querySelectorAll('button, a[role="button"], input[type="button"], input[type="submit"], [role="button"]'))) {
      const text = label(btn);
      const kind = reject.test(text) ? 'reject' : accept.test(text) ? 'accept' : null;
      if (!kind || !visible(btn)) continue;
      for (let p: Element | null = btn.parentElement; p && p !== document.body; p = p.parentElement) {
        if (zone.test(`${p.id} ${typeof p.className === 'string' ? p.className : ''}`)) {
          found.push({ btn, kind, text, container: `${p.tagName.toLowerCase()}${p.id ? `#${p.id}` : ''}` });
          break;
        }
      }
    }
    const pick = found.find((f) => f.kind === 'reject') ?? found[0];
    if (!pick) return null;
    // Marked here and clicked from outside the page: a click that navigates would destroy this evaluate's context.
    pick.btn.setAttribute('data-astro-kit-consent', '');
    return { text: pick.text, container: pick.container, kind: pick.kind };
  });
  if (!hit) return null;
  await page.locator('[data-astro-kit-consent]').first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(400);
  return hit;
}

export type Modal = { selector: string; closed: boolean } | null;

/**
 * Finds an open modal: an open dialog, an aria-modal or dialog role, or a modal or popup class, visible and covering a
 * quarter of the viewport, or any fixed element covering most of it. When `act` is true, clicks its close control
 * (aria-label or text close, tutup, x, no thanks), else presses Escape, and looks again. Nothing is hidden or restyled.
 */
export async function closeModal(page: Page, act: boolean): Promise<Modal> {
  const find = () =>
    page.evaluate(() => {
      const area = innerWidth * innerHeight;
      const shown = (el: Element) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
        const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
        return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 ? (w * h) / area : 0;
      };
      const named = Array.from(document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], [class*="modal" i], [class*="popup" i], [id*="modal" i], [id*="popup" i]'));
      let hit = named.find((el) => el !== document.body && shown(el) >= 0.25);
      if (!hit) {
        hit = Array.from(document.body.querySelectorAll('*')).slice(0, 3000).find((el) => getComputedStyle(el).position === 'fixed' && shown(el) >= 0.6);
      }
      document.querySelectorAll('[data-astro-kit-modal]').forEach((el) => el.removeAttribute('data-astro-kit-modal'));
      if (!hit) return null;
      const cls = typeof hit.className === 'string' ? hit.className.trim().split(/\s+/)[0] : '';
      const selector = `${hit.tagName.toLowerCase()}${hit.id ? `#${hit.id}` : cls ? `.${cls}` : ''}`;
      const closer = /^(close|tutup|dismiss|no thanks|nanti saja|x|\u00d7|\u2715)$/i;
      const button = Array.from(hit.querySelectorAll('button, a, [role="button"]')).find((b) => {
        const label = `${b.getAttribute('aria-label') ?? ''}`.trim() || (b.textContent ?? '').replace(/\s+/g, ' ').trim();
        return closer.test(label) || /(^|[-_ ])close([-_ ]|$)/i.test(typeof b.className === 'string' ? b.className : '');
      });
      button?.setAttribute('data-astro-kit-modal', '');
      return { selector, button: !!button };
    });
  const first = await find().catch(() => null);
  if (!first) return null;
  if (!act) return { selector: first.selector, closed: false };
  if (first.button) await page.locator('[data-astro-kit-modal]').first().click({ timeout: 3000 }).catch(() => {});
  else await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
  const again = await find().catch(() => null);
  return { selector: first.selector, closed: !again || again.selector !== first.selector };
}
