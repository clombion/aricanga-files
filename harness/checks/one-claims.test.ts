/**
 * Every claim of a single holder that the census reads in current text is registered, and its holder holds it.
 *
 * The census reads the reserved form (`the one`, `the only`, `the single`, `the sole` before any
 * word, a word written as a code span included), the kept phrases `nowhere else` and `stated once`,
 * and `alone holds` and `held by … alone`; any other wording is not read. The claims and their
 * holders are `CLAIMS` in `harness/lib/claims.ts`: an owner-registry rule, a check, or a probe, each
 * judged by `one-claims.holders.ts` as failing when a second holder of the claim appears.
 */

import { CLAIMS, clauses } from '#lib/claims.ts';
import type { Claim, Holder, ProbeScope } from '#lib/claims.ts';
import { Exemptions, StaleExemptionError, site } from '#lint-rules/exemptions.ts';
import { canFail, holderProblems, patternText, probeProblems } from './one-claims.holders.ts';
import { describe, test } from 'vitest';
import { population, typescriptFiles } from '#lib/scope.ts';
import type { DeepReadonly } from '#lib/readonly.ts';
import type { Holding } from './one-claims.holders.ts';
import type { Prose } from '#lib/docs.ts';
import { checkModules } from '#lib/checks.ts';
import { plantedPopulation } from '#lib/planted-population.ts';
import { textsOf } from '#lib/source-files.ts';
import { writtenText } from '#lib/docs.ts';

const HARNESS_ID = 'one-claims';

/**
 * Every `site(path, clause)` claim of current text as written, sorted and once each.
 *
 * @param {readonly Prose[]} lines - The lines, their code spans kept.
 * @returns {string[]} Every `site(path, clause)` claim, sorted and once each.
 */
function foundClaims(lines: readonly Prose[]): string[] {
  return [...new Set(lines.flatMap((line) => clauses(line.text).map((clause) => site(line.path, clause))))].toSorted();
}

/**
 * The claims as an exemption list: an entry whose clause is gone from its file is stale.
 *
 * @param {readonly Claim[]} claims - The claims.
 * @returns {Exemptions} The claims as an exemption list: an entry whose clause is gone from its file is stale.
 */
function registry(claims: readonly DeepReadonly<Claim>[]): Exemptions {
  return new Exemptions(
    Object.fromEntries(claims.map((claim: DeepReadonly<Claim>) => [site(claim.path, claim.clause), `held by ${claim.holder.kind}`])),
  );
}

/**
 * The repository's holding: the held TypeScript sources by path, the population, and each check's module text by id.
 *
 * @returns {Promise<Holding>} The holding.
 */
async function repositoryHolding(): Promise<Holding> {
  const [files, held] = await Promise.all([typescriptFiles(), population()]);
  const texts = new Map(await textsOf(files));
  const checks = new Map(checkModules([...texts]).map((module) => [module.harnessId, texts.get(module.path) ?? ''] as const));
  return { checks, held, texts };
}

/**
 * The pattern of a registered probe claim.
 *
 * @param {string} clause - The claim's clause.
 * @returns {Readonly<RegExp>} Its probe's pattern.
 */
function probePattern(clause: string): Readonly<RegExp> {
  const holder: DeepReadonly<Holder> | undefined = CLAIMS.find((claim) => claim.clause === clause)?.holder;
  if (holder?.kind !== 'probe') {
    throw new Error(`no probe claim ${clause}`);
  }
  return holder.probe.pattern;
}

/**
 * A planted claim of a planted harness module, held by a probe over the harness's modules.
 *
 * @param {Readonly<RegExp>} pattern - The probe's pattern.
 * @returns {Claim} The claim.
 */
function probeClaim(pattern: Readonly<RegExp>): Claim {
  return {
    clause: 'the one starter',
    holder: { kind: 'probe', probe: { pattern, scope: { kind: 'harness' } } },
    path: 'harness/lib/owner.ts',
    subject: 'harness/lib/owner.ts',
  };
}

/**
 * A planted claim held by the owner registry's `process-start` rule.
 *
 * @param {string} subject - The claim's subject.
 * @returns {Claim} The claim.
 */
function ruleClaim(subject: string): Claim {
  return { clause: 'the one starter', holder: { kind: 'rule', rule: 'process-start' }, path: subject, subject };
}

/**
 * A planted claim held by a check.
 *
 * @param {string} check - The check's id.
 * @param {string} plant - The title of its test planting a second holder.
 * @returns {Claim} The claim.
 */
function checkClaim(check: string, plant: string): Claim {
  return { clause: 'the one x', holder: { check, kind: 'check', plant }, path: 'a.ts', subject: 'a.ts' };
}

describe('the repository', () => {
  test('every claim is registered and every entry is live', async ({ expect }) => {
    expect.hasAssertions();
    const found = foundClaims(await writtenText());
    expect(registry(CLAIMS).unexempted(found)).toStrictEqual([]);
  });

  test.for(CLAIMS.map((claim: DeepReadonly<Claim>) => [`${claim.path}: ${claim.clause}`, claim] as const))(
    'the claim %s holds',
    async ([_label, claim]: readonly [string, DeepReadonly<Claim>], { expect }) => {
      expect.hasAssertions();
      expect(holderProblems(claim, await repositoryHolding())).toStrictEqual([]);
    },
  );
});

describe("a claim of a tool's one runner", () => {
  test.for([
    ['vite', 'The one owner of building the product from the gate'],
    ['knip', 'The one owner of the unused-code scan'],
  ] as const)("probes %s by the tool's name, in every spelling of a run of it, and no other tool", ([tool, clause], { expect }) => {
    expect.hasAssertions();
    const pattern = probePattern(clause);
    const spellings = [
      `tool('${tool}', ['x'], { cwd, expected: SUCCEEDS })`,
      `project.tool(SUCCEEDS, '${tool}', 'x')`,
      `project.tool(vitestReport(project, 'report.json'), '${tool}', 'x')`,
      `toolOutcome('${tool}', ['x'], { cwd })`,
      `fromRoot('node_modules', '.bin', '${tool}')`,
      `bin('${tool}')`,
      `bin('${tool}x')`,
      `tool('${tool}x', [], { cwd, expected: SUCCEEDS })`,
    ];
    expect(spellings.map((spelling) => pattern.test(spelling))).toStrictEqual([true, true, true, true, true, false, false, false]);
  });
});

describe('the claims check', () => {
  test('sees an unregistered claim', ({ expect }) => {
    expect.hasAssertions();
    const planted = [{ line: 1, path: 'src/planted.ts', text: 'This module is the only reader of the cache.' }];
    expect(registry([]).unexempted(foundClaims(planted))).toStrictEqual([site('src/planted.ts', 'the only reader of the cache')]);
  });

  test('fails an entry whose claim is gone', ({ expect }) => {
    expect.hasAssertions();
    const gone: Claim[] = [
      {
        clause: 'the only reader of the cache',
        holder: { check: 'x', kind: 'check', plant: 'x' },
        path: 'src/planted.ts',
        subject: 'src/planted.ts',
      },
    ];
    expect(() => registry(gone).unexempted([])).toThrow(StaleExemptionError);
  });

  test.for([
    ['a one-item sentence', 'Planted here: the one finding a plant allows.', ['the one finding a plant allows']],
    ['a word written as a span', 'Effects go out; the single `EventBus` carries events.', ['the single EventBus carries events']],
    ['the sole form', 'It is the sole way in; the rest follows.', ['the sole way in']],
    ['a form that starts inside a span', 'The check looks for `the only reader`.', []],
    ['a kept phrase', 'It is stated once, here; the rest follows.', ['stated once, here']],
    ['an alone form', 'The scan alone holds that relation.', ['alone holds that relation']],
  ] as const)('reads %s as written', ([_name, text, expected], { expect }) => {
    expect.hasAssertions();
    expect(clauses(text)).toStrictEqual(expected);
  });

  test('fails a probe that matches outside its subject or not in it', async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation([], []);
    const texts = new Map([
      ['src/owner.ts', 'export function read() {}\n'],
      ['src/other.ts', 'export function read() {}\n'],
      ['docs/x.ts', 'export function read() {}\n'],
    ]);
    const scope: ProbeScope = { kind: 'prefixes', roots: ['src/'] };
    expect(probeProblems('src/owner.ts', { pattern: /^export function read\b/mu, scope }, { held, texts })).toStrictEqual([
      String.raw`/^export function read\b/mu matches outside its subject, in src/other.ts`,
    ]);
    expect(probeProblems('src/owner.ts', { pattern: /^export function write\b/mu, scope }, { held, texts })).toStrictEqual([
      String.raw`/^export function write\b/mu does not match in its subject src/owner.ts`,
    ]);
  });
});

describe('each holder kind can fail on a second holder: a probe', () => {
  test.for([
    ['a use by an imported name', String.raw`\bspawn\(`, "import { spawn } from 'node:child_process';\nspawn('x');\n", true],
    ["a use by a tool's name", String.raw`\btool\('planted'`, "import { tool } from './tools.ts';\nawait tool('planted', []);\n", true],
    [
      "the owner's own declaration",
      String.raw`^function wholeChain\(`,
      'function wholeChain(scan: string): string {\n  return scan;\n}\n',
      false,
    ],
    [
      "the owner's own re-export",
      String.raw`^export \{ Accepted \} from '\.\/exemptions\/`,
      "export { Accepted } from './exemptions/accepted.ts';\n",
      false,
    ],
    [
      "a use in the owner's local names",
      String.raw`\bObject\.hasOwn\(record, key\)`,
      'function read(record: object, key: string): boolean {\n  return Object.hasOwn(record, key);\n}\n',
      false,
    ],
  ] as const)('a probe of %s: written in another module, it still matches (%j)', ([_name, pattern, text, fails], { expect }) => {
    expect.hasAssertions();
    expect(canFail(new RegExp(pattern, 'mu'), 'harness/lib/owner.ts', text)).toBe(fails);
  });

  test("a planted second holder fails a probe, and a probe of the owner's own names is refused", async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(['harness/lib/owner.ts', 'harness/lib/second.ts'], []);
    const use = "import { spawn } from 'node:child_process';\nfunction starter(): void {\n  spawn('x');\n}\n";
    const alone: Holding = { checks: new Map(), held, texts: new Map([['harness/lib/owner.ts', use]]) };
    const second: Holding = { ...alone, texts: new Map([...alone.texts, ['harness/lib/second.ts', use]]) };
    expect(holderProblems(probeClaim(/\bspawn\(/u), alone)).toStrictEqual([]);
    expect(holderProblems(probeClaim(/\bspawn\(/u), second)).toStrictEqual([
      `${patternText(/\bspawn\(/u)} matches outside its subject, in harness/lib/second.ts`,
    ]);
    expect(holderProblems(probeClaim(/^function starter\(/mu), alone)).toStrictEqual([
      `${patternText(/^function starter\(/mu)} cannot fail on a second holder: the line it matches in harness/lib/owner.ts, written in another module, does not match`,
    ]);
  });
});

describe('each holder kind can fail on a second holder: a registry rule and a check', () => {
  test("a registry rule holds a claim whose subject is the rule's owner at its root, and no other", async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(['harness/lib/process.ts', 'harness/lib/second.ts'], []);
    const holding: Holding = { checks: new Map(), held, texts: new Map() };
    expect(holderProblems(ruleClaim('harness/lib/process.ts'), holding)).toStrictEqual([]);
    expect(holderProblems(ruleClaim('harness/lib/second.ts'), holding)).toStrictEqual([
      "the rule process-start's owner at harness/lib/second.ts's root is harness/lib/process.ts, not the subject",
    ]);
  });

  test('a check holds a claim when it is declared and has its test planting a second holder', async ({ expect }) => {
    expect.hasAssertions();
    const held = await plantedPopulation([], []);
    const checks = new Map([['planted', "test('sees a planted second holder', () => {});\n"]]);
    const holding: Holding = { checks, held, texts: new Map() };
    expect(holderProblems(checkClaim('planted', 'sees a planted second holder'), holding)).toStrictEqual([]);
    expect(holderProblems(checkClaim('planted', 'sees nothing'), holding)).toStrictEqual([
      "the check planted has no test 'sees nothing' planting a second holder",
    ]);
    expect(holderProblems(checkClaim('absent', 'sees a planted second holder'), holding)).toStrictEqual([
      'no check declares the HARNESS_ID absent',
    ]);
  });
});

export { HARNESS_ID, foundClaims, registry };
