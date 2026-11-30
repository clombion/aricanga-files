/**
 * Oxlint's configuration names each member by its role, and oxlint lints exactly the held lintable files.
 *
 * The rules and overrides that name members read them from their roles; oxlint, run as the lint
 * task runs it, lists the files it lints, and the check compares that list (never an emulation of
 * oxlint's globs) with the listed lintable files the population holds.
 */

import { PLUGIN_PATH, configProblems } from './rule-levels.ts';
import { ROOT_CONFIG_MODULES, knipConfig, oxlintConfig } from '#lib/config-modules.ts';
import { describe, test } from 'vitest';
import { namedOverrides, oxlintConfigOf } from '#lib/oxlint-config.ts';
import type { CheckedConfig } from './rule-levels.ts';
import type { Population } from '#lib/scope.ts';
import { REPO_ROOT } from '#lib/paths.ts';
import { fieldMatches } from '#lint-rules/globs.ts';
import { isLintable } from '#lib/source-files.ts';
import { lintedFiles } from '#lib/lint-rules.ts';
import { plantedPopulation } from '#lib/planted-population.ts';
import { population } from '#lib/scope.ts';

const HARNESS_ID = 'oxlint-config';

/** oxlint's numeric spellings of off, warn and error. */
const NUMERIC_OFF = 0;
const NUMERIC_WARN = 1;
const NUMERIC_ERROR = 2;

/** Where a level's expected problems sit where a member has mechanics. */
const WITH_MECHANICS = 2;

/** The repository's root, as the URL a module specifier resolves under. */
const ROOT_URL = `file://${REPO_ROOT}/`;

/** The settings of a configuration that name members. */
interface MemberSettings {
  readonly mechanics: unknown;
  readonly flags: unknown;
  readonly owners: unknown;
  readonly purity: unknown;
  readonly node: readonly string[] | undefined;
}

/**
 * The settings over a planted population that name its members: the mechanics' files, a rule the test
 * infrastructure is outside of, the store owners, and each override's files.
 *
 * @param {Population} held - The population.
 * @returns {MemberSettings} The settings.
 */
function memberSettings(held: Population): MemberSettings {
  const config = oxlintConfigOf(held);
  const { rules } = config;
  return {
    flags: rules['aricanga/flags'],
    mechanics: rules['aricanga/mechanics'],
    node: namedOverrides(held).get('node')?.files,
    owners: rules['aricanga/store-owner'],
    purity: namedOverrides(held).get('reducer-purity')?.files,
  };
}

/**
 * The files of the node override over a population.
 *
 * @param {Population} held - The population.
 * @returns {readonly string[]} Its files; none where it has no node override.
 */
function nodeFiles(held: Population): readonly string[] {
  return namedOverrides(held).get('node')?.files ?? [];
}

describe('the oxlint configuration of a planted population', () => {
  test("names each member by its role's modules, wherever the member sits", async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(
      ['lib/sys/src/model/a.ts', 'lib/sys/src/system.ts', 'lib/sys/tests/a.ts', 'probe/tests/a.spec.ts', 'tools/core/src/a.ts'],
      [
        ['lib/sys/', 'system'],
        ['probe/', 'test-infrastructure'],
        ['tools/core/', 'foundation'],
      ],
    );
    const { flags, mechanics, node, owners, purity } = memberSettings(held);
    expect([mechanics, flags, owners, purity]).toStrictEqual([
      ['error', { files: ['lib/sys/src/model/**', 'tools/core/**'] }],
      ['error', { ignore: ['probe/**'] }],
      ['error', { owners: ['**/snapshot-adapter.ts', 'probe/**'] }],
      ['lib/sys/src/system.ts', 'lib/sys/src/model/**'],
    ]);
    expect([node?.includes('probe/tests/**'), node?.includes('lib/sys/tests/**')]).toStrictEqual([true, false]);
  });

  test('has no reducer override without a system model, and no glob the listing leaves empty', async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(
      ['packages/core/src/a.ts'],
      [
        ['packages/core/', 'foundation'],
        ['packages/other/', 'system'],
      ],
    );
    const { mechanics, node, purity } = memberSettings(held);
    expect([mechanics, purity, node]).toStrictEqual([
      ['error', { files: ['packages/core/**'] }],
      undefined,
      [
        'harness/**',
        './knip.config.ts',
        './oxlint.config.ts',
        './vitest.gate.config.ts',
        '**/*.spec.ts',
        '**/*.test.{ts,tsx}',
        '**/vite.config.ts',
        '**/playwright.*.config.{ts,tsx}',
      ],
    ]);
  });
});

describe('the Node env of test support', () => {
  test("reaches a member's test directory at any depth below it, and not a member that sits under a test directory", async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(
      ['packages/test/kit/src/a.ts', 'packages/ok/test/b.ts', 'packages/ok/src/test/c.ts', 'packages/ok/src/d.ts'],
      [
        ['packages/test/kit/', 'system'],
        ['packages/ok/', 'system'],
      ],
    );
    const node = nodeFiles(held);
    const inNode = (file: string): boolean => node.some((glob) => fieldMatches('files', glob, file));
    expect(
      ['packages/test/kit/src/a.ts', 'packages/ok/test/b.ts', 'packages/ok/src/test/c.ts', 'packages/ok/src/d.ts'].map((file) =>
        inNode(file),
      ),
    ).toStrictEqual([false, true, true, false]);
  });
});

/** The problem the config check gives the mechanics rule set at each level: where no member has mechanics, and where one has. */
const MECHANICS_LEVELS: readonly (readonly [CheckedConfig['rules'][string], readonly string[], readonly string[]])[] = [
  ['off', [], ['aricanga/mechanics: is "off", not "error"']],
  ['allow', [], ['aricanga/mechanics: is "allow", not "error"']],
  [NUMERIC_OFF, [], ['aricanga/mechanics: is 0, not "error"']],
  [['off', {}], [], ['aricanga/mechanics: is "off", not "error"']],
  ['error', ['aricanga/mechanics: is "error", not "off"'], []],
  ['deny', ['aricanga/mechanics: is "deny", not "off"'], []],
  [['error', { files: ['x'] }], ['aricanga/mechanics: is "error", not "off"'], []],
  [NUMERIC_ERROR, ['aricanga/mechanics: is 2, not "off"'], []],
  [NUMERIC_WARN, ['aricanga/mechanics: is 1, not "off"'], ['aricanga/mechanics: is 1, not "error"']],
  ['warn', ['aricanga/mechanics: is "warn", not "off"'], ['aricanga/mechanics: is "warn", not "error"']],
];

describe('the oxlint configuration of a population with no mechanics', () => {
  test('turns the Solid ban off where no member has a mechanics module, since its files may not be empty', async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(['ui/view/src/a.tsx'], [['ui/view/', 'view']]);
    expect(oxlintConfigOf(held).rules['aricanga/mechanics']).toBe('off');
  });

  test('is checked at that level: the mechanics rule off, in any spelling, and at error or warn refused; where a member has mechanics, the reverse', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const [bare, kernel] = await Promise.all([
      plantedPopulation(['ui/view/src/a.tsx'], [['ui/view/', 'view']]),
      plantedPopulation(['packages/core/src/a.ts'], [['packages/core/', 'foundation']]),
    ]);
    const verdicts = (held: Population): readonly (readonly string[])[] =>
      MECHANICS_LEVELS.map(([setting]) =>
        configProblems({ jsPlugins: [PLUGIN_PATH], rules: { 'aricanga/mechanics': setting } }, ['mechanics'], held),
      );
    expect([verdicts(bare), verdicts(kernel)]).toStrictEqual([
      MECHANICS_LEVELS.map(([, without]) => without),
      MECHANICS_LEVELS.map((level) => level[WITH_MECHANICS]),
    ]);
  });
});

describe('the repository', () => {
  test("loads oxlint's and knip's configurations, typed, from the root modules the tasks name", async ({ expect }) => {
    expect.hasAssertions();
    const [oxlint, knip, oxlintModule, knipModule] = await Promise.all([
      oxlintConfig(),
      knipConfig(),
      import('#root/oxlint.config.ts'),
      import('#root/knip.config.ts'),
    ]);
    expect([
      import.meta.resolve('#root/oxlint.config.ts'),
      import.meta.resolve('#root/knip.config.ts'),
      JSON.stringify(oxlint),
      JSON.stringify(knip),
    ]).toStrictEqual([
      new URL(ROOT_CONFIG_MODULES.oxlint, ROOT_URL).href,
      new URL(ROOT_CONFIG_MODULES.knip, ROOT_URL).href,
      JSON.stringify(oxlintModule.default),
      JSON.stringify(knipModule.default),
    ]);
  });

  test('oxlint, as the lint task runs it, lints exactly the listed lintable files the population holds', async ({ expect }) => {
    expect.hasAssertions();
    const [linted, held] = await Promise.all([lintedFiles(REPO_ROOT), population()]);
    const listed = new Set(held.listing);
    const lintable = held.listing.filter((file) => isLintable(file));
    expect(linted.filter((file) => listed.has(file))).toStrictEqual(lintable.filter((file) => held.holds(file)).toSorted());
    expect(lintable.filter((file) => !held.holds(file))).not.toStrictEqual([]);
  });
});

export { HARNESS_ID };
