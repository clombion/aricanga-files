/**
 * The TypeScript projects the gate type-checks: every held `tsconfig*.json` but the shared base,
 * derived from the listing so a new project is checked the moment it exists; and a tsc run read
 * whole (`TSC_RUN`), which every run of the locked tsc is read by.
 */

import { EXIT_CLEAN, EXIT_FINDINGS } from './exit-status.ts';
import type { Expected } from './ran-whole.ts';
import type { Finished } from './process.ts';
import { heldFiles } from './scope.ts';
import { tool } from './tools.ts';

const BASE = 'tsconfig.base.json';

const PROJECT = /(?:^|\/)tsconfig(?:\.[a-z]+)?\.json$/u;

/** A diagnostic of tsc's plain output (`--pretty false`) on a file: `file(line,col): error TSnnnn: …`. */
const DIAGNOSTIC = /^.+\(\d+,\d+\): error TS\d+: /mu;

/** An error tsc gives on no file: its own words when it could not build the program (TS5058, a missing project; TS5023, an unknown flag). */
const PROGRAM_ERROR = /^(?<line>error TS\d+: .*)$/mu;

/**
 * What a check expects of a tsc run: clean, or failing with a diagnostic on a file; a run that gives
 * an error on no file (a tsc that could not build its program) or fails naming no diagnostic is
 * refused with its words, so its own failure is never read as a finding.
 */
const TSC_RUN: Expected<Finished> = {
  read: (done) => {
    const program = PROGRAM_ERROR.exec(done.stdout)?.groups?.['line'];
    if (program !== undefined) {
      throw new Error(`tsc could not build its program: ${program}`);
    }
    if (done.status === EXIT_FINDINGS && !DIAGNOSTIC.test(done.stdout)) {
      throw new Error('tsc failed and names no diagnostic on a file');
    }
    return done;
  },
  statuses: [EXIT_CLEAN, EXIT_FINDINGS],
};

/**
 * Every held TypeScript project file.
 *
 * @returns {Promise<readonly string[]>} The held `tsconfig*.json` paths but the shared base.
 */
async function projects(): Promise<readonly string[]> {
  const files = await heldFiles('.json');
  return files.filter((path) => PROJECT.test(path) && path !== BASE);
}

/**
 * Type-check one project with the locked `tsc`, emitting nothing.
 *
 * @param {string} project - The project's `tsconfig*.json`, relative to `root`.
 * @param {string} root - Where `tsc` runs.
 * @returns {Promise<Finished>} The finished run.
 */
async function typecheckProject(project: string, root: string): Promise<Finished> {
  const done = await tool('tsc', ['--noEmit', '-p', project], { cwd: root, expected: TSC_RUN });
  return done;
}

export { projects, TSC_RUN, typecheckProject };
