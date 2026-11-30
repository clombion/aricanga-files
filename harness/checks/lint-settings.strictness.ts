/**
 * The strictness of the gate's oxlint config, for the `lint-settings` check: every category on at
 * error, and the rules it turns off, at the top level and in every override, in any spelling oxlint
 * reads, each declared with its reason in `TURNED_OFF`.
 */

import { Accepted, Exemptions } from '#lint-rules/exemptions.ts';
import { levelOf, projectLevel } from './rule-levels.ts';
import type { GateOxlintConfig } from '#lib/oxlint-shape.ts';
import type { Options } from './lint-settings.run.ts';
import type { Population } from '#lib/scope.ts';

/** The oxlint rule categories: the config turns every one on at error. */
const CATEGORIES = new Accepted(['correctness', 'suspicious', 'perf', 'pedantic', 'style', 'restriction', 'nursery']);

/**
 * The rules the config turns off, each with its reason: the enabled rule it contradicts, the
 * mirrored config that turns it off, or the code it does not apply to. A rule turned off and not
 * listed fails, and so does an entry the config does not turn off.
 */
const TURNED_OFF = Exemptions.grouped({
  'a Vitest setup file registers its hooks at top level, outside any describe; the override holds only harness/lib/guards.ts': [
    'vitest/require-top-level-describe',
  ],
  'asks for the truthy and falsy matchers vitest/prefer-strict-boolean-matchers refuses; toBe(true) and toBe(false) stay': [
    'vitest/prefer-to-be-falsy',
    'vitest/prefer-to-be-truthy',
  ],
  'bans Node builtins from browser code; the override turns it off only for the code that runs on Node': ['import/no-nodejs-modules'],
  'contradicts eslint/prefer-object-spread': ['oxc/no-rest-spread-properties'],
  'contradicts import/no-default-export, which holds every module to named exports': [
    'import/no-named-export',
    'import/prefer-default-export',
  ],
  'contradicts promise/prefer-await-to-then': ['oxc/no-async-await'],
  "contradicts the owner registry's settings rule (harness/lib/owner-rules.ts), which grants its owner, harness/lib/process.ts, every read of process.env and refuses every read to every other module, in every form; this rule sees the member form alone":
    ['node/no-process-env'],
  'contradicts typescript/prefer-optional-chain': ['oxc/no-optional-chaining'],
  'contradicts unicorn/no-null: absence is written undefined, the form exactOptionalPropertyTypes types': ['eslint/no-undefined'],
  'contradicts unicorn/prefer-ternary': ['eslint/no-ternary'],
  'contradicts unicorn/prefer-top-level-await; the browser entries are ES modules': ['node/no-top-level-await'],
  'contradicts vitest/prefer-importing-vitest-globals': ['vitest/no-importing-vitest-globals'],
  'contradicts vitest/require-hook': ['vitest/no-hooks'],
  "has no setting for Solid's `for`; label association is the project rule aricanga/labels (ADR-0008)": [
    'jsx-a11y/label-has-associated-control',
  ],
  'off in eslint-plugin-solid v2-strict, which the config mirrors exactly (the v2-strict test below)': [
    'solid/no-react-deps',
    'solid/no-array-handlers',
    'solid/prefer-show',
    'solid/no-proxy-apis',
    'solid/prefer-classlist',
  ],
  'oxlint, knip, stylelint, Vite, Playwright and Vitest load the plugin and config modules through their default export; the override holds only those (the root modules anchored at the root)':
    ['import/no-default-export'],
  "restates the gate config's one testTimeout, which the vitest-settings check holds": ['vitest/require-test-timeout'],
  "the TypeScript API exposes a symbol's kind only as bit flags; the override holds only harness/lib/checker.ts": ['eslint/no-bitwise'],
});

/**
 * The rules a config turns on, among those named with `prefix`: set at any level but off, in any
 * spelling oxlint reads (`levelOf`).
 *
 * @param {Options} rules - A config's rule settings.
 * @param {string} prefix - The start of the rule names to read.
 * @returns {readonly string[]} The enabled rules, sorted.
 */
function enabled(rules: Options, prefix: string): readonly string[] {
  return Object.keys(rules)
    .filter((rule) => rule.startsWith(prefix) && levelOf(rules[rule]) !== 'off')
    .toSorted();
}

/**
 * The rules a config turns off, at the top level and in every override.
 *
 * @param {Pick<GateOxlintConfig, 'overrides' | 'rules'>} repo - The config.
 * @returns {readonly string[]} The rules turned off, sorted.
 */
function turnedOff(repo: Pick<GateOxlintConfig, 'overrides' | 'rules'>): readonly string[] {
  const ruleSets = [repo.rules, ...repo.overrides.map((entry) => entry.rules)];
  const off = ruleSets.flatMap((all: Options) => {
    const on = new Set(enabled(all, ''));
    return Object.keys(all).filter((rule) => !on.has(rule));
  });
  return [...new Set(off)].toSorted();
}

/**
 * The rules a config turns off that `TURNED_OFF` does not declare, and the entries it turns none of
 * off: a project rule the population turns off for want of files (`projectLevel`) needs no entry.
 *
 * @param {Pick<GateOxlintConfig, 'overrides' | 'rules'>} repo - The config.
 * @param {Population} held - The population the config is built over.
 * @returns {readonly string[]} The rules turned off with no reason.
 */
function undeclared(repo: Pick<GateOxlintConfig, 'overrides' | 'rules'>, held: Population): readonly string[] {
  return TURNED_OFF.unexempted(turnedOff(repo).filter((rule) => projectLevel(rule, held) !== 'off'));
}

/**
 * The categories a config does not turn on at error.
 *
 * @param {Pick<GateOxlintConfig, 'categories'>} repo - The config.
 * @returns {readonly string[]} One problem per category.
 */
function categoryProblems(repo: Pick<GateOxlintConfig, 'categories'>): readonly string[] {
  const levels = new Map(Object.entries(repo.categories));
  return [...CATEGORIES].filter((category) => levels.get(category) !== 'error').map((category) => `${category} is not at error`);
}

export { categoryProblems, enabled, turnedOff, undeclared };
