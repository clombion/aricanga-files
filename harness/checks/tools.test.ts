/**
 * No module of the harness's code but tools.ts runs a locked binary itself (`spawns.scan.ts`).
 *
 * None names a locked binary's path: tools.ts exports no `bin`, so tsc refuses a module that imports one.
 *
 * A tool run that does not finish is refused, naming the command and how it ended; a run that keeps
 * how it ended does so for each command of several at once, run at once, each in an environment
 * untied from this run whatever it is handed, as every run through tools.ts is.
 */

import { Project, SUCCEEDS, ToolError, clean, finished, outcomeOf, outcomesOf } from '#lib/tools.ts';
import { REPO_ROOT, fromRoot } from '#lib/paths.ts';
import { describe, test } from 'vitest';
import { repoSpawns, spawnsIn } from './spawns.scan.ts';
import { EXIT_CLEAN } from '#lib/exit-status.ts';
import { TSC_RUN } from '#lib/projects.ts';
import { isEmpty } from '#lib/lists.ts';

const HARNESS_ID = 'spawns';

describe('a tool run', () => {
  test('that does not start is refused, naming the command', async ({ expect }) => {
    expect.hasAssertions();
    await expect(finished(['planted-tool-that-does-not-exist'], { cwd: REPO_ROOT })).rejects.toThrow(ToolError);
  });

  test('that does not start is refused in words naming the command and the whole outcome', async ({ expect }) => {
    expect.hasAssertions();
    await expect(finished(['planted-tool-that-does-not-exist', '--flag'], { cwd: REPO_ROOT })).rejects.toThrow(
      /^planted-tool-that-does-not-exist --flag did not finish: \{"argv":\["planted-tool-that-does-not-exist","--flag"\],"kind":"not-started","reason":"[^"]*ENOENT[^"]*"\}$/u,
    );
  });
});

describe("a planted project's command", () => {
  test("reads a planted project's command whole: a status it does not expect is refused with the command's words", async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create({ linkModules: false });
    try {
      await expect(
        project.run(SUCCEEDS, process.execPath, '-e', "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)"),
      ).rejects.toThrow(/finished with status 3, not 0\nits stdout:\nout\nits stderr:\nerr$/u);
      await expect(
        project.runWithInput(
          clean((done) => done.stdout),
          'given',
          process.execPath,
          '-e',
          'process.stdin.pipe(process.stdout)',
        ),
      ).resolves.toBe('given');
    } finally {
      await project.remove();
    }
  });
});

/** The planted spawn scan's locked binaries. */
const BINS: ReadonlySet<string> = new Set(['jscpd', 'knip', 'oxlint', 'tsc', 'vitest']);

/** How long a planted child waits for another, and the bound on its run, in milliseconds. */
const WAIT_MS = 5000;
const GENEROUS_MS = 20_000;

/**
 * A command that marks that it started, then waits for another's mark: it exits 0 once it sees it, 1
 * if it never does, so two of them both exit 0 only when they run at once.
 *
 * @param {string} mine - The file it writes when it starts.
 * @param {string} other - The file it waits for.
 * @returns {readonly string[]} The command.
 */
function waitsFor(mine: string, other: string): readonly string[] {
  const script = [
    "const fs = require('node:fs');",
    `fs.writeFileSync('${mine}', '');`,
    `const end = Date.now() + ${WAIT_MS};`,
    `const wait = () => (fs.existsSync('${other}') ? process.exit(0) : Date.now() > end ? process.exit(1) : setTimeout(wait, 20));`,
    'wait();',
  ].join(' ');
  return [process.execPath, '-e', script];
}

/** A command that prints the variable a Vitest worker sets, or that it is absent. */
const PRINTS_VITEST = [process.execPath, '-e', "process.stdout.write(process.env['VITEST'] ?? 'absent')"];

describe('runs keeping how each ended', () => {
  test("keep each command's end in the order given, each in an environment untied from this run", async ({ expect }) => {
    expect.hasAssertions();
    const ended = await outcomesOf([PRINTS_VITEST, ['planted-tool-that-does-not-exist']], { cwd: REPO_ROOT });
    expect(ended).toMatchObject([
      { kind: 'finished', status: 0, stdout: 'absent' },
      { argv: ['planted-tool-that-does-not-exist'], kind: 'not-started' },
    ]);
  });

  test('untie a run from this one whatever environment it is handed', async ({ expect }) => {
    expect.hasAssertions();
    const ended = await outcomeOf(PRINTS_VITEST, { cwd: REPO_ROOT, env: { NODE_V8_COVERAGE: 'planted', VITEST: 'planted' } });
    expect(ended).toMatchObject({ kind: 'finished', status: EXIT_CLEAN, stdout: 'absent' });
  });

  test('run every command at once: each of two waits for the other to start', async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create({ linkModules: false });
    try {
      const ended = await outcomesOf([waitsFor('a', 'b'), waitsFor('b', 'a')], { cwd: project.root, timeoutMs: GENEROUS_MS });
      expect(ended).toMatchObject([
        { kind: 'finished', status: EXIT_CLEAN },
        { kind: 'finished', status: EXIT_CLEAN },
      ]);
    } finally {
      await project.remove();
    }
  });
});

/** What opens a substitution in a planted template. */
const SUBSTITUTION = '$';

/** The planted modules of the spawn scan: what each holds, and whether the scan refuses it. */
const PLANTED_SPAWNS: readonly (readonly [string, string, boolean])[] = [
  ['a .bin path joined by hand', "export const argv = [fromRoot('node_modules', '.bin', 'oxlint')];\n", true],
  ['a .bin path written whole', "export const argv = ['node_modules/.bin/knip', '--help'];\n", true],
  ["a locked binary by name to process.ts' run", "import { run } from './process.ts';\nawait run(['oxlint', '--help'], OPTIONS);\n", true],
  ['a locked binary by name to finished', "await finished(['tsc', '--noEmit'], { cwd: '.' });\n", true],
  [
    'a locked binary in an array bound to a name, to finished',
    "const argv = ['tsc', '--noEmit'];\nawait finished(argv, { cwd: '.' });\n",
    true,
  ],
  ['a locked binary by a path of its own to finished', "await finished(['/opt/tools/tsc', '--noEmit'], { cwd: '.' });\n", true],
  ["a locked binary by name to a project's run", "await project.run(SUCCEEDS, 'vitest', 'run');\n", true],
  ["a locked binary by name to a project's run with input", "await project.runWithInput(SUCCEEDS, 'input', 'vitest', 'run');\n", true],
  [
    "a locked binary by name to a project's run with an input it is handed",
    "await project.runWithInput(SUCCEEDS, input, 'vitest');\n",
    true,
  ],
  [
    "a locked binary in an array bound to a name, spread into a project's run",
    "const argv = ['vitest', 'run'];\nawait project.run(SUCCEEDS, ...argv);\n",
    true,
  ],
  [
    "a locked binary in an array bound as const, spread into a project's run",
    "const argv = ['vitest', 'run'] as const;\nawait project.run(SUCCEEDS, ...argv);\n",
    true,
  ],
  [
    'a locked binary in an array bound with satisfies, to finished',
    "const argv = ['tsc', '--noEmit'] satisfies readonly string[];\nawait finished(argv, { cwd: '.' });\n",
    true,
  ],
  [
    'a locked binary in an array written as const in place, to finished',
    "await finished(['tsc', '--noEmit'] as const, { cwd: '.' });\n",
    true,
  ],
  [
    'a locked binary in a parenthesized array bound as const, to finished',
    "const argv = (['knip'] as const);\nawait finished(argv, { cwd: '.' });\n",
    true,
  ],
  ['a locked binary written with a type assertion, to finished', "await finished([<string>'knip'], { cwd: '.' });\n", true],
  ['a locked binary by name to whole', "await whole(['knip'], { cwd: '.', expected: SUCCEEDS });\n", true],
  ["a command that is no locked binary, to a project's run", "await project.run(SUCCEEDS, 'git', 'init');\n", false],
  ["a resolved binary handed to process.ts' run", "import { run } from './process.ts';\nawait run([bin('jscpd')], OPTIONS);\n", true],
  ["commands handed to process.ts' run, unread", "import { run as start } from './process.ts';\nawait start(argv, OPTIONS);\n", true],
  ['process.ts imported dynamically', "const { run } = await import('#lib/process.ts');\nawait run(['git', 'status'], OPTIONS);\n", true],
  ['a module imported by a name', 'export const later = async (s: string): Promise<unknown> => import(s);\n', true],
  ['a module imported by a joined path', "export const later = async (): Promise<unknown> => import('./' + 'process.ts');\n", true],
  [
    'a module imported by a substituted template',
    `export const later = async (x: string): Promise<unknown> => import(\`./${SUBSTITUTION}{x}.ts\`);\n`,
    true,
  ],
  ['a module imported by a literal', "export const later = async (): Promise<unknown> => import('#lib/paths.ts');\n", false],
  ['a locked binary wrapped by pnpm exec', "await finished(['pnpm', 'exec', 'oxlint'], { cwd: '.' });\n", true],
  ['a locked binary wrapped by npx', "await finished(['npx', 'knip'], { cwd: '.' });\n", true],
  [
    'an installed entry run by node',
    "await finished([process.execPath, fromRoot('node_modules', 'oxlint', 'bin', 'oxlint')], { cwd: '.' });\n",
    true,
  ],
  ['a .bin path in a substituted template', `export const argv = [\`${SUBSTITUTION}{fromRoot('node_modules')}/.bin/vitest\`];\n`, true],
  ['an absolute .bin path', "export const argv = ['/repo/node_modules/.bin/oxlint'];\n", true],
  ['a locked binary named as a later argument', "await finished(['git', 'commit', '-m', 'oxlint'], { cwd: '.' });\n", false],
  ['a node script', "await finished([process.execPath, 'harness/scripts/gen-docs.ts', '--check'], { cwd: '.' });\n", false],
  ["a tool through tools.ts' toolOutcome", "await toolOutcome('oxlint', ['--help'], { cwd: '.' });\n", false],
  ["a tool through a project's tool", "await project.tool(SUCCEEDS, 'oxlint', '--help');\n", false],
  ["a tool through tools.ts' tool", "await tool('oxlint', ['--help'], { cwd: '.', expected: SUCCEEDS });\n", false],
  ['a command that is no locked binary, raw', "import { run } from './process.ts';\nawait run(['git', 'status'], OPTIONS);\n", false],
  ['no command at all', "import { run } from './process.ts';\nawait run([], OPTIONS);\n", false],
];

/** A check's dynamic imports of tools.ts, which hand it `toolOutcome`: how each reaches it, and its text. */
const DYNAMIC_TOOLS: readonly (readonly [string, string])[] = [
  ['a call of its import()', "await (await import('#lib/tools.ts')).toolOutcome('tsc', ['--noEmit'], { cwd: '.' });\n"],
  ['its import() destructured', "const { toolOutcome: start } = await import('../lib/tools.ts');\nawait start('tsc', [], { cwd: '.' });\n"],
];

/** The planted modules tsc reads beside the repository's tools.ts: what each imports, and whether tsc refuses it. */
const PLANTED_IMPORTS: Readonly<Record<string, string>> = {
  'bin.ts': "import { bin } from 'TOOLS';\nexport const path: string = bin('oxlint');\n",
  'readers.ts': "import { tool, toolOutcome, whole } from 'TOOLS';\nexport { tool, toolOutcome, whole };\n",
};

/** A tsc diagnostic on a planted module: the module and the code. */
const PLANTED_DIAGNOSTIC = /^(?<file>[\w.]+)\(\d+,\d+\): error (?<code>TS\d+):/u;

/**
 * The diagnostics tsc gives on the planted modules, each as its module and its code.
 *
 * @param {string} stdout - tsc's stdout.
 * @returns {readonly string[]} The diagnostics, in tsc's order.
 */
function plantedCodes(stdout: string): readonly string[] {
  return stdout.split('\n').flatMap((line) => {
    const groups = PLANTED_DIAGNOSTIC.exec(line)?.groups;
    return groups === undefined ? [] : [`${groups['file'] ?? ''} ${groups['code'] ?? ''}`];
  });
}

describe("a locked binary's path", () => {
  test("is tools.ts' own: tsc refuses a module that imports bin from it, and admits one that imports its readers", async ({ expect }) => {
    expect.hasAssertions();
    const project = await Project.create();
    try {
      const config = { extends: fromRoot('harness', 'tsconfig.json'), include: Object.keys(PLANTED_IMPORTS) };
      await project.writeAll([
        ['tsconfig.json', JSON.stringify(config)],
        ...Object.entries(PLANTED_IMPORTS).map(
          ([path, text]: readonly [string, string]) => [path, text.replace('TOOLS', fromRoot('harness', 'lib', 'tools.ts'))] as const,
        ),
      ]);
      const done = await project.tool(TSC_RUN, 'tsc', '--noEmit', '-p', 'tsconfig.json', '--pretty', 'false');
      expect(plantedCodes(done.stdout)).toStrictEqual(['bin.ts TS2305']);
    } finally {
      await project.remove();
    }
  });
});

describe('the spawn check', () => {
  test('finds no module but tools.ts running a locked binary itself', async ({ expect }) => {
    expect.hasAssertions();
    await expect(repoSpawns()).resolves.toStrictEqual([]);
  });

  test.for(PLANTED_SPAWNS)('sees %s, keyed on the locked binaries', ([, text, refused], { expect }) => {
    expect.hasAssertions();
    expect(isEmpty(spawnsIn('harness/lib/planted.ts', text, BINS))).toBe(!refused);
  });

  test.for(DYNAMIC_TOOLS)(
    'refuses a check toolOutcome through %s, a dynamic import of tools.ts, and lets a library module import it',
    ([, text]: readonly [string, string], { expect }) => {
      expect.hasAssertions();
      expect([spawnsIn('harness/checks/planted.test.ts', text, BINS), spawnsIn('harness/lib/planted.ts', text, BINS)]).toStrictEqual([
        [
          "harness/checks/planted.test.ts:1: imports tools.ts dynamically in a check, which hands over toolOutcome, the scripts' run: import tool, whole or Project by name",
        ],
        [],
      ]);
    },
  );

  test('lets tools.ts spawn, and names each site by its line', ({ expect }) => {
    expect.hasAssertions();
    const text = "export const argv = ['node_modules/.bin/knip'];\n";
    expect([spawnsIn('harness/lib/tools.ts', text, BINS), spawnsIn('harness/lib/planted.ts', `\n${text}`, BINS)]).toStrictEqual([
      [],
      ['harness/lib/planted.ts:2: writes a .bin path by hand: run the tool through tools.ts'],
    ]);
  });
});

export { HARNESS_ID };
