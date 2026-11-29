/**
 * How a bounded run ends: an empty command, a missing binary, a child a signal ends before its bound (with
 * its signal and its words, given input or not), a bound (given input as well), and input the child leaves
 * unread, alone or many at once. Each run goes through tools.ts' `outcomeOf`, as every run outside tools.ts does.
 */

import { describe, test } from 'vitest';
import { EXIT_CLEAN } from '#lib/exit-status.ts';
import type { Outcome } from '#lib/process.ts';
import { REPO_ROOT } from '#lib/paths.ts';
import { byKind } from '#lib/by-kind.ts';
import { environment } from '#lib/process.ts';
import { outcomeOf } from '#lib/tools.ts';

/** A bound no planted child here comes near. */
const GENEROUS_MS = 10_000;

/** A bound a sleeping child outlives. */
const SHORT_MS = 100;

/** Input larger than the socket a child's stdin is holds, so a child that never reads it is not given it all. */
const UNREAD_BYTES = 1_048_576;
const UNREAD = 'x'.repeat(UNREAD_BYTES);

const OPTIONS = { cwd: REPO_ROOT, timeoutMs: GENEROUS_MS };

/** Why a run whose child never read its input did not start: the pipe failed, or the child ended before it could. */
const UNFED_REASONS = ['write EPIPE', 'the child ended before reading all of its input'];

/** A child that closes its standard input unread and stays alive a while, so writing to it fails (EPIPE). */
const CLOSES_STDIN = ['node', '-e', "require('node:fs').closeSync(0); setTimeout(() => undefined, 1000);"];

/** How many unread runs the concurrent test starts at once. */
const AT_ONCE = 50;

/** The bound on each of the concurrent test's runs: 50 children starting at once under the whole suite's load start slowly. */
const CONCURRENT_MS = 60_000;

/**
 * Why a run did not start, or the empty string when it did.
 *
 * @param {Outcome} outcome - How the run ended.
 * @returns {string} The reason it did not start.
 */
function notStartedBecause(outcome: Outcome): string {
  return byKind(outcome, {
    finished: () => '',
    'not-started': (ended) => ended.reason,
    signalled: () => '',
    'timed-out': () => '',
  });
}

describe('a bounded run', () => {
  test('of no command does not start', async ({ expect }) => {
    expect.hasAssertions();
    await expect(outcomeOf([], OPTIONS)).resolves.toStrictEqual({ argv: [], kind: 'not-started', reason: 'empty argv' });
  });

  test('of a binary that does not exist does not start, naming the failure', async ({ expect }) => {
    expect.hasAssertions();
    const outcome = await outcomeOf(['planted-binary-that-does-not-exist'], OPTIONS);
    expect(notStartedBecause(outcome)).toContain('ENOENT');
  });

  test('of a child a signal ends before its bound is signalled, with its signal and its words', async ({ expect }) => {
    expect.hasAssertions();
    const killed = ['node', '-e', "process.stdout.write('out'); process.kill(process.pid, 'SIGKILL')"];
    const crashed = ['node', '-e', "process.stderr.write('crash'); process.kill(process.pid, 'SIGSEGV')"];
    await expect(Promise.all([outcomeOf(killed, OPTIONS), outcomeOf(crashed, OPTIONS)])).resolves.toStrictEqual([
      { argv: killed, kind: 'signalled', signal: 'SIGKILL', stderr: '', stdout: 'out' },
      { argv: crashed, kind: 'signalled', signal: 'SIGSEGV', stderr: 'crash', stdout: '' },
    ]);
  });

  test('past its bound is killed and reported as timed out', async ({ expect }) => {
    expect.hasAssertions();
    const outcome = await outcomeOf(['sleep', '5'], { cwd: REPO_ROOT, timeoutMs: SHORT_MS });
    expect(outcome).toStrictEqual({ argv: ['sleep', '5'], kind: 'timed-out', timeoutMs: SHORT_MS });
  });

  test('whose child leaves its input unread does not start, naming the pipe failing or the child ending first', async ({ expect }) => {
    expect.hasAssertions();
    const outcome = await outcomeOf(['node', '-e', ''], { ...OPTIONS, input: UNREAD });
    expect(UNFED_REASONS).toContain(notStartedBecause(outcome));
  });

  test('whose child reads its input finishes with what it wrote', async ({ expect }) => {
    expect.hasAssertions();
    const argv = ['node', '-e', 'process.stdin.pipe(process.stdout)'];
    const outcome = await outcomeOf(argv, { ...OPTIONS, input: 'planted' });
    expect(outcome).toStrictEqual({ argv, kind: 'finished', status: EXIT_CLEAN, stderr: '', stdout: 'planted' });
  });
});

describe('a bounded run given input', () => {
  test('whose child never reads it and a signal then ends is signalled, with its words: the run started', async ({ expect }) => {
    expect.hasAssertions();
    const crashed = ['node', '-e', "process.stderr.write('crash'); process.kill(process.pid, 'SIGSEGV')"];
    await expect(outcomeOf(crashed, { ...OPTIONS, input: UNREAD })).resolves.toStrictEqual({
      argv: crashed,
      kind: 'signalled',
      signal: 'SIGSEGV',
      stderr: 'crash',
      stdout: '',
    });
  });

  test("whose child closes its input unread does not start, naming the pipe's failure", async ({ expect }) => {
    expect.hasAssertions();
    const outcome = await outcomeOf(CLOSES_STDIN, { ...OPTIONS, input: UNREAD });
    expect(outcome).toStrictEqual({ argv: CLOSES_STDIN, kind: 'not-started', reason: 'write EPIPE' });
  });

  test('past its bound is killed and reported as timed out', async ({ expect }) => {
    expect.hasAssertions();
    const outcome = await outcomeOf(['sleep', '5'], { cwd: REPO_ROOT, input: UNREAD, timeoutMs: SHORT_MS });
    expect(outcome).toStrictEqual({ argv: ['sleep', '5'], kind: 'timed-out', timeoutMs: SHORT_MS });
  });

  test('of a binary that does not exist does not start, naming the failure', async ({ expect }) => {
    expect.hasAssertions();
    const outcome = await outcomeOf(['planted-binary-that-does-not-exist'], { ...OPTIONS, input: UNREAD });
    expect(notStartedBecause(outcome)).toContain('ENOENT');
  });

  test('counts each of many unread runs at once as not started', async ({ expect }) => {
    expect.hasAssertions();
    const ended = await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        const one = await outcomeOf(['node', '-e', ''], { cwd: REPO_ROOT, input: UNREAD, timeoutMs: CONCURRENT_MS });
        return one.kind;
      }),
    );
    expect(ended).toStrictEqual(Array.from({ length: AT_ONCE }, () => 'not-started'));
  });
});

describe("this process's environment", () => {
  test('holds only set variables, each a string', ({ expect }) => {
    expect.hasAssertions();
    expect(Object.values(environment()).every((value) => typeof value === 'string')).toBe(true);
  });
});
