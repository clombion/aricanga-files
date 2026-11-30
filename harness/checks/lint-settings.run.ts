/** Runs of the locked oxlint over planted projects, for the `lint-settings` check. */

import type { AnyOxlintConfig, GateOxlintConfig } from '#lib/oxlint-shape.ts';
import { GLOBAL_INTL_PLANT, LOCALE_PLANTS, LOCALE_REPLACEMENTS, PLANTS } from './lint-settings.plants.ts';
import { OXLINT_REPORT, TYPED_OXLINT_CONFIG_FILES, codeOf, plantedLintRun, writeOxlintConfig } from '#lib/lint-rules.ts';
import { Project, finished } from '#lib/tools.ts';
import { object, parsed } from '#lib/config.ts';
import type { Diagnostic } from '#lib/lint-rules.ts';
import { LOCALE_BANS } from '#lib/oxlint-config.ts';
import type { LocaleName } from '#lib/oxlint-config.ts';
import type { NoOther } from '#lib/readonly.ts';
import { fromRoot } from '#lib/paths.ts';
import { isEmpty } from '#lib/lists.ts';
import { oxlintConfig } from '#lib/config-modules.ts';

/** A config's rule settings or options, as plain values. */
type Options = Readonly<Record<string, unknown>>;

/** A planted lint run: its exit status, and each file's rule codes and what oxlint shows for it (each diagnostic's message and help). */
interface Lint {
  readonly status: number;
  readonly codes: ReadonlyMap<string, readonly string[]>;
  readonly shown: ReadonlyMap<string, readonly string[]>;
}

/**
 * The repository's oxlint config, as oxlint loads it.
 *
 * @returns {Promise<GateOxlintConfig>} The config.
 */
async function repoConfig(): Promise<GateOxlintConfig> {
  const loaded = await oxlintConfig();
  return loaded;
}

/** What a planted lint config merges over the repository's: oxlint's options and rule settings, and no other field of its config. */
type Merged = Pick<AnyOxlintConfig, 'options' | 'rules'> & NoOther<AnyOxlintConfig, 'options' | 'rules'>;

/**
 * A copy of the repository's oxlint config with `merged`'s options merged over its options and its
 * rule settings over its rule settings; a field it would drop does not compile.
 *
 * @param {Merged} merged - The options and rule settings to merge over the config's.
 * @returns {Promise<AnyOxlintConfig>} The config.
 */
async function config(merged: Merged = {}): Promise<AnyOxlintConfig> {
  const repo = await repoConfig();
  return {
    ...repo,
    options: { ...repo.options, ...merged.options },
    rules: { ...repo.rules, ...merged.rules },
  };
}

/**
 * Some parts of an oxlint report's diagnostics, by file.
 *
 * @param {readonly Diagnostic[]} diagnostics - The report's diagnostics.
 * @param {(diagnostic: Readonly<Diagnostic>) => readonly string[]} parts - The parts of a diagnostic read.
 * @returns {ReadonlyMap<string, readonly string[]>} Each file's distinct parts, sorted.
 */
function byFile(
  diagnostics: readonly Diagnostic[],
  parts: (diagnostic: Readonly<Diagnostic>) => readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, readonly string[]>();
  for (const diagnostic of diagnostics) {
    found.set(diagnostic.file, [...new Set([...(found.get(diagnostic.file) ?? []), ...parts(diagnostic)])].toSorted());
  }
  return found;
}

/**
 * The rule codes of an oxlint report's diagnostics, by file.
 *
 * @param {readonly Diagnostic[]} diagnostics - The report's diagnostics.
 * @returns {ReadonlyMap<string, readonly string[]>} Each file's distinct codes, sorted.
 */
function codesByFile(diagnostics: readonly Diagnostic[]): ReadonlyMap<string, readonly string[]> {
  return byFile(diagnostics, (diagnostic) => [codeOf(diagnostic)]);
}

/**
 * One run of the locked oxlint over `files` in a planted project under `configText`.
 *
 * @param {Readonly<Record<string, string>>} files - Each planted file's text, by path.
 * @param {AnyOxlintConfig} planted - The config the run reads.
 * @returns {Promise<Lint>} The run's exit status, codes and what it shows.
 */
async function lint(files: Readonly<Record<string, string>>, planted: AnyOxlintConfig): Promise<Lint> {
  const project = await Project.create({ copies: TYPED_OXLINT_CONFIG_FILES });
  try {
    await writeOxlintConfig(project, planted);
    await project.write(
      'tsconfig.json',
      JSON.stringify({ compilerOptions: { jsx: 'preserve', types: [] }, extends: './tsconfig.base.json', include: ['src'] }),
    );
    await project.writeAll(Object.entries(files));
    const report = await project.tool(OXLINT_REPORT, 'oxlint', ...(await plantedLintRun()), '--format', 'json', ...Object.keys(files));
    const shown = byFile(report.diagnostics, (diagnostic) => [
      diagnostic.message,
      ...(diagnostic.help === undefined ? [] : [diagnostic.help]),
    ]);
    return { codes: codesByFile(report.diagnostics), shown, status: report.status };
  } finally {
    await project.remove();
  }
}

/**
 * The codes oxlint reports for each plant, and the codes each plant expects.
 *
 * @returns {Promise<readonly [Options, Options]>} The reported and the expected codes, by plant.
 */
async function plantedCodes(): Promise<readonly [Options, Options]> {
  const planted = Object.entries(PLANTS);
  const texts = Object.fromEntries(planted.map(([path, [text]]: readonly [string, readonly [string, readonly string[]]]) => [path, text]));
  const run = await lint(texts, await config());
  const found = run.codes;
  return [
    Object.fromEntries(planted.map(([path]: readonly [string, unknown]) => [path, found.get(path) ?? []])),
    Object.fromEntries(planted.map(([path, [, codes]]: readonly [string, readonly [string, readonly string[]]]) => [path, codes])),
  ];
}

/**
 * Whether oxlint shows a message: as a part of what it shows, or after its own sentence (`no-restricted-globals`
 * writes "Unexpected use of 'Intl'." before an entry's message).
 *
 * @param {readonly string[]} shown - What oxlint shows for a file.
 * @param {string} message - The message.
 * @returns {boolean} Whether it shows it.
 */
function shows(shown: readonly string[], message: string): boolean {
  return shown.some((part) => part === message || part.endsWith(`. ${message}`));
}

/**
 * The refused names whose message oxlint shows for each locale plant, and the name each plant
 * expects: its own (`LOCALE_BANS`), `Intl` for its read from `globalThis`.
 *
 * @returns {Promise<readonly [Options, Options]>} The shown and the expected names, by plant.
 */
async function plantedMessages(): Promise<readonly [Options, Options]> {
  const plants: readonly (readonly [string, LocaleName])[] = [
    ...LOCALE_BANS.words.map((name) => [LOCALE_PLANTS[name], name] as const),
    [GLOBAL_INTL_PLANT, 'Intl'],
  ];
  const paths = new Set(plants.map(([path]) => path));
  const texts = Object.entries(PLANTS).flatMap(([path, [text]]: readonly [string, readonly [string, readonly string[]]]) =>
    paths.has(path) ? [[path, text] as const] : [],
  );
  const run = await lint(Object.fromEntries(texts), await config());
  const named = (path: string): readonly string[] =>
    LOCALE_BANS.words.filter((name) => shows(run.shown.get(path) ?? [], LOCALE_BANS.of(name)));
  return [
    Object.fromEntries(plants.map(([path]) => [path, named(path)])),
    Object.fromEntries(plants.map(([path, name]) => [path, [name]])),
  ];
}

/**
 * The `v2-strict` rules of eslint-plugin-solid, read from the locked plugin.
 *
 * @returns {Promise<Options>} The rule settings.
 */
async function v2Strict(): Promise<Options> {
  const done = await finished(
    [
      process.execPath,
      '--input-type=module',
      '-e',
      "const m = await import('eslint-plugin-solid/configs/v2-strict'); process.stdout.write(JSON.stringify(m.default.rules));",
    ],
    { cwd: fromRoot() },
  );
  return object(parsed(done.stdout, 'v2-strict rules'), 'v2-strict rules');
}

/**
 * Whether a clause names a use: its word, whole.
 *
 * @param {string} clause - The clause.
 * @param {string} use - The use's word.
 * @returns {boolean} Whether the clause names it.
 */
function names(clause: string, use: string): boolean {
  return new RegExp(String.raw`(?<![\w])${use.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}(?![\w])`, 'u').test(clause);
}

/**
 * Each refused use without a clause of its own in its name's message (clauses end at `; `), naming it
 * and no other use of the name with its replacement (`LOCALE_REPLACEMENTS`), as `name: use`.
 *
 * @param {(name: LocaleName) => string} messageOf - Each name's message: the config's, or a planted one.
 * @returns {readonly string[]} The uses whose clause is not their own, or names no replacement.
 */
function missingReplacements(messageOf: (name: LocaleName) => string = (name) => LOCALE_BANS.of(name)): readonly string[] {
  return LOCALE_BANS.words.flatMap((name) => {
    const uses = LOCALE_REPLACEMENTS[name];
    const clauses = messageOf(name).split('; ');
    return uses
      .filter(([use, replacement]) => {
        const [own, ...more] = clauses.filter((clause) => names(clause, use));
        const alone = own !== undefined && isEmpty(more) && uses.every(([other]) => other === use || !names(own, other));
        return !alone || !own.includes(replacement);
      })
      .map(([use]) => `${name}: ${use}`);
  });
}

export type { Options };
export { config, lint, missingReplacements, plantedCodes, plantedMessages, repoConfig, v2Strict };
