/**
 * The module boundaries hold: oxlint refuses each import a role may not make, and no production module imports a non-production one.
 *
 * Under oxlint, one import that must fail and one that must pass per boundary, by the role matrix
 * (`MAY` in `harness/lib/import-boundaries.ts`): foundation imports no other
 * member; a system imports only foundation; a view only foundation; an experience foundation,
 * systems and views; no shipping role its own role's other members, by every literal specifier
 * form (a template, an import type and a triple-slash path or types directive refused by the form
 * rules the test counts, `BOUNDARY_RULES`); every module may import the test
 * infrastructure by name (the whole chain refuses it to a production module); nothing in the
 * rebuild imports the POC, by name or any subpath, and no relative specifier holds a `..` segment,
 * a query or fragment after it included, wherever its climb lands. A
 * package's name is refused exactly, so a relative path, another package's segment or another case
 * that spells it passes. Each climb glob, linted alone, refuses a climb no other does. Each refusal
 * names its reason. In the harness's code only tools.ts imports process.ts' `run`, by any specifier
 * and any form, a namespace and `export *` included; a type import and another export stay free.
 * The reducer-purity rule (ADR-0007) refuses `Date` and `Math.random` in a
 * system's reducer surface. Each fixture is written at its real path in
 * a planted project holding the repository's oxlint configuration; the overrides are read from the
 * population by role, one per member, and the planted population holds two members of each role, so
 * every cell has a witness.
 *
 * The whole chain is held beside it, in `boundaries-chain.test.ts`: its scans run TypeScript
 * synchronously, so in a file of their own they never hold back the planted oxlint runs here, whose
 * results arrive on this worker's event loop.
 */

import { BOUNDED, CLIMB_FORMS, FIXTURES, PLANTED } from './boundaries.plants.ts';
import { at, boundaryDiagnostics, bounded, climbsAlone, reasonMessages, repositoryReasonMessages } from './boundaries.run.ts';
import { describe, test } from 'vitest';
import { isEmpty } from '#lib/lists.ts';
import { plantedPopulation } from '#lib/planted-population.ts';

const HARNESS_ID = 'boundaries';

/** The distinct messages of the reasons over every importer: the matrix rows of the four shipping roles, the POC, a climb, process.ts' runner, tools.ts' toolOutcome to the checks. */
const REASON_COUNT = 8;

describe('the boundary lint', () => {
  test('fails each must-fail fixture and passes each must-pass fixture', async ({ expect }) => {
    expect.hasAssertions();
    const found = await boundaryDiagnostics(FIXTURES);
    expect(FIXTURES.map((fixture) => [fixture.path, !isEmpty(at(found, fixture))])).toStrictEqual(
      FIXTURES.map((fixture) => [fixture.path, fixture.fails]),
    );
  });

  test('names its reason in each refusal: the role matrix, the POC, a climb', async ({ expect }) => {
    expect.hasAssertions();
    const reasoned = FIXTURES.filter((fixture) => fixture.reason !== undefined);
    const found = await boundaryDiagnostics(reasoned);
    expect(reasoned.map((fixture) => [fixture.path, [...new Set(at(found, fixture).map((diagnostic) => diagnostic.help))]])).toStrictEqual(
      reasoned.map((fixture) => [fixture.path, [fixture.reason]]),
    );
  });
});

describe('the climb globs', () => {
  test('each, linted alone, refuses a climb no other refuses, and every climb form is refused by one', async ({ expect }) => {
    expect.hasAssertions();
    await expect(climbsAlone(CLIMB_FORMS)).resolves.toStrictEqual({ redundant: [], unrefused: [] });
  });
});

describe('the boundary overrides of a planted population', () => {
  test("refuses each member the shipping packages its role may not import, its own role's other members included, no importer the test infrastructure, and the harness nothing", async ({
    expect,
  }) => {
    expect.hasAssertions();
    const held = await plantedPopulation(['lib/sys/test/a.ts', 'apps/app/src/a.test.ts'], PLANTED);
    expect(bounded(held)).toStrictEqual(BOUNDED);
  });
});

describe('the reasons of the boundary overrides', () => {
  test("every reason's message is distinct over every importer, the repository's with the POC included", async ({ expect }) => {
    expect.hasAssertions();
    const [planted, repository] = await Promise.all([plantedPopulation(['lib/sys/test/a.ts'], PLANTED), repositoryReasonMessages()]);
    const overrides = [...reasonMessages(planted), ...repository];
    const reasons = new Set(overrides.flat());
    expect([reasons.size, overrides.filter((messages) => new Set(messages).size !== messages.length)]).toStrictEqual([REASON_COUNT, []]);
  });
});

export { HARNESS_ID };
