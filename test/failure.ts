// Why the tests never `await expect(p).rejects` or `.resolves`: bun runs a nested event loop until `p` settles. It
// stalls up to about 1 s per setImmediate hop while a socket or child process keeps the loop alive
// (oven-sh/bun#45020), and the test timeout cannot interrupt it (oven-sh/bun#45714). Playwright makes many such hops,
// so one rejected palette run took 6 s instead of 0.3 s, and on CI it hung until the job timeout. test/docs.test.ts
// fails when either form comes back.

/** The error `p` rejects with, or `undefined` when it resolves. Awaited by the test itself, on the normal loop. */
export function failure(p: Promise<unknown>): Promise<Error | undefined> {
  return p.then(
    () => undefined,
    (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
  );
}
