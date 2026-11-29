/**
 * Runs the project's locked tools, bounded, on the repository or on a planted project (a throwaway tree holding
 * copies of its configuration). Its `toolOutcome` makes it the one module of the harness that names a locked binary's path;
 * no other runs one (the spawn check, `spawns.scan.ts`). Every run is untied from this one (`isolatedEnv`);
 * `tool`, `whole` and a project's `tool` and `run` read it whole (`ranWhole`), the others keep how it ended.
 */

import { EXIT_CLEAN, EXIT_FINDINGS } from './exit-status.ts';
import type { Finished, Outcome } from './process.ts';
import { REPO_ROOT, fromRoot } from './paths.ts';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { environment, run } from './process.ts';
import type { Expected } from './ran-whole.ts';
import { Prefixes } from '#lint-rules/exemptions.ts';
import { ToolError } from './tool-error.ts';
import { byKind } from './by-kind.ts';
import path from 'node:path';
import { ranWhole } from './ran-whole.ts';
import { tmpdir } from 'node:os';

/** The bound on one tool run from a check. */
const TIMEOUT_MS = 300_000;

/** The variables that tie a child run to this one. */
const TIED_PREFIXES = new Prefixes(['VITEST', 'NODE_V8_COVERAGE']);

/** Where a tool runs, what it reads, and the variables it is given beside this run's untied environment. */
interface ToolOptions {
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly input?: string;
}

/** Where a command runs, what it reads, and its bound; the bound defaults to a tool run's. */
interface OutcomeOptions extends ToolOptions {
  readonly timeoutMs?: number;
}

/**
 * What a check expects of a run that exits clean: `read`'s reading of its words.
 *
 * @param {(done: Finished) => Promise<Reading> | Reading} read - The reading of the finished run's words.
 * @returns {Expected<Reading>} The expectation.
 */
function clean<Reading>(read: (done: Finished) => Promise<Reading> | Reading): Expected<Reading> {
  return { read, statuses: [EXIT_CLEAN] };
}

/**
 * What a check expects of a run that exits clean or with findings: `read`'s reading of its words.
 *
 * @param {(done: Finished) => Promise<Reading> | Reading} read - The reading of the finished run's words.
 * @returns {Expected<Reading>} The expectation.
 */
function findings<Reading>(read: (done: Finished) => Promise<Reading> | Reading): Expected<Reading> {
  return { read, statuses: [EXIT_CLEAN, EXIT_FINDINGS] };
}

/** A run that exits clean, read as it finished. */
const SUCCEEDS: Expected<Finished> = clean((done) => done);

/** Where a run read whole runs, what it reads, and what it is expected to end with (`ranWhole`). */
interface WholeOptions<Reading> extends ToolOptions {
  readonly expected: Expected<Reading>;
}

/** What a planted project holds besides its plants. */
interface ProjectOptions {
  /** Repository files and directories copied into the project. */
  readonly copies?: readonly string[];
  /** Whether the project links the repository's `node_modules`; it does unless told not to. */
  readonly linkModules?: boolean;
}

/**
 * This process's environment with some variables added or overridden, less every variable that ties a
 * child run to this one, an added one included: a run through tools.ts is untied whatever it is handed.
 *
 * @param {Readonly<Record<string, string>>} extra - Variables to add or override.
 * @returns {Record<string, string>} The environment for a child run.
 */
function isolatedEnv(extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ ...environment(), ...extra }).filter(([name]: readonly [string, string]) => !TIED_PREFIXES.starts(name)),
  );
}

/**
 * Run a command to its end or its bound, keeping how it ended.
 *
 * @param {readonly string[]} argv - The command and its arguments.
 * @param {OutcomeOptions} options - Where it runs, what it reads, its bound, and variables added to `isolatedEnv()`.
 * @returns {Promise<Outcome>} How it ended.
 */
async function outcomeOf(argv: readonly string[], options: OutcomeOptions): Promise<Outcome> {
  const ended = await run(argv, { timeoutMs: TIMEOUT_MS, ...options, env: isolatedEnv(options.env) });
  return ended;
}

/**
 * Run every command at once, each bounded on its own, keeping how each ended.
 *
 * @param {readonly (readonly string[])[]} argvs - The commands and their arguments.
 * @param {OutcomeOptions} options - Where they run, what they read and each one's bound.
 * @returns {Promise<readonly Outcome[]>} How each ended, in the order given.
 */
async function outcomesOf(argvs: readonly (readonly string[])[], options: OutcomeOptions): Promise<readonly Outcome[]> {
  const ended = await Promise.all(
    argvs.map(async (argv) => {
      const one = await outcomeOf(argv, options);
      return one;
    }),
  );
  return ended;
}

/**
 * Run a tool to its end, throwing how it ended if it did not finish (signalled, timed out, not started).
 *
 * @param {readonly string[]} argv - The command and its arguments.
 * @param {ToolOptions} options - Where it runs, what it reads, and variables added to `isolatedEnv()`.
 * @returns {Promise<Finished>} The finished run.
 */
async function finished(argv: readonly string[], options: ToolOptions): Promise<Finished> {
  const ended = await outcomeOf(argv, options);
  const unfinished = (stopped: Outcome): never => {
    throw new ToolError(`${argv.join(' ')} did not finish: ${JSON.stringify(stopped)}`);
  };
  return byKind(ended, {
    finished: (done) => done,
    'not-started': unfinished,
    signalled: unfinished,
    'timed-out': unfinished,
  });
}

/**
 * Run a locked tool by its binary's name, keeping how it ended: `tool` reads it whole, and the scripts'
 * reports read the whole outcome.
 *
 * @param {string} name - The tool's binary name.
 * @param {readonly string[]} args - Its arguments.
 * @param {OutcomeOptions} options - Where it runs, what it reads, its bound, and variables added to `isolatedEnv()`.
 * @returns {Promise<Outcome>} How it ended.
 */
async function toolOutcome(name: string, args: readonly string[], options: OutcomeOptions): Promise<Outcome> {
  const ended = await outcomeOf([fromRoot('node_modules', '.bin', name), ...args], options);
  return ended;
}

/**
 * Run a command to its end or its bound, and read it whole (`ranWhole`).
 *
 * @param {readonly string[]} argv - The command and its arguments.
 * @param {WholeOptions<Reading>} options - Where it runs, what it reads, the variables added to `isolatedEnv()`, and what it is expected to end with.
 * @returns {Promise<Reading>} The reading.
 */
async function whole<Reading>(argv: readonly string[], options: WholeOptions<Reading>): Promise<Reading> {
  const reading = await ranWhole(await outcomeOf(argv, options), options.expected);
  return reading;
}

/**
 * Run a locked tool to its end or its bound, and read it whole (`ranWhole`).
 *
 * @param {string} name - The tool's binary name.
 * @param {readonly string[]} args - Its arguments.
 * @param {WholeOptions<Reading>} options - Where it runs, what it reads, the variables added to `isolatedEnv()`, and what it is expected to end with.
 * @returns {Promise<Reading>} The reading.
 */
async function tool<Reading>(name: string, args: readonly string[], options: WholeOptions<Reading>): Promise<Reading> {
  const reading = await ranWhole(await toolOutcome(name, args, options), options.expected);
  return reading;
}

/**
 * A planted project: a temporary directory with copies of the named repository files and a link to
 * the repository's `node_modules`, so its tools resolve exactly as the gate's do.
 */
class Project {
  public readonly root: string;

  /**
   * Hold a planted project's directory; `Project.create` makes one.
   *
   * @param {string} root - The project's directory.
   */
  private constructor(root: string) {
    this.root = root;
  }

  /**
   * Make a planted project.
   *
   * @param {ProjectOptions} options - What it copies and whether it links `node_modules`.
   * @returns {Promise<Project>} The project.
   */
  public static async create(options: ProjectOptions = {}): Promise<Project> {
    const root = await mkdtemp(path.join(tmpdir(), 'harness-plant-'));
    if (options.linkModules ?? true) {
      await symlink(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    }
    await Promise.all(
      (options.copies ?? []).map(async (copied) => {
        await mkdir(path.dirname(path.join(root, copied)), { recursive: true });
        await cp(path.join(REPO_ROOT, copied), path.join(root, copied), { recursive: true });
      }),
    );
    return new Project(root);
  }

  /**
   * Read a file of the planted project.
   *
   * @param {string} file - The file's path in the project.
   * @returns {Promise<string>} Its text.
   */
  public async read(file: string): Promise<string> {
    const text = await readFile(path.join(this.root, file), 'utf8');
    return text;
  }

  /**
   * Write a file of the planted project.
   *
   * @param {string} file - The file's path in the project.
   * @param {string} text - Its text.
   * @returns {Promise<string>} The file's absolute path.
   */
  public async write(file: string, text: string): Promise<string> {
    const target = path.join(this.root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, text, 'utf8');
    return target;
  }

  /**
   * Write several files of the planted project at once.
   *
   * @param {Iterable<readonly [string, string]>} files - Each file's path in the project and its text.
   * @returns {Promise<void>} Settles once every file is written.
   */
  public async writeAll(files: Iterable<readonly [string, string]>): Promise<void> {
    await Promise.all(
      [...files].map(async ([file, text]: readonly [string, string]) => {
        await this.write(file, text);
      }),
    );
  }

  /**
   * Run a locked tool of the repository in the planted project, read whole (`ranWhole`).
   *
   * @param {Expected<Reading>} expected - The statuses it may finish with, and the reading of its words.
   * @param {string} name - The tool's binary name.
   * @param {readonly string[]} args - Its arguments.
   * @returns {Promise<Reading>} The reading.
   */
  public async tool<Reading>(expected: Expected<Reading>, name: string, ...args: readonly string[]): Promise<Reading> {
    const reading = await tool(name, args, { cwd: this.root, expected });
    return reading;
  }

  /**
   * Run a command in the planted project, read whole (`ranWhole`).
   *
   * @param {Expected<Reading>} expected - The statuses it may finish with, and the reading of its words.
   * @param {readonly string[]} argv - The command and its arguments.
   * @returns {Promise<Reading>} The reading.
   */
  public async run<Reading>(expected: Expected<Reading>, ...argv: readonly string[]): Promise<Reading> {
    const reading = await whole(argv, { cwd: this.root, expected });
    return reading;
  }

  /**
   * Run a command in the planted project with `input` on its standard input, read whole (`ranWhole`).
   *
   * @param {Expected<Reading>} expected - The statuses it may finish with, and the reading of its words.
   * @param {string} input - The command's standard input.
   * @param {readonly string[]} argv - The command and its arguments.
   * @returns {Promise<Reading>} The reading.
   */
  public async runWithInput<Reading>(expected: Expected<Reading>, input: string, ...argv: readonly string[]): Promise<Reading> {
    const reading = await whole(argv, { cwd: this.root, expected, input });
    return reading;
  }

  /**
   * Delete the planted project.
   *
   * @returns {Promise<void>} Settles once it is deleted.
   */
  public async remove(): Promise<void> {
    await rm(this.root, { force: true, recursive: true });
  }
}

export { ToolError } from './tool-error.ts';
export { clean, findings, finished, outcomeOf, outcomesOf, Project, SUCCEEDS, tool, toolOutcome, whole };
