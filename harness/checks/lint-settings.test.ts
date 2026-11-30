/**
 * oxlint, under this project's settings, fails each planted violation of a rule the harness rests on.
 *
 * One type-aware run of the locked oxlint over a planted project holding the repository's oxlint configuration
 * and `tsconfig.base.json`. Each plant is a file that must fail with exactly its rule; a described
 * `@ts-expect-error` and the clean plant must pass. The options are proven by removal: a lone
 * warning fails the run under `denyWarnings` and passes without it; an unused disable directive
 * fails under `reportUnusedDisableDirectives` and passes without it; an `eslint-disable` comment
 * silences nothing under `respectEslintDisableDirectives: false` and silences its rule with it.
 * `eslint-plugin-solid` is loaded as a JS plugin, a destructured component fails, and its rules in
 * the config are exactly its `v2-strict` config. Every category is on at error, and every rule the
 * config turns off, at the top level or in an override, in any spelling oxlint reads, is declared
 * with its reason: the enabled rule it contradicts, or the code it does not apply to; the mechanics
 * rule a population with no mechanics module turns off needs none (`rule-levels.ts`).
 */

import type { AnyOxlintConfig, GateOxlintConfig } from '#lib/oxlint-shape.ts';
import {
  ESLINT_DIRECTIVE_TEXT,
  LOCALE_REPLACEMENTS,
  UNUSED_DIRECTIVE_TEXT,
  WARNING_PLANT,
  WARNING_TEXT,
  swappedMessageOf,
} from './lint-settings.plants.ts';
import { EXIT_CLEAN, EXIT_FINDINGS } from '#lib/exit-status.ts';
import { UNUSED_DIRECTIVE, codeOf, oxlintDiagnostics } from '#lib/lint-rules.ts';
import { categoryProblems, enabled, turnedOff, undeclared } from './lint-settings.strictness.ts';
import { config, lint, missingReplacements, plantedCodes, plantedMessages, repoConfig, v2Strict } from './lint-settings.run.ts';
import { describe, test } from 'vitest';
import { ConfigError } from '#lib/config.ts';
import type { Options } from './lint-settings.run.ts';
import { plantedPopulation } from '#lib/planted-population.ts';
import { population } from '#lib/scope.ts';

const HARNESS_ID = 'lint-settings';

/** The numeric severities a config may write. */
const NUMERIC_OFF = 0;
const NUMERIC_ERROR = 2;

/**
 * The rule settings of the repository config.
 *
 * @returns {Promise<Options>} The settings, by rule.
 */
async function repoRules(): Promise<Options> {
  const repo = await repoConfig();
  return repo.rules;
}

/**
 * The JS plugins the repository config loads.
 *
 * @returns {Promise<readonly unknown[]>} The listed plugins.
 */
async function jsPlugins(): Promise<readonly unknown[]> {
  const repo = await repoConfig();
  return repo.jsPlugins ?? [];
}

describe("oxlint's report", () => {
  test('reads a diagnostic with no rule code as an unused directive, or else as unrecognised with its message, and refuses a report with no diagnostics', ({
    expect,
  }) => {
    expect.hasAssertions();
    const report = {
      diagnostics: [
        { code: 'eslint(no-console)', filename: 'a.ts', message: 'Unexpected console statement.' },
        { filename: 'a.ts', message: 'Unused oxlint-disable directive (no problems were reported from no-console).' },
        { filename: 'a.ts', message: 'A planted diagnostic with no rule code.' },
      ],
    };
    expect(oxlintDiagnostics(report).map((diagnostic) => codeOf(diagnostic))).toStrictEqual([
      'eslint(no-console)',
      UNUSED_DIRECTIVE,
      'unrecognised: A planted diagnostic with no rule code.',
    ]);
    expect(() => oxlintDiagnostics({})).toThrow(new ConfigError('oxlint output diagnostics is not a list: undefined'));
  });
});

describe('the repository config', () => {
  test('refuses the mechanics rule without its files, loudly, set bare or with an empty or missing option', async ({ expect }) => {
    expect.hasAssertions();
    const plant = { 'src/a.ts': 'export const value = 1;\n' };
    const bare = await lint(plant, await config({ rules: { 'aricanga/mechanics': 'error' } }));
    expect([
      bare.status,
      [...bare.codes.values()].flat().some((code) => code.includes('holds nothing without its files option')),
    ]).toStrictEqual([EXIT_FINDINGS, true]);
    await expect(lint(plant, await config({ rules: { 'aricanga/mechanics': ['error', {}] } }))).rejects.toThrow(
      /^\S+oxlint .*finished with words its reader refuses \(.*oxlint's report.*\)\nits stdout:\nFailed to setup JS plugin options:\nError: Options validation failed for rule 'aricanga\/mechanics':[\s\S]*should have required property 'files'/u,
    );
    await expect(lint(plant, await config({ rules: { 'aricanga/mechanics': ['error', { files: [] }] } }))).rejects.toThrow(
      /^\S+oxlint .*finished with words its reader refuses \(.*oxlint's report.*\)\nits stdout:\nFailed to setup JS plugin options:\nError: Options validation failed for rule 'aricanga\/mechanics':[\s\S]*should NOT have fewer than 1 items/u,
    );
  });

  test('fails each planted violation with exactly its rule, and passes the near misses', async ({ expect }) => {
    expect.hasAssertions();
    const [reported, expected] = await plantedCodes();
    expect(reported).toStrictEqual(expected);
  });

  test("reports each locale plant with its name's message, which names each use's replacement", async ({ expect }) => {
    expect.hasAssertions();
    const [reported, expected] = await plantedMessages();
    expect(reported).toStrictEqual(expected);
  });

  test("names, in each refused use's own clause of its name's message, that use's replacement or that it has none", ({ expect }) => {
    expect.hasAssertions();
    expect(missingReplacements()).toStrictEqual([]);
  });

  test("refuses a planted message joining every use in one clause, each replacement another use's", ({ expect }) => {
    expect.hasAssertions();
    const planted = missingReplacements(swappedMessageOf);
    expect(planted).toStrictEqual(LOCALE_REPLACEMENTS.Intl.map(([use]) => `Intl: ${use}`));
  });

  test('turns on exactly the rules of eslint-plugin-solid v2-strict, loaded as a JS plugin', async ({ expect }) => {
    expect.hasAssertions();
    const [plugins, rules, strict] = await Promise.all([jsPlugins(), repoRules(), v2Strict()]);
    expect(plugins).toContain('eslint-plugin-solid');
    expect(enabled(rules, 'solid/')).toStrictEqual(enabled(strict, 'solid/'));
  });
});

describe('the strictness of the config', () => {
  test('turns every category on at error', async ({ expect }) => {
    expect.hasAssertions();
    const repo = await repoConfig();
    expect(categoryProblems(repo)).toStrictEqual([]);
  });

  test('declares every rule it turns off with its reason', async ({ expect }) => {
    expect.hasAssertions();
    const [repo, held] = await Promise.all([repoConfig(), population()]);
    expect(undeclared(repo, held)).toStrictEqual([]);
  });

  test('needs no reason for the mechanics rule a population with no mechanics module turns off, and one for any other rule off, in any spelling', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const [repo, bare, kernel] = await Promise.all([
      repoConfig(),
      plantedPopulation(['packages/app/src/a.ts'], [['packages/app/', 'experience']]),
      plantedPopulation(['packages/core/src/a.ts'], [['packages/core/', 'foundation']]),
    ]);
    const planted: Pick<GateOxlintConfig, 'overrides' | 'rules'> = {
      overrides: repo.overrides,
      rules: { ...repo.rules, 'aricanga/mechanics': 'off', 'eslint/no-ternary': 'allow', 'oxc/planted': NUMERIC_OFF },
    };
    expect([undeclared(planted, bare), undeclared(planted, kernel)]).toStrictEqual([
      ['oxc/planted'],
      ['aricanga/mechanics', 'oxc/planted'],
    ]);
  });

  test('sees a category left out or below error, and a rule turned off at the top or in an override', ({ expect }) => {
    expect.hasAssertions();
    expect(categoryProblems({ categories: { correctness: 'error', style: 'warn' } })).toStrictEqual([
      'nursery is not at error',
      'pedantic is not at error',
      'perf is not at error',
      'restriction is not at error',
      'style is not at error',
      'suspicious is not at error',
    ]);
    const planted: Pick<GateOxlintConfig, 'overrides' | 'rules'> = {
      overrides: [{ files: ['x'], rules: { off: ['off'], warned: 'warn' } }],
      rules: { erred: 'error', gone: 'off' },
    };
    expect(turnedOff(planted)).toStrictEqual(['gone', 'off']);
  });
});

describe('each option, by removal', () => {
  test('denyWarnings: a lone warning fails the run, and passes without it', async ({ expect }) => {
    expect.hasAssertions();
    const warn: AnyOxlintConfig['rules'] = { 'eslint/no-debugger': 'warn' };
    const denied = await lint({ [WARNING_PLANT]: WARNING_TEXT }, await config({ rules: warn }));
    expect(denied.status).toBe(EXIT_FINDINGS);
    const allowed = await lint({ [WARNING_PLANT]: WARNING_TEXT }, await config({ options: { denyWarnings: false }, rules: warn }));
    expect(allowed.status).toBe(EXIT_CLEAN);
  });

  test('reportUnusedDisableDirectives: an unused directive passes without it', async ({ expect }) => {
    expect.hasAssertions();
    const run = await lint(
      { 'src/unused-directive.ts': UNUSED_DIRECTIVE_TEXT },
      await config({ options: { reportUnusedDisableDirectives: 'off' } }),
    );
    expect(run.status).toBe(EXIT_CLEAN);
  });

  test('respectEslintDisableDirectives: false, an eslint-disable comment silences its rule once respected', async ({ expect }) => {
    expect.hasAssertions();
    const run = await lint(
      { 'src/eslint-directive.ts': ESLINT_DIRECTIVE_TEXT },
      await config({ options: { respectEslintDisableDirectives: true } }),
    );
    expect(run.status).toBe(EXIT_CLEAN);
  });
});

describe('the rule comparison', () => {
  test('sees a missing, an extra and a disabled rule, and reads severities', ({ expect }) => {
    expect.hasAssertions();
    const rules = { other: 'error', 'solid/a': 'error', 'solid/b': NUMERIC_ERROR, 'solid/c': 'off', 'solid/d': ['warn', {}] };
    expect(enabled(rules, 'solid/')).toStrictEqual(['solid/a', 'solid/b', 'solid/d']);
    expect(enabled({ 'solid/a': NUMERIC_OFF, 'solid/b': 'allow', 'solid/c': 'deny' }, 'solid/')).toStrictEqual(['solid/c']);
  });
});

export { HARNESS_ID };
