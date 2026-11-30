/**
 * The level of a lint rule's setting, as oxlint reads its spellings, and the level each project lint
 * rule takes over a population: the checks of the config accept exactly it (`configProblems`, which
 * `project-lint-rules` runs, and the turned-off rules `lint-settings` declares).
 */

import type { GateOxlintConfig } from '#lib/oxlint-shape.ts';
import { PLUGIN_NAME } from '#lint-rules/plugin.ts';
import type { Population } from '#lib/scope.ts';
import { Vocabulary } from '#lint-rules/exemptions.ts';
import { isEmpty } from '#lib/lists.ts';
import { mechanicsGlobs } from '#lib/oxlint-config.ts';

/** What the config check reads of a config: the JS plugins it loads and its rule settings. */
type CheckedConfig = Pick<GateOxlintConfig, 'jsPlugins' | 'rules'>;

/** A rule's level. */
type Level = 'error' | 'off' | 'warn';

/** Each spelling of a level oxlint reads (`AllowWarnDeny`): its words and its numbers. */
const SPELLINGS: Vocabulary<Readonly<Record<'0' | '1' | '2' | 'allow' | 'deny' | 'error' | 'off' | 'warn', Level>>> = new Vocabulary<
  Readonly<Record<'0' | '1' | '2' | 'allow' | 'deny' | 'error' | 'off' | 'warn', Level>>
>({ '0': 'off', '1': 'warn', '2': 'error', allow: 'off', deny: 'error', error: 'error', off: 'off', warn: 'warn' });

/** The project rule a population turns off when it gives it no files: it holds nothing without them. */
const MECHANICS_RULE = 'aricanga/mechanics';

/**
 * A rule setting's level: the setting, or the first entry of `[level, options]`, in any spelling
 * oxlint reads; undefined for a setting that spells none.
 *
 * @param {unknown} setting - A rule's setting in a config.
 * @returns {Level | undefined} Its level.
 */
function levelOf(setting: unknown): Level | undefined {
  const entries: readonly unknown[] = Array.isArray(setting) ? setting : [setting];
  const [first] = entries;
  const spelled = typeof first === 'number' ? String(first) : first;
  return SPELLINGS.has(spelled) ? SPELLINGS.of(spelled) : undefined;
}

/**
 * The level a project lint rule takes over a population (js261126-E): error, and the mechanics rule
 * off where the population gives it no mechanics module, since it holds nothing without its files.
 *
 * @param {string} rule - The rule's configured name.
 * @param {Population} held - The population.
 * @returns {Level} Its level.
 */
function projectLevel(rule: string, held: Population): Level {
  return rule === MECHANICS_RULE && isEmpty(mechanicsGlobs(held)) ? 'off' : 'error';
}

/** The plugin's module, as the config loads it. */
const PLUGIN_PATH = './harness/lint-rules/plugin.ts';

/**
 * What is wrong with one plugin rule's setting: a level other than the one the population gives it
 * (`projectLevel`), in any spelling oxlint reads.
 *
 * @param {string} name - The rule's configured name.
 * @param {unknown} setting - Its setting.
 * @param {Level} decided - The level the population gives it.
 * @returns {readonly string[]} The rule's problem, if any.
 */
function levelProblems(name: string, setting: unknown, decided: Level): readonly string[] {
  const entries: readonly unknown[] = Array.isArray(setting) ? setting : [setting];
  const [written] = entries;
  return levelOf(setting) === decided ? [] : [`${name}: is ${JSON.stringify(written)}, not "${decided}"`];
}

/**
 * What breaks "the config turns on exactly the plugin's rules, each at the level the population
 * gives it": a plugin not loaded, a rule of no plugin, a rule at another level, a rule left out.
 *
 * @param {CheckedConfig} config - The config.
 * @param {readonly string[]} rules - The plugin's rules.
 * @param {Population} held - The population the config is built over.
 * @returns {readonly string[]} What breaks it.
 */
function configProblems(
  config: Pick<GateOxlintConfig, 'jsPlugins' | 'rules'>,
  rules: readonly string[],
  held: Population,
): readonly string[] {
  const plugins: readonly unknown[] = config.jsPlugins ?? [];
  const loaded = plugins.includes(PLUGIN_PATH) ? [] : [`jsPlugins does not load ${PLUGIN_PATH}`];
  const prefix = `${PLUGIN_NAME}/`;
  const settings: Readonly<Record<string, unknown>> = config.rules;
  const configured = Object.keys(settings).filter((name) => name.startsWith(prefix));
  const wrong = configured.flatMap((name) =>
    rules.includes(name.slice(prefix.length))
      ? levelProblems(name, settings[name], projectLevel(name, held))
      : [`${name}: not a rule of the plugin`],
  );
  const on = new Set(configured.map((name) => name.slice(prefix.length)));
  return [...loaded, ...wrong, ...rules.filter((rule) => !on.has(rule)).map((rule) => `${prefix}${rule}: not turned on`)];
}

export type { CheckedConfig };
export { PLUGIN_PATH, configProblems, levelOf, projectLevel };
