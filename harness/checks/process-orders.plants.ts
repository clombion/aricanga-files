/**
 * The orders a child's events come in, as measured on Node 22 (its stdin's `finish`, failure and
 * `close`; the child's `exit` and `close`), and the stand-in child process that plays one, started by
 * a `Scripted` double that answers each order by the command it expects, `order:<name>`, and trips
 * on any other command.
 */

import { EventEmitter, once } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { Scripted } from '#lib/doubles.ts';
import { Vocabulary } from '#lint-rules/exemptions.ts';
import { promisify } from 'node:util';

/** One event of a child, as the stand-in plays it. */
type Step = 'close' | 'enoent' | 'exit' | 'killed' | 'signalled' | 'stdin-close' | 'stdin-econnreset' | 'stdin-epipe' | 'stdin-finish';

/** The stand-in's method that plays each step. */
type Play =
  | 'closes'
  | 'exits'
  | 'failsToStart'
  | 'isKilled'
  | 'isSignalled'
  | 'stdinCloses'
  | 'stdinFinishes'
  | 'stdinResets'
  | 'stdinBreaks';

/** What plays each step: a total table. */
const PLAYS: Vocabulary<Readonly<Record<Step, Play>>> = new Vocabulary<Readonly<Record<Step, Play>>>({
  close: 'closes',
  enoent: 'failsToStart',
  exit: 'exits',
  killed: 'isKilled',
  signalled: 'isSignalled',
  'stdin-close': 'stdinCloses',
  'stdin-econnreset': 'stdinResets',
  'stdin-epipe': 'stdinBreaks',
  'stdin-finish': 'stdinFinishes',
});

/** How many turns of the tick queue the stand-in lets pass before each step, so the streams' own events come first. */
const TURNS = 10;

/** The first step and the first turn; one more. */
const FIRST = 0;
const NEXT = 1;

/** The status a played child exits with. */
const EXITED = 0;

/** One turn of the tick queue. */
const tick = promisify((done: (error?: Readonly<Error>) => void): void => {
  process.nextTick(done);
});

/**
 * Let the tick queue turn some times.
 *
 * @param {number} left - How many turns.
 * @returns {Promise<void>} Settles after them.
 */
async function turns(left: number): Promise<void> {
  if (left === FIRST) {
    return;
  }
  await tick();
  await turns(left - NEXT);
}

/**
 * A child process that plays one order of events, a step each `TURNS` ticks. Its standard input
 * keeps each write pending until a step settles it, as a socket no one reads does.
 */
// oxlint-disable-next-line unicorn/prefer-event-target -- a child process is an EventEmitter: run reads its close event's arguments through events.once
class PlayedChild extends EventEmitter {
  public readonly stdin: Writable;

  public readonly stdout: Readable = Readable.from([]);

  public readonly stderr: Readable = Readable.from([]);

  public readonly played: Promise<void>;

  private pending: ((error?: Readonly<Error>) => void) | undefined;

  private readonly bound: Readonly<AbortSignal> | undefined;

  /**
   * A child that plays `steps`, one after another.
   *
   * @param {readonly Step[]} steps - The order of its events.
   * @param {Readonly<AbortSignal>} [bound] - The run's bound, as `spawn` is handed it.
   */
  public constructor(steps: readonly Step[], bound?: Readonly<AbortSignal>) {
    super();
    this.bound = bound;
    this.stdin = new Writable({
      write: (_chunk: unknown, _encoding: string, settle: (error?: Readonly<Error>) => void): void => {
        this.pending = settle;
      },
    });
    this.played = this.playFrom(steps, FIRST);
  }

  /** It closes with its status. */
  public closes(): void {
    this.emit('close', EXITED);
  }

  /** It exits with its status. */
  public exits(): void {
    this.emit('exit', EXITED);
  }

  /** It could not start. */
  public failsToStart(): void {
    this.emit('error', new Error('spawn planted ENOENT'));
  }

  /**
   * It is killed at its bound, once the run's bound has aborted: as Node aborts a child by `spawn`'s
   * signal, it emits `error` (an AbortError), then closes on SIGKILL.
   *
   * @returns {Promise<void>} Settles once it has closed.
   */
  public async isKilled(): Promise<void> {
    const { bound } = this;
    if (bound !== undefined && !bound.aborted) {
      await once(bound, 'abort');
    }
    this.emit('error', Object.assign(new Error('The operation was aborted'), { code: 'ABORT_ERR', name: 'AbortError' }));
    this.emit('exit', undefined, 'SIGKILL');
    this.emit('close', undefined, 'SIGKILL');
  }

  /** A signal ends it before its bound, on its own turn (an OOM kill, a kill from outside): no status. */
  public isSignalled(): void {
    this.emit('exit', undefined, 'SIGKILL');
    this.emit('close', undefined, 'SIGKILL');
  }

  /** Its standard input closes, its pending write dropped. */
  public stdinCloses(): void {
    this.stdin.destroy();
  }

  /** Its pending write is handed to the socket. */
  public stdinFinishes(): void {
    this.settle();
  }

  /** Its standard input fails with EPIPE. */
  public stdinBreaks(): void {
    this.fail('EPIPE');
  }

  /** Its standard input fails with ECONNRESET. */
  public stdinResets(): void {
    this.fail('ECONNRESET');
  }

  /**
   * Play the steps from one on, the tick queue turning before each.
   *
   * @param {readonly Step[]} steps - The order of its events.
   * @param {number} index - The step to play now.
   * @returns {Promise<void>} Settles once every step is played.
   */
  private async playFrom(steps: readonly Step[], index: number): Promise<void> {
    const step = steps.at(index);
    if (step === undefined) {
      return;
    }
    await turns(TURNS);
    await this[PLAYS.of(step)]();
    await this.playFrom(steps, index + NEXT);
  }

  /**
   * Settle the pending write, failing it when given a failure.
   *
   * @param {Error} [failure] - Why it fails, if it does.
   */
  private settle(failure?: Readonly<Error>): void {
    const { pending } = this;
    this.pending = undefined;
    pending?.(failure);
  }

  /**
   * Its pending write fails, or its standard input does when none is pending.
   *
   * @param {string} code - The failure's code.
   */
  private fail(code: string): void {
    const failure = new Error(`write ${code}`);
    if (this.pending === undefined) {
      this.stdin.destroy(failure);
    } else {
      this.settle(failure);
    }
  }
}

/** Each measured order, by its name. */
const ORDERS: Readonly<Record<string, readonly Step[]>> = {
  'no-input: finish, exit, close': ['stdin-finish', 'exit', 'close'],
  'no-input: finish, exit, close, stdin close': ['stdin-finish', 'exit', 'close', 'stdin-close'],
  'partial, its remainder in the socket buffer: finish, exit, close, stdin close': ['stdin-finish', 'exit', 'close', 'stdin-close'],
  'partial, its remainder past the socket buffer: EPIPE, exit, stdin close, close': ['stdin-epipe', 'exit', 'stdin-close', 'close'],
  'partial, its remainder past the socket buffer: exit, stdin close, close (no EPIPE)': ['exit', 'stdin-close', 'close'],
  'read: finish, exit, close, stdin close': ['stdin-finish', 'exit', 'close', 'stdin-close'],
  'read: finish, exit, stdin close, close': ['stdin-finish', 'exit', 'stdin-close', 'close'],
  'read: finish, stdin close, exit, close': ['stdin-finish', 'stdin-close', 'exit', 'close'],
  'unread: ECONNRESET, exit, close': ['stdin-econnreset', 'exit', 'close'],
  'unread: EPIPE, exit, close, stdin close': ['stdin-epipe', 'exit', 'close', 'stdin-close'],
  'unread: EPIPE, exit, stdin close, close': ['stdin-epipe', 'exit', 'stdin-close', 'close'],
  'unread: EPIPE, stdin close, exit, close': ['stdin-epipe', 'stdin-close', 'exit', 'close'],
  'unread: a signal before the bound': ['signalled'],
  'unread: exit, close, EPIPE': ['exit', 'close', 'stdin-epipe'],
  'unread: exit, stdin close, close (no EPIPE)': ['exit', 'stdin-close', 'close'],
  'unread: killed at the bound': ['killed'],
  'unstarted: ENOENT': ['enoent'],
};

/**
 * The command that plays an order.
 *
 * @param {string} order - The order's name.
 * @returns {string} The command.
 */
function commandOf(order: string): string {
  return `order:${order}`;
}

/** The orders test's stand-in: each order, by the command that plays it. */
const CHILD_ORDERS: Scripted<readonly Step[]> = new Scripted<readonly Step[]>(
  Object.fromEntries(Object.entries(ORDERS).map(([name, steps]: readonly [string, readonly Step[]]) => [commandOf(name), steps])),
);

/**
 * The child a stood-in `spawn` call starts: the child playing the order its command names.
 *
 * @param {readonly unknown[]} args - The call's arguments, the command first.
 * @returns {PlayedChild} The child.
 */
function played(args: readonly unknown[]): PlayedChild {
  const [command, , options] = args;
  const bound =
    typeof options === 'object' && options !== null && 'signal' in options && options.signal instanceof AbortSignal
      ? options.signal
      : undefined;
  return new PlayedChild(CHILD_ORDERS.answer(typeof command === 'string' ? command : JSON.stringify(command)), bound);
}

export { CHILD_ORDERS, ORDERS, commandOf, played };
