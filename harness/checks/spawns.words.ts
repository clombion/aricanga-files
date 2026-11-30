/**
 * The words of the command a call of the spawn scan's runners is handed, as the scan reads them: a
 * literal, `process.execPath` (which is `node`), and a path joined from literals, up to the first
 * element it cannot read, the module's names bound to array literals followed, each read under any
 * `as`, `satisfies`, type assertion, non-null assertion and parentheses written around it; and what
 * those words run, read by the task grammar (`runOfWords`) as a task's command is.
 */

import { Accepted, Vocabulary } from '#lint-rules/exemptions.ts';
import type { CallExpression, Node, SourceFile } from 'typescript/unstable/ast';
import { chain, nodes } from '#lib/ts-source.ts';
import {
  isArrayLiteralExpression,
  isAsExpression,
  isCallExpression,
  isIdentifier,
  isNoSubstitutionTemplateLiteral,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isSatisfiesExpression,
  isSpreadElement,
  isStringLiteral,
  isTypeAssertion,
  isVariableDeclaration,
} from 'typescript/unstable/ast/is';
import { isInstalled, runOfWords } from '#lib/task-grammar.ts';

/** The calls that join a path from their arguments, by their last name. */
const JOINERS = new Accepted(['fromRoot', 'join', 'resolve']);

/** The length of an empty list. */
const NONE = 0;

/** The index of a call's last name in its chain, from the end; and of a path's last segment. */
const LAST = 1;

/** How many leading words a wrapper puts before the binary it runs: `pnpm exec <bin>`, `npx <bin>`, `node <entry>`. */
const WRAPPED_WORDS = 3;

/** The index of a list's first entry. */
const FIRST = 0;

/** How many arguments an expectation is, and an expectation and an input. */
const EXPECTATION = 1;
const EXPECTATION_AND_INPUT = 2;

/**
 * How many arguments a project's command method takes before its command's words: the expectation
 * it reads the run by, and `runWithInput`'s input after it.
 */
const BEFORE_COMMAND = new Vocabulary({ run: EXPECTATION, runWithInput: EXPECTATION_AND_INPUT });

/**
 * The expression under any `as`, `satisfies`, type assertion, non-null assertion and parentheses
 * written around it, which change its type and not its value.
 *
 * @param {Node} node - The node.
 * @returns {Node} The innermost expression.
 */
function bare(node: Node): Node {
  return isAsExpression(node) ||
    isSatisfiesExpression(node) ||
    isTypeAssertion(node) ||
    isNonNullExpression(node) ||
    isParenthesizedExpression(node)
    ? bare(node.expression)
    : node;
}

/**
 * A string a node spells literally, or undefined.
 *
 * @param {Node | undefined} node - The node.
 * @returns {string | undefined} Its text.
 */
function literal(node: Node | undefined): string | undefined {
  return node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}

/**
 * A word a command's element spells: a literal; `process.execPath`, which is `node`; a path joined
 * from literals (`fromRoot('node_modules', …)`), its parts joined by `/`.
 *
 * @param {Node} element - The element.
 * @returns {string | undefined} The word, or undefined when the scan cannot read it.
 */
function wordOf(element: Node): string | undefined {
  const node = bare(element);
  const written = literal(node);
  if (written !== undefined) {
    return written;
  }
  if (isPropertyAccessExpression(node)) {
    return chain(node)?.join('.') === 'process.execPath' ? 'node' : undefined;
  }
  const parts = isCallExpression(node) && JOINERS.has(chain(node.expression)?.at(-LAST) ?? '') ? node.arguments.map(literal) : [];
  return parts.length === NONE || parts.includes(undefined) ? undefined : parts.join('/');
}

/** The leading words of the command a runner's call is handed: none, the words the scan reads, or a first word it cannot read. */
type Words = { readonly kind: 'none' } | { readonly kind: 'unread' } | { readonly kind: 'words'; readonly words: readonly string[] };

/**
 * The array literals a module binds to a name (`const argv = [...]`, `[...] as const` or
 * `[...] satisfies readonly string[]` among them), by name.
 *
 * @param {SourceFile} file - The module.
 * @returns {ReadonlyMap<string, Node>} Each name's array literal.
 */
function boundArrays(file: SourceFile): ReadonlyMap<string, Node> {
  return new Map(
    nodes(file).flatMap((node): readonly (readonly [string, Node])[] =>
      isVariableDeclaration(node) &&
      isIdentifier(node.name) &&
      node.initializer !== undefined &&
      isArrayLiteralExpression(bare(node.initializer))
        ? [[node.name.text, bare(node.initializer)]]
        : [],
    ),
  );
}

/**
 * Some elements with each spread of a name the module binds to an array literal (`...argv`) read as
 * that array's elements, so a bound command spread into a project's run is read as written.
 *
 * @param {readonly Node[]} elements - The elements.
 * @param {ReadonlyMap<string, Node>} arrays - The module's names bound to array literals.
 * @returns {readonly Node[]} The elements, each bound spread in place.
 */
function spreadOut(elements: readonly Node[], arrays: ReadonlyMap<string, Node>): readonly Node[] {
  return elements.flatMap((element): readonly Node[] => {
    const spread = isSpreadElement(element) ? bare(element.expression) : undefined;
    const bound = spread !== undefined && isIdentifier(spread) ? arrays.get(spread.text) : undefined;
    return bound !== undefined && isArrayLiteralExpression(bound) ? bound.elements : [element];
  });
}

/**
 * The words some elements spell, up to the first the scan cannot read.
 *
 * @param {readonly Node[]} elements - The elements.
 * @returns {readonly string[]} The leading words.
 */
function leadingWords(elements: readonly Node[]): readonly string[] {
  const words: string[] = [];
  for (const element of elements) {
    const word = wordOf(element);
    if (word === undefined) {
      return words;
    }
    words.push(word);
  }
  return words;
}

/**
 * A call's first argument as the scan reads it: under its type-only wrappers, a name the module
 * binds to an array literal read as that array.
 *
 * @param {CallExpression} call - The call.
 * @param {ReadonlyMap<string, Node>} arrays - The module's names bound to array literals.
 * @returns {Node | undefined} The argument, or undefined when the call has none.
 */
function firstArgument(call: CallExpression, arrays: ReadonlyMap<string, Node>): Node | undefined {
  const [written] = call.arguments;
  const given = written === undefined ? undefined : bare(written);
  return given !== undefined && isIdentifier(given) ? (arrays.get(given.text) ?? given) : given;
}

/**
 * The leading words of the command a runner's call is handed: its first argument's elements (an
 * array literal, or a name the module binds to one), or its arguments, past a project's expectation
 * and input (a project's `run(SUCCEEDS, 'vitest', 'run')`), a spread of a bound array read as its
 * elements, up to the first the scan cannot read.
 *
 * @param {CallExpression} call - The call.
 * @param {ReadonlyMap<string, Node>} arrays - The module's names bound to array literals.
 * @returns {Words} The words.
 */
function commandWords(call: CallExpression, arrays: ReadonlyMap<string, Node>): Words {
  const argument = firstArgument(call, arrays);
  const names = chain(call.expression) ?? [];
  const method = names.length > LAST ? names.at(-LAST) : undefined;
  const before = BEFORE_COMMAND.has(method) ? BEFORE_COMMAND.of(method) : NONE;
  const elements = spreadOut(
    argument !== undefined && isArrayLiteralExpression(argument) ? argument.elements : call.arguments.slice(before),
    arrays,
  );
  const words = leadingWords(elements);
  if (words.length > NONE) {
    return { kind: 'words', words };
  }
  return elements.length === NONE ? { kind: 'none' } : { kind: 'unread' };
}

/**
 * Whether a word names a locked binary: the binary itself, or a path ending in it.
 *
 * @param {string} word - The word.
 * @param {ReadonlySet<string>} bins - The locked binaries.
 * @returns {boolean} Whether it does.
 */
function namesBinary(word: string, bins: ReadonlySet<string>): boolean {
  return bins.has(word.split('/').at(-LAST) ?? word);
}

/**
 * What a command's leading words run that only tools.ts may, read by the task grammar as a task's
 * command is: a locked binary by name, or a refused command that runs one wrapped or by a path of its
 * own (a locked binary or an installed package among the words a wrapper puts first).
 *
 * @param {readonly string[]} words - The command's leading words.
 * @param {ReadonlySet<string>} bins - The locked binaries.
 * @returns {string | undefined} The problem.
 */
function wordsProblem(words: readonly string[], bins: ReadonlySet<string>): string | undefined {
  const read = runOfWords(words.join(' '), words, { bins, poc: () => false });
  if (read.kind === 'tool') {
    return `runs the locked binary ${read.tool} by name: run it through tools.ts (tool, whole, a project's tool)`;
  }
  const locked = words.slice(FIRST, WRAPPED_WORDS).find((word) => namesBinary(word, bins) || isInstalled(word));
  return read.kind === 'refused' && locked !== undefined
    ? `runs the locked binary ${locked} wrapped or by a path of its own: run it through tools.ts (tool, whole, a project's tool)`
    : undefined;
}

export { boundArrays, commandWords, literal, wordsProblem };
