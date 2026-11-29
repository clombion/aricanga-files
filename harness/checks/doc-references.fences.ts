/**
 * The `doc-references` check's reading of a shell fence: each line that runs a locked binary bare, or
 * a tool through an unlocked runner, in any of its commands and past an environment prefix, against
 * the locked binaries the task grammar reads (`lockedBinaries`).
 */

import { Accepted } from '#lint-rules/exemptions.ts';
import type { Doc } from '#lib/docs.ts';
import type { Unresolved } from './doc-references.resolve.ts';
import { commandsOf } from '#lib/task-grammar.ts';
import { lockedBinaries } from '#lib/repo-tasks.ts';

const SHELL_FENCES = new Accepted(['sh', 'bash', 'shell', 'console', 'zsh']);
const UNLOCKED_RUNNERS = new Accepted(['npx', 'pnpx', 'bunx', 'dlx']);

/** An environment variable's assignment, a word a shell command may open with. */
const ASSIGNMENT = /^\w+=/u;

/** What `findIndex` gives when no entry matches. */
const NOT_FOUND = -1;

/** The offset from a fence's opening line to its first content line. */
const FIRST_LINE_OFFSET = 1;

/**
 * Whether a shell line runs a locked binary bare or a tool through an unlocked runner, in any of its
 * commands (split as the task grammar splits a script, `commandsOf`), past an environment prefix.
 *
 * @param {string} line - A line of a shell fence.
 * @param {ReadonlySet<string>} locked - The locked binaries (`lockedBinaries`), each a fence runs through pnpm.
 * @returns {boolean} Whether the line breaks the rule.
 */
function runsUnlocked(line: string, locked: ReadonlySet<string>): boolean {
  return commandsOf(line.trim().replace(/^\$ /u, '')).some((command) => {
    const words = command.split(/\s+/u);
    const start = words.findIndex((word) => !ASSIGNMENT.test(word));
    const [first = '', second = ''] = start === NOT_FOUND ? [] : words.slice(start);
    return locked.has(first) || UNLOCKED_RUNNERS.has(first) || (first === 'pnpm' && second === 'dlx');
  });
}

/**
 * Each locked tool in a shell fence run bare or through an unlocked runner.
 *
 * @param {Doc} doc - The doc.
 * @param {ReadonlySet<string>} locked - The locked binaries (`lockedBinaries`).
 * @returns {readonly Unresolved[]} One problem per offending line.
 */
function fenceProblems(doc: Doc, locked: ReadonlySet<string>): readonly Unresolved[] {
  const found: Unresolved[] = [];
  for (const fence of doc.fences()) {
    const [language = ''] = fence.info.split(' ');
    if (SHELL_FENCES.has(language)) {
      for (const [offset, line] of fence.lines.entries()) {
        if (runsUnlocked(line, locked)) {
          found.push({
            line: fence.line + offset + FIRST_LINE_OFFSET,
            path: doc.path,
            problem: 'a locked tool runs through pnpm',
            reference: line.trim(),
          });
        }
      }
    }
  }
  return found;
}

/**
 * Each locked tool in a shell fence of some docs run bare or through an unlocked runner, read against
 * the locked binaries (`lockedBinaries`): the gate's reading of the docs' fences.
 *
 * @param {readonly Doc[]} docs - The docs.
 * @returns {Promise<readonly Unresolved[]>} One problem per offending line.
 */
async function lockedFenceProblems(docs: readonly Doc[]): Promise<readonly Unresolved[]> {
  const locked = await lockedBinaries();
  return docs.flatMap((doc) => fenceProblems(doc, locked));
}

export { lockedFenceProblems };
