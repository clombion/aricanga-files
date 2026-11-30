/**
 * A bounded run given input decides whether its child got it by whether its input was all written,
 * in every order a child's events come in: its child stands in for one that plays each measured
 * order (`process-orders.plants.ts`), through process.ts' own `spawn` import.
 */

import { CHILD_ORDERS, ORDERS, commandOf } from './process-orders.plants.ts';
import { TripwireError, drain } from '#lib/doubles.ts';
import { describe, test, vi } from 'vitest';
import { REPO_ROOT } from '#lib/paths.ts';
import { outcomeOf } from '#lib/tools.ts';

vi.mock(import('node:child_process'), async (original) => {
  const actual = await original();
  const { played } = await import('./process-orders.plants.ts');
  const spawned = (...args: readonly unknown[]): unknown => played(args);
  return new Proxy(actual, {
    get: (_module: unknown, key: string | symbol): unknown => (key === 'spawn' ? spawned : Reflect.get(actual, key)),
  });
});

/** Input larger than the socket's buffer. */
const INPUT_BYTES = 1_048_576;
const INPUT = 'x'.repeat(INPUT_BYTES);

/** A bound no played child comes near, and the short one the order killed at its bound waits for. */
const BOUND_MS = 10_000;
const KILLED_MS = 200;

/** Why a run whose input was not all written did not start, when stdin did not fail. */
const UNREAD = 'the child ended before reading all of its input';

/** What a run is given: where it runs, its bound and, but for a run with none, its input. */
type Given = Readonly<{ cwd: string; timeoutMs: number; input?: string }>;

/**
 * How each order ends, by the state of a bounded run it is a member of: written from the states,
 * never by the expression under test.
 *
 * @param {string} order - The order's name.
 * @returns {Readonly<Record<string, unknown>>} The end the state says, but its command.
 */
function endOf(order: string): Readonly<Record<string, unknown>> {
  if (order.startsWith('no-input:') || order.startsWith('read:') || order.startsWith('partial, its remainder in')) {
    return { kind: 'finished', status: 0, stderr: '', stdout: '' };
  }
  if (order.includes('killed at the bound')) {
    return { kind: 'timed-out', timeoutMs: KILLED_MS };
  }
  if (order.includes('a signal before the bound')) {
    return { kind: 'signalled', signal: 'SIGKILL', stderr: '', stdout: '' };
  }
  if (order.startsWith('unstarted:')) {
    return { kind: 'not-started', reason: 'Error: spawn planted ENOENT' };
  }
  const failed = /^[^:]*: (?<code>EPIPE|ECONNRESET),/u.exec(order)?.groups?.['code'];
  return { kind: 'not-started', reason: failed === undefined ? UNREAD : `write ${failed}` };
}

/**
 * What a run of an order is given: input, but for a run with none.
 *
 * @param {string} order - The order's name.
 * @returns {Given} Its options.
 */
function givenOf(order: string): Given {
  const timeoutMs = order.includes('killed at the bound') ? KILLED_MS : BOUND_MS;
  return order.startsWith('no-input:') ? { cwd: REPO_ROOT, timeoutMs } : { cwd: REPO_ROOT, input: INPUT, timeoutMs };
}

describe('a bounded run, its child stood in for', () => {
  test.for(Object.keys(ORDERS))(
    "decides whether its input was all written, in each order a child's events come in: %s",
    async (order, { expect }) => {
      expect.hasAssertions();
      const argv = [commandOf(order)];
      await expect(outcomeOf(argv, givenOf(order))).resolves.toStrictEqual({ argv, ...endOf(order) });
    },
  );

  test('trips on a command no order is scripted for', async ({ expect }) => {
    expect.hasAssertions();
    await expect(outcomeOf(['planted-unscripted'], { cwd: REPO_ROOT, timeoutMs: BOUND_MS })).rejects.toThrow(TripwireError);
    expect([CHILD_ORDERS.calls.includes('planted-unscripted'), drain()]).toStrictEqual([
      true,
      ['Scripted got an unscripted call "planted-unscripted"'],
    ]);
  });
});
