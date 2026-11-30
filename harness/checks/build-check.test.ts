/**
 * The gate builds every held Vite app in check mode, and a build that fails or writes into the checkout fails.
 *
 * `build:check` runs `harness/scripts/build-check.ts`: each app is built with Node's own config
 * loader into a temporary directory while the checkout's untracked and ignored files are watched.
 * Planted in a scratch repository: a broken import fails, a clean module passes, and a config whose
 * plugin writes a file into its app fails while one that writes nowhere passes. The apps are each
 * member whose root holds a `vite.config.ts`, held over a planted population: a nested or harness
 * `vite.config.ts` is no app.
 */

import { EXIT_CLEAN, EXIT_FINDINGS } from '#lib/exit-status.ts';
import { Project, SUCCEEDS } from '#lib/tools.ts';
import { VITE_BUILD, apps, appsOf, checkBuild } from '#lib/build.ts';
import { describe, test } from 'vitest';
import { inSequence } from '#lib/lists.ts';
import { plantedPopulation } from '#lib/planted-population.ts';

const HARNESS_ID = 'build-check';

const INDEX = '<!doctype html><html><body><script type="module" src="./main.ts"></script></body></html>\n';
const QUIET_CONFIG = 'export default { logLevel: "silent" };\n';
const WRITING_CONFIG = [
  "import { writeFileSync } from 'node:fs';",
  "import { join } from 'node:path';",
  'export default {',
  '  plugins: [{ name: "plant", buildStart() { writeFileSync(join(import.meta.dirname, "made.json"), "{}"); } }],',
  '};',
  '',
].join('\n');

async function plantedBuild(main: string, config: string): ReturnType<typeof checkBuild> {
  const project = await Project.create();
  try {
    await project.run(SUCCEEDS, 'git', 'init', '-q');
    await project.writeAll([
      ['.gitignore', 'node_modules\n'],
      ['app/index.html', INDEX],
      ['app/main.ts', main],
      ['app/vite.config.ts', config],
    ]);
    const result = await checkBuild('app', project.root);
    return result;
  } finally {
    await project.remove();
  }
}

describe('the repository', () => {
  test('builds every held app and writes nothing into the checkout', async ({ expect }) => {
    expect.hasAssertions();
    const found = await apps();
    expect(found).not.toStrictEqual([]);
    const results = await inSequence(found, async (app) => {
      const result = await checkBuild(app);
      return result;
    });
    expect(results.filter((result) => result.status !== EXIT_CLEAN).map((result) => result.output)).toStrictEqual([]);
    expect(results.flatMap((result) => result.written)).toStrictEqual([]);
  });
});

describe('the apps', () => {
  test('are the members whose root holds a vite.config.ts, whatever their role: one of a role without it, a nested or a harness vite.config.ts is no app', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(
      [
        'packages/app/vite.config.ts',
        'packages/other/src/main.ts',
        'packages/core/sub/vite.config.ts',
        'packages/kit/vite.config.ts',
        'packages/view/src/main.ts',
        'harness/x/vite.config.ts',
      ],
      [
        ['packages/app/', 'experience'],
        ['packages/other/', 'experience'],
        ['packages/core/', 'foundation'],
        ['packages/kit/', 'foundation'],
        ['packages/view/', 'view'],
      ],
    );
    expect(appsOf(held)).toStrictEqual(['packages/app', 'packages/kit']);
  });
});

describe("a Vite build's reading", () => {
  test("reads a failing build by Vite's own words, and refuses one that names no failed build", ({ expect }) => {
    expect.hasAssertions();
    const failed = {
      argv: ['vite', 'build'],
      kind: 'finished',
      status: EXIT_FINDINGS,
      stderr: 'error during build:\nplanted\n',
      stdout: '',
    } as const;
    expect(VITE_BUILD.read(failed)).toBe(failed);
    expect((): unknown => VITE_BUILD.read({ ...failed, stderr: 'Error: could not load the config\n' })).toThrow(
      'a failing build names no "error during build"',
    );
  });
});

describe('the build check', () => {
  test('fails a planted broken import', async ({ expect }) => {
    expect.hasAssertions();
    const result = await plantedBuild("import { gone } from './missing';\nexport const x = gone;\n", QUIET_CONFIG);
    expect(result.output).toContain("Could not resolve './missing' in app/main.ts");
    expect(result.status).toBe(EXIT_FINDINGS);
  });

  test('passes a planted clean module', async ({ expect }) => {
    expect.hasAssertions();
    const result = await plantedBuild('export const x = 1;\n', QUIET_CONFIG);
    expect([result.status, result.written], `the build's words: ${result.output}`).toStrictEqual([EXIT_CLEAN, []]);
  });

  test('sees a build that writes into its checkout', async ({ expect }) => {
    expect.hasAssertions();
    const result = await plantedBuild('export const x = 1;\n', WRITING_CONFIG);
    expect([result.status, result.written], `the build's words: ${result.output}`).toStrictEqual([EXIT_CLEAN, ['app/made.json']]);
  });
});

export { HARNESS_ID };
