/** The performance baseline folds every run's reports into each project's slowest timings, and writes them sorted. */

import { BASELINE, RUNNER, RUN_ARGUMENTS, recordBaseline, timingOf } from '#lib/performance-baseline.ts';
import { Project, clean, tool } from '#lib/tools.ts';
import { describe, test } from 'vitest';
import { list, object, parsed, stringOf } from '#lib/config.ts';
import { EXIT_CLEAN } from '#lib/exit-status.ts';
import type { Outcome } from '#lib/process.ts';
import { REPO_ROOT } from '#lib/paths.ts';
import { Scripted } from '#lib/doubles.ts';
import { textOf } from '#lib/source-files.ts';

/** The first scripted run, and the step to the next. */
const FIRST_RUN = 0;
const NEXT_RUN = 1;

/**
 * The projects the performance spec's configuration runs, as Playwright lists them.
 *
 * @returns {Promise<readonly string[]>} Their names, sorted.
 */
async function configuredProjects(): Promise<readonly string[]> {
  const projects = await tool(RUNNER, [...RUN_ARGUMENTS, '--list', '--reporter=json'], {
    cwd: REPO_ROOT,
    expected: clean((listed) => {
      const { config: listedConfig } = object(parsed(listed.stdout, 'the listing'), 'the listing');
      return list(object(listedConfig, 'the listed config')['projects'], 'the listed projects');
    }),
  });
  return projects.map((project: unknown) => stringOf(object(project, 'a listed project')['name'], 'a listed project name')).toSorted();
}

/** Two runs of the spec, as the files each leaves in the results directory. */
const RUN_FILES: readonly (readonly (readonly [string, string])[])[] = [
  [
    ['chromium/performance.json', '{"project":"chromium","render":10,"updates":50}'],
    ['webkit/performance.json', '{"project":"webkit","render":30,"updates":90}'],
    ['other-spec/result.txt', 'not a performance report'],
    ['odd/performance.json', '{"project":1,"render":2,"updates":3}'],
  ],
  [['chromium/performance.json', '{"project":"chromium","render":12,"updates":40}']],
];

/**
 * A planted results directory, removed when the test that plants it finishes, so a test running
 * beside it keeps its own.
 *
 * @param {Function} whenFinished - The planting test's `onTestFinished`, given the removal.
 * @returns {Promise<Project>} The directory.
 */
async function results(whenFinished: (removal: () => Promise<void>) => void): Promise<Project> {
  const project = await Project.create({ linkModules: false });
  whenFinished(async () => {
    await project.remove();
  });
  return project;
}

/** A run of the spec that exits clean, with no words. */
const CLEAN_RUN: Outcome = { argv: [RUNNER], kind: 'finished', status: EXIT_CLEAN, stderr: '', stdout: '' };

/**
 * A stand-in for the spec's runner: each scripted run writes its reports into the results directory,
 * and a run past the scripted ones trips.
 *
 * @param {Project} directory - The results directory.
 * @param {Scripted<string>} runs - The scripted run numbers, by call.
 * @param {Outcome} ended - How each run ends, once it has written its reports.
 * @returns {(name: string, args: readonly string[]) => Promise<Outcome>} The runner.
 */
function runner(
  directory: Readonly<Project>,
  runs: Readonly<Pick<Scripted<string>, 'answer'>>,
  ended: Outcome,
): (name: string, args: readonly string[]) => Promise<Outcome> {
  let index = FIRST_RUN;
  return async (): Promise<Outcome> => {
    const run = Number(runs.answer(`run ${String(index)}`));
    index += NEXT_RUN;
    await directory.writeAll(RUN_FILES.at(run) ?? []);
    return ended;
  };
}

/**
 * What the recording reports and writes over one run that ends as `ended`, or the refusal it stops with.
 *
 * @param {Project} directory - The results directory.
 * @param {Outcome} ended - How the run ends.
 * @returns {Promise<readonly string[]>} What it reported, the refusal last when it stopped.
 */
async function reportsOver(directory: Readonly<Project>, ended: Outcome): Promise<readonly string[]> {
  const said: string[] = [];
  try {
    await recordBaseline({
      out: (text) => {
        said.push(text);
      },
      results: directory.root,
      root: '/planted',
      run: runner(directory, new Scripted({ 'run 0': '0' }), ended),
      runs: 1,
      write: async () => {
        await Promise.resolve();
      },
    });
  } catch (error: unknown) {
    said.push(String(error));
  }
  return said;
}

describe('a recorded baseline', () => {
  test("keeps each project's slowest render and updates across runs, sorted by project", async ({ expect, onTestFinished }) => {
    expect.hasAssertions();
    const directory = await results(onTestFinished);
    const written = new Map<string, string>();
    const said: string[] = [];
    const runs = new Scripted({ 'run 0': '0', 'run 1': '1' });
    await recordBaseline({
      out: (text) => {
        said.push(text);
      },
      results: directory.root,
      root: '/planted',
      run: runner(directory, runs, CLEAN_RUN),
      runs: 2,
      write: async (relative, text) => {
        written.set(relative, await Promise.resolve(text));
      },
    });
    expect(Object.fromEntries(written)).toStrictEqual({
      [BASELINE]:
        '{\n  "chromium": {\n    "render": 12,\n    "updates": 50\n  },\n  "webkit": {\n    "render": 30,\n    "updates": 90\n  }\n}\n',
    });
    expect(said).toStrictEqual(['performance run exited 0\n', 'performance run exited 0\n', 'baseline written for chromium, webkit\n']);
    expect(runs.calls).toStrictEqual(['run 0', 'run 1']);
  });
});

describe("a recorded baseline's report", () => {
  test('names a run that failed with its status and its words, and stops at a run that did not finish', async ({
    expect,
    onTestFinished,
  }) => {
    expect.hasAssertions();
    const directory = await results(onTestFinished);
    const failed = await reportsOver(directory, {
      argv: [RUNNER],
      kind: 'finished',
      status: 1,
      stderr: 'Error: planted\n',
      stdout: 'ran 0\n',
    });
    expect(failed).toStrictEqual(['performance run exited 1\nran 0\nError: planted\n', 'baseline written for chromium, webkit\n']);
    const killed = await reportsOver(directory, { argv: [RUNNER], kind: 'signalled', signal: 'SIGKILL', stderr: 'half', stdout: '' });
    expect(killed).toStrictEqual([
      'ToolError: the performance run did not finish: {"argv":["playwright"],"kind":"signalled","signal":"SIGKILL","stderr":"half","stdout":""}',
    ]);
  });
});

describe('the performance run', () => {
  test('runs the performance spec alone on one worker, through Playwright', ({ expect }) => {
    expect.hasAssertions();
    expect(RUNNER).toBe('playwright');
    expect(RUN_ARGUMENTS).toStrictEqual([
      'test',
      '-c',
      'packages/characterisation/playwright.characterisation.config.ts',
      '--grep',
      '@performance',
      '--workers=1',
    ]);
  });
});

describe('the committed baseline', () => {
  test('names exactly the projects the performance spec runs in', async ({ expect }) => {
    expect.hasAssertions();
    const recorded = object(parsed(await textOf(BASELINE), BASELINE), BASELINE);
    const baseline = Object.keys(recorded).toSorted();
    await expect(configuredProjects()).resolves.toStrictEqual(baseline);
  });
});

describe('a performance report', () => {
  test('gives its project and timing', ({ expect }) => {
    expect.hasAssertions();
    expect(timingOf('{"project":"firefox","render":5,"updates":6}')).toStrictEqual(['firefox', { render: 5, updates: 6 }]);
  });

  test.for([
    ['a number', '3'],
    ['null', 'null'],
    ['an object missing its project', '{"render":1,"updates":2}'],
    ['an object missing its render', '{"project":"x","updates":2}'],
    ['an object missing its updates', '{"project":"x","render":1}'],
    ['a project that is no text', '{"project":1,"render":1,"updates":2}'],
    ['a render that is no number', '{"project":"x","render":"1","updates":2}'],
    ['updates that are no number', '{"project":"x","render":1,"updates":"2"}'],
  ] as const)('of another shape, %s, is no timing', ([_shape, text], { expect }) => {
    expect.hasAssertions();
    expect(timingOf(text)).toBeUndefined();
  });
});
