/**
 * Each computed-config tool reads its configuration module and no rival file: every tool run of every
 * task and hook command, read through the task grammar with each forwarded argument composed onto the
 * command pnpm hands it, names the tool's module after a configuration flag (`-c`, `--config`, either
 * as `-c x` or `-c=x`) and names no other file; and the harness maps each root configuration module
 * into its imports, and no other root file: each is loaded typed by a literal import, so each is in
 * the harness's TypeScript project.
 */

import { Exemptions, site } from '#lint-rules/exemptions.ts';
import { ROOT_CONFIG_MODULES, ROOT_MODULES } from '#lib/config-modules.ts';
import { describe, test } from 'vitest';
import { object, tasks } from '#lib/config.ts';
import { repoGrammar, repoSources, sourcesOf, unnamedRuns } from '#lib/repo-tasks.ts';
import type { Forms } from '#lib/task-grammar.ts';
import type { Unnamed } from '#lib/repo-tasks.ts';
import { population } from '#lib/scope.ts';

/** The POC's Vitest discovery tasks, tolerated until the POC is deleted (#58 step 3), keyed by `site(task, tool)`. */
const POC_DISCOVERY = Exemptions.grouped({
  "the POC's Vitest discovery runs, deleted with the POC (#58 step 3)": [site('test:unit', 'vitest'), site('test:unit:watch', 'vitest')],
});

/** The planted grammar's locked binaries. */
const FORMS: Forms = { bins: new Set(['knip', 'oxlint', 'stylelint', 'vitest']), poc: () => false };

/**
 * An unnamed run's exemption key.
 *
 * @param {Unnamed} run - The run.
 * @returns {string} Its `site(where, tool)` key.
 */
function keyOf(run: Unnamed): string {
  return site(run.where, run.tool);
}

/**
 * The unnamed runs of planted tasks, each task's script given.
 *
 * @param {Readonly<Record<string, string>>} scripts - Each planted task's script, by name.
 * @returns {readonly string[]} Each unnamed run as `<where>: <tool> <args>`.
 */
function plantedUnnamed(scripts: Readonly<Record<string, string>>): readonly string[] {
  const every = tasks({ scripts });
  return unnamedRuns(sourcesOf(every), { every, forms: FORMS }).map((run) => `${run.where}: ${[run.tool, ...run.args].join(' ')}`);
}

describe('the repository', () => {
  test('every task and hook names the configuration module of each computed-config tool it runs, so no rival file a tool would discover is read', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const [grammar, sources] = await Promise.all([repoGrammar(), repoSources()]);
    expect(POC_DISCOVERY.unexemptedBy(unnamedRuns(sources, grammar), keyOf)).toStrictEqual([]);
  });

  test("maps each root configuration module into the harness's imports, and no other root file", async ({ expect }) => {
    expect.hasAssertions();
    const held = await population();
    const imports = Object.keys(object(held.rootManifest['imports'], 'imports')).filter((key) => key.startsWith('#root/'));
    expect(imports).toStrictEqual(ROOT_MODULES.map((module) => `#root/${module}`));
  });
});

describe('the naming check', () => {
  test('passes a run naming its module by either flag, written either way, and a tool with no module', ({ expect }) => {
    expect.hasAssertions();
    expect(
      plantedUnnamed({
        equals: `oxlint -c=${ROOT_CONFIG_MODULES.oxlint} && knip --config=${ROOT_CONFIG_MODULES.knip}`,
        long: `vitest run --config ${ROOT_CONFIG_MODULES.vitest} && oxlint --config ${ROOT_CONFIG_MODULES.oxlint}`,
        other: 'stylelint "**/*.css"',
        short: `knip -c ${ROOT_CONFIG_MODULES.knip}`,
      }),
    ).toStrictEqual([]);
  });

  test('sees a run naming no module, another module or a second file, for each computed-config tool', ({ expect }) => {
    expect.hasAssertions();
    expect(
      plantedUnnamed({
        bare: 'oxlint && knip && vitest run',
        dangling: 'oxlint -c',
        old: `oxlint -c ${ROOT_CONFIG_MODULES.oxlint}.old`,
        other: 'vitest run --config other.config.ts',
        second: `knip --config ${ROOT_CONFIG_MODULES.knip} -c other.config.ts`,
      }),
    ).toStrictEqual([
      'bare: oxlint',
      'bare: knip',
      'bare: vitest run',
      'dangling: oxlint -c',
      `old: oxlint -c ${ROOT_CONFIG_MODULES.oxlint}.old`,
      'other: vitest run --config other.config.ts',
      `second: knip --config ${ROOT_CONFIG_MODULES.knip} -c other.config.ts`,
    ]);
  });
});

describe('the naming check, on forwarded arguments', () => {
  test('reads forwarded arguments where pnpm hands them: on the last command of the task they reach, an operator a literal', ({
    expect,
  }) => {
    expect.hasAssertions();
    expect(
      plantedUnnamed({
        absent: 'pnpm run nothing -c other.config.ts',
        lint: `oxlint -c ${ROOT_CONFIG_MODULES.oxlint}`,
        operator: "pnpm run lint '&&' knip",
        plain: 'pnpm run lint --quiet',
        renamed: 'pnpm run lint -c other.config.ts',
        two: `pnpm run unused -c other.config.ts`,
        unused: `oxlint -c ${ROOT_CONFIG_MODULES.oxlint} && knip --config ${ROOT_CONFIG_MODULES.knip}`,
      }),
    ).toStrictEqual([
      `renamed: oxlint -c ${ROOT_CONFIG_MODULES.oxlint} -c other.config.ts`,
      `two: knip --config ${ROOT_CONFIG_MODULES.knip} -c other.config.ts`,
    ]);
  });
});
