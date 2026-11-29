/** Runs jscpd once, with every flag stated here, and reads its JSON report. */

import { JSCPD_FORMATS, isFile } from './source-files.ts';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { Outcome } from './process.ts';
import type { Run } from './dupes-report.ts';
import { Vocabulary } from '#lint-rules/exemptions.ts';
import { byKind } from './by-kind.ts';
import { noReport } from './dupes-report.ts';
import { parsed } from './config.ts';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { toolOutcome } from './tools.ts';

/** What a scan covers: the checkout it runs in, the roots jscpd reads, and the files it must have scanned. */
interface Target {
  readonly root: string;
  readonly roots: readonly string[];
  readonly listed: readonly string[];
}

/** The runner jscpd is started through; the scan takes it so a check can plant an outcome. */
type Runner = (argv: readonly string[], cwd: string) => Promise<Outcome>;

const MAX_SIZE_MB = 100;
const TIMEOUT_MS = 300_000;

/** The bytes in jscpd's megabyte, a mebibyte. */
const BYTES_PER_MB = 1_048_576;

/** Jscpd's `--max-size` in bytes. */
const MAX_SIZE: number = MAX_SIZE_MB * BYTES_PER_MB;

const COMMON: readonly string[] = [
  '--format',
  JSCPD_FORMATS.words.map((kind) => JSCPD_FORMATS.of(kind)).join(','),
  '--max-size',
  `${MAX_SIZE_MB}mb`,
  '--absolute',
  '--fail-on-empty',
  '--reporters',
  'json',
  '--summary',
  '--summary-top',
  '1000000',
  '--no-colors',
];

/** A jscpd run's facts: its flags, whether it checks that jscpd scanned every listed file, and whether it keeps a clone whose two copies are in one file. */
interface RunFacts {
  readonly flags: readonly string[];
  readonly coverage: boolean;
  readonly sameFile: boolean;
}

/**
 * The jscpd runs, each with its facts. `scan` runs them concurrently, so their order means nothing: it
 * only decides the order their problems print in, and is the record's key order, which `sort-keys` keeps.
 */
const RUNS: Vocabulary<Readonly<Record<Run, RunFacts>>> = new Vocabulary<Readonly<Record<Run, RunFacts>>>({
  'cross-file': { coverage: false, flags: ['--min-lines', '5', '--min-tokens', '30'], sameFile: false },
  exact: { coverage: true, flags: ['--min-lines', '5', '--min-tokens', '50'], sameFile: true },
});

/**
 * The jscpd command line of one run: the run's flags, the common flags, the report folder, the roots.
 *
 * @param {readonly string[]} flags - The run's flags.
 * @param {readonly string[]} roots - The roots jscpd reads.
 * @param {string} output - The report folder.
 * @returns {readonly string[]} The command and its arguments.
 */
function command(flags: readonly string[], roots: readonly string[], output: string): readonly string[] {
  return ['jscpd', ...flags, ...COMMON, '--output', output, ...roots];
}

/** The report jscpd writes into its output folder. */
const REPORT = 'jscpd-report.json';

/**
 * Start jscpd through the harness's runner of locked tools, in an environment untied from this run.
 *
 * @param {readonly string[]} argv - The tool's binary name and its arguments.
 * @param {string} cwd - Where it runs.
 * @returns {Promise<Outcome>} How it ended.
 */
async function defaultRunner(argv: readonly string[], cwd: string): Promise<Outcome> {
  const [name = '', ...args] = argv;
  const ended = await toolOutcome(name, args, { cwd, timeoutMs: TIMEOUT_MS });
  return ended;
}

/** What one jscpd run gave: its parsed report, or the reason it gave none. */
type Reported = { readonly kind: 'report'; readonly report: unknown } | { readonly kind: 'none'; readonly reason: string };

/**
 * What a jscpd run gave, read by its kind: its report, or the reason it gave none.
 *
 * @param {Reported} reported - What the run gave.
 * @param {(report: unknown) => Result} report - Reads the parsed report.
 * @param {(reason: string) => Result} none - Reads why there is no report.
 * @returns {Result} The answer of the arm of its kind.
 */
function onReported<Result>(reported: Reported, report: (report: unknown) => Result, none: (reason: string) => Result): Result {
  return byKind(reported, { none: (given) => none(given.reason), report: (given) => report(given.report) });
}

/**
 * Run jscpd once.
 *
 * @param {readonly string[]} flags - The run's flags.
 * @param {Readonly<Pick<Target, 'root' | 'roots'>>} target - The checkout and the roots jscpd reads.
 * @param {Runner} runner - How jscpd is started.
 * @returns {Promise<Reported>} The parsed report, or the reason it gave none.
 */
async function reportOf(
  flags: readonly string[],
  target: Readonly<Pick<Target, 'root' | 'roots'>>,
  runner: Runner = defaultRunner,
): Promise<Reported> {
  const folder = await mkdtemp(path.join(tmpdir(), 'jscpd-'));
  try {
    const outcome = await runner(command(flags, target.roots, folder), target.root);
    const written = await isFile(folder, REPORT);
    const reason = noReport(outcome, written);
    if (reason !== undefined) {
      return { kind: 'none', reason };
    }
    return { kind: 'report', report: parsed(await readFile(path.join(folder, REPORT), 'utf8'), "jscpd's report") };
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

export { COMMON, MAX_SIZE, onReported, reportOf, RUNS };
export type { Reported, RunFacts, Runner, Target };
