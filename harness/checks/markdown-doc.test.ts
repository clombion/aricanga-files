/** A Markdown doc with no text has no lines, and so no block, fence or heading; a held file's comments are current text. */

import { Doc, codeComments } from '#lib/docs.ts';
import { describe, test } from 'vitest';
import { SheetError } from '#lib/stylesheets.ts';

describe('an empty doc', () => {
  test('has no lines, blocks, fences or headings', ({ expect }) => {
    expect.hasAssertions();
    const doc = new Doc('plant/empty.md', '');
    expect([doc.lines, doc.blocks(), doc.fences(), doc.headings()]).toStrictEqual([[], [], [], []]);
  });
});

/** The lines the planted comments sit on. */
const FIRST = 1;
const THIRD = 3;
const FOURTH = 4;

describe("a held file's comments", () => {
  test("read a module's own comments and its css templates' as stylelint's postcss reads them, each on its line, and refuse a sheet it cannot parse", async ({
    expect,
  }) => {
    expect.hasAssertions();
    const module = "// A note.\nexport const sheet = css`\n  a { color: red; }\n  /* a template's note */\n`;\n";
    const [inModule, inSheet] = await Promise.all([
      codeComments('a.ts', module),
      codeComments('a.css', "a::after { content: '/*'; }\n\n/* a sheet's note */\n"),
    ]);
    expect([inModule, inSheet]).toStrictEqual([
      [
        [FIRST, 'A note.'],
        [FOURTH, "a template's note"],
      ],
      [[THIRD, "a sheet's note"]],
    ]);
    await expect(codeComments('a.css', 'a {}\n/* unclosed\n')).rejects.toThrow(SheetError);
  });
});
