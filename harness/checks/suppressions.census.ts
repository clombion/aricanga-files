/**
 * The census of the `suppressions` check: each suppression comment of a module, refused or counted
 * under `site(path, tool:rule)`; a stylesheet's and a `css` template's comments are stylelint's
 * postcss's (`sheetComments`), and a sheet it cannot parse is refused.
 */

import { Accepted, site } from '#lint-rules/exemptions.ts';
import { SheetError, sheetComments } from '#lib/stylesheets.ts';
import { TYPESCRIPT, textsOf } from '#lib/source-files.ts';
import { body, comments, parse } from '#lib/ts-source.ts';
import { heldFiles } from '#lib/scope.ts';

/** Which suppressing tool checks which file suffix, as `tool:suffix`. */
const CHECKS = new Accepted([
  ...['oxlint', 'typescript', 'coverage'].flatMap((tool) => [...TYPESCRIPT].map((kind) => `${tool}:${kind}`)),
  'stylelint:.css',
]);

const RULES = String.raw`[@\w./-]+(?:\s*,\s*[@\w./-]+)*`;
const DISABLE = /^(?<tool>oxlint|eslint|stylelint)-disable(?:-next-line|-line)?\b(?<rest>.*)$/su;
const NAMED_DISABLE = new RegExp(String.raw`^\s+(?<rules>${RULES})\s+--\s+\S`, 'u');
const ENABLE = /^(?:oxlint|eslint|stylelint)-enable\b/u;
const BIOME = /^biome-ignore(?:-all|-start|-end)?\b/u;
const EXPECT_ERROR = /^@ts-expect-error\b(?<rest>.*)$/su;
const REASONED = /^\s+--\s+\S/u;
const REFUSED_TS = /^(?<directive>@ts-(?:ignore|nocheck))\b/u;
const COVERAGE = /^(?:v8|c8|istanbul)\s+ignore\b/u;
const SUFFIX = /\.[a-z]+$/u;
/** The suffix a sheet's comment is checked under, wherever the sheet is held: a `.css` file or a module's `css` template. */
const SHEET = '.css';

/** The number of the first line of a text. */
const FIRST_LINE = 1;

/** A suppression comment the census refuses. */
interface Problem {
  readonly path: string;
  readonly line: number;
  readonly problem: string;
}

/** What the census finds in one module: the refused comments and the counted sites. */
interface Census {
  readonly problems: readonly Problem[];
  readonly sites: readonly string[];
}

/** A comment and the line it starts on. */
interface Comment {
  readonly text: string;
  readonly line: number;
}

/** What one directive is: refused with a problem, counted under a tool's rules, or neither. */
type Verdict = { readonly problem: string } | { readonly tool: string; readonly rules: readonly string[] } | undefined;

/**
 * A path's file suffix.
 *
 * @param {string} path - A file's path.
 * @returns {string} Its suffix, with the dot, or `''`.
 */
function suffix(path: string): string {
  const [found = ''] = SUFFIX.exec(path) ?? [];
  return found;
}

/**
 * The comments of a module or a stylesheet, each with the suffix it is checked under: a module's own
 * comments under its suffix, and each sheet's (the file itself, or a module's `css` template, read by
 * stylelint's postcss through `sheetComments`) under `.css`.
 *
 * @param {string} path - The file's path.
 * @param {string} text - The file's text.
 * @returns {Promise<readonly (readonly [Comment, string])[]>} Its comments, each with its suffix.
 */
async function commentsOf(path: string, text: string): Promise<readonly (readonly [Comment, string])[]> {
  if (path.endsWith(SHEET)) {
    const read = await sheetComments(path, text);
    return read.map((comment) => [comment, SHEET] as const);
  }
  const parsed = parse(path, text);
  const read = await sheetComments(path, text, parsed);
  return [...comments(parsed).map((comment) => [comment, suffix(path)] as const), ...read.map((comment) => [comment, SHEET] as const)];
}

/**
 * What a disable directive is.
 *
 * @param {Readonly<Record<string, string>>} groups - The groups of its `DISABLE` match.
 * @returns {Verdict} The directive's verdict.
 */
function disableVerdict(groups: Readonly<Record<string, string>>): Verdict {
  const tool = groups['tool'] ?? '';
  if (tool === 'eslint') {
    return { problem: 'eslint-disable is not honoured: use oxlint-disable' };
  }
  const rules = NAMED_DISABLE.exec(groups['rest'] ?? '')?.groups?.['rules'];
  if (rules === undefined) {
    return { problem: `a ${tool}-disable names its rules and ends with -- <reason>` };
  }
  return { rules: rules.split(',').map((rule) => rule.trim()), tool };
}

/** A `biome-ignore` left behind suppresses nothing: Biome is no tool of the project. */
const STRAY_BIOME: Verdict = { problem: 'a biome-ignore suppresses nothing: Biome is not one of the tools that check this repository' };

/**
 * What a `@ts-expect-error`, refused `@ts-` or coverage directive is.
 *
 * @param {string} directive - The comment's body.
 * @returns {Verdict} The directive's verdict.
 */
function typeOrCoverageVerdict(directive: string): Verdict {
  const expectError = EXPECT_ERROR.exec(directive)?.groups?.['rest'];
  if (expectError !== undefined) {
    return REASONED.test(expectError)
      ? { rules: ['expect-error'], tool: 'typescript' }
      : { problem: 'a @ts-expect-error ends with -- <reason>' };
  }
  const refused = REFUSED_TS.exec(directive)?.groups?.['directive'];
  if (refused !== undefined) {
    return { problem: `${refused} is refused: fix the type, or expect the error with its reason` };
  }
  return COVERAGE.test(directive) ? { rules: ['ignore'], tool: 'coverage' } : undefined;
}

/**
 * What one comment's directive is.
 *
 * @param {string} directive - The comment's body.
 * @returns {Verdict} The directive's verdict.
 */
function verdictOf(directive: string): Verdict {
  const disable = DISABLE.exec(directive)?.groups;
  if (disable !== undefined) {
    return disableVerdict(disable);
  }
  if (ENABLE.test(directive)) {
    return undefined;
  }
  return BIOME.test(directive) ? STRAY_BIOME : typeOrCoverageVerdict(directive);
}

/**
 * A file's comments, each with the suffix it is checked under, or the refusal of a sheet stylelint's
 * postcss cannot parse.
 *
 * @param {string} path - The file's path.
 * @param {string} text - Its text.
 * @returns {Promise<readonly (readonly [Comment, string])[] | Problem>} The comments, or the refusal.
 */
async function readComments(path: string, text: string): Promise<readonly (readonly [Comment, string])[] | Problem> {
  try {
    const read = await commentsOf(path, text);
    return read;
  } catch (error) {
    if (error instanceof SheetError) {
      return { line: FIRST_LINE, path, problem: error.message };
    }
    throw error;
  }
}

/**
 * The census of a file's comments: each suppression refused or counted under `(path, tool:rule)`.
 *
 * @param {string} path - The file's path.
 * @param {readonly (readonly [Comment, string])[]} read - Its comments, each with the suffix it is checked under.
 * @returns {Census} Its refused comments and counted sites.
 */
function tally(path: string, read: readonly (readonly [Comment, string])[]): Census {
  const problems: Problem[] = [];
  const sites: string[] = [];
  for (const [comment, kind] of read) {
    const verdict = verdictOf(body(comment.text));
    if (verdict !== undefined && 'problem' in verdict) {
      problems.push({ line: comment.line, path, problem: verdict.problem });
    } else if (verdict !== undefined && CHECKS.has(`${verdict.tool}:${kind}`)) {
      sites.push(...verdict.rules.map((rule) => site(path, `${verdict.tool}:${rule}`)));
    } else if (verdict !== undefined) {
      problems.push({ line: comment.line, path, problem: `${verdict.tool} does not check ${kind} files` });
    }
  }
  return { problems, sites };
}

/**
 * The census of one module: each suppression is refused or counted under `(path, tool:rule)`.
 *
 * @param {string} path - The module's path.
 * @param {string} text - The module's text.
 * @returns {Promise<Census>} Its refused comments and counted sites: a sheet stylelint's postcss
 *   cannot parse is one refusal, naming its words.
 */
async function census(path: string, text: string): Promise<Census> {
  const read = await readComments(path, text);
  return 'problem' in read ? { problems: [read], sites: [] } : tally(path, read);
}

/**
 * Whether some tool the census reads checks a file: its suffix is one of `CHECKS`' suffixes.
 *
 * @param {string} path - The file's path.
 * @returns {boolean} Whether the census reads it.
 */
function isCensused(path: string): boolean {
  return [...CHECKS].some((check) => check.endsWith(`:${suffix(path)}`));
}

/**
 * The census over every held file the suppressions can sit in.
 *
 * @returns {Promise<Census>} The census over every held file the suppressions can sit in.
 */
async function repoCensus(): Promise<Census> {
  const files = await heldFiles();
  const texts = await textsOf(files.filter((path) => isCensused(path)));
  const all = await Promise.all(
    texts.map(async ([path, text]: readonly [string, string]) => {
      const one = await census(path, text);
      return one;
    }),
  );
  return { problems: all.flatMap((one) => one.problems), sites: all.flatMap((one) => one.sites) };
}

export { census, repoCensus };
