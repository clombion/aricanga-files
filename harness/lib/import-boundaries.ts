/**
 * The layering of the rebuild as oxlint's own `no-restricted-imports`, one override per member over
 * its directory and one for the harness's code: by package name (`paths`, compared by equality) and
 * every subpath (`name/**`, a case-sensitive pattern holding a slash, so it never matches another
 * package or a relative path), the members its role may not import (`MAY`, the role matrix), the
 * POC's packages, and every relative climb, so a module outside its importer's directory, another
 * member's or not, is named by its package or an import alias. Each reason is its own refusal with
 * its own message. In the harness's code, only tools.ts imports process.ts' `run` value, by any
 * specifier, named, aliased, through a namespace or re-exported (a type import stays free): every
 * command a check runs goes through tools.ts. No check imports tools.ts' `toolOutcome`, the scripts' run of a
 * locked tool that keeps how it ended, by any form: a check reads a locked tool whole, through `tool` or
 * `whole` (`ranWhole`). The lint grants every module the test
 * infrastructure by name: the `boundaries` check's scan alone holds that a production module
 * imports no non-production module, the test infrastructure included, by any form and through any
 * chain (`production-imports.ts`).
 */

import { HARNESS_CHECKS, HARNESS_LIB } from './test-globs.ts';
import type { Member, Population } from './scope.ts';
import type { Role, ShippingRole } from './roles.ts';
import type { GateOverride } from './oxlint-shape.ts';
import { HARNESS_CODE } from './oxlint-files.ts';
import type { MemberDir } from './package-dirs.ts';
import { Vocabulary } from '#lint-rules/exemptions.ts';
import { isEmpty } from './lists.ts';
import { pocNames } from './scope.ts';

/** Who imports: a member, by its role, or the harness. */
type Importer = Role | 'harness';

/**
 * The shipping roles each importer's modules may import, a member's own package aside: foundation
 * nothing; a system foundation; a view foundation (a system reaches it by injection, never by
 * import); an experience foundation, systems and views; the harness and the test infrastructure any
 * shipping member. No shipping role imports its own role's other members. The test infrastructure
 * is no cell (a cell is a `ShippingRole`, so `tsc` refuses it there): every importer may import it
 * by name, and the scan refuses it to a production module, so a refusal says the test infrastructure
 * is a non-production module's import. Every importer's row is read by one builder.
 */
const MAY: Vocabulary<Readonly<Record<Importer, readonly ShippingRole[]>>> = new Vocabulary<
  Readonly<Record<Importer, readonly ShippingRole[]>>
>({
  experience: ['foundation', 'system', 'view'],
  foundation: [],
  harness: ['experience', 'foundation', 'system', 'view'],
  system: ['foundation'],
  'test-infrastructure': ['experience', 'foundation', 'system', 'view'],
  view: ['foundation'],
});

/**
 * Every relative climb, wherever it sits in a specifier, as three globs: one for a specifier ending in
 * `..` (the parent alone, a climb after a path), one for a `..` before a further segment (a climb
 * before a path, inside one), and one for a `..` its query or fragment follows (`..?raw`,
 * `./a/..#x`), which neither of the others reads as a segment. Under oxlint's matcher the bare `..`
 * and `../**` refuse nothing these do not, so they are not listed.
 */
const CLIMBS: readonly string[] = ['**/..', '**/../**', '**/..[?#]*'];

/**
 * Why an import is refused, one word per reason, each with its message's fixed words: a member the
 * role matrix does not allow (after the importer's row), the POC, a relative climb. Each reason is
 * its own group, and the boundary test reads a group back by its message (`bounded`), so the
 * messages an override shows are distinct, held by the boundary test over every importer.
 */
const REASONS: Vocabulary<Readonly<Record<'checks' | 'climb' | 'matrix' | 'poc' | 'runner', string>>> = new Vocabulary<
  Readonly<Record<'checks' | 'climb' | 'matrix' | 'poc' | 'runner', string>>
>({
  checks: `no check imports ${HARNESS_LIB}tools.ts' toolOutcome, the scripts' run: a check reads a locked tool whole (tool, whole, a project's tool)`,
  climb:
    "no relative specifier climbs through a `..` segment: a module outside its importer's directory is named by its package or an import alias, where the importer may import it",
  matrix: `(the role matrix: MAY in ${HARNESS_LIB}import-boundaries.ts)`,
  poc: 'nothing in the rebuild imports the POC (ADR-0006, "Scope")',
  runner: `only ${HARNESS_LIB}tools.ts imports process.ts' run: run a command through tools.ts (outcomeOf, finished, a project's run or tool)`,
});

/** The module of the harness that imports process.ts' runner: every command a check runs goes through it. */
const RUNNER_OWNER = `${HARNESS_LIB}tools.ts`;

/**
 * One reason's refusal in `no-restricted-imports`: the package names it refuses exactly, the patterns it refuses (their
 * subpaths, the climbs), the exports of a pattern's modules it refuses alone (none: the whole module), and why.
 */
interface Group {
  readonly names: readonly string[];
  readonly group: readonly string[];
  readonly importNames?: readonly string[];
  readonly message: string;
}

/** The refusal of process.ts' `run` value, by any specifier that names process.ts. */
const RUNNER: Group = { group: ['**/process.ts'], importNames: ['run'], message: REASONS.of('runner'), names: [] };

/** The refusal of tools.ts' `toolOutcome` to the checks, by any specifier that names tools.ts. */
const CHECK_RUNNER: Group = { group: ['**/tools.ts'], importNames: ['toolOutcome'], message: REASONS.of('checks'), names: [] };

/** Whose modules a set of groups refuses: a member's, by its role, with its own directory; or the harness's, which has none. */
type Importing = Readonly<{ importer: Role; own: MemberDir }> | Readonly<{ importer: 'harness' }>;

/**
 * The refusal of some packages' specifiers, for one reason: each name exactly, and every subpath of
 * it at any depth.
 *
 * @param {readonly string[]} names - The packages' names.
 * @param {string} message - Why.
 * @returns {Group} The refusal.
 */
function specifiers(names: readonly string[], message: string): Group {
  return { group: names.map((name) => `${name}/**`), message, names };
}

/**
 * The names of some members' packages; a member with no name has none.
 *
 * @param {readonly Member[]} members - The members.
 * @returns {string[]} Their names.
 */
function namesOf(members: readonly Member[]): string[] {
  return members.flatMap((member) => (member.name === undefined ? [] : [member.name]));
}

/**
 * What an importer's row allows, as its message words it: the shipping roles, then the test
 * infrastructure, which only a non-production module may import (the scan refuses it to a production one).
 *
 * @param {Importer} importer - The importer.
 * @returns {string} The allowed roles, or none.
 */
function allowed(importer: Importer): string {
  const roles = MAY.of(importer);
  const shipping = isEmpty(roles) ? 'no other member' : `only ${roles.join(', ')} members by name`;
  return `${shipping}, and the test infrastructure by name only from a non-production module`;
}

/**
 * The groups an importer's modules are refused, each with its reason: the shipping members its row
 * does not allow, the POC, every climb.
 *
 * @param {Population} held - The population.
 * @param {Importing} importing - Whose modules: the importer, and its own member (whose package it may import).
 * @returns {Group[]} The non-empty groups.
 */
function groupsOf(held: Population, importing: Readonly<Importing>): Group[] {
  const { importer } = importing;
  const own = importing.importer === 'harness' ? undefined : importing.own;
  const forbidden = held.shipping.filter((other) => other.dir !== own && !MAY.of(importer).some((role) => role === other.role));
  const groups: readonly Group[] = [
    specifiers(namesOf(forbidden), `${importer} modules import ${allowed(importer)} ${REASONS.of('matrix')}`),
    specifiers(pocNames(held), REASONS.of('poc')),
    { group: [...CLIMBS], message: REASONS.of('climb'), names: [] },
  ];
  return groups.filter((entry) => !isEmpty(entry.group));
}

/**
 * The override refusing some groups in some files.
 *
 * @param {readonly string[]} files - The files.
 * @param {readonly Group[]} groups - The refused groups.
 * @returns {GateOverride} The override.
 */
function refusing(files: readonly string[], groups: readonly Group[]): GateOverride {
  return {
    files: [...files],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: groups.flatMap((entry) => entry.names.map((name) => ({ message: entry.message, name }))),
          patterns: groups.map((entry) => ({
            caseSensitive: true,
            group: [...entry.group],
            ...(entry.importNames === undefined ? {} : { importNames: [...entry.importNames] }),
            message: entry.message,
          })),
        },
      ],
    },
  };
}

/**
 * The import boundaries over a population: each member's directory under its role's refusals, then
 * the harness code's with process.ts' runner refused, then the checks' with tools.ts' `toolOutcome` refused
 * too, then tools.ts's, the harness's refusals without the runner (a later override's options replace an
 * earlier one's).
 *
 * @param {Population} held - The population.
 * @returns {GateOverride[]} The overrides, one per member, one for the harness, one for its checks and one for tools.ts.
 */
function boundariesOf(held: Population): GateOverride[] {
  const harness = groupsOf(held, { importer: 'harness' });
  return [
    ...held.members.map((member) => refusing([`${member.dir}**`], groupsOf(held, { importer: member.role, own: member.dir }))),
    refusing(HARNESS_CODE, [...harness, RUNNER]),
    refusing([`${HARNESS_CHECKS}**`], [...harness, RUNNER, CHECK_RUNNER]),
    refusing([RUNNER_OWNER], harness),
  ];
}

export { CLIMBS, boundariesOf };
