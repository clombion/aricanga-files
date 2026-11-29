/** The scan set oxfmt reaches, for the `scan-sets` check: the files it would format, read from its own listing, whole. */

import { Project, findings } from '#lib/tools.ts';
import { textsOf, tracked } from '#lib/source-files.ts';
import { EXIT_FINDINGS } from '#lib/exit-status.ts';
import type { Expected } from '#lib/ran-whole.ts';

const UNFORMATTED = '\nconst   plantedUnformatted   =   1  ;\n';

/**
 * The lines of a tool's output that name something: oxfmt's listing, tsc's listing of its files.
 *
 * @param {string} stdout - The output.
 * @returns {readonly string[]} Its non-empty lines.
 */
function lines(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => line !== '');
}

/**
 * What the scan expects of `oxfmt --list-different` over planted files: clean with nothing listed,
 * or failing with the planted files it would change. oxfmt exits 1 for a configuration it cannot
 * read too, its words on stderr and nothing listed, so a failing run that lists nothing, or a listing
 * of what it was not given, is refused with its words.
 *
 * @param {ReadonlySet<string>} planted - The planted files.
 * @returns {Expected<readonly string[]>} The expectation: the files it would change.
 */
function oxfmtListing(planted: ReadonlySet<string>): Expected<readonly string[]> {
  return findings((done) => {
    const different = lines(done.stdout);
    if (different.some((path) => !planted.has(path))) {
      throw new Error(`oxfmt listed what it was not given: ${different.filter((path) => !planted.has(path)).join(', ')}`);
    }
    if ((done.status === EXIT_FINDINGS) !== different.some(Boolean)) {
      throw new Error(`oxfmt exited ${String(done.status)} and listed ${String(different.length)} files`);
    }
    return different;
  });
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
    const listing = await project.tool(oxfmtListing(new Set(files)), 'oxfmt', '--list-different');
    return new Set(listing);
  } finally {
    await project.remove();
  }
}

export { lines, oxfmtFiles, oxfmtListing };
