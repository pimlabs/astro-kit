/**
 * The limit for one test in a file that starts processes (the CLI, git, a check script, a browser). Every such file
 * calls `setDefaultTimeout(PROCESS_TEST_MS)`; the others keep bun's 5 s.
 *
 * On CI four workers share two cores, and one start of the CLI takes up to about 1 s there. Tests that start several
 * take up to 4.6 s in a green run, so 5 s fails them whenever the runner is slow. A process that really hangs still
 * fails its test here, long before the job limit in ci.yml.
 */
export const PROCESS_TEST_MS = 30_000;
