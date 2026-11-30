/**
 * Every project lint rule fires on its must-fire fixtures and passes its must-stay-clean ones under the repository's oxlint, and every fixture compiles to the errors it declares.
 *
 * The plugin (`harness/lint-rules/plugin.ts`) holds exactly the declared rules; every rule has a
 * fixture folder with at least one must-fire and one must-stay-clean case, and every folder names a
 * rule. One oxlint run over a planted project, configured by the repository's oxlint configuration, must report
 * each rule on its must-fire fixtures and nothing at all on the must-stay-clean ones, and `tsc` over the same
 * project must report on each fixture exactly the error codes its `// tsc:` line declares, and nothing outside
 * the fixtures (`harness/lib/lint-fixtures.ts`). The config turns
 * on exactly the plugin's rules, each at the level the population gives it (`rule-levels.ts`: error,
 * and the mechanics rule off where no member has a mechanics module), and the README's table lists exactly them with their
 * descriptions. A rule's list restating the kernel's names is held live here: each name in
 * `view-imports`' `KERNEL_NAMES` is exported, under that name, by a kernel member's shipping module's own declaration.
 */

import { FixtureError, codesAt, compileProblems, fixtureFolders, fixtures, parseFixture, runFixtures } from '#lib/lint-fixtures.ts';
import { PLUGIN_NAME, RULES } from '#lint-rules/plugin.ts';
import { PLUGIN_PATH, configProblems } from './rule-levels.ts';
import { describe, test } from 'vitest';
import { Accepted } from '#lint-rules/exemptions.ts';
import type { CheckedConfig } from './rule-levels.ts';
import type { Fixture } from '#lib/lint-fixtures.ts';
import { KERNEL_NAMES } from '#lint-rules/rules/view-imports.ts';
import { oxlintConfig } from '#lib/config-modules.ts';
import { population } from '#lib/scope.ts';
import { shippedExportsOf } from '#lib/exports-of.ts';
import { textOf } from '#lib/source-files.ts';

const HARNESS_ID = 'project-lint-rules';

const DECLARED = new Accepted([
  'autofocus',
  'controlled',
  'flags',
  'json',
  'labels',
  'legacy',
  'mechanics',
  'mirrors',
  'own-keys',
  'specifier',
  'statics',
  'store-owner',
  'style-prop',
  'sync-parts',
  'test-expect',
  'total-reads',
  'view-imports',
  'vm-prop',
]);
const README = 'harness/lint-rules/README.md';
const TABLE_ROW = /^\| `aricanga\/(?<rule>[a-z-]+)` \| (?<description>.+) \|$/gmu;

/** What the README reads of a rule: its description. */
type Described = Readonly<{ meta: Readonly<{ docs: Readonly<{ description: string }> }> }>;

const ruleNames = (): readonly string[] => Object.keys(RULES).toSorted();
const descriptions = (): ReadonlyMap<string, string> =>
  new Map(Object.entries(RULES).map(([name, rule]: readonly [string, Described]) => [name, rule.meta.docs.description]));

/**
 * What breaks "every rule has a fixture folder with both kinds, and every folder a rule".
 *
 * @param {readonly string[]} rules - The rules.
 * @param {readonly string[]} folders - The folders.
 * @param {readonly Fixture[]} found - The fixtures found on disk.
 * @returns {readonly string[]} What breaks "every rule has a fixture folder with both kinds, and every folder a rule".
 */
function fixtureProblems(rules: readonly string[], folders: readonly string[], found: readonly Fixture[]): readonly string[] {
  const problems = folders.filter((folder) => !rules.includes(folder)).map((folder) => `fixtures/${folder}: no such rule`);
  for (const rule of rules) {
    for (const kind of ['fire', 'clean'] as const) {
      if (!found.some((fixture) => fixture.rule === rule && fixture.kind === kind)) {
        problems.push(`${rule}: no ${kind} fixture`);
      }
    }
  }
  return problems;
}

/**
 * What breaks "the README's table lists exactly the rules, with their descriptions".
 *
 * @param {string} readme - The readme.
 * @param {ReadonlyMap<string, string>} described - Each rule's description in the docs table, by rule.
 * @returns {readonly string[]} What breaks "the README's table lists exactly the rules, with their descriptions".
 */
function readmeProblems(readme: string, described: ReadonlyMap<string, string>): readonly string[] {
  const rows = new Map<string, string>();
  for (const row of readme.matchAll(TABLE_ROW)) {
    rows.set(row.groups?.['rule'] ?? '', row.groups?.['description'] ?? '');
  }
  const problems = [...rows.keys()].filter((rule) => !described.has(rule)).map((rule) => `README lists ${rule}: no such rule`);
  for (const [rule, description] of described) {
    const row = rows.get(rule);
    if (row === undefined) {
      problems.push(`README does not list ${rule}`);
    } else if (row !== description) {
      problems.push(`README describes ${rule} as "${row}", the rule as "${description}"`);
    }
  }
  return problems;
}

/**
 * Whether a fixture's lint holds: a must-fire fixture reports its rule, a must-stay-clean one nothing.
 *
 * @param {Fixture} fixture - The fixture.
 * @param {readonly string[]} codes - The codes its lint reported.
 * @returns {boolean} Whether it holds.
 */
function holds(fixture: Fixture, codes: readonly string[]): boolean {
  const [first] = codes;
  const verdicts: Readonly<Record<Fixture['kind'], () => boolean>> = {
    clean: () => first === undefined,
    fire: () => codes.includes(`${PLUGIN_NAME}(${fixture.rule})`),
  };
  return verdicts[fixture.kind]();
}

/**
 * The fixtures whose lint does not hold, with the codes reported, and the compile problems of the same run (`compileProblems`).
 *
 * @returns {Promise<{ readonly compile: readonly string[]; readonly lint: readonly { readonly codes: readonly string[]; readonly file: string }[] }>} What does not hold.
 */
async function unheldFixtures(): Promise<{
  readonly compile: readonly string[];
  readonly lint: readonly { readonly codes: readonly string[]; readonly file: string }[];
}> {
  const planted = await fixtures();
  const found = await runFixtures(planted);
  const lint = planted.flatMap((fixture) => {
    const codes = codesAt(found.lint, fixture.path);
    return holds(fixture, codes) ? [] : [{ codes, file: fixture.file }];
  });
  return { compile: compileProblems(planted, found.compiled), lint };
}

describe('the repository', () => {
  test('the plugin holds exactly the declared rules', ({ expect }) => {
    expect.hasAssertions();
    expect(ruleNames()).toStrictEqual([...DECLARED]);
  });

  test('every rule has must-fire and must-stay-clean fixtures, and every fixture folder a rule', async ({ expect }) => {
    expect.hasAssertions();
    const [folders, planted] = await Promise.all([fixtureFolders(), fixtures()]);
    const problems = fixtureProblems(ruleNames(), folders, planted);
    expect(problems).toStrictEqual([]);
  });

  test('the config turns on exactly the plugin rules, and the README lists them', async ({ expect }) => {
    expect.hasAssertions();
    const [config, readme, held] = await Promise.all([oxlintConfig(), textOf(README), population()]);
    expect(configProblems(config, ruleNames(), held)).toStrictEqual([]);
    expect(readmeProblems(readme, descriptions())).toStrictEqual([]);
  });

  test("each kernel name view-imports refuses is a kernel member's export", async ({ expect }) => {
    expect.hasAssertions();
    const held = await population();
    const exported = await shippedExportsOf(held, held.tiers.kernel);
    expect([...KERNEL_NAMES].filter((name) => !exported.has(name))).toStrictEqual([]);
  });

  test('each must-fire fixture fails on its rule, each must-stay-clean fixture passes, and each compiles to the errors it declares', async ({
    expect,
  }) => {
    expect.hasAssertions();
    await expect(unheldFixtures()).resolves.toStrictEqual({ compile: [], lint: [] });
  });
});

describe('the fixture reader', () => {
  test('reads a fixture and the path it is planted at', ({ expect }) => {
    expect.hasAssertions();
    const fixture = parseFixture('harness/lint-rules/fixtures/labels/fire-import.fixture', '// path: a/b.ts\nexport {};\n');
    expect(fixture).toStrictEqual({
      errors: [],
      file: 'harness/lint-rules/fixtures/labels/fire-import.fixture',
      kind: 'fire',
      path: 'a/b.ts',
      rule: 'labels',
      source: 'export {};\n',
    });
  });

  test.for([
    ['harness/lint-rules/fixtures/labels/broken.fixture', '// path: a.ts\n'],
    ['harness/lint-rules/fixtures/labels/fire.ts', '// path: a.ts\n'],
    ['harness/lint-rules/fixtures/labels/fire.fixture', 'export {};\n'],
  ] as const)('refuses the malformed fixture %s', ([file, text], { expect }) => {
    expect.hasAssertions();
    expect(() => parseFixture(file, text)).toThrow(FixtureError);
  });
});

function plantedFixture(rule: string, kind: 'fire' | 'clean'): Fixture {
  return { errors: [], file: `harness/lint-rules/fixtures/${rule}/${kind}.fixture`, kind, path: `${rule}-${kind}.ts`, rule, source: '' };
}

describe('the check', () => {
  test('sees a rule without a fixture of each kind, and a folder without a rule', ({ expect }) => {
    expect.hasAssertions();
    expect(
      fixtureProblems(['labels', 'json'], ['labels', 'json', 'gone'], [plantedFixture('labels', 'fire'), plantedFixture('json', 'clean')]),
    ).toStrictEqual(['fixtures/gone: no such rule', 'labels: no clean fixture', 'json: no fire fixture']);
    expect(fixtureProblems(['labels'], ['labels'], [plantedFixture('labels', 'fire'), plantedFixture('labels', 'clean')])).toStrictEqual(
      [],
    );
  });

  test('sees a rule the config leaves off, one it adds, one it only warns on, and a missing plugin, and reads each spelling of a level', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const held = await population();
    const config: CheckedConfig = {
      jsPlugins: ['eslint-plugin-solid'],
      rules: { 'aricanga/gone': 'error', 'aricanga/labels': 'warn', 'solid/no-destructure': 'error' },
    };
    expect(configProblems(config, ['json', 'labels'], held)).toStrictEqual([
      'jsPlugins does not load ./harness/lint-rules/plugin.ts',
      'aricanga/gone: not a rule of the plugin',
      'aricanga/labels: is "warn", not "error"',
      'aricanga/json: not turned on',
    ]);
    const near: CheckedConfig = {
      jsPlugins: [PLUGIN_PATH],
      rules: { 'aricanga/json': 'deny', 'aricanga/labels': ['error', { planted: [] }] },
    };
    expect(configProblems(near, ['json', 'labels'], held)).toStrictEqual([]);
  });

  test('sees a README row missing, extra or out of date', ({ expect }) => {
    expect.hasAssertions();
    const described = new Map([
      ['labels', 'one'],
      ['json', 'two'],
    ]);
    const readme = '| `aricanga/labels` | stale |\n| `aricanga/gone` | x |\n';
    expect(readmeProblems(readme, described)).toStrictEqual([
      'README lists gone: no such rule',
      'README describes labels as "stale", the rule as "one"',
      'README does not list json',
    ]);
    expect(readmeProblems('| `aricanga/labels` | one |\n| `aricanga/json` | two |\n', described)).toStrictEqual([]);
  });
});

export { HARNESS_ID, fixtureProblems, readmeProblems };
