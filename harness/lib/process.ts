/**
 * The one owner of starting a child process. Every run is bounded, and its outcome is one of
 * four: it finished, a signal ended it before its bound, it outlived its bound, or it could not start.
 */

import type { Writable } from 'node:stream';
import { byKind } from './by-kind.ts';
import { env } from 'node:process';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { text } from 'node:stream/consumers';

/** A run that ended on its own, with its status and its output. */
interface Finished {
  readonly kind: 'finished';
  readonly argv: readonly string[];
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** A run a signal ended before its bound (a segfault, an OOM kill, a kill from outside): no status, its signal and what it wrote. */
interface Signalled {
  readonly kind: 'signalled';
  readonly argv: readonly string[];
  readonly signal: string;
  readonly stdout: string;
  readonly stderr: string;
}

/** A run killed at its bound. */
interface TimedOut {
  readonly kind: 'timed-out';
  readonly argv: readonly string[];
  readonly timeoutMs: number;
}

/** A run that could not start. */
interface NotStarted {
  readonly kind: 'not-started';
  readonly argv: readonly string[];
  readonly reason: string;
}

/** How a run ended. */
type Outcome = Finished | Signalled | TimedOut | NotStarted;

/** Where a run starts, its bound, and what it reads. */
interface RunOptions {
  readonly timeoutMs: number;
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly input?: string;
}

/** The index of an entry's value. */
const SECOND = 1;

/**
 * This process's environment: the one read of `process.env` in the harness.
 *
 * @returns {Record<string, string>} Each set variable, by name.
 */
function environment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry: readonly [string, string | undefined]): entry is [string, string] => typeof entry[SECOND] === 'string',
    ),
  );
}

/** What a child's standard input did: whether all of its input was written, and its failure, once there is one. */
interface Fed {
  written: boolean;
  failure?: string;
}

/** Why a run did not start when its child ended before all of its input was written and stdin did not fail. */
const UNREAD = 'the child ended before reading all of its input';

/**
 * Give a child its input, if it has any, and close its standard input. A child that ends before its
 * input is all written did not get what it reads: such a run counts as not started, as a synchronous
 * run reports it. The pipe (a socket) may fail then (EPIPE), but Node may as well drop the write
 * unflushed when the child exits, with no failure, or the failure may come after the child closed;
 * so what decides is whether stdin finished (`finish`: every byte handed to the socket), not the
 * failure. An unread remainder the socket's buffer holds counts as written.
 *
 * @param {Readonly<Pick<Writable, 'end' | 'on'>>} stdin - The child's standard input.
 * @param {string | undefined} input - What the child reads, if anything.
 * @returns {Fed} Whether its input was all written, and the pipe's failure, as they happen.
 */
function feed(stdin: Readonly<Pick<Writable, 'end' | 'on'>>, input: string | undefined): Fed {
  const piped: Fed = { written: false };
  stdin.on('finish', () => {
    piped.written = true;
  });
  stdin.on('error', (error: Readonly<Error>) => {
    piped.failure = error.message;
  });
  if (input === undefined) {
    stdin.end();
  } else {
    stdin.end(input);
  }
  return piped;
}

/** What a closed child left: its `close` event's arguments, its standard output and its standard error. */
type Closed = readonly [readonly unknown[], string, string];

/**
 * Wait for a started child to close: with its exit code, it finished; with none, a signal ended it
 * before its bound. A child killed at its bound does not close so: aborted by `spawn`'s signal, it
 * emits `error` (an AbortError), which rejects `closing`, and the bound having aborted decides it.
 *
 * @param {readonly string[]} argv - The command and its arguments.
 * @param {Readonly<AbortSignal>} bound - The signal that kills the child at its bound.
 * @param {Readonly<Promise<Closed>>} closing - Settles when the child closed and its output was read.
 * @returns {Promise<Outcome | undefined>} How it ended, or undefined when it was killed at its bound.
 */
async function closeOf(
  argv: readonly string[],
  bound: Readonly<AbortSignal>,
  closing: Readonly<Promise<Closed>>,
): Promise<Outcome | undefined> {
  try {
    const [[status, signal], stdout, stderr] = await closing;
    return typeof status === 'number'
      ? { argv, kind: 'finished', status, stderr, stdout }
      : { argv, kind: 'signalled', signal: String(signal), stderr, stdout };
  } catch (error: unknown) {
    return bound.aborted ? undefined : { argv, kind: 'not-started', reason: String(error) };
  }
}

/**
 * How a run ended, given whether its input reached it: a run that finished with its input unfed did
 * not start as asked, so it ends not started, naming the failure; any other end stands (a run a
 * signal ended started, and keeps its signal and its words).
 *
 * @param {Outcome} outcome - How the child ended.
 * @param {string | undefined} failure - Why its input could not be fed, if it could not.
 * @returns {Outcome} How the run ended.
 */
function fedOrNot(outcome: Outcome, failure: string | undefined): Outcome {
  const stands = (ended: Outcome): Outcome => ended;
  return byKind(outcome, {
    finished: (ended) => (failure === undefined ? ended : { argv: ended.argv, kind: 'not-started', reason: failure }),
    'not-started': stands,
    signalled: stands,
    'timed-out': stands,
  });
}

/**
 * Run `argv` to its end or its bound, never through a shell. At the bound the child is killed with
 * `SIGKILL`; a child a signal ended before it is signalled, with what it wrote.
 *
 * @param {readonly string[]} argv - The command and its arguments.
 * @param {RunOptions} options - Where it runs, its bound and what it reads.
 * @returns {Promise<Outcome>} How it ended.
 */
async function run(argv: readonly string[], options: RunOptions): Promise<Outcome> {
  const [command, ...args] = argv;
  if (command === undefined) {
    return { argv, kind: 'not-started', reason: 'empty argv' };
  }
  const bound = AbortSignal.timeout(options.timeoutMs);
  const child = spawn(command, args, { cwd: options.cwd, env: options.env, killSignal: 'SIGKILL', signal: bound });
  const piped = feed(child.stdin, options.input);
  const closing: Promise<Closed> = Promise.all([once(child, 'close'), text(child.stdout), text(child.stderr)]);
  const outcome = await closeOf(argv, bound, closing);
  const unwritten = options.input !== undefined && !piped.written;
  return fedOrNot(
    outcome ?? { argv, kind: 'timed-out', timeoutMs: options.timeoutMs },
    unwritten ? (piped.failure ?? UNREAD) : piped.failure,
  );
}

export { environment, run };
export type { Finished, Outcome };
