/**
 * The pre-push hook refuses a `fixup!`, `squash!` or `amend!` commit in the pushed range.
 *
 * Planted end to end in a scratch repository: the hook's script reads the refs git hands it and
 * fails on a fold commit in the range, and lets a subject that only mentions a fixup through.
 */

import { EXIT_FAILURE, EXIT_SUCCESS } from '#lib/output.ts';
import { Project, SUCCEEDS } from '#lib/tools.ts';
import { describe, test } from 'vitest';
import { refused, revisions, subjectsOf, updates } from '#lib/pushed.ts';
import type { Expected } from '#lib/ran-whole.ts';
import type { Finished } from '#lib/process.ts';
import { fromRoot } from '#lib/paths.ts';
import { inSequence } from '#lib/lists.ts';

const HARNESS_ID = 'pushed-subjects';

/** The width of a full SHA-1 object name. */
const SHA_LENGTH = 40;
const ZEROS = '0'.repeat(SHA_LENGTH);

describe('the pushed-subjects rule', () => {
  test.for(['fixup! parse the tag', 'squash! parse the tag', 'amend! parse the tag'])('refuses %s', (subject, { expect }) => {
    expect.hasAssertions();
    expect(refused([subject, 'feat(chat): parse the tag'])).toStrictEqual([subject]);
  });

  test('lets a subject that only mentions a fold through', ({ expect }) => {
    expect.hasAssertions();
    expect(refused(['fix: fixup! handling in the parser', 'docs: explain squash! commits'])).toStrictEqual([]);
  });

  test('reads the pushed refs, drops a deleted ref, and ranges a new branch against the remotes', ({ expect }) => {
    expect.hasAssertions();
    const parsed = updates(
      `refs/heads/a aaa refs/heads/a bbb\nrefs/heads/b ${ZEROS} refs/heads/b ccc\nrefs/heads/c ddd refs/heads/c ${ZEROS}\n`,
    );
    expect(parsed).toStrictEqual([
      { localSha: 'aaa', remoteSha: 'bbb' },
      { localSha: 'ddd', remoteSha: ZEROS },
    ]);
    expect(parsed.map((update) => revisions(update))).toStrictEqual([['bbb..aaa'], ['ddd', '--not', '--remotes']]);
  });
});

/** How the pre-push script begins its refusal of a push. */
const REFUSAL = 'fold these commits before pushing:\n';

/**
 * What the test expects of a run of the pre-push script: it passes saying nothing, or refuses in its
 * own words; a run that fails without them (a script that crashed) is refused with its words.
 */
const PUSH_CHECKED: Expected<number> = {
  read: (done) => {
    if ((done.status === EXIT_FAILURE) !== done.stderr.startsWith(REFUSAL) || (done.status === EXIT_SUCCESS && done.stderr !== '')) {
      throw new Error('the pre-push script did not end in its own words');
    }
    return done.status;
  },
  statuses: [EXIT_SUCCESS, EXIT_FAILURE],
};

/**
 * Commit a base and then `subjects` in a fresh repository.
 *
 * @param {Project} project - The planted project.
 * @param {readonly string[]} subjects - The subjects to commit after the base.
 * @returns {Promise<readonly [string, string]>} The base commit and the head.
 */
async function commitRange(project: Project, subjects: readonly string[]): Promise<readonly [string, string]> {
  const git = async (...args: readonly string[]): Promise<Finished> => {
    const done = await project.run(SUCCEEDS, 'git', '-c', 'user.name=plant', '-c', 'user.email=plant@example.invalid', ...args);
    return done;
  };
  await git('init', '-q', '-b', 'main');
  await git('commit', '-q', '--allow-empty', '-m', 'chore: base');
  const base = await git('rev-parse', 'HEAD');
  await inSequence(subjects, async (subject) => {
    const done = await git('commit', '-q', '--allow-empty', '-m', subject);
    return done;
  });
  const head = await git('rev-parse', 'HEAD');
  return [base.stdout.trim(), head.stdout.trim()];
}

/**
 * The pre-push script's exit status for a push of `subjects` onto a base commit.
 *
 * @param {readonly string[]} subjects - The subjects of the pushed commits.
 * @returns {Promise<number>} The pre-push script's exit status for a push of `subjects` onto a base commit.
 */
async function pushOf(subjects: readonly string[]): Promise<number> {
  const project = await Project.create({ linkModules: false });
  try {
    const [base, head] = await commitRange(project, subjects);
    const status = await project.runWithInput(
      PUSH_CHECKED,
      `refs/heads/main ${head} refs/heads/main ${base}\n`,
      'node',
      fromRoot('harness/scripts/check-pushed.ts'),
    );
    return status;
  } finally {
    await project.remove();
  }
}

describe('the pushed subjects', () => {
  test('are read from the repository the range names, newest first', async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create({ linkModules: false });
    try {
      const [base, head] = await commitRange(project, ['feat: one', 'fixup! feat: one']);
      await expect(subjectsOf([`${base}..${head}`], project.root)).resolves.toStrictEqual(['fixup! feat: one', 'feat: one']);
    } finally {
      await project.remove();
    }
  });
});

describe('the pre-push script', () => {
  test('fails on a fold commit in the pushed range', async ({ expect }) => {
    expect.hasAssertions();
    await expect(pushOf(['feat: one', 'fixup! feat: one'])).resolves.toBe(EXIT_FAILURE);
  });

  test('passes a range of ordinary commits', async ({ expect }) => {
    expect.hasAssertions();
    await expect(pushOf(['feat: one', 'fix: fixup! handling'])).resolves.toBe(EXIT_SUCCESS);
  });

  test('is read whole: a run that ends in other words than its own, a crash, is refused with them', async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create({ linkModules: false });
    try {
      await expect(project.runWithInput(PUSH_CHECKED, '', process.execPath, '-e', "throw new Error('planted crash')")).rejects.toThrow(
        /did not end in its own words[\s\S]*planted crash/u,
      );
    } finally {
      await project.remove();
    }
  });
});

export { HARNESS_ID };
