/**
 * The shipped checks: every check module that declares a `HARNESS_ID`, with the first line of its doc comment's text.
 *
 * A module is read through the harness's reader of TypeScript source (`ts-source.ts`): its id is the string literal or
 * no-substitution template a top-level `const HARNESS_ID` is initialized with (through `as const`, `satisfies` and
 * parentheses), a lower-case word of letters, digits and dashes; its summary is the first non-blank line of the first
 * doc comment before its first statement (a line comment, a block comment or a shebang may come before it). A module
 * whose id is no such literal, or that opens with no doc comment stating what it holds, is refused, naming it. A text
 * that does not spell `HARNESS_ID` declares none and is not parsed.
 */

import type { Expression, SourceFile } from './ts-source.ts';
import { body, comments, parse } from './ts-source.ts';
import {
  isAsExpression,
  isIdentifier,
  isNoSubstitutionTemplateLiteral,
  isParenthesizedExpression,
  isSatisfiesExpression,
  isStringLiteral,
  isVariableStatement,
} from 'typescript/unstable/ast/is';
import { ConfigError } from './config.ts';
import { byCodeUnit } from './lists.ts';
import { present } from './present.ts';

/** A check module, its id and its summary. */
interface CheckModule {
  readonly harnessId: string;
  readonly path: string;
  readonly summary: string;
}

/** The difference between TypeScript's 0-based lines and a comment's 1-based ones. */
const FIRST_LINE = 1;

/** The declaration's name. */
const ID_NAME = 'HARNESS_ID';

/** A check's id: a lower-case word of letters, digits and dashes. */
const CHECK_ID = /^[a-z0-9-]+$/u;

/** A doc comment's opening; `/**\/` alone is an empty block comment, no doc comment. */
const DOC_OPENING = '/**';
const EMPTY_BLOCK = '/**/';

/**
 * An expression without the `as`, `satisfies` and parentheses around it.
 *
 * @param {Expression} expression - The expression.
 * @returns {Expression} The expression they wrap.
 */
function unwrapped(expression: Expression): Expression {
  if (isAsExpression(expression) || isSatisfiesExpression(expression) || isParenthesizedExpression(expression)) {
    return unwrapped(expression.expression);
  }
  return expression;
}

/**
 * The initializers of a module's top-level `HARNESS_ID` declarations.
 *
 * @param {SourceFile} file - The parsed module.
 * @returns {readonly (Expression | undefined)[]} Each declaration's initializer.
 */
function declarations(file: SourceFile): readonly (Expression | undefined)[] {
  const found: (Expression | undefined)[] = [];
  for (const statement of file.statements) {
    if (isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (isIdentifier(declaration.name) && declaration.name.text === ID_NAME) {
          found.push(declaration.initializer);
        }
      }
    }
  }
  return found;
}

/**
 * The id a module declares, if it declares one at its top level; a declaration whose value is not a check id is
 * refused.
 *
 * @param {string} path - The module's path.
 * @param {SourceFile} file - The parsed module.
 * @returns {string | undefined} The id, or undefined for a module that declares none.
 */
function declaredId(path: string, file: SourceFile): string | undefined {
  const [initializer] = declarations(file);
  if (initializer === undefined) {
    return undefined;
  }
  const value = unwrapped(initializer);
  const id = isStringLiteral(value) || isNoSubstitutionTemplateLiteral(value) ? value.text : undefined;
  if (id === undefined || !CHECK_ID.test(id)) {
    throw new ConfigError(
      `the check module ${path} declares ${ID_NAME} as ${value.getText(file)}: a check id is a string literal, a lower-case word of letters, digits and dashes`,
    );
  }
  return id;
}

/**
 * The first line of a check module's leading doc comment's text: a check states what it holds there.
 *
 * @param {string} path - The module's path.
 * @param {SourceFile} file - The parsed module.
 * @returns {string} The line.
 */
function summary(path: string, file: SourceFile): string {
  // A module that declares an id has a first statement: the declaration, or one before it.
  const [statement] = file.statements;
  const first = present(statement, `the first statement of ${path}`);
  const opening = file.getLineAndCharacterOfPosition(first.getStart(file)).line + FIRST_LINE;
  const doc = comments(file).find(
    (comment) => comment.text.startsWith(DOC_OPENING) && comment.text !== EMPTY_BLOCK && comment.line <= opening && comment.code === '',
  );
  const line =
    doc === undefined
      ? undefined
      : body(doc.text)
          .split('\n')
          .find((text) => text.trim() !== '');
  if (line === undefined) {
    throw new ConfigError(`the check module ${path} opens with no doc comment stating what it holds`);
  }
  return line.trim();
}

/**
 * Order check modules by id, then by path.
 *
 * @param {CheckModule} left - A module.
 * @param {CheckModule} right - Another module.
 * @returns {number} Their order.
 */
function byId(left: CheckModule, right: CheckModule): number {
  return byCodeUnit(left.harnessId, right.harnessId) || byCodeUnit(left.path, right.path);
}

/**
 * The check modules among some modules: each that declares a `HARNESS_ID`.
 *
 * @param {readonly (readonly [string, string])[]} texts - Each module's path and source.
 * @returns {readonly CheckModule[]} The check modules, sorted by id, then by path.
 */
function checkModules(texts: readonly (readonly [string, string])[]): readonly CheckModule[] {
  return texts
    .filter(([, text]: readonly [string, string]) => text.includes(ID_NAME))
    .flatMap(([path, text]: readonly [string, string]) => {
      const file = parse(path, text);
      const harnessId = declaredId(path, file);
      return harnessId === undefined ? [] : [{ harnessId, path, summary: summary(path, file) }];
    })
    .toSorted(byId);
}

export { checkModules };
export type { CheckModule };
