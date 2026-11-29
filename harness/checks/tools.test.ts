/**
 * A tool run that does not finish is refused, naming the command and how it ended; a run that keeps
 * how it ended does so for each command of several at once, each in an environment untied from this
 * run, as every run through tools.ts is.
 */

import { ToolError, finished, outcomesOf } from '#lib/tools.ts';
import { describe, test } from 'vitest';
import { REPO_ROOT } from '#lib/paths.ts';

describe('a tool run', () => {
  test('that does not start is refused, naming the command', async ({ expect }) => {
    expect.hasAssertions();
    await expect(finished(['planted-tool-that-does-not-exist'], { cwd: REPO_ROOT })).rejects.toThrow(ToolError);
  });

  test('that does not start is refused in words naming the command and the whole outcome', async ({ expect }) => {
    expect.hasAssertions();
    await expect(finished(['planted-tool-that-does-not-exist', '--flag'], { cwd: REPO_ROOT })).rejects.toThrow(
      /^planted-tool-that-does-not-exist --flag did not finish: \{"argv":\["planted-tool-that-does-not-exist","--flag"\],"kind":"not-started","reason":"[^"]*ENOENT[^"]*"\}$/u,
    );
  });
});

/** A command that prints the variable a Vitest worker sets, or that it is absent. */
const PRINTS_VITEST = [process.execPath, '-e', "process.stdout.write(process.env['VITEST'] ?? 'absent')"];

describe('runs keeping how each ended', () => {
  test("keep each command's end in the order given, each in an environment untied from this run", async ({ expect }) => {
    expect.hasAssertions();
    const ended = await outcomesOf([PRINTS_VITEST, ['planted-tool-that-does-not-exist']], { cwd: REPO_ROOT });
    expect(ended).toMatchObject([
      { kind: 'finished', status: 0, stdout: 'absent' },
      { argv: ['planted-tool-that-does-not-exist'], kind: 'not-started' },
    ]);
  });
});
