/**
 * A run a check reads, read whole: it finished, with a status the check expects, and the check's
 * reading of its words read them; else the refusal names the command, how it ended and the tool's
 * words on both streams. A tool that could not do its work is refused wherever its reading tells
 * that run from a finding (a configuration oxlint could not build exits 1 as findings do, its words
 * on stdout and no report). tools.ts reads every run made through `tool`, `whole`, a project's
 * `tool`, `run` and `runWithInput` through it. A run a signal ended is refused naming its signal,
 * with its words; one that outlived its bound, naming the bound.
 */

import type { Finished, Outcome } from './process.ts';
import { ToolError } from './tool-error.ts';
import { byKind } from './by-kind.ts';

/**
 * What a check expects of a run it reads: the statuses it may finish with, and the reading of its
 * words, which throws on words it does not read as the tool's own (a report it cannot parse, a
 * failing status with no finding named).
 */
interface Expected<Reading> {
  readonly statuses: readonly number[];
  readonly read: (done: Finished) => Promise<Reading> | Reading;
}

/**
 * A run's words on both streams, as a refusal shows them: a finished run's, or one a signal ended.
 *
 * @param {Readonly<Pick<Finished, 'stderr' | 'stdout'>>} done - The run.
 * @returns {string} Its words.
 */
function wordsOf(done: Readonly<Pick<Finished, 'stderr' | 'stdout'>>): string {
  return `\nits stdout:\n${done.stdout}\nits stderr:\n${done.stderr}`;
}

/**
 * A finished run read whole: its status one `expected` names, and `expected`'s reading of its words.
 *
 * @param {Finished} done - The run.
 * @param {Expected<Reading>} expected - The statuses it may finish with, and the reading of its words.
 * @returns {Promise<Reading>} The reading.
 */
async function readWhole<Reading>(done: Finished, expected: Expected<Reading>): Promise<Reading> {
  const command = done.argv.join(' ');
  if (!expected.statuses.includes(done.status)) {
    throw new ToolError(`${command} finished with status ${String(done.status)}, not ${expected.statuses.join(' or ')}${wordsOf(done)}`);
  }
  try {
    const reading = await expected.read(done);
    return reading;
  } catch (error: unknown) {
    throw new ToolError(`${command} finished with words its reader refuses (${String(error)})${wordsOf(done)}`, { cause: error });
  }
}

/**
 * A run read whole: it finished, with a status `expected` names, and `expected`'s reading of its
 * words; else a `ToolError` naming the command, how it ended and, where it finished, its words on
 * both streams.
 *
 * @param {Outcome} outcome - How the run ended.
 * @param {Expected<Reading>} expected - The statuses it may finish with, and the reading of its words.
 * @returns {Promise<Reading>} The reading.
 */
async function ranWhole<Reading>(outcome: Outcome, expected: Expected<Reading>): Promise<Reading> {
  const command = outcome.argv.join(' ');
  const reading = await byKind<Outcome, Outcome['kind'], Promise<Reading>>(outcome, {
    finished: async (done) => {
      const read = await readWhole(done, expected);
      return read;
    },
    'not-started': (stopped) => {
      throw new ToolError(`${command} ended not-started: ${stopped.reason}`);
    },
    signalled: (stopped) => {
      throw new ToolError(`${command} ended signalled by ${stopped.signal}${wordsOf(stopped)}`);
    },
    'timed-out': (stopped) => {
      throw new ToolError(`${command} ended timed-out: it outlived its bound of ${String(stopped.timeoutMs)} ms`);
    },
  });
  return reading;
}

export { ranWhole };
export type { Expected };
