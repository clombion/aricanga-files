/**
 * The opening forms of a check module the check list is planted with: each text with what the
 * list reads of it, a module with its id and summary, none, or its refusal's words. The forms the gate refuses as written
 * (double quotes, no semicolon, CRLF, an inferrable annotation, a byte order mark, `let`, a blank one-line doc comment,
 * a trailing comment, a declaration twice) are left out.
 */

import type { CheckModule } from '#lib/checks.ts';

/** The path every planted module is read at. */
const PATH = 'harness/checks/planted.test.ts';

/** A module listed with the planted id and the planted doc line. */
const LISTED: readonly CheckModule[] = [{ harnessId: 'x', path: PATH, summary: 'Holds X.' }];

/** The refusal of a module that opens with no doc comment. */
const NO_DOC = `the check module ${PATH} opens with no doc comment stating what it holds`;

/**
 * The refusal of a module whose declared id is no check id.
 *
 * @param {string} written - The declaration as written.
 * @returns {string} The refusal's words.
 */
function notAnId(written: string): string {
  return `the check module ${PATH} declares HARNESS_ID in ${written}: a check id is a name initialized with a string literal or a template with no substitutions, a lower-case word of letters, digits and dashes`;
}

/** Each planted opening form: its name, its text, and the modules the list reads or its refusal's words. */
const OPENINGS: readonly (readonly [string, string, readonly CheckModule[] | string])[] = [
  ['a one-line doc comment', "/** Holds X. */\n\nexport const HARNESS_ID = 'x';\n", LISTED],
  [
    'a multi-line doc comment',
    "/**\n * Holds X across\n * two lines.\n */\n\nexport const HARNESS_ID = 'x';\n",
    [{ harnessId: 'x', path: PATH, summary: 'Holds X across' }],
  ],
  ['no doc comment', "export const HARNESS_ID = 'x';\n", NO_DOC],
  [
    'a doc comment after an import',
    "import { fromRoot } from '#lib/paths.ts';\n/** Holds X. */\nconst HARNESS_ID = 'x';\nconst ROOT: string = fromRoot('x');\n\nexport { HARNESS_ID, ROOT };\n",
    NO_DOC,
  ],
  [
    'a doc comment opening with a tag',
    "/** @file Holds X. */\n\nexport const HARNESS_ID = 'x';\n",
    [{ harnessId: 'x', path: PATH, summary: '@file Holds X.' }],
  ],
  [
    'the id declared inside a function body',
    "/** Holds X. */\n\n/**\n * The planted id.\n *\n * @returns {string} The id.\n */\nexport function plantedId(): string {\n  const HARNESS_ID = 'x';\n  return HARNESS_ID;\n}\n",
    [],
  ],
  ['a line comment before the doc comment', "// Held by the gate.\n/** Holds X. */\n\nexport const HARNESS_ID = 'x';\n", LISTED],
  ['a shebang before the doc comment', "#!/usr/bin/env node\n/** Holds X. */\n\nexport const HARNESS_ID = 'x';\n", LISTED],
  ['a block comment that is no doc comment first', "/* License. */\n/** Holds X. */\n\nexport const HARNESS_ID = 'x';\n", LISTED],
  ['an id-like line inside a template string', "/** Holds X. */\n\nexport const plant = `\nconst HARNESS_ID = 'planted';\n`;\n", []],
  ['the id declared inside a block comment', "/** Holds X. */\n\n/*\nconst HARNESS_ID = 'x';\n*/\nexport const kept = 'kept';\n", []],
  ['the id in a no-substitution template', '/** Holds X. */\n\nexport const HARNESS_ID = `x`;\n', LISTED],
  ['the id as const', "/** Holds X. */\n\nexport const HARNESS_ID = 'x' as const;\n", LISTED],
  [
    'the id read from another name',
    "/** Holds X. */\n\nconst PLANTED = 'x';\nexport const HARNESS_ID: string = PLANTED;\n",
    notAnId('HARNESS_ID: string = PLANTED'),
  ],
  ['an id with an uppercase letter', "/** Holds X. */\n\nexport const HARNESS_ID = 'Xid';\n", notAnId("HARNESS_ID = 'Xid'")],
  ['an id with an underscore', "/** Holds X. */\n\nexport const HARNESS_ID = 'x_id';\n", notAnId("HARNESS_ID = 'x_id'")],
  ['an empty id', "/** Holds X. */\n\nexport const HARNESS_ID = '';\n", notAnId("HARNESS_ID = ''")],
  ['a doc comment whose first line is blank', "/**\n *\n * Holds X.\n */\n\nexport const HARNESS_ID = 'x';\n", LISTED],
  ['an empty doc comment', "/**/\n\nexport const HARNESS_ID = 'x';\n", NO_DOC],
  ['a doc comment of stars alone', "/***/\n\nexport const HARNESS_ID = 'x';\n", NO_DOC],
  ['the id through satisfies', "/** Holds X. */\n\nexport const HARNESS_ID: string = 'x' satisfies string;\n", LISTED],
  [
    'the id bound by a destructuring pattern',
    "/** Holds X. */\n\nconst SOURCE = { HARNESS_ID: 'x' };\nconst { HARNESS_ID } = SOURCE;\n\nexport const label: string = HARNESS_ID;\n",
    notAnId('{ HARNESS_ID } = SOURCE'),
  ],
  ['the id declared without an initializer', "/** Holds X. */\n\nexport declare const HARNESS_ID: 'x';\n", notAnId("HARNESS_ID: 'x'")],
];

export { OPENINGS, PATH };
