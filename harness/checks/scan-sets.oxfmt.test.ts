/**
 * Oxfmt's listing of what it would format is read whole: oxfmt exits 1 for a configuration it cannot
 * read as it does for files it would change, its words on stderr and nothing listed, and such a run is
 * refused with its words, never read as an empty listing.
 */

import { describe, test } from 'vitest';
import { Project } from '#lib/tools.ts';
import { oxfmtListing } from './scan-sets.oxfmt.ts';

describe("oxfmt's listing, read whole", () => {
  test('refuses a run that cannot read its configuration, with the words oxfmt writes on stderr', async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create({ linkModules: false });
    try {
      await project.writeAll([
        ['.oxfmtrc.json', '{ planted'],
        ['a.ts', 'const   a   =   1  ;\n'],
      ]);
      const listing = oxfmtListing(new Set(['a.ts']));
      await expect(project.tool(listing, 'oxfmt', '--list-different')).rejects.toThrow(
        /oxfmt exited 1 and listed 0 files\)\nits stdout:\n\nits stderr:\nFailed to load configuration file\.\nkey must be a string at line 1 column 3/u,
      );
    } finally {
      await project.remove();
    }
  });
});
