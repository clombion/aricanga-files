/**
 * A planted Vitest run: a scratch project holding a copy of what the gate's guards load, a config
 * that loads them, and planted spec files, run by the repository's locked Vitest in a fixed order.
 * A guard is proven by what this run reports for each planted test. Every planted Vitest run is
 * read whole, by its JSON report (`vitestReport`) or its summary (`VITEST_SUMMARY`): Vitest exits 1
 * for a failed test and for a run it could not make, so a status the report or the summary does not
 * agree with is refused with the run's words.
 */

import { EXIT_CLEAN, EXIT_FINDINGS } from './exit-status.ts';
import { HARNESS_LIB, HARNESS_LINT_RULES } from './test-globs.ts';
import { list, object, parsed, stringOf, strings } from './config.ts';
import type { Expected } from './ran-whole.ts';
import { Project } from './tools.ts';
import { typescriptGlob } from './source-files.ts';

/** The setup module the gate's Vitest config loads for every test. */
const GUARDS = `${HARNESS_LIB}guards.ts`;

/**
 * What a planted Vitest project copies to load the guards: the harness library, the lint-rules
 * package that holds the exemption owner it imports, and the root manifest whose `imports` map
 * resolves the library's `#lint-rules/…` specifiers. Every planted run of the gate's guards copies
 * exactly these.
 */
const PLANTED_VITEST_COPIES: readonly string[] = [HARNESS_LIB, HARNESS_LINT_RULES, 'package.json'];

/** What a planted test ended as, and why it failed if it did. */
interface Outcome {
  readonly status: string;
  readonly failure: string;
}

const CONFIG = `export default {
  test: {
    environment: 'node',
    include: ['${typescriptGlob('planted/**/*.test')}'],
    setupFiles: ['./${GUARDS}'],
    sequence: { shuffle: false },
    fileParallelism: false,
  },
};
`;

/** The statuses a planted Vitest run may exit with: every test passed, or one failed. */
const VITEST_STATUSES: readonly number[] = [EXIT_CLEAN, EXIT_FINDINGS];

/** A Vitest run read by its JSON report: its exit status and the report. */
interface VitestRun {
  readonly status: number;
  readonly report: Readonly<Record<string, unknown>>;
}

/**
 * What a check expects of a Vitest run that writes its JSON report to `file` in `project`: the
 * report, parsed, and a clean status only where the report says the run succeeded (a run that wrote
 * no report, or one that cannot be read, is refused with the run's words; an error outside every
 * test fails a run whose report still says it succeeded, so a failing status alone is no refusal).
 *
 * @param {Readonly<Project>} project - The planted project.
 * @param {string} file - The report's file in the project.
 * @returns {Expected<VitestRun>} The expectation.
 */
function vitestReport(project: Readonly<Project>, file: string): Expected<VitestRun> {
  return {
    read: async (done) => {
      const report = object(parsed(await project.read(file), 'the Vitest report'), 'the Vitest report');
      if (report['success'] !== true && done.status === EXIT_CLEAN) {
        throw new Error('Vitest exited clean and its report says it did not succeed');
      }
      return { report, status: done.status };
    },
    statuses: VITEST_STATUSES,
  };
}

/** The tests line of Vitest's summary (`Tests  1 failed | 2 passed (3)`). */
const SUMMARY = /^\s*Tests\s+(?<counts>.+)$/mu;

/**
 * What a check expects of a Vitest run read by its summary: its status, the summary agreeing with it
 * (a failed test exactly when it exits 1).
 */
const VITEST_SUMMARY: Expected<number> = {
  read: (done) => {
    const counts = SUMMARY.exec(done.stdout)?.groups?.['counts'];
    if (counts === undefined || counts.includes(' failed') !== (done.status === EXIT_FINDINGS)) {
      throw new Error(`Vitest exited ${String(done.status)} and its summary does not say so`);
    }
    return done.status;
  },
  statuses: VITEST_STATUSES,
};

/**
 * Each test's outcome in a Vitest JSON report.
 *
 * @param {Readonly<Record<string, unknown>>} report - The parsed report.
 * @returns {ReadonlyMap<string, Outcome>} Each test's outcome, by the test's full name.
 */
function outcomesOf(report: Readonly<Record<string, unknown>>): ReadonlyMap<string, Outcome> {
  const assertions = list(report['testResults'], 'the test file results').flatMap((file) =>
    list(object(file, 'a test file result')['assertionResults'], "a test file's results"),
  );
  return new Map(
    assertions.map((assertion) => {
      const fields = object(assertion, 'a test result');
      const outcome: Outcome = {
        failure: strings(fields['failureMessages'], "a test's failure messages").join('\n'),
        status: stringOf(fields['status'], "a test's status"),
      };
      return [stringOf(fields['fullName'], "a test's full name"), outcome] as const;
    }),
  );
}

/**
 * Run planted spec files.
 *
 * @param {Readonly<Record<string, string>>} specs - Each planted spec's text, by its path under the planted project's root.
 * @returns {Promise<ReadonlyMap<string, Outcome>>} Each test's outcome, by its full name.
 */
async function runPlanted(specs: Readonly<Record<string, string>>): Promise<ReadonlyMap<string, Outcome>> {
  const project = await Project.create({ copies: PLANTED_VITEST_COPIES });
  try {
    await project.write('vitest.config.ts', CONFIG);
    await project.writeAll(Object.entries(specs).map(([path, text]: readonly [string, string]) => [`planted/${path}`, text] as const));
    const run = await project.tool(vitestReport(project, 'report.json'), 'vitest', 'run', '--reporter=json', '--outputFile=report.json');
    return outcomesOf(run.report);
  } finally {
    await project.remove();
  }
}

export { PLANTED_VITEST_COPIES, runPlanted, VITEST_SUMMARY, vitestReport };
