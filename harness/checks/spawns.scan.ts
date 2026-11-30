/**
 * The scan of the spawn check: every place a module other than `tools.ts` runs a locked binary
 * itself, keyed on the task grammar's locked binaries (`lockedBinaries`). It reads each module's
 * syntax tree for a `.bin` path written or joined by hand (a substituted template's literal parts
 * included); a command handed to a runner (`run`, `finished`, `outcomeOf`, `whole`, a child-process
 * call, a project's `run` or `runWithInput`, past the expectation and input they take first) whose
 * leading literal words the task grammar reads (`runOfWords`) as a locked
 * binary's run, or as a refused command that runs one wrapped or by a path of its own (`pnpm exec`,
 * `npx`, `node` of an installed entry, an absolute path), as in a task; and a command handed to
 * process.ts' `run` whose first word is no literal, which may be any binary, resolved or not; and a
 * dynamic `import()` of process.ts, which hands its runner over where the lint's refusal of an import
 * of `run` (`import-boundaries.ts`) does not read, or of a specifier that is no literal (a name, a
 * joined path), which may be process.ts: in the harness's code an `import()` names its module by a
 * literal, as the whole chain holds a production module's (`chain-forms.ts`); and, in a check, a
 * dynamic `import()` of tools.ts, which hands over `toolOutcome`, the scripts' run, where the lint's
 * refusal of it to the checks does not read.
 */

import type { CallExpression, Node, SourceFile } from 'typescript/unstable/ast';
import { HARNESS_CHECKS, HARNESS_LIB } from '#lib/test-globs.ts';
import { boundArrays, commandWords, literal, wordsProblem } from './spawns.words.ts';
import { chain, importsFrom, nodes, parse } from '#lib/ts-source.ts';
import { isCallExpression, isTemplateExpression } from 'typescript/unstable/ast/is';
import { Accepted } from '#lint-rules/exemptions.ts';
import { SyntaxKind } from 'typescript/unstable/ast';
import { harnessModules } from '#lib/holders.ts';
import { lockedBinaries } from '#lib/repo-tasks.ts';
import { population } from '#lib/scope.ts';
import { textsOf } from '#lib/source-files.ts';

/** The module that spawns every locked binary. */
const OWNER = `${HARNESS_LIB}tools.ts`;

/** The calls that start a command given as their first argument, by their last name. */
const RUNNERS = new Accepted([
  'run',
  'finished',
  'outcomeOf',
  'outcomesOf',
  'whole',
  'runWithInput',
  'spawn',
  'spawnSync',
  'exec',
  'execSync',
  'execFile',
  'execFileSync',
  'fork',
]);

/** process.ts' runner, by the name it exports: it starts any command it is handed. */
const RAW_RUNNERS = new Accepted(['run']);

/** process.ts' file name, the last segment of every specifier that names it. */
const PROCESS_FILE = 'process.ts';

/** tools.ts' file name, the last segment of every specifier that names it. */
const TOOLS_FILE = 'tools.ts';

/** The specifiers process.ts is imported by. */
const PROCESS = new Accepted(['./process.ts', '#lib/process.ts']);

/** A `.bin` path, written whole or a part joined: a string that is a path, absolute or not, holding a `.bin` directory. */
const BIN_PATH = /^\/?(?:[\w@.-]+\/)*\.bin(?:\/[\w@.-]+)*$/u;

/** The index of an `import()`'s specifier among its arguments. */
const FIRST_ARGUMENT = 0;

/** The difference between TypeScript's 0-based lines and a reader's 1-based ones. */
const LINE_BASE = 1;

/**
 * Whether a node is a template a literal part of which is a `.bin` path, whatever it substitutes.
 *
 * @param {Node} node - The node.
 * @returns {boolean} Whether it is.
 */
function joinsBin(node: Node): boolean {
  return (
    isTemplateExpression(node) &&
    [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].some((part) => BIN_PATH.test(part))
  );
}

/** What the scan reads a module's calls against: process.ts' runner's local names, the module's bound arrays, the locked binaries. */
interface Reading {
  readonly raw: ReadonlySet<string>;
  readonly arrays: ReadonlyMap<string, Node>;
  readonly bins: ReadonlySet<string>;
}

/**
 * What a runner's call does that only tools.ts may, or undefined.
 *
 * @param {CallExpression} call - The call.
 * @param {Reading} reading - process.ts' runner's local names, the module's bound arrays and the locked binaries.
 * @returns {string | undefined} The problem.
 */
function callProblem(call: CallExpression, reading: Reading): string | undefined {
  const names = chain(call.expression) ?? [];
  const name = names.at(-LINE_BASE) ?? '';
  const isRaw = names.length === LINE_BASE && reading.raw.has(name);
  if (!isRaw && !RUNNERS.has(name)) {
    return undefined;
  }
  const command = commandWords(call, reading.arrays);
  if (command.kind !== 'words') {
    return isRaw && command.kind === 'unread'
      ? "hands process.ts' run a command whose first word is no literal: run it through tools.ts"
      : undefined;
  }
  return wordsProblem(command.words, reading.bins);
}

/**
 * The local names a module imports process.ts' runner by.
 *
 * @param {SourceFile} file - The module.
 * @param {string} module - The specifier.
 * @returns {readonly string[]} The local names bound to its runners.
 */
function importsOf(file: SourceFile, module: string): readonly string[] {
  return [...importsFrom(file, module)].flatMap(([local, imported]: readonly [string, string]) =>
    RAW_RUNNERS.has(imported) ? [local] : [],
  );
}

/**
 * What a dynamic `import()` hands over that the lint does not read: process.ts, by any specifier
 * naming it; tools.ts, in a check, whose `toolOutcome` the lint refuses to the checks; or a module the
 * scan cannot name, its specifier no literal; undefined for any other call.
 *
 * @param {CallExpression} call - The call.
 * @param {string} path - The importing module's path.
 * @returns {string | undefined} The problem, or undefined.
 */
function importProblem(call: CallExpression, path: string): string | undefined {
  if (call.expression.kind !== SyntaxKind.ImportKeyword) {
    return undefined;
  }
  const specifier = literal(call.arguments[FIRST_ARGUMENT]);
  if (specifier === undefined) {
    return 'imports a module by a specifier that is no literal, which may be process.ts: name the module by a literal';
  }
  const file = specifier.split('/').at(-LINE_BASE);
  if (file === TOOLS_FILE && path.startsWith(HARNESS_CHECKS)) {
    return "imports tools.ts dynamically in a check, which hands over toolOutcome, the scripts' run: import tool, whole or Project by name";
  }
  return file === PROCESS_FILE ? 'imports process.ts dynamically: run a command through tools.ts' : undefined;
}

/**
 * Each place a module runs a locked binary itself, as `path:line: problem`.
 *
 * @param {string} path - The module's path.
 * @param {string} text - Its text.
 * @param {ReadonlySet<string>} bins - The locked binaries.
 * @returns {readonly string[]} The problems, in the module's order.
 */
function spawnsIn(path: string, text: string, bins: ReadonlySet<string>): readonly string[] {
  if (path === OWNER) {
    return [];
  }
  const file: SourceFile = parse(path, text);
  const reading: Reading = { arrays: boundArrays(file), bins, raw: new Set([...PROCESS].flatMap((module) => importsOf(file, module))) };
  const lineOf = (at: number): number => file.getLineAndCharacterOfPosition(at).line + LINE_BASE;
  return nodes(file).flatMap((node): readonly string[] => {
    const written = literal(node);
    if ((written !== undefined && BIN_PATH.test(written)) || joinsBin(node)) {
      return [`${path}:${lineOf(node.end)}: writes a .bin path by hand: run the tool through tools.ts`];
    }
    if (!isCallExpression(node)) {
      return [];
    }
    const problem = importProblem(node, path) ?? callProblem(node, reading);
    return problem === undefined ? [] : [`${path}:${lineOf(node.expression.end)}: ${problem}`];
  });
}

/**
 * Each place a module of the harness's code, other than tools.ts, runs a locked binary itself.
 *
 * @returns {Promise<readonly string[]>} The problems, as `path:line: problem`.
 */
async function repoSpawns(): Promise<readonly string[]> {
  const [held, bins] = await Promise.all([population(), lockedBinaries()]);
  const texts = await textsOf(harnessModules(held));
  return texts.flatMap(([path, text]: readonly [string, string]) => spawnsIn(path, text, bins));
}

export { repoSpawns, spawnsIn };
