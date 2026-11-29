/**
 * The scan of the spawn check: every place a module other than `tools.ts` runs a locked binary
 * itself, keyed on the task grammar's locked binaries (`lockedBinaries`). It reads each module's
 * syntax tree for a `.bin` path written or joined by hand; a locked binary handed by name, as the
 * first word of a command, to a runner (`run`, `finished`, `outcomeOf`, a child-process call, a
 * project's `run`), which would resolve it through the `PATH` pnpm sets; and a command handed to
 * process.ts' `run` whose first word is no literal, which may be any binary, resolved or not; and a
 * dynamic `import()` of process.ts, which hands its runner over where the lint's refusal of an import
 * of `run` (`import-boundaries.ts`) does not read.
 */

import type { CallExpression, Node, SourceFile } from 'typescript/unstable/ast';
import { chain, importsFrom, nodes, parse } from '#lib/ts-source.ts';
import {
  isArrayLiteralExpression,
  isCallExpression,
  isIdentifier,
  isNoSubstitutionTemplateLiteral,
  isStringLiteral,
  isVariableDeclaration,
} from 'typescript/unstable/ast/is';
import { Accepted } from '#lint-rules/exemptions.ts';
import { HARNESS_LIB } from '#lib/test-globs.ts';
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
  'spawn',
  'spawnSync',
  'exec',
  'execSync',
  'execFile',
  'execFileSync',
  'fork',
]);

/** process.ts' runners, by the name it exports: each starts any command it is handed. */
const RAW_RUNNERS = new Accepted(['run', 'runConcurrently']);

/** process.ts' file name, the last segment of every specifier that names it. */
const PROCESS_FILE = 'process.ts';

/** The specifiers process.ts is imported by. */
const PROCESS = new Accepted(['./process.ts', '#lib/process.ts']);

/** A `.bin` path, written whole or a part joined: a string that is a path holding a `.bin` directory. */
const BIN_PATH = /^(?:[\w@.-]+\/)*\.bin(?:\/[\w@.-]+)*$/u;

/** The difference between TypeScript's 0-based lines and a reader's 1-based ones. */
const LINE_BASE = 1;

/**
 * A string a node spells literally, or undefined.
 *
 * @param {Node | undefined} node - The node.
 * @returns {string | undefined} Its text.
 */
function literal(node: Node | undefined): string | undefined {
  return node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}

/** The first word of the command a runner's call is handed: none, a literal word, or one the scan cannot read. */
type FirstWord = { readonly kind: 'none' } | { readonly kind: 'unread' } | { readonly kind: 'word'; readonly word: string };

/**
 * The array literals a module binds to a name (`const argv = [...]`), by name.
 *
 * @param {SourceFile} file - The module.
 * @returns {ReadonlyMap<string, Node>} Each name's array literal.
 */
function boundArrays(file: SourceFile): ReadonlyMap<string, Node> {
  return new Map(
    nodes(file).flatMap((node): readonly (readonly [string, Node])[] =>
      isVariableDeclaration(node) && isIdentifier(node.name) && node.initializer !== undefined && isArrayLiteralExpression(node.initializer)
        ? [[node.name.text, node.initializer]]
        : [],
    ),
  );
}

/**
 * The first word of the command a runner's call is handed: its first argument's first element (an
 * array literal, or a name the module binds to one), or the argument itself.
 *
 * @param {CallExpression} call - The call.
 * @param {ReadonlyMap<string, Node>} arrays - The module's names bound to array literals.
 * @returns {FirstWord} The first word.
 */
function firstWord(call: CallExpression, arrays: ReadonlyMap<string, Node>): FirstWord {
  const [given] = call.arguments;
  const argument = given !== undefined && isIdentifier(given) ? (arrays.get(given.text) ?? given) : given;
  const [first] = argument !== undefined && isArrayLiteralExpression(argument) ? argument.elements : [argument];
  const word = literal(first);
  if (word !== undefined) {
    return { kind: 'word', word };
  }
  return first === undefined ? { kind: 'none' } : { kind: 'unread' };
}

/**
 * Whether a word names a locked binary: the binary itself, or a path ending in it.
 *
 * @param {string} word - The word.
 * @param {ReadonlySet<string>} bins - The locked binaries.
 * @returns {boolean} Whether it does.
 */
function namesBinary(word: string, bins: ReadonlySet<string>): boolean {
  return bins.has(word.split('/').at(-LINE_BASE) ?? word);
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
  const first = firstWord(call, reading.arrays);
  if (first.kind === 'word' && namesBinary(first.word, reading.bins)) {
    return `runs the locked binary ${first.word} by name: run it through tools.ts (bin, a project's tool)`;
  }
  return isRaw && first.kind === 'unread'
    ? "hands process.ts' run a command whose first word is no literal: run it through tools.ts"
    : undefined;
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
 * Whether a call is a dynamic `import()` of process.ts, by any specifier naming it.
 *
 * @param {CallExpression} call - The call.
 * @returns {boolean} Whether it is.
 */
function importsProcess(call: CallExpression): boolean {
  const [specifier] = call.arguments;
  return call.expression.kind === SyntaxKind.ImportKeyword && literal(specifier)?.split('/').at(-LINE_BASE) === PROCESS_FILE;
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
    if (written !== undefined && BIN_PATH.test(written)) {
      return [`${path}:${lineOf(node.end)}: writes a .bin path by hand: run the tool through tools.ts`];
    }
    if (!isCallExpression(node)) {
      return [];
    }
    if (importsProcess(node)) {
      return [`${path}:${lineOf(node.expression.end)}: imports process.ts dynamically: run a command through tools.ts`];
    }
    const problem = callProblem(node, reading);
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
