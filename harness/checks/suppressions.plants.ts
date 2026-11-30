/** The planted sheets of the `suppressions` check: each case of CSS Syntax's comments, read as stylelint's postcss reads it. */

import { site } from '#lint-rules/exemptions.ts';

/** A planted reasoned stylelint disable. */
const PLANTED = '/* stylelint-disable-line color-named -- planted */';
/** How the census refuses a sheet stylelint's postcss cannot parse, before stylelint's own words. */
const UNPARSED = 'stylelint cannot parse the sheet:';

/**
 * The site of the planted disable in a planted file.
 *
 * @param {string} file - The planted file's name.
 * @returns {string} The site.
 */
const sheetSite = (file: string): string => site(`packages/plant/src/${file}`, 'stylelint:color-named');

/** Each planted sheet: what it holds, its file, its text, the sites the census counts and how it refuses it. */
const SHEET_CASES: readonly (readonly [string, string, string, readonly string[], readonly string[]])[] = [
  ['a closed comment', 'a.css', `a { color: red; } ${PLANTED}\n`, [sheetSite('a.css')], []],
  ['a comment opener in a quoted string', 'a.css', `a::after { content: '/*'; } ${PLANTED}\n`, [sheetSite('a.css')], []],
  ['a backslash-newline in a string', 'a.css', `a { content: '\\\n${PLANTED}'; }\n`, [], []],
  ['an unquoted url', 'a.css', `a { background: url(${PLANTED}); }\n`, [], []],
  ['an unclosed comment', 'a.css', 'a { color: red; }\n/* stylelint-disable color-named -- planted\n', [], [UNPARSED]],
  ['a newline ending a string', 'a.css', `a { content: 'x\n${PLANTED} }\n`, [], [UNPARSED]],
  ['an escaped solidus', 'a.css', `a\\/* b {} ${PLANTED}\n`, [], [UNPARSED]],
  ["a module's css template", 'a.ts', `export const s = css\`a { color: red; } ${PLANTED}\`;\n`, [sheetSite('a.ts')], []],
];

export { SHEET_CASES, UNPARSED };
