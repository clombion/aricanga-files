/** The lock check of the `gate` check: the task's command, run in a planted project, read whole. */

import { EXIT_CLEAN, EXIT_FINDINGS } from '#lib/exit-status.ts';
import { Project, SUCCEEDS } from '#lib/tools.ts';
import type { Expected } from '#lib/ran-whole.ts';
import { repoTasks } from '#lib/repo-tasks.ts';

const LOCK_CHECK = 'lock:check';

/** Pnpm's code for a lockfile its manifest has moved past. */
const OUTDATED = 'ERR_PNPM_OUTDATED_LOCKFILE';

/**
 * What the check expects of a lock check: clean, or failing with pnpm's own code for an outdated
 * lockfile; a failing run that names no such code (a pnpm that could not run) is refused with its words.
 */
const LOCK_CHECKED: Expected<{ readonly status: number; readonly outdated: boolean }> = {
  read: (done) => {
    const outdated = `${done.stdout}${done.stderr}`.includes(OUTDATED);
    if ((done.status === EXIT_FINDINGS) !== outdated) {
      throw new Error(`pnpm exited ${String(done.status)} and ${outdated ? 'names' : 'does not name'} ${OUTDATED}`);
    }
    return { outdated, status: done.status };
  },
  statuses: [EXIT_CLEAN, EXIT_FINDINGS],
};

/**
 * A planted manifest pinning one dependency at `version`.
 *
 * @param {string} version - The version.
 * @returns {string} A planted manifest pinning one dependency at `version`.
 */
function manifest(version: string): string {
  return JSON.stringify({ devDependencies: { 'smol-toml': version }, name: 'plant', private: true, version: '0.0.0' });
}

/**
 * The lock-check task's command, split into its arguments.
 *
 * @returns {Promise<readonly string[]>} The command's arguments.
 */
async function lockCheckArguments(): Promise<readonly string[]> {
  const tasks = await repoTasks();
  const [command = ''] = tasks.get(LOCK_CHECK)?.commands ?? [];
  return command.split(' ');
}

/**
 * The status of a run of the lock check in a planted project after its lockfile is written for `written`
 * and its manifest moved to `current`.
 *
 * @param {string} written - The version the lockfile is written for.
 * @param {string} current - The version the manifest then pins.
 * @returns {Promise<{ readonly status: number; readonly outdated: boolean }>} The run's exit status and whether pnpm called the lockfile outdated.
 */
async function lockCheckAfter(written: string, current: string): Promise<{ readonly status: number; readonly outdated: boolean }> {
  const project = await Project.create({ linkModules: false });
  try {
    await project.write('package.json', manifest(written));
    await project.run(SUCCEEDS, 'pnpm', 'install', '--lockfile-only', '--ignore-scripts');
    await project.write('package.json', manifest(current));
    const checked = await project.run(LOCK_CHECKED, ...(await lockCheckArguments()));
    return checked;
  } finally {
    await project.remove();
  }
}

export { LOCK_CHECK, LOCK_CHECKED, lockCheckAfter, lockCheckArguments };
