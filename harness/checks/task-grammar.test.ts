/**
 * The task grammar reads every command of a task's or a hook's script as one of its five forms, split
 * on `&&`, `||`, `;` and `|` outside quotes, and refuses every other command: a wrapped or unlocked
 * tool, an installed package's entry run by `node`, a script `bash` runs outside the POC, a
 * substitution (a quote inside another quote's string read as its text), a subshell, a background
 * job, a line break, an escape outside quotes, and a `pnpm run` of a task the manifest lacks.
 */

import { binariesOf, grammarProblems, lockedBinaries, sourcesOf } from '#lib/repo-tasks.ts';
import { commandsOf, readScript, taskOf } from '#lib/task-grammar.ts';
import { describe, test } from 'vitest';
import { hooks, tasks } from '#lib/config.ts';
import type { Forms } from '#lib/task-grammar.ts';

/** The planted grammar's locked binaries and its POC directory. */
const FORMS: Forms = { bins: new Set(['knip', 'oxlint', 'playwright']), poc: (script) => script.startsWith('poc/') };

/**
 * What the grammar refuses in one planted task's script.
 *
 * @param {string} script - The planted task's script.
 * @returns {readonly string[]} Its problems.
 */
function problemsOf(script: string): readonly string[] {
  const every = tasks({ scripts: { other: 'oxlint', planted: script } });
  return grammarProblems(
    sourcesOf(every).filter((source) => source.where === 'planted'),
    { every, forms: FORMS },
  );
}

/** Scripts the grammar reads, each command one of its forms. */
const READ: readonly string[] = [
  'pnpm run other',
  'pnpm run other --edit {1}',
  'oxlint -c oxlint.config.ts',
  'node harness/scripts/gen-docs.ts --check',
  'pnpm install --frozen-lockfile --lockfile-only',
  'bash poc/lint.sh',
  "playwright test --project='Mobile Safari' && knip || oxlint; oxlint --format json | oxlint",
  'oxlint 2>&1',
  'oxlint \'$(not run)\' "a | b"',
];

/** Scripts the grammar refuses, each with the words of its refusal. */
const REFUSED = [
  ['pnpm exec oxlint', 'runs no form'],
  ['npx knip', 'runs no form'],
  ['pnpx oxlint', 'runs no form'],
  ['pnpm dlx knip', 'runs no form'],
  ['CI=1 oxlint', 'runs no form'],
  ['env CI=1 oxlint', 'runs no form'],
  ['cross-env CI=1 oxlint', 'runs no form'],
  ["sh -c 'oxlint'", 'runs no form'],
  ['node_modules/.bin/oxlint --quiet', 'runs no form'],
  ['node node_modules/oxlint/bin/oxlint', "an installed package's entry"],
  ['node ./node_modules/oxlint/bin/oxlint', "an installed package's entry"],
  ['node harness/../node_modules/oxlint/bin/oxlint', "an installed package's entry"],
  ['bash scripts/lint.sh', 'outside the POC'],
  ['bash poc/../../evil.sh', 'outside the POC'],
  ['pnpm install left-pad', 'installs a package'],
  ['pnpm install -g x', 'installs a package'],
  ['pnpm install --global', 'installs a package'],
  ['oxlint; rm -rf x', 'runs no form'],
  ['oxlint $(cat files)', 'a command substitution'],
  ['oxlint "`cat files`"', 'a command substitution'],
  [`oxlint "a'$(cat files)'"`, 'a command substitution'],
  ['oxlint "a\'`cat files`\'"', 'a command substitution'],
  [String.raw`oxlint \'$(cat files)`, 'an escape outside quotes'],
  ['oxlint\nnpx knip', 'a line break'],
  ['oxlint\rnpx knip', 'a line break'],
  ['(oxlint)', 'a subshell'],
  ['oxlint (cat files)', 'a subshell'],
  ['oxlint &', 'a background job'],
  ['oxlint &>/dev/null', 'a background job'],
  ['pnpm run absent', 'runs no task named absent'],
  ['oxlint &&', 'runs no form'],
  ['node -e "x"', 'node runs no script'],
  ['bash', 'bash runs no script'],
] as const;

describe('the task grammar', () => {
  test.for(READ)('reads each form: %s', (script, { expect }) => {
    expect.hasAssertions();
    expect(problemsOf(script)).toStrictEqual([]);
  });

  test.for(REFUSED)('refuses %s', ([script, reason], { expect }) => {
    expect.hasAssertions();
    expect(problemsOf(script)).toStrictEqual([expect.stringContaining(reason)]);
  });
});

describe('the task grammar, read by its parts', () => {
  test('splits a script on its operators outside quotes, and keeps each command as written', ({ expect }) => {
    expect.hasAssertions();
    expect(commandsOf(`a 'x && y' && b "|" || c ; d | e`)).toStrictEqual([`a 'x && y'`, 'b "|"', 'c', 'd', 'e']);
    expect(readScript(`oxlint "**/*.css" --x='a b'`, FORMS)).toStrictEqual([
      { args: ['**/*.css', '--x=a b'], kind: 'tool', tool: 'oxlint' },
    ]);
    expect(readScript(String.raw`oxlint "a\"b" 'c`, FORMS)).toStrictEqual([{ args: ['a"b', 'c'], kind: 'tool', tool: 'oxlint' }]);
  });

  test('reads the task a command runs by its pnpm run form alone', ({ expect }) => {
    expect.hasAssertions();
    expect(
      ['pnpm run lint --x', 'pnpm run $(echo lint)', 'pnpm exec lint', 'pnpm run --x'].map((command) => taskOf(command)),
    ).toStrictEqual(['lint', undefined, undefined, undefined]);
  });

  test("reads the locked binaries from the root manifest's dependencies and their installed bin fields", async ({ expect }) => {
    expect.hasAssertions();
    const bins = await lockedBinaries();
    const asked = ['commitlint', 'knip', 'knip-bun', 'oxlint', 'tsc', 'tsgolint', 'vitest', 'yaml', 'npx', 'pnpm', 'esbuild', 'acorn'];
    expect(asked.filter((bin) => bins.has(bin))).toStrictEqual([
      'commitlint',
      'knip',
      'knip-bun',
      'oxlint',
      'tsc',
      'tsgolint',
      'vitest',
      'yaml',
    ]);
  });

  test("names a string bin by the package's own name, as pnpm links it, and an object bin by its keys", ({ expect }) => {
    expect.hasAssertions();
    expect([
      binariesOf('mk-alias', { bin: 'bin/cmd.js', name: 'mkdirp' }),
      binariesOf('@scope/tool', { bin: 'cli.js', name: '@scope/tool' }),
      binariesOf('unnamed', { bin: 'cli.js' }),
      binariesOf('many', { bin: { one: 'a.js', two: 'b.js' }, name: 'many' }),
      binariesOf('none', { name: 'none' }),
    ]).toStrictEqual([['mkdirp'], ['tool'], ['unnamed'], ['one', 'two'], []]);
  });
});

describe('the task grammar over the hooks', () => {
  test("reads each hook's command it is handed beside the tasks, by the hook and its id", ({ expect }) => {
    expect.hasAssertions();
    const every = tasks({ scripts: { other: 'oxlint' } });
    const planted = hooks({ 'pre-commit': { commands: { lint: { run: 'pnpm exec oxlint' }, task: { run: 'pnpm run other' } } } });
    expect(grammarProblems(sourcesOf(every, planted), { every, forms: FORMS })).toStrictEqual([
      expect.stringMatching(/^pre-commit\.lint: pnpm exec oxlint: runs no form/u),
    ]);
  });
});
