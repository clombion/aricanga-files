/**
 * The tasks of the repository's root `package.json` and the commands of its git hooks, read through
 * the task grammar (`task-grammar.ts`): the locked binaries it admits, read from the root manifest's
 * dependencies and each one's installed `bin`; the commands it refuses; the tool runs a task makes,
 * each forwarded argument composed onto the command pnpm hands it; the computed-config tool runs that
 * name no configuration module; and a planted run's arguments, the task's words with its own
 * configuration file in place of the file the task names.
 */

import type { Forms, Read, Run } from './task-grammar.ts';
import type { Hook, Task } from './config.ts';
import { POC, population } from './scope.ts';
import { composed, readScript } from './task-grammar.ts';
import { object, parsed, repoHooks, tasks } from './config.ts';
import { Accepted } from '#lint-rules/exemptions.ts';
import { ROOT_CONFIG_MODULES } from './config-modules.ts';
import { packageName } from './workspace.ts';
import { present } from './present.ts';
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

/** A computed-config tool run that names no configuration module, or another one, with where it is. */
interface Unnamed {
  readonly where: string;
  readonly tool: string;
  readonly args: readonly string[];
}

/** The computed-config tools, by binary: the module each must name. */
const CONFIG_MODULES: ReadonlyMap<string, string> = new Map(Object.entries(ROOT_CONFIG_MODULES));

/** The root manifest's fields that list its direct dependencies. */
const DEPENDENCY_GROUPS = new Accepted(['dependencies', 'devDependencies']);

/** The flags a computed-config tool reads its configuration file from. */
const CONFIG_FLAGS = new Accepted(['-c', '--config']);

/** The length of an empty list. */
const NONE = 0;

/** The word after a flag: its value; and past a flag's `=`. */
const VALUE = 1;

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
 * The binaries an installed manifest's `bin` field names, as pnpm links them: for a string, the last
 * part of the package's own name (an aliased dependency's key is not its name), else the field's keys.
 *
 * @param {string} key - The dependency's key in the root manifest, the package's name when its manifest names none.
 * @param {Readonly<Record<string, unknown>>} manifest - Its installed manifest.
 * @returns {readonly string[]} The binaries.
 */
function binariesOf(key: string, manifest: Readonly<Record<string, unknown>>): readonly string[] {
  const { bin } = manifest;
  const own = packageName(manifest['name'], `node_modules/${key}/package.json`) ?? key;
  if (bin === undefined) {
    return [];
  }
  return typeof bin === 'string' ? [own.replace(/^.*\//u, '')] : Object.keys(object(bin, `${own}'s bin`));
}

/**
 * The locked binaries: each binary the root manifest's direct dependencies install, read from each
 * one's installed manifest.
 *
 * @returns {Promise<ReadonlySet<string>>} The binaries.
 */
async function lockedBinaries(): Promise<ReadonlySet<string>> {
  const held = await population();
  const named = Object.entries(held.rootManifest)
    .filter(([field]: readonly [string, unknown]) => DEPENDENCY_GROUPS.has(field))
    .flatMap(([field, group]: readonly [string, unknown]) => Object.keys(object(group, field)));
  const found = await Promise.all(
    named.map(async (name) => {
      const manifest = object(parsed(await textOf(`node_modules/${name}/package.json`), `${name}'s manifest`), name);
      return binariesOf(name, manifest);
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
 * The tool runs of a script, each forwarded argument composed as pnpm runs it: a `pnpm run <task>`
 * with arguments reads the task's script with them appended, so they reach its last command.
 *
 * @param {string} script - The script.
 * @param {Grammar} grammar - Every task, and the forms.
 * @param {ReadonlySet<string>} seen - The tasks already composed on this path.
 * @returns {readonly ToolRun[]} Each tool run, in order.
 */
function toolRunsOf(script: string, grammar: Grammar, seen: ReadonlySet<string> = new Set()): readonly ToolRun[] {
  return readScript(script, grammar.forms).flatMap((read: Read): readonly ToolRun[] => {
    if (read.kind === 'tool') {
      return [read];
    }
    if (read.kind !== 'task' || read.args.length === NONE || seen.has(read.task)) {
      return [];
    }
    const task = grammar.every.get(read.task);
    return task === undefined ? [] : toolRunsOf(composed(task.script, read.args), grammar, new Set([...seen, read.task]));
  });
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
 * The configuration files a tool run names: each value of a configuration flag, as `-c x` or `-c=x`.
 *
 * @param {readonly string[]} args - The run's arguments.
 * @returns {readonly string[]} The files it names, in order.
 */
function configsNamed(args: readonly string[]): readonly string[] {
  return args.flatMap((word, index) => {
    const flag = [...CONFIG_FLAGS].find((candidate) => word === candidate || word.startsWith(`${candidate}=`));
    if (flag === undefined) {
      return [];
    }
    return word === flag ? [args[index + VALUE] ?? ''] : [word.slice(flag.length + VALUE)];
  });
}

/**
 * The computed-config tool runs that do not name the tool's configuration module, and no other file:
 * read through the grammar, forwarded arguments composed onto the command they reach.
 *
 * @param {readonly Source[]} sources - The scripts.
 * @param {Grammar} grammar - Every task, and the forms.
 * @returns {readonly Unnamed[]} Each such run, with where it is.
 */
function unnamedRuns(sources: readonly Source[], grammar: Grammar): readonly Unnamed[] {
  return sources.flatMap((source) =>
    toolRunsOf(source.script, grammar).flatMap((run): readonly Unnamed[] => {
      const module = CONFIG_MODULES.get(run.tool);
      const named = configsNamed(run.args);
      const names = module === undefined || (named.includes(module) && named.every((file) => file === module));
      return names ? [] : [{ args: run.args, tool: run.tool, where: source.where }];
    }),
  );
}

/**
 * A tool's arguments with the value of one flag replaced, written `flag value` or `flag=value`: a
 * planted run makes the task's invocation with its own configuration file.
 *
 * @param {readonly string[]} args - The task's arguments.
 * @param {string} flag - The flag whose value is replaced.
 * @param {string} value - The value in its place.
 * @returns {readonly string[]} The arguments.
 */
function substituted(args: readonly string[], flag: string, value: string): readonly string[] {
  const before = ['', ...args];
  return args.map((word, index) => {
    if (before[index] === flag) {
      return value;
    }
    return word.startsWith(`${flag}=`) ? `${flag}=${value}` : word;
  });
}

export {
  binariesOf,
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
  unnamedRuns,
};
export type { Unnamed };
