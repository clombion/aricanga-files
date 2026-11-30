/** The renderers of the generated blocks, and the reading of check modules, over planted inputs. */

import { OPENINGS, PATH } from './generated-render.plants.ts';
import { checkList, pinTable, taskTable } from '#lib/generated-render.ts';
import { describe, test } from 'vitest';
import type { CheckModule } from '#lib/checks.ts';
import { ConfigError } from '#lib/config.ts';
import { LOCK } from './scope.plants.ts';
import { checkModules } from '#lib/checks.ts';
import { pinned } from '#lib/pins.ts';
import { run } from '#lib/generated.ts';

/**
 * What the check list reads of one planted module: the modules it lists, or its refusal's words.
 *
 * @param {string} text - The module's text.
 * @returns {readonly CheckModule[] | string} The modules, or the refusal's words.
 */
function readingOf(text: string): readonly CheckModule[] | string {
  try {
    return checkModules([[PATH, text]]);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.message;
    }
    throw error;
  }
}

const DOC = "/**\n * Holds the planted rule.\n */\n\nconst HARNESS_ID = 'planted';\n";

describe('the check modules', () => {
  test('are the modules declaring an id, sorted by id then path, each with its doc line', ({ expect }) => {
    expect.hasAssertions();
    const modules = checkModules([
      ['b.test.ts', DOC],
      ['a.test.ts', DOC],
      ['c.test.ts', DOC.replace("'planted'", "'another'")],
      ['helper.ts', '/** No id here. */\n'],
    ]);
    expect(modules).toStrictEqual([
      { harnessId: 'another', path: 'c.test.ts', summary: 'Holds the planted rule.' },
      { harnessId: 'planted', path: 'a.test.ts', summary: 'Holds the planted rule.' },
      { harnessId: 'planted', path: 'b.test.ts', summary: 'Holds the planted rule.' },
    ]);
  });

  test('refuse a check module that opens with no doc comment, naming it', ({ expect }) => {
    expect.hasAssertions();
    expect(() => checkModules([['bare.test.ts', "const HARNESS_ID = 'bare';\n"]])).toThrow(
      new ConfigError('the check module bare.test.ts opens with no doc comment stating what it holds'),
    );
  });

  test.for(OPENINGS)('reads %s as its parsed tree gives it', ([, text, read], { expect }) => {
    expect.hasAssertions();
    expect(readingOf(text)).toStrictEqual(read);
  });
});

describe('the renderers', () => {
  test('list each check with its path and doc line', ({ expect }) => {
    expect.hasAssertions();
    expect(checkList([{ harnessId: 'planted', path: 'a.test.ts', summary: 'Holds it.' }])).toBe('- `planted` (`a.test.ts`): Holds it.');
  });

  test('tabulate each pin with its upstream, and refuse a pin no upstream names', ({ expect }) => {
    expect.hasAssertions();
    const pins = pinned([{ dir: 'packages/app/', manifest: { devDependencies: { vite: '^8.0.0' } } }], LOCK);
    expect(pinTable(pins, new Map([['vite', 'vitejs/vite']]))).toBe(
      [
        '| Tool | Upstream | Pinned in | Pin |',
        '| --- | --- | --- | --- |',
        '| `vite` | [vitejs/vite](https://github.com/vitejs/vite) | `pnpm-lock.yaml (packages/app)` | 8.3.8 |',
      ].join('\n'),
    );
    expect(() => pinTable(pins, new Map())).toThrow(new ConfigError('no upstream repository is named for the pinned tool "vite"'));
  });

  test('refuse to tabulate a pin with no version', ({ expect }) => {
    expect.hasAssertions();
    const pins = pinned([{ dir: 'gone/', manifest: { devDependencies: { planted: '^1' } } }], LOCK);
    expect(() => pinTable(pins, new Map([['planted', 'owner/planted']]))).toThrow(
      new ConfigError('no version is pinned for "planted" in pnpm-lock.yaml (gone)'),
    );
  });

  test('tabulate the entry tasks and the tasks that lock first, escaping a pipe', ({ expect }) => {
    expect.hasAssertions();
    const tasks = [
      { commands: ['pnpm run lint'], name: 'check', script: 'pnpm run lint' },
      { commands: ['pnpm run lock:check', 'oxlint'], name: 'lint', script: 'pnpm run lock:check && oxlint | tee' },
      { commands: ['vite'], name: 'dev', script: 'vite' },
      { commands: [], name: 'empty', script: '' },
    ];
    expect(taskTable(tasks, new Set(['check']))).toBe(
      [
        '| Command | Runs |',
        '| --- | --- |',
        '| `pnpm run check` | `pnpm run lint` |',
        '| `pnpm run lint` | `pnpm run lock:check && oxlint \\| tee` |',
      ].join('\n'),
    );
  });
});

describe('the repository', () => {
  test('has every generated block current, run in-process', async ({ expect }) => {
    expect.hasAssertions();
    await expect(run(true)).resolves.toStrictEqual([]);
  });
});
