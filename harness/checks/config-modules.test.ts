/**
 * Each computed-config tool reads its configuration module and no rival file: every task that runs
 * the tool names the module after the tool's configuration flag, and the harness maps each root
 * configuration module into its imports, and no other root file: each is loaded typed by a literal
 * import, so each is in the harness's TypeScript project.
 */

import { ROOT_CONFIG_MODULES, ROOT_MODULES } from '#lib/config-modules.ts';
import { describe, test } from 'vitest';
import { repoGrammar, runsOf, toolRunsOf } from '#lib/repo-tasks.ts';
import type { ToolRun } from '#lib/repo-tasks.ts';
import { object } from '#lib/config.ts';
import { population } from '#lib/scope.ts';

/** How many entries an empty list holds. */
const NONE = 0;

/** The word after a flag: its value. */
const VALUE = 1;

/** The planted naming check's locked binaries. */
const FORMS = { bins: new Set(['oxlint', 'oxlintx']), poc: (): boolean => false };

/**
 * The invocations of a tool (`runsOf`, over the task grammar's tool runs) that do not name its
 * configuration module: no word after the flag is the module.
 *
 * @param {readonly ToolRun[]} runs - The tool runs.
 * @param {readonly [string, string, string]} naming - The tool, its configuration flag and the module.
 * @returns {readonly (readonly string[])[]} The arguments of each invocation that names no module.
 */
function unnamed(runs: readonly ToolRun[], naming: readonly [string, string, string]): readonly (readonly string[])[] {
  const [tool, flag, module] = naming;
  return runsOf(runs, tool).filter((args) => !args.some((word, index) => word === flag && args[index + VALUE] === module));
}

describe('the repository', () => {
  test('every task names the configuration module of each computed-config tool it runs, so no rival file a tool would discover is read', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const grammar = await repoGrammar();
    const commands = [...grammar.every.values()].flatMap((task) => toolRunsOf(task.script, grammar));
    expect([
      unnamed(commands, ['oxlint', '-c', ROOT_CONFIG_MODULES.oxlint]),
      unnamed(commands, ['knip', '--config', ROOT_CONFIG_MODULES.knip]),
      runsOf(commands, 'oxlint').length > NONE,
    ]).toStrictEqual([[], [], true]);
  });

  test("maps each root configuration module into the harness's imports, and no other root file", async ({ expect }) => {
    expect.hasAssertions();
    const held = await population();
    const imports = Object.keys(object(held.rootManifest['imports'], 'imports')).filter((key) => key.startsWith('#root/'));
    expect(imports).toStrictEqual(ROOT_MODULES.map((module) => `#root/${module}`));
  });
});

describe('the naming check', () => {
  test('sees a tool run naming another configuration module, or none, and no other tool', ({ expect }) => {
    expect.hasAssertions();
    const commands = toolRunsOf('oxlint -c oxlint.config.ts && oxlint -c oxlint.config.ts.old && oxlint && oxlintx -c other.json', {
      every: new Map(),
      forms: FORMS,
    });
    expect(unnamed(commands, ['oxlint', '-c', 'oxlint.config.ts'])).toStrictEqual([['-c', 'oxlint.config.ts.old'], []]);
  });
});
