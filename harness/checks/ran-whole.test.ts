/**
 * A run a check reads is read whole (`ranWhole`, ran-whole.ts): its status one the check expects, and
 * its words read by the check's reading, else a refusal naming the command, how it ended and its
 * words on both streams. Each reading the planted runs share refuses the words a tool writes when it
 * could not do its work at the status it gives findings with (oxlint's configuration failure, a
 * tsc, knip, Vitest or pnpm that could not run).
 */

import { EXIT_BROKEN, EXIT_CLEAN, EXIT_FINDINGS } from '#lib/exit-status.ts';
import { Project, ToolError, findings } from '#lib/tools.ts';
import { VITEST_SUMMARY, vitestReport } from '#lib/planted-vitest.ts';
import { describe, test } from 'vitest';
import type { Expected } from '#lib/ran-whole.ts';
import type { Finished } from '#lib/process.ts';
import { KNIP_RUN } from '#lib/deadcode.ts';
import { LOCK_CHECKED } from './gate.lock.ts';
import { OXLINT_REPORT } from '#lib/lint-rules.ts';
import { TSC_RUN } from '#lib/projects.ts';
import { ranWhole } from '#lib/ran-whole.ts';

/**
 * A finished run of a planted command, with words on both streams.
 *
 * @param {number} status - Its exit status.
 * @param {string} stdout - Its words on stdout.
 * @returns {Finished} The run.
 */
function plantedRun(status: number, stdout: string): Finished {
  return { argv: ['planted-tool', '--flag'], kind: 'finished', status, stderr: 'its planted stderr', stdout };
}

/** What a reader refuses, as its refusal quotes it. */
const REFUSES = /its reader refuses \((?<reason>.*)\)\nits stdout:/u;

/**
 * Why a reading refused a planted run, as the refusal of a run read whole quotes it, or `read` if it read it.
 *
 * @param {Expected<unknown>} expected - The reading.
 * @param {number} status - The planted run's status.
 * @param {string} stdout - Its words on stdout.
 * @returns {Promise<string>} The reason, or `read`.
 */
async function refusal(expected: Expected<unknown>, status: number, stdout: string): Promise<string> {
  try {
    await ranWhole(plantedRun(status, stdout), expected);
    return 'read';
  } catch (error: unknown) {
    return REFUSES.exec(String(error))?.groups?.['reason'] ?? String(error);
  }
}

/** A reading that refuses every word but `read`. */
const READS_READ = findings((done) => {
  if (done.stdout !== 'read') {
    throw new Error('not the planted reading');
  }
  return done.status;
});

describe('a run read whole', () => {
  test('reads a run that ends with a status it expects and words its reader reads', async ({ expect }) => {
    expect.hasAssertions();
    await expect(ranWhole(plantedRun(EXIT_FINDINGS, 'read'), READS_READ)).resolves.toBe(EXIT_FINDINGS);
  });

  test('refuses a status it does not expect, naming the command and its words on both streams', async ({ expect }) => {
    expect.hasAssertions();
    await expect(ranWhole(plantedRun(EXIT_BROKEN, 'read'), READS_READ)).rejects.toThrow(
      new ToolError('planted-tool --flag finished with status 2, not 0 or 1\nits stdout:\nread\nits stderr:\nits planted stderr'),
    );
  });

  test("refuses words its reader refuses at a status it expects, with the reader's reason and the words on both streams", async ({
    expect,
  }) => {
    expect.hasAssertions();
    await expect(ranWhole(plantedRun(EXIT_FINDINGS, 'the tool could not build its configuration'), READS_READ)).rejects.toThrow(
      new ToolError(
        'planted-tool --flag finished with words its reader refuses (Error: not the planted reading)\nits stdout:\nthe tool could not build its configuration\nits stderr:\nits planted stderr',
      ),
    );
  });

  test('refuses a run that did not finish, naming how it ended', async ({ expect }) => {
    expect.hasAssertions();
    await expect(ranWhole({ argv: ['planted-tool'], kind: 'not-started', reason: 'spawn ENOENT' }, READS_READ)).rejects.toThrow(
      new ToolError('planted-tool ended not-started: spawn ENOENT'),
    );
    await expect(ranWhole({ argv: ['planted-tool'], kind: 'timed-out', timeoutMs: 5 }, READS_READ)).rejects.toThrow(
      new ToolError('planted-tool ended timed-out: it outlived its bound of 5 ms'),
    );
    await expect(
      ranWhole(
        { argv: ['planted-tool'], kind: 'signalled', signal: 'SIGSEGV', stderr: 'its crash words', stdout: 'its output' },
        READS_READ,
      ),
    ).rejects.toThrow(new ToolError('planted-tool ended signalled by SIGSEGV\nits stdout:\nits output\nits stderr:\nits crash words'));
  });
});

describe("the planted oxlint and tsc runs' readings", () => {
  test("refuses oxlint's run that wrote no report, or failed naming no diagnostic", async ({ expect }) => {
    expect.hasAssertions();
    const refused = await Promise.all([
      refusal(OXLINT_REPORT, EXIT_FINDINGS, 'Failed to setup JS plugin options'),
      refusal(OXLINT_REPORT, EXIT_FINDINGS, '{"diagnostics":[]}'),
      refusal(OXLINT_REPORT, EXIT_CLEAN, '{"diagnostics":[]}'),
    ]);
    expect(refused).toStrictEqual([
      expect.stringMatching(/^ConfigError: oxlint's report is not JSON: /u),
      'Error: oxlint failed and its report names no diagnostic',
      'read',
    ]);
  });

  test('refuses a tsc run that failed naming no diagnostic on a file, or could not build its program', async ({ expect }) => {
    expect.hasAssertions();
    const refused = await Promise.all([
      refusal(TSC_RUN, EXIT_FINDINGS, 'the planted tool could not run'),
      refusal(TSC_RUN, EXIT_FINDINGS, "error TS5058: The specified path does not exist: 'x'."),
      refusal(TSC_RUN, EXIT_FINDINGS, "error TS5023: Unknown compiler option '--planted-flag'."),
      refusal(TSC_RUN, EXIT_FINDINGS, "a.ts(1,7): error TS2322: Type 'string'.\nerror TS5023: Unknown compiler option '--planted-flag'."),
      refusal(TSC_RUN, EXIT_FINDINGS, "a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'."),
    ]);
    expect(refused).toStrictEqual([
      'Error: tsc failed and names no diagnostic on a file',
      "Error: tsc could not build its program: error TS5058: The specified path does not exist: 'x'.",
      "Error: tsc could not build its program: error TS5023: Unknown compiler option '--planted-flag'.",
      "Error: tsc could not build its program: error TS5023: Unknown compiler option '--planted-flag'.",
      'read',
    ]);
  });
});

describe("the planted knip and pnpm runs' readings", () => {
  test('refuses a knip run that failed naming no issue, or passed naming one', async ({ expect }) => {
    expect.hasAssertions();
    const refused = await Promise.all([
      refusal(KNIP_RUN, EXIT_FINDINGS, 'the planted tool could not run'),
      refusal(KNIP_RUN, EXIT_CLEAN, 'Unused files (1)\nsrc/a.ts'),
      refusal(KNIP_RUN, EXIT_FINDINGS, 'Unused files (1)\nsrc/a.ts'),
    ]);
    expect(refused).toStrictEqual([
      'Error: knip exited 1 and its report names no issue',
      'Error: knip exited 0 and its report names issue',
      'read',
    ]);
  });

  test('refuses a lock check that failed naming no outdated lockfile, or passed naming one', async ({ expect }) => {
    expect.hasAssertions();
    const refused = await Promise.all([
      refusal(LOCK_CHECKED, EXIT_FINDINGS, 'the planted tool could not run'),
      refusal(LOCK_CHECKED, EXIT_CLEAN, 'ERR_PNPM_OUTDATED_LOCKFILE'),
      refusal(LOCK_CHECKED, EXIT_FINDINGS, 'ERR_PNPM_OUTDATED_LOCKFILE'),
    ]);
    expect(refused).toStrictEqual([
      'Error: pnpm exited 1 and does not name ERR_PNPM_OUTDATED_LOCKFILE',
      'Error: pnpm exited 0 and names ERR_PNPM_OUTDATED_LOCKFILE',
      'read',
    ]);
  });
});

describe("the planted Vitest runs' readings", () => {
  test('refuses a Vitest run whose summary does not say how it ended', async ({ expect }) => {
    expect.hasAssertions();
    const refused = await Promise.all([
      refusal(VITEST_SUMMARY, EXIT_FINDINGS, 'the planted tool could not run'),
      refusal(VITEST_SUMMARY, EXIT_FINDINGS, '      Tests  2 passed (2)'),
      refusal(VITEST_SUMMARY, EXIT_FINDINGS, '      Tests  1 failed | 1 passed (2)'),
      refusal(VITEST_SUMMARY, EXIT_CLEAN, '      Tests  2 passed (2)'),
      refusal(VITEST_SUMMARY, EXIT_CLEAN, '      Tests  1 failed | 1 passed (2)'),
    ]);
    expect(refused).toStrictEqual([
      'Error: Vitest exited 1 and its summary does not say so',
      'Error: Vitest exited 1 and its summary does not say so',
      'read',
      'read',
      'Error: Vitest exited 0 and its summary does not say so',
    ]);
  });

  test('refuses a Vitest run that wrote no report, or exited clean on a report that did not succeed', async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create({ linkModules: false });
    try {
      await project.write('report.json', JSON.stringify({ success: false }));
      const refused = await Promise.all([
        refusal(vitestReport(project, 'report.json'), EXIT_CLEAN, ''),
        refusal(vitestReport(project, 'report.json'), EXIT_FINDINGS, ''),
        refusal(vitestReport(project, 'none.json'), EXIT_FINDINGS, 'the planted tool could not run'),
      ]);
      expect(refused).toStrictEqual([
        'Error: Vitest exited clean and its report says it did not succeed',
        'read',
        expect.stringMatching(/^Error: ENOENT/u),
      ]);
    } finally {
      await project.remove();
    }
  });
});
