/**
 * The task grammar: the one reading of a task's or a hook's command. A script is split into its
 * commands on the shell's list and pipe operators (`&&`, `||`, `;`, `|`) outside quotes, and each
 * command is one of five forms, read from its words: `pnpm run <task>` (with any arguments it
 * forwards), a locked binary with its arguments, `node <script>`, `pnpm install` with flags alone
 * (no package, no global install), or (until the POC is deleted) `bash <POC script>`, its path in the
 * POC with no `..` segment. Any other command is refused: a wrapped tool (`pnpm exec`,
 * `npx`, an environment prefix, `env`, `sh -c`, a `.bin` path, `node` of an installed package's
 * entry), a command substitution, a line break (a newline, which the shell reads as `;`, or a
 * carriage return), a subshell, a background job or an escape outside quotes. What is outside quotes
 * is read by one left-to-right scan of a command's pieces, so a quote inside another quote's string
 * is that string's text.
 */

import { Accepted, Vocabulary } from '#lint-rules/exemptions.ts';

/** A command of one of the grammar's five forms, with its arguments. */
type Run =
  | { readonly kind: 'install'; readonly args: readonly string[] }
  | { readonly kind: 'node'; readonly script: string; readonly args: readonly string[] }
  | { readonly kind: 'poc'; readonly script: string; readonly args: readonly string[] }
  | { readonly kind: 'task'; readonly task: string; readonly args: readonly string[] }
  | { readonly kind: 'tool'; readonly tool: string; readonly args: readonly string[] };

/** A command the grammar refuses, with why. */
interface Refused {
  readonly kind: 'refused';
  readonly command: string;
  readonly reason: string;
}

/** What a command reads as: one of the five forms, or a refusal. */
type Read = Refused | Run;

/** What the grammar reads a tool word and a POC script against: the locked binaries, and the POC's paths. */
interface Forms {
  readonly bins: ReadonlySet<string>;
  readonly poc: (script: string) => boolean;
}

/** A command's words, or what the grammar does not read in it. */
type Words = { readonly unread: string } | { readonly words: readonly string[] };

/** A script's pieces: a quoted string, an operator, or a run of other text. */
const PIECES = /'[^']*'?|"(?:\\.|[^"\\])*"?|&&|\|\||[;|]|[^'"&|;]+|&/gu;

/** The operators a script's commands are split on. */
const OPERATORS = new Accepted(['&&', '||', ';', '|']);

/** A word of a command: quoted strings and other text, up to unquoted whitespace. */
const WORD = /(?:'[^']*'?|"(?:\\.|[^"\\])*"?|[^\s'"])+/gu;

/** A quoted part of a word: a single-quoted or a double-quoted string, closed or not. */
const QUOTED = /'[^']*'?|"(?:\\.|[^"\\])*"?/gu;

/** A quoted part's first character, its quote; and the length of a quote. */
const FIRST = 0;
const QUOTE_LENGTH = 1;

/** An escape inside a double-quoted string. */
const ESCAPE = /\\(?<char>.)/gu;

/** A piece's first character when it is a single-quoted string, which the shell reads as written; and a double-quoted one. */
const SINGLE_QUOTE = "'";
const DOUBLE_QUOTE = '"';

/** What stands for a quoted piece in a command's text outside quotes: no character a pattern reads. */
const QUOTED_PIECE = ' ';

/**
 * What the grammar does not read, each with its pattern and the text it is read in: outside any quotes, or outside
 * single quotes (a double-quoted piece as written, where the shell still substitutes).
 */
const UNREAD = new Vocabulary({
  'a background job': { outside: 'any', pattern: String.raw`(?<!>)&` },
  'a command substitution': { outside: 'single', pattern: String.raw`\$\(|\x60` },
  'a line break': { outside: 'any', pattern: String.raw`[\n\r]` },
  'a subshell': { outside: 'any', pattern: '[()]' },
  'an escape outside quotes': { outside: 'any', pattern: String.raw`\\` },
} as const);

/** A word the shell reads as written, so a forwarded argument needs no quotes. */
const PLAIN = /^[\w./{}=@:,+-]+$/u;

/** The forms, for a refusal's remedy. */
const FORMS_TEXT = '`pnpm run <task>`, a locked binary, `node <script>`, `pnpm install` with flags or `bash <POC script>`';

/** A path segment that climbs to its parent: a POC script's path holds none. */
const CLIMB = '..';

/** The flags of a global install. */
const GLOBAL = new Accepted(['-g', '--global']);

/** An installed package's directory in a script's path. */
const INSTALLED = /(?:^|\/)node_modules\//u;

/** The words before a form's arguments: `pnpm run <task>`, `pnpm install`, a runner and its script, a tool. */
const TASK_WORDS = 3;
const INSTALL_WORDS = 2;
const SCRIPT_WORDS = 2;
const TOOL_WORDS = 1;

/**
 * The commands of a script: its text split on `&&`, `||`, `;` and `|` outside quotes, each trimmed.
 *
 * @param {string} script - A task's script or a hook's command.
 * @returns {readonly string[]} Its commands, in order.
 */
function commandsOf(script: string): readonly string[] {
  const commands: string[] = [];
  let command = '';
  for (const [piece] of script.matchAll(PIECES)) {
    if (OPERATORS.has(piece)) {
      commands.push(command.trim());
      command = '';
    } else {
      command += piece;
    }
  }
  commands.push(command.trim());
  return commands;
}

/**
 * A command's text outside quotes, read by one left-to-right scan of its pieces (`PIECES`), so a quote
 * inside another quote's string is that string's text: outside any quotes, each quoted piece a space;
 * outside single quotes, a double-quoted piece kept as written.
 *
 * @param {string} command - The command.
 * @returns {{ any: string; single: string }} Its text outside any quotes, and outside single quotes.
 */
function outsideOf(command: string): { any: string; single: string } {
  let any = '';
  let single = '';
  for (const [piece] of command.matchAll(PIECES)) {
    const quote = piece.charAt(FIRST);
    any += quote === SINGLE_QUOTE || quote === DOUBLE_QUOTE ? QUOTED_PIECE : piece;
    single += quote === SINGLE_QUOTE ? QUOTED_PIECE : piece;
  }
  return { any, single };
}

/**
 * What a command holds that the grammar does not read: a command substitution outside single quotes;
 * a subshell, a background job (every `&` but the one of a `>&` redirection: dash, the `sh` pnpm
 * and lefthook run, reads `&>` as `&` then `>`) or an escape outside any quotes.
 *
 * @param {string} command - The command.
 * @returns {string | undefined} What it is, or undefined when the grammar reads it all.
 */
function unreadIn(command: string): string | undefined {
  const outside = outsideOf(command);
  return UNREAD.words.find((what) => new RegExp(UNREAD.of(what).pattern, 'u').test(outside[UNREAD.of(what).outside]));
}

/**
 * A quoted part of a word as the shell reads it: a single-quoted string as written, a double-quoted one unescaped.
 *
 * @param {string} part - The quoted part, its quotes included.
 * @returns {string} Its text.
 */
function unquoted(part: string): string {
  const quote = part.charAt(FIRST);
  const inner = part.slice(QUOTE_LENGTH, part.length > QUOTE_LENGTH && part.endsWith(quote) ? -QUOTE_LENGTH : undefined);
  return quote === "'" ? inner : inner.replaceAll(ESCAPE, '$<char>');
}

/**
 * The words of one command, their quotes removed, or what the grammar cannot read in it.
 *
 * @param {string} command - A command of a script.
 * @returns {Words} Its words, or why none are read.
 */
function wordsOf(command: string): Words {
  const unread = unreadIn(command);
  if (unread !== undefined) {
    return { unread };
  }
  const words = command.match(WORD) ?? [];
  return { words: words.map((word) => word.replaceAll(QUOTED, unquoted)) };
}

/**
 * The task a command runs, when it is the grammar's `pnpm run <task>` form.
 *
 * @param {readonly string[]} words - The command's words.
 * @returns {string | undefined} The task's name, or undefined for any other form.
 */
function taskIn(words: readonly string[]): string | undefined {
  const [first, second, task] = words;
  return first === 'pnpm' && second === 'run' && task !== undefined && !task.startsWith('-') ? task : undefined;
}

/**
 * The task a command runs (`pnpm run <task>`, with or without forwarded arguments), read by the grammar.
 *
 * @param {string} command - A command of a script.
 * @returns {string | undefined} The task's name, or undefined for any other form.
 */
function taskOf(command: string): string | undefined {
  const read = wordsOf(command);
  return 'words' in read ? taskIn(read.words) : undefined;
}

/**
 * Whether a path is in an installed package's directory, as `node <script>` refuses it.
 *
 * @param {string} path - The path.
 * @returns {boolean} Whether it is.
 */
function isInstalled(path: string): boolean {
  return INSTALLED.test(path);
}

/**
 * The run of a command whose words start with a script: `node <script>` or `bash <POC script>`.
 *
 * @param {string} command - The command.
 * @param {readonly string[]} words - Its words.
 * @param {Forms} forms - The locked binaries and the POC's paths.
 * @returns {Read} The run, or the refusal.
 */
function scriptRun(command: string, words: readonly string[], forms: Forms): Read {
  const [runner = '', script = ''] = words;
  const args = words.slice(SCRIPT_WORDS);
  if (script === '' || script.startsWith('-')) {
    return { command, kind: 'refused', reason: `${runner} runs no script` };
  }
  if (runner === 'node') {
    return isInstalled(script)
      ? { command, kind: 'refused', reason: "a wrapped tool: node runs an installed package's entry; run its locked binary" }
      : { args, kind: 'node', script };
  }
  return forms.poc(script) && !script.split('/').includes(CLIMB)
    ? { args, kind: 'poc', script }
    : { command, kind: 'refused', reason: 'bash runs a script outside the POC' };
}

/**
 * The run of a command's words: one of the five forms, or a refusal naming the forms.
 *
 * @param {string} command - The command.
 * @param {readonly string[]} words - Its words.
 * @param {Forms} forms - The locked binaries and the POC's paths.
 * @returns {Read} The run, or the refusal.
 */
function runOfWords(command: string, words: readonly string[], forms: Forms): Read {
  const [first = '', second] = words;
  const task = taskIn(words);
  if (task !== undefined) {
    return { args: words.slice(TASK_WORDS), kind: 'task', task };
  }
  if (first === 'pnpm' && second === 'install') {
    const args = words.slice(INSTALL_WORDS);
    return args.every((arg) => arg.startsWith('-') && !GLOBAL.has(arg))
      ? { args, kind: 'install' }
      : { command, kind: 'refused', reason: 'pnpm install installs a package: it takes flags alone, never a package or --global' };
  }
  if (first === 'node' || first === 'bash') {
    return scriptRun(command, words, forms);
  }
  return forms.bins.has(first)
    ? { args: words.slice(TOOL_WORDS), kind: 'tool', tool: first }
    : { command, kind: 'refused', reason: `runs no form of the task grammar: ${FORMS_TEXT}` };
}

/**
 * Each command of a script as the grammar reads it.
 *
 * @param {string} script - A task's script or a hook's command.
 * @param {Forms} forms - The locked binaries and the POC's paths.
 * @returns {readonly Read[]} Each command's run or refusal, in order.
 */
function readScript(script: string, forms: Forms): readonly Read[] {
  return commandsOf(script).map((command): Read => {
    const read = wordsOf(command);
    return 'unread' in read
      ? { command, kind: 'refused', reason: `${read.unread} the grammar does not read` }
      : runOfWords(command, read.words, forms);
  });
}

/**
 * The script pnpm runs for `pnpm run <task> <args>`: the task's script with the arguments appended,
 * each quoted unless the shell reads it as written, so they reach its last command as literals.
 *
 * @param {string} script - The task's script.
 * @param {readonly string[]} args - The forwarded arguments.
 * @returns {string} The composed script.
 */
function composed(script: string, args: readonly string[]): string {
  return [script, ...args.map((word) => (PLAIN.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`))].join(' ');
}

export { commandsOf, composed, isInstalled, readScript, runOfWords, taskOf };
export type { Forms, Read, Run };
