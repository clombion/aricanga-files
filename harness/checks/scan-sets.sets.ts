/** The scan sets of the `scan-sets` check: the files each tool reaches, read from the tool where it reports them, and knip's from its loaded configuration's globs (knip reports no project list; 1b plan D15). */

import type { Dir, MemberDir } from '#lib/package-dirs.ts';
import { Project, clean, findings, tool } from '#lib/tools.ts';
import { REPO_ROOT, relative } from '#lib/paths.ts';
import { dirOfImporter, nearestOf } from '#lib/package-dirs.ts';
import { textsOf, tracked } from '#lib/source-files.ts';
import { ConfigError } from '#lib/config.ts';
import type { Population } from '#lib/scope.ts';
import { knipConfig } from '#lib/config-modules.ts';
import { lintedFiles } from '#lib/lint-rules.ts';
import { matches } from '#lint-rules/globs.ts';
import { population } from '#lib/scope.ts';
import { projects } from '#lib/projects.ts';

const UNFORMATTED = '\nconst   plantedUnformatted   =   1  ;\n';

/**
 * The lines of a tool's output that name something.
 *
 * @param {string} stdout - The tool's output.
 * @returns {readonly string[]} Its non-empty lines.
 */
function lines(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

/** What the scan expects of `tsc --listFilesOnly`: it exits clean, each line a path it reads, read relative to the root. */
const LISTED = clean((done) => lines(done.stdout).map((path) => relative(path)));

/**
 * The files oxlint lints in the checkout, from its own listing as the lint task runs it (`lintedFiles`).
 *
 * @returns {Promise<ReadonlySet<string>>} The files oxlint lints.
 */
async function oxlintFiles(): Promise<ReadonlySet<string>> {
  const listed = await lintedFiles(REPO_ROOT);
  return new Set(listed);
}

/**
 * The files oxfmt formats: every held file planted unformatted in a copy of the checkout's config.
 *
 * @param {readonly string[]} files - The held files.
 * @returns {Promise<ReadonlySet<string>>} The files oxfmt would change.
 */
async function oxfmtFiles(files: readonly string[]): Promise<ReadonlySet<string>> {
  const listed = await tracked();
  const ignores = ['.gitignore', '.prettierignore', '.oxfmtrc.json'].filter((path) => listed.includes(path));
  const project = await Project.create({ copies: ignores });
  try {
    const texts = await textsOf(files);
    await project.writeAll(texts.map(([path, text]: readonly [string, string]) => [path, text + UNFORMATTED] as const));
    const planted = new Set(files);
    const listing = await project.tool(
      findings((done) => {
        const different = lines(done.stdout);
        if (different.some((path) => !planted.has(path))) {
          throw new Error(`oxfmt listed what it was not given: ${different.filter((path) => !planted.has(path)).join(', ')}`);
        }
        return different;
      }),
      'oxfmt',
      '--list-different',
    );
    return new Set(listing);
  } finally {
    await project.remove();
  }
}

/** A knip glob's production mark, which does not change what it matches. */
const PRODUCTION_MARK = /!$/u;

/** A workspace's settings as the reach check reads them: its project and entry globs. */
type Globbed = Readonly<{ entry?: readonly string[]; project: readonly string[] }>;

/** A workspace of knip's configuration: its directory and the globs of its project and entries. */
interface KnipWorkspace {
  readonly dir: Dir;
  readonly globs: readonly string[];
}

/** A member's workspace: one whose directory is a member's. */
type MemberWorkspace = KnipWorkspace & { readonly dir: MemberDir };

/**
 * A workspace of knip's configuration, by its importer-spelled name.
 *
 * @param {string} name - The workspace's name (`.` for the root).
 * @param {Globbed} settings - Its settings.
 * @returns {KnipWorkspace} Its directory and globs, repository-relative.
 */
function knipWorkspace(name: string, settings: Globbed): KnipWorkspace {
  const dir = dirOfImporter(name);
  const globs = [...settings.project, ...(settings.entry ?? [])];
  const negated = globs.find((glob) => glob.startsWith('!'));
  if (negated !== undefined) {
    throw new ConfigError(`${name}: the reach check reads no negated knip glob, and the configuration holds ${negated}`);
  }
  return { dir, globs: globs.map((glob) => `${dir}${glob.replace(PRODUCTION_MARK, '')}`) };
}

/**
 * Whether a workspace is a member's.
 *
 * @param {KnipWorkspace} workspace - The workspace.
 * @returns {boolean} Whether its directory is a member's.
 */
function isMemberWorkspace(workspace: KnipWorkspace): workspace is MemberWorkspace {
  return workspace.dir !== '';
}

/**
 * The files knip's project or entries hold, as the loaded configuration declares them: each file
 * matched by a `project` or `entry` glob of the workspace holding it (the nearest member's, else the root's).
 *
 * @param {readonly string[]} files - The held files.
 * @returns {Promise<ReadonlySet<string>>} The files knip's globs reach.
 */
async function knipFiles(files: readonly string[]): Promise<ReadonlySet<string>> {
  const config = await knipConfig();
  const workspaces = Object.entries(config.workspaces).map(([name, settings]: readonly [string, Globbed]) => knipWorkspace(name, settings));
  const root = workspaces.find((workspace) => !isMemberWorkspace(workspace));
  const holding = nearestOf(
    workspaces.filter((workspace) => isMemberWorkspace(workspace)),
    (workspace) => workspace.dir,
  );
  return new Set(files.filter((file) => (holding(file) ?? root)?.globs.some((glob) => matches(glob, file)) === true));
}

/** A project file's name, after its directory. */
const FILE_NAME = /[^/]*$/u;

/** A file at the repository's root, under no directory. */
const ROOT_FILE = /^[^/]+$/u;

/**
 * The files a TypeScript project holds of those it lists: its holder's (`Population.holderOf`) under
 * its own directory, and its holder's at the repository's root, which sit under no project's
 * directory. So the harness's project holds the root configuration modules it imports; a member's
 * test project holds its own directory's files and not the member's sources it lists, which only the
 * member's production project holds; and a package's source a dependent project resolves through the
 * package's exports stays its own package's.
 *
 * @param {Population} held - The population.
 * @param {string} project - The project file.
 * @param {readonly string[]} listed - The files it lists.
 * @returns {ReadonlySet<string>} The files it holds.
 */
function heldByProject(held: Population, project: string, listed: readonly string[]): ReadonlySet<string> {
  const holder = held.holderOf(project);
  const directory = project.replace(FILE_NAME, '');
  return new Set(listed.filter((path) => held.holderOf(path) === holder && (path.startsWith(directory) || ROOT_FILE.test(path))));
}

/**
 * The files each TypeScript project holds of those it lists (`tsc --listFilesOnly`): `heldByProject`.
 *
 * @returns {Promise<ReadonlyMap<string, ReadonlySet<string>>>} Each project's held files, by project.
 */
async function projectMembers(): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  const [all, held] = await Promise.all([projects(), population()]);
  const members = await Promise.all(
    all.map(async (project) => {
      const listed = await tool('tsc', ['--listFilesOnly', '-p', project], { cwd: REPO_ROOT, expected: LISTED });
      return [project, heldByProject(held, project, listed)] as const;
    }),
  );
  return new Map(members);
}

export { heldByProject, knipFiles, knipWorkspace, oxfmtFiles, oxlintFiles, projectMembers };
