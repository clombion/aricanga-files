/**
 * Every reference in current text resolves: links and anchors, backticked paths, tasks, ADRs and commands.
 *
 * Over the current text of `harness/lib/docs.ts`:
 *
 * - a relative Markdown link names a listed file or directory, and its anchor a heading of that file;
 * - a backticked path (a span with a `/` or a known file suffix) names a listed file or
 *   directory, from the root or from the doc's own folder, or is the tail of one (`systems/chat`);
 *   a bare file name names a listed file's name; a path under `node_modules/` names an installed
 *   file and a package span (`@solidjs/web`) an installed or workspace package;
 * - `pnpm run <task>` names a script of the root `package.json`;
 * - a span with no file suffix that is no listed path resolves as a named value (a lint rule id, an
 *   effect kind) when held code or config outside the checks quotes it as a string, or is the id of
 *   a rule the locked oxlint knows (`node/no-process-env`);
 * - `ADR-NNNN` names a decision record under `docs/roadmap/decisions/`, and a decision is cited by
 *   its ADR, never by a record outside the repository (an audit, a plan's id, a verification round);
 * - in a shell fence, a locked tool runs through `pnpm exec` or `pnpm run`, never bare and never
 *   through an unlocked runner.
 *
 * A span holding `<`, `{`, `*`, `...` or a space is a placeholder or a pattern and is not resolved.
 */

import { Accepted, Exemptions, site } from '#lint-rules/exemptions.ts';
import { Doc, currentSpans, currentText, markdownDocs } from '#lib/docs.ts';
import { adrProblems, citationProblems, key, linkProblems, spanProblems } from './doc-references.resolve.ts';
import { describe, test } from 'vitest';
import { installedPaths, oxlintRuleIds, quotedValues } from './doc-references.installed.ts';
import { lockedBinaries, repoTasks } from '#lib/repo-tasks.ts';
import { PopulationError } from '#lib/workspace.ts';
import type { Resolver } from './doc-references.resolve.ts';
import { lockedFenceProblems } from './doc-references.fences.ts';
import { packagesNamed } from './doc-references.packages.ts';
import { tracked } from '#lib/source-files.ts';

const HARNESS_ID = 'doc-references';

/** Links that are right though they do not resolve, keyed by `site(path, target)`. */
const LINKS_EXEMPT = Exemptions.grouped({});

/** Backticked paths and tasks that are right though they do not resolve, keyed by `site(path, span)`. */
const SPANS_EXEMPT = Exemptions.grouped({
  'systems/phone is created by the phone-chrome issue (#34); the entry goes when it exists': [
    site('docs/roadmap/phase-3-view-layer.md', 'systems/phone'),
  ],
});

/** ADR numbers named before their record exists, keyed by `site(path, ADR-NNNN)`. */
const ADRS_EXEMPT = Exemptions.grouped({});

/**
 * What the repository's spans resolve against, the installed paths read from disk once.
 *
 * @returns {Promise<Resolver>} The resolver.
 */
async function repoResolver(): Promise<Resolver> {
  const [quoted, rules, files, tasks, spans] = await Promise.all([quotedValues(), oxlintRuleIds(), tracked(), repoTasks(), currentSpans()]);
  const named = (value: string): boolean => quoted.has(value) || rules.has(value);
  const base = { files, named, taskNames: new Set(tasks.keys()) };
  const installed = await installedPaths(spans, base);
  return { ...base, installed: (path) => installed.has(path) };
}

describe('the repository', () => {
  test('every link resolves', async ({ expect }) => {
    expect.hasAssertions();
    const [files, parsed] = await Promise.all([tracked(), markdownDocs()]);
    const docs = new Map(parsed.map((doc) => [doc.path, doc] as const));
    const found = [...docs.values()].flatMap((doc) => doc.links().flatMap((link) => linkProblems(link, files, docs)));
    expect(LINKS_EXEMPT.unexemptedBy(found, key)).toStrictEqual([]);
  });

  test('every backticked path and task resolves', async ({ expect }) => {
    expect.hasAssertions();
    const resolver = await repoResolver();
    const spans = await currentSpans();
    const found = spans.flatMap((span) => spanProblems(span, resolver));
    expect(SPANS_EXEMPT.unexemptedBy(found, key)).toStrictEqual([]);
  });

  test('every decision cited is an ADR with its record', async ({ expect }) => {
    expect.hasAssertions();
    const [files, lines] = await Promise.all([tracked(), currentText()]);
    const found = [...lines.flatMap((line) => adrProblems(line, files)), ...lines.flatMap((line) => citationProblems(line))];
    expect(ADRS_EXEMPT.unexemptedBy(found, key)).toStrictEqual([]);
  });

  test('every locked tool in a shell fence runs through pnpm', async ({ expect }) => {
    expect.hasAssertions();
    await expect(lockedFenceProblems(await markdownDocs())).resolves.toStrictEqual([]);
  });
});

const PLANTED_DOC = `# Planted

## A section

See [the section](#a-section), [the other file](other.md#its-heading), [a folder](sub/) and [the web](https://example.com).
See [nothing](missing.md), [no anchor](#nowhere) and [a bad anchor](other.md#nowhere).
`;

describe('the link check', () => {
  test('sees each planted link and lets the resolving ones through', ({ expect }) => {
    expect.hasAssertions();
    const docs = new Map([
      ['docs/planted.md', new Doc('docs/planted.md', PLANTED_DOC)],
      ['docs/other.md', new Doc('docs/other.md', '## Its heading\n')],
    ]);
    const files = ['docs/planted.md', 'docs/other.md', 'docs/sub/a.ts'];
    const found = docs
      .get('docs/planted.md')
      ?.links()
      .flatMap((link) => linkProblems(link, files, docs))
      .map((problem) => problem.reference);
    expect(found).toStrictEqual(['missing.md', '#nowhere', 'other.md#nowhere']);
  });
});

/** The installed paths of the planted span checks. */
const PLANTED_INSTALLED = new Accepted([
  'node_modules',
  'node_modules/solid-js/skills',
  'node_modules/@solidjs/web',
  'node_modules/typescript',
]);
/** The values quoted in the planted span checks' code. */
const PLANTED_NAMED = new Accepted(['chat/showNotification', 'aricanga/autofocus']);

const PLANTED_RESOLVER: Resolver = {
  files: ['src/a.ts', 'docs/planted.md', 'docs/other.md', 'packages/systems/chat/src/model/route.ts'],
  installed: (path) => PLANTED_INSTALLED.has(path),
  named: (value) => PLANTED_NAMED.has(value),
  taskNames: new Set(['check']),
};

describe('the span check', () => {
  test.for([
    ['src/missing.ts', 'the path is not listed'],
    ['missing.toml', 'the path is not listed'],
    ['node_modules/nothing/here', 'the path is not installed'],
    ['@nothing/here', 'the package is not installed'],
    ['systems/phone', 'the path is not listed'],
    ['../missing.md', 'the path is not listed'],
    ['pnpm run no-such-task', 'no task is named "no-such-task"'],
    ['chat/noSuchEffect', 'the path is not listed'],
    ['missing/rule.ts', 'the path is not listed'],
  ] as const)('sees the planted span %s', ([text, problem], { expect }) => {
    expect.hasAssertions();
    const found = spanProblems({ line: 1, path: 'docs/planted.md', text }, PLANTED_RESOLVER);
    expect(found.map((unresolved) => unresolved.problem)).toStrictEqual([problem]);
  });

  test.for([
    'src/a.ts',
    'src',
    'src/',
    'a.ts',
    '/',
    'src/<pkg>/x.ts',
    'harness/**',
    'pnpm run check',
    'node_modules/solid-js/skills/',
    'node_modules/',
    '@solidjs/web',
    '@solidjs/web/dist/server',
    'model/route.ts',
    'chat/src',
    'other.md',
    './other.md',
    'example.org',
    '-k 50',
    'https://example.com/a.ts',
    'lint/...',
    'typescript/unstable/ast',
    'chat/showNotification',
    'aricanga/autofocus',
  ])('lets the resolving span or placeholder %s through', (text, { expect }) => {
    expect.hasAssertions();
    expect(spanProblems({ line: 1, path: 'docs/planted.md', text }, PLANTED_RESOLVER)).toStrictEqual([]);
  });
});

describe('the ADR check', () => {
  test('sees an ADR with no record and lets a recorded one through', ({ expect }) => {
    expect.hasAssertions();
    const files = ['docs/roadmap/decisions/0007-system-io-algebra.md'];
    const line = { line: 1, path: 'docs/planted.md', text: 'See ADR-0007, ADR-0042 and adr-0043.' };
    expect(adrProblems(line, files).map((problem) => problem.reference)).toStrictEqual(['ADR-0042', 'adr-0043']);
  });

  test.for([
    ['an audit', "The rule is the user's answer on card A of audit js261126.", ['audit js261126']],
    ['a finding and a plan id', 'Fixed by js261126-30 (F1b2-R20).', ['js261126-30', 'F1b2-R20']],
    ['a card, a verification round and a plan', 'By the card D-P5-1 (verif-p5) of the 1b plan.', ['card D-P5-1', 'verif-p5', '1b plan']],
    ['a card or a verdict alone', 'Settled by D-P5-1 and R1-V1.', ['D-P5-1', 'R1-V1']],
    ['a forced decision, an audit year and a named round', 'As FD3, js261125 and verif-rev1 had it.', ['FD3', 'js261125', 'verif-rev1']],
    ['any letter case', 'Fixed by f1b2-r20, as Audit JS261126 found.', ['f1b2-r20', 'Audit JS261126']],
    ['an ADR', 'The rule is ADR-0009, as a plan decided it.', []],
    ['a file descriptor, not a forced decision', 'The child writes to fd1, and fd2 stays open.', []],
  ] as const)('sees a decision cited by %s outside the repository, and lets an ADR through', ([, text, cited], { expect }) => {
    expect.hasAssertions();
    expect(citationProblems({ line: 1, path: 'docs/planted.md', text }).map((problem) => problem.reference)).toStrictEqual(cited);
  });

  test('passes an exempted reference and fails a stale exemption', ({ expect }) => {
    expect.hasAssertions();
    const planted = { line: 1, path: 'docs/planted.md', problem: 'no decision record has this number', reference: 'ADR-0042' };
    const exempt = new Exemptions({ [site('docs/planted.md', 'ADR-0042')]: 'planted: written next' });
    expect(exempt.unexemptedBy([planted], key)).toStrictEqual([]);
    expect(() => exempt.unexemptedBy([], key)).toThrow(/stale/u);
  });
});

describe('the fence check', () => {
  test('sees each bare or unlocked tool, in any command of a line and past an environment prefix, and lets pnpm through', async ({
    expect,
  }) => {
    expect.hasAssertions();
    const doc = new Doc(
      'docs/planted.md',
      '```sh\noxlint\n$ vitest run\nnpx knip\npnpm dlx jscpd\npnpm exec oxlint\npnpm run check\ngit status\ncd harness && knip\nCI=1 oxlint\ngit status; npx knip\nCI=1 pnpm run lint\n```\n\n```ts\nconst tsc = 1;\n```\n',
    );
    const found = await lockedFenceProblems([doc]);
    expect(found.map((problem) => problem.reference)).toStrictEqual([
      'oxlint',
      '$ vitest run',
      'npx knip',
      'pnpm dlx jscpd',
      'cd harness && knip',
      'CI=1 oxlint',
      'git status; npx knip',
    ]);
  });

  test('refuses every locked binary run bare, each read from the root manifest, and no other word', async ({ expect }) => {
    expect.hasAssertions();
    const locked = await lockedBinaries();
    const words = [...locked, 'git', 'esbuild'];
    const doc = new Doc('docs/planted.md', `\`\`\`sh\n${words.map((word) => `${word} --help`).join('\n')}\n\`\`\`\n`);
    const found = await lockedFenceProblems([doc]);
    expect(found.map((problem) => problem.reference)).toStrictEqual([...locked].map((word) => `${word} --help`));
  });
});

describe('the packages a reference may name', () => {
  test("read each manifest's name by the population's one rule, refusing a name that is no string as the population does", ({ expect }) => {
    expect.hasAssertions();
    expect(
      packagesNamed([
        ['packages/a/package.json', '{"name":"@p/a"}'],
        ['packages/b/package.json', '{}'],
      ]),
    ).toStrictEqual([['@p/a', 'packages/a']]);
    expect(() => packagesNamed([['packages/c/package.json', '{"name":7}']])).toThrow(
      new PopulationError('name', "packages/c/package.json: the name 7 is no string: a package's name is a string, or none"),
    );
  });
});

export { HARNESS_ID };
