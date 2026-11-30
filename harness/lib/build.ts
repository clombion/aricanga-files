/**
 * The one owner of building the product from the gate: every held Vite app is built in `check`
 * mode into a temporary directory, and a build that writes into the checkout is a finding.
 */

import { SUCCEEDS, findings, finished, tool } from './tools.ts';
import { VITE_CONFIG, viteApps } from './test-globs.ts';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import type { Finished } from './process.ts';
import type { Population } from './scope.ts';
import { REPO_ROOT } from './paths.ts';
import { createHash } from 'node:crypto';
import { isFile } from './source-files.ts';
import path from 'node:path';
import { population } from './scope.ts';
import { tmpdir } from 'node:os';

/** One app's build: whether it succeeded, its output, and what it wrote into the checkout. */
interface BuildResult {
  readonly app: string;
  readonly status: number;
  readonly output: string;
  readonly written: readonly string[];
}

/** The words Vite's build writes when it fails, so a failing build is told from a build that could not run. */
const BUILD_FAILED = 'error during build';

/** A build read whole: clean, or failing with Vite's own words for a failed build. */
const VITE_BUILD: ReturnType<typeof findings<Finished>> = findings((done: Finished): Finished => {
  if (!SUCCEEDS.statuses.includes(done.status) && !`${done.stdout}${done.stderr}`.includes(BUILD_FAILED)) {
    throw new Error(`a failing build names no "${BUILD_FAILED}"`);
  }
  return done;
});

/** The width of a `git status --porcelain=v1` entry's status columns and their separator. */
const STATUS_WIDTH = 3;

/**
 * A population's Vite apps (`viteApps`): each member whose root holds a `vite.config.ts`, and no
 * other directory holding one (nested in a member, or under `harness/`).
 *
 * @param {Population} held - The population.
 * @returns {readonly string[]} The apps' directories.
 */
function appsOf(held: Population): readonly string[] {
  return viteApps(held).map((app) => path.dirname(`${app.dir}${VITE_CONFIG}`));
}

/**
 * The held Vite apps: the repository population's (`appsOf`).
 *
 * @returns {Promise<readonly string[]>} The apps' directories.
 */
async function apps(): Promise<readonly string[]> {
  const held = await population();
  return appsOf(held);
}

/**
 * Build one app in check mode, loading its config with Node's own loader.
 *
 * @param {string} app - The app's directory.
 * @param {string} outDir - Where the build writes.
 * @param {string} cwd - The checkout the build runs in.
 * @returns {Promise<Finished>} The finished build, read whole (`VITE_BUILD`).
 */
async function buildApp(app: string, outDir: string, cwd: string): Promise<Finished> {
  const built = await tool(
    'vite',
    [
      'build',
      app,
      '--config',
      path.join(app, VITE_CONFIG),
      '--mode',
      'check',
      '--outDir',
      outDir,
      '--emptyOutDir',
      '--configLoader',
      'native',
      '--logLevel',
      'warn',
    ],
    { cwd, expected: VITE_BUILD },
  );
  return built;
}

/**
 * A file's content hash and modification time, so a rewrite with identical content still counts as a write.
 *
 * @param {string} full - The file's absolute path.
 * @returns {Promise<string | undefined>} Its state, or undefined when it is no file.
 */
async function fileState(full: string): Promise<string | undefined> {
  if (!(await isFile(path.dirname(full), path.basename(full)))) {
    return undefined;
  }
  const found = await stat(full);
  const bytes = await readFile(full);
  const content = createHash('sha256').update(bytes).digest('hex');
  return `${content}@${found.mtimeMs}`;
}

/**
 * The untracked and ignored files of a checkout (outside node_modules), each with its state.
 *
 * @param {string} root - The checkout.
 * @returns {Promise<ReadonlyMap<string, string>>} Each file's state, by path.
 */
async function checkoutState(root: string): Promise<ReadonlyMap<string, string>> {
  const status = await finished(
    [
      'git',
      'status',
      '--porcelain=v1',
      '-z',
      '--ignored',
      '--untracked-files=all',
      '--',
      '.',
      ':(exclude)**/node_modules/**',
      ':(exclude)node_modules/**',
    ],
    { cwd: root },
  );
  const listed = status.stdout
    .split('\0')
    .map((entry) => entry.slice(STATUS_WIDTH))
    .filter((entry) => entry !== '');
  const states = await Promise.all(
    listed.map(async (entry) => {
      const state = await fileState(path.join(root, entry));
      return state;
    }),
  );
  return new Map(
    listed.flatMap((entry, index) => {
      const state = states[index];
      return state === undefined ? [] : [[entry, state] as const];
    }),
  );
}

/**
 * The paths a step created or changed between two checkout states.
 *
 * @param {Readonly<ReadonlyMap<string, string>>} before - The state before the step.
 * @param {Readonly<ReadonlyMap<string, string>>} after - The state after it.
 * @returns {readonly string[]} The written paths.
 */
function writes(before: Readonly<ReadonlyMap<string, string>>, after: Readonly<ReadonlyMap<string, string>>): readonly string[] {
  return [...after]
    .filter(([written, state]: readonly [string, string]) => before.get(written) !== state)
    .map(([written]: readonly [string, string]) => written);
}

/**
 * Build `app` of the checkout at `root` into a fresh temporary directory, watching for writes.
 *
 * @param {string} app - The app's directory.
 * @param {string} root - The checkout.
 * @returns {Promise<BuildResult>} The build's result.
 */
async function checkBuild(app: string, root: string = REPO_ROOT): Promise<BuildResult> {
  const outDir = await mkdtemp(path.join(tmpdir(), 'build-check-'));
  try {
    const before = await checkoutState(root);
    const built = await buildApp(app, outDir, root);
    const after = await checkoutState(root);
    return {
      app,
      output: built.stdout + built.stderr,
      status: built.status,
      written: writes(before, after),
    };
  } finally {
    await rm(outDir, { force: true, recursive: true });
  }
}

export { VITE_BUILD, apps, appsOf, checkBuild };
export type { BuildResult };
