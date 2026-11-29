/**
 * The tasks of the repository's root `package.json` and the commands of its git hooks, read through
 * the task grammar (`task-grammar.ts`): the locked binaries it admits, read from the root manifest's
 * dependencies and each one's installed `bin`; the commands it refuses; the tool runs a task makes;
 * and a planted run's arguments, the task's words with its own configuration file in place of the
 * one the task names.
 */

import type { Forms, Read, Run } from './task-grammar.ts';
import type { Hook, Task } from './config.ts';
import { POC, population } from './scope.ts';
import { object, parsed, repoHooks, tasks } from './config.ts';
import { present } from './present.ts';
import { readScript } from './task-grammar.ts';
import { textOf } from './source-files.ts';

/** A tool the grammar reads a run of, with its arguments. */
type ToolRun = Extract<Run, { readonly kind: 'tool' }>;

/** A script the grammar reads: a task's, by its name, or a hook command's, by `<hook>.<id>`. */
interface Source {
  readonly where: string;
  readonly script: string;
}

/** What the grammar reads scripts against: every task, by name, and the forms. */
interface Grammar {
  readonly every: ReadonlyMap<string, Task>;
  readonly forms: Forms;
}

/** A scoped name's last part: the binary a string `bin` names. */
const LAST = -1;

/**
 * The tasks of the repository's root `package.json`.
 *
 * @returns {Promise<ReadonlyMap<string, Task>>} Each task, by name.
 */
async function repoTasks(): Promise<ReadonlyMap<string, Task>> {
  const held = await population();
  return tasks(held.rootManifest);
}

/**
 * The binaries an installed manifest's `bin` field names: its own name's last part for a string, else its keys.
 *
 * @param {string} name - The package's name.
 * @param {unknown} bin - Its `bin` field.
 * @returns {readonly string[]} The binaries.
 */
function binariesOf(name: string, bin: unknown): readonly string[] {
  if (bin === undefined) {
    return [];
  }
  return typeof bin === 'string' ? [name.split('/').at(LAST) ?? name] : Object.keys(object(bin, `${name}'s bin`));
}

/**
 * The locked binaries: each binary the root manifest's direct dependencies install, read from each
 * one's installed manifest.
 *
 * @returns {Promise<ReadonlySet<string>>} The binaries.
 */
async function lockedBinaries(): Promise<ReadonlySet<string>> {
  const held = await population();
  const named = ['dependencies', 'devDependencies'].flatMap((group) =>
    Object.hasOwn(held.rootManifest, group) ? Object.keys(object(held.rootManifest[group], group)) : [],
  );
  const found = await Promise.all(
    named.map(async (name) => {
      const manifest = object(parsed(await textOf(`node_modules/${name}/package.json`), `${name}'s manifest`), name);
      return binariesOf(name, manifest['bin']);
    }),
  );
  return new Set(found.flat());
}

/**
 * What the repository's grammar reads a script against: its tasks, its locked binaries and the POC's paths.
 *
 * @returns {Promise<Grammar>} The grammar.
 */
async function repoGrammar(): Promise<Grammar> {
  const [every, bins] = await Promise.all([repoTasks(), lockedBinaries()]);
  return { every, forms: { bins, poc: (script) => POC.starts(script) } };
}

/**
 * The scripts the grammar reads: every task's, by its name, and every hook command's.
 *
 * @param {ReadonlyMap<string, Task>} every - Every task, by name.
 * @param {readonly Hook[]} hooks - Every hook command.
 * @returns {readonly Source[]} Each script, with where it is.
 */
function sourcesOf(every: ReadonlyMap<string, Task>, hooks: readonly Hook[] = []): readonly Source[] {
  return [
    ...[...every.values()].map((task) => ({ script: task.script, where: task.name })),
    ...hooks.map((hook) => ({ script: hook.run, where: `${hook.hook}.${hook.id}` })),
  ];
}

/**
 * The repository's scripts: every task's and every hook command's.
 *
 * @returns {Promise<readonly Source[]>} Each script, with where it is.
 */
async function repoSources(): Promise<readonly Source[]> {
  const [every, hooks] = await Promise.all([repoTasks(), repoHooks()]);
  return sourcesOf(every, hooks);
}

/**
 * What breaks the task grammar: each command no form reads, and each `pnpm run` of a task the manifest lacks.
 *
 * @param {readonly Source[]} sources - The scripts.
 * @param {Grammar} grammar - Every task, and the forms.
 * @returns {readonly string[]} One problem per command, naming where it is.
 */
function grammarProblems(sources: readonly Source[], grammar: Grammar): readonly string[] {
  return sources.flatMap((source) =>
    readScript(source.script, grammar.forms).flatMap((read: Read): readonly string[] => {
      if (read.kind === 'refused') {
        return [`${source.where}: ${read.command}: ${read.reason}`];
      }
      return read.kind === 'task' && !grammar.every.has(read.task) ? [`${source.where}: runs no task named ${read.task}`] : [];
    }),
  );
}

/**
 * The tool runs of a script, read through the grammar.
 *
 * @param {string} script - The script.
 * @param {Grammar} grammar - Every task, and the forms.
 * @returns {readonly ToolRun[]} Each tool run, in order.
 */
function toolRunsOf(script: string, grammar: Grammar): readonly ToolRun[] {
  return readScript(script, grammar.forms).flatMap((read: Read): readonly ToolRun[] => (read.kind === 'tool' ? [read] : []));
}

/**
 * The invocations of a tool among some scripts' tool runs.
 *
 * @param {readonly ToolRun[]} runs - The tool runs.
 * @param {string} tool - The tool's binary.
 * @returns {readonly (readonly string[])[]} Each invocation's arguments, in order.
 */
function runsOf(runs: readonly ToolRun[], tool: string): readonly (readonly string[])[] {
  return runs.filter((run) => run.tool === tool).map((run) => run.args);
}

/**
 * The invocations of a tool a task makes, read through the grammar.
 *
 * @param {string} task - The task's name.
 * @param {string} tool - The tool's binary.
 * @returns {Promise<readonly (readonly string[])[]>} Each invocation's arguments, in the task's order.
 */
async function toolRuns(task: string, tool: string): Promise<readonly (readonly string[])[]> {
  const grammar = await repoGrammar();
  const { script } = present(grammar.every.get(task), `the ${task} task`);
  return runsOf(toolRunsOf(script, grammar), tool);
}

/**
 * The first invocation of a tool a task makes (`toolRuns`), refused when it makes none.
 *
 * @param {string} task - The task's name.
 * @param {string} tool - The tool's binary.
 * @returns {Promise<readonly string[]>} Its arguments.
 */
async function toolRun(task: string, tool: string): Promise<readonly string[]> {
  const [run] = await toolRuns(task, tool);
  return present(run, `the ${tool} command of the ${task} task`);
}

/**
 * A tool's arguments with the value of one flag replaced: a planted run makes the task's invocation
 * with its own configuration file.
 *
 * @param {readonly string[]} args - The task's arguments.
 * @param {string} flag - The flag whose value is replaced.
 * @param {string} value - The value in its place.
 * @returns {readonly string[]} The arguments.
 */
function substituted(args: readonly string[], flag: string, value: string): readonly string[] {
  const before = ['', ...args];
  return args.map((word, index) => (before[index] === flag ? value : word));
}

export {
  grammarProblems,
  lockedBinaries,
  repoGrammar,
  repoSources,
  repoTasks,
  runsOf,
  sourcesOf,
  substituted,
  toolRun,
  toolRuns,
  toolRunsOf,
};
export type { ToolRun };
