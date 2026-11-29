/** The planted modules and members of the `boundaries` check: the lint's fixtures, the planted population and its expected overrides (the whole chain's are in `boundaries-chain.plants.ts`). */

import type { PlantedMember } from '#lib/planted-population.ts';

/** A planted module: where it sits, its text, whether a boundary refuses it, and, for one fixture per reason, the message that names it. */
interface Fixture {
  readonly path: string;
  readonly text: string;
  readonly fails: boolean;
  readonly reason?: string;
}

/** The message of a role-matrix refusal, after the importer's allowed roles. */
const MATRIX = '(the role matrix: MAY in harness/lib/import-boundaries.ts)';

/** The message of a climb's refusal, wherever the climb lands. */
const CLIMB =
  "no relative specifier climbs through a `..` segment: a module outside its importer's directory is named by its package or an import alias, where the importer may import it";

/** The message of the refusal of process.ts' runner to every module of the harness but tools.ts. */
const RUNNER =
  "only harness/lib/tools.ts imports process.ts' run: run a command through tools.ts (outcomeOf, finished, a project's run or tool)";

/** The message of the refusal of tools.ts' `toolOutcome`, the scripts' run, to the checks. */
const CHECKS =
  "no check imports harness/lib/tools.ts' toolOutcome, the scripts' run: a check reads a locked tool whole (tool, whole, a project's tool)";

/** The lint's fixtures, each at its real path. */
const FIXTURES: readonly Fixture[] = [
  {
    fails: true,
    path: 'packages/foundation/src/plant.ts',
    reason: `foundation modules import no other member, and the test infrastructure by name only from a non-production module ${MATRIX}`,
    text: "export { chatSystem } from '@narratives/system-chat';\n",
  },
  { fails: false, path: 'packages/foundation/src/near.ts', text: "export { Story } from 'inkjs';\n" },
  { fails: true, path: 'packages/systems/cards/src/plant.ts', text: "export { chatSystem } from '@narratives/system-chat';\n" },
  { fails: false, path: 'packages/systems/cards/src/near.ts', text: "export { erase } from '@narratives/foundation';\n" },
  { fails: true, path: 'packages/systems/chat/src/plant.ts', reason: CLIMB, text: "export * from '../../cards/src/system';\n" },
  { fails: false, path: 'packages/systems/chat/src/near.ts', text: "export * from './state';\n" },
  {
    fails: true,
    path: 'experiences/sandbox/src/plant.ts',
    reason: CLIMB,
    text: "export * from '../../aricanga/src/aricanga-experience.js';\n",
  },
  { fails: false, path: 'experiences/sandbox/src/near.ts', text: "export { chatSystem } from '@narratives/system-chat';\n" },
  {
    fails: true,
    path: 'harness/lib/plant.ts',
    reason: 'nothing in the rebuild imports the POC (ADR-0006, "Scope")',
    text: "export * from '@narratives/framework';\n",
  },
  { fails: false, path: 'harness/lib/near.ts', text: "export * from 'node:fs';\n" },
  { fails: true, path: 'harness/lib/runner-named.ts', reason: RUNNER, text: "export { run } from './process.ts';\n" },
  {
    fails: true,
    path: 'harness/checks/runner-namespace.ts',
    reason: RUNNER,
    text: "import * as processes from '#lib/process.ts';\nexport const go = processes;\n",
  },
  { fails: true, path: 'harness/scripts/runner-alias.ts', text: "import { run as start } from '#lib/process.ts';\nexport { start };\n" },
  { fails: true, path: 'harness/lib/runner-all.ts', text: "export * from './process.ts';\n" },
  {
    fails: false,
    path: 'harness/lib/runner-near.ts',
    text: "export { environment } from './process.ts';\nexport type { Outcome } from './process.ts';\n",
  },
  { fails: false, path: 'harness/lib/tools.ts', text: "export { run } from './process.ts';\n" },
  {
    fails: true,
    path: 'harness/checks/script-run-named.ts',
    reason: CHECKS,
    text: "import { toolOutcome } from '#lib/tools.ts';\nexport const go = toolOutcome;\n",
  },
  {
    fails: true,
    path: 'harness/checks/script-run-alias.ts',
    text: "import { toolOutcome as start } from '#lib/tools.ts';\nexport { start };\n",
  },
  {
    fails: true,
    path: 'harness/checks/script-run-namespace.ts',
    text: "import * as tools from '#lib/tools.ts';\nexport const go = tools;\n",
  },
  { fails: true, path: 'harness/checks/script-run-process.ts', reason: RUNNER, text: "export { run } from '#lib/process.ts';\n" },
  {
    fails: false,
    path: 'harness/checks/script-run-near.ts',
    text: "import { tool, whole } from '#lib/tools.ts';\nexport { tool, whole };\n",
  },
  { fails: false, path: 'harness/lib/script-run-lib.ts', text: "export { toolOutcome } from './tools.ts';\n" },
  {
    fails: false,
    path: 'harness/scripts/script-run.ts',
    text: "import { toolOutcome } from '#lib/tools.ts';\nexport const go = toolOutcome;\n",
  },
  { fails: true, path: 'packages/systems/chat/src/model/plant.ts', text: 'export const at = (): number => Date.now();\n' },
  { fails: true, path: 'packages/systems/chat/src/model/random.ts', text: 'export const id = (): number => Math.random();\n' },
  { fails: false, path: 'packages/systems/chat/src/state-near.ts', text: 'export const at = (): number => Date.now();\n' },
  {
    fails: true,
    path: 'packages/systems/chat/src/climb.ts',
    reason: CLIMB,
    text: "export * from './model/../../../cards/src/system';\n",
  },
  {
    fails: true,
    path: 'packages/foundation/src/static.ts',
    text: "import { chatSystem } from '@narratives/system-chat';\nexport const chat = chatSystem;\n",
  },
  {
    fails: true,
    path: 'packages/foundation/src/equals.ts',
    text: "import chat = require('@narratives/system-chat');\nexport const view = chat;\n",
  },
  {
    fails: true,
    path: 'packages/foundation/src/template.ts',
    text: 'export const later = async (): Promise<unknown> => import(`@narratives/system-cards`);\n',
  },
  {
    fails: true,
    path: 'packages/foundation/src/template-substituted.ts',
    text: `export const later = async (name: string): Promise<unknown> => import(\`@narratives/system-\${name}\`);\n`,
  },
  {
    fails: true,
    path: 'packages/foundation/src/import-type.ts',
    text: "export type View = import('@narratives/system-chat').ChatViewModel;\n",
  },
  {
    fails: true,
    path: 'packages/foundation/src/reference-path.ts',
    text: '/// <reference path="../../systems/chat/src/index.ts" />\nexport const marked = true;\n',
  },
  {
    fails: true,
    path: 'packages/foundation/src/reference-types.ts',
    text: '/// <reference types="@narratives/system-chat" />\nexport const marked = true;\n',
  },
  { fails: true, path: 'packages/foundation/src/type.ts', text: "export type { ChatViewModel } from '@narratives/system-chat';\n" },
  {
    fails: true,
    path: 'packages/foundation/src/later.ts',
    text: "export const later = async (): Promise<unknown> => import('@narratives/system-cards');\n",
  },
  { fails: false, path: 'experiences/sandbox/src/infrastructure.ts', text: "export * from '@narratives/characterisation/browsers';\n" },
  { fails: false, path: 'experiences/sandbox/test/infrastructure.ts', text: "export * from '@narratives/characterisation/browsers';\n" },
  {
    fails: true,
    path: 'packages/foundation/test/plant.ts',
    reason: `foundation modules import no other member, and the test infrastructure by name only from a non-production module ${MATRIX}`,
    text: "export { chatSystem } from '@narratives/system-chat';\n",
  },
  { fails: false, path: 'packages/foundation/test/infrastructure.ts', text: "export * from '@narratives/characterisation/browsers';\n" },
  {
    fails: false,
    path: 'experiences/sandbox/playwright.planted.config.ts',
    text: "export * from '@narratives/characterisation/browsers';\n",
  },
  { fails: false, path: 'experiences/sandbox/src/colocated.test.ts', text: "export * from '@narratives/characterisation/browsers';\n" },
  {
    fails: true,
    path: 'packages/systems/cards/src/peer.ts',
    reason: `system modules import only foundation members by name, and the test infrastructure by name only from a non-production module ${MATRIX}`,
    text: "export { chatSystem } from '@narratives/system-chat';\n",
  },
  { fails: true, path: 'packages/foundation/src/deep.ts', text: "export * from '@narratives/system-chat/testing/predicates';\n" },
  { fails: true, path: 'experiences/sandbox/src/poc-subpath.ts', text: "export * from '@narratives/framework/foundation';\n" },
  { fails: true, path: 'harness/lib/poc-subpath.ts', text: "export * from '@narratives/test-utils/fakes';\n" },
  { fails: true, path: 'experiences/sandbox/src/poc-package.ts', text: "export * from 'aricanga';\n" },
  { fails: true, path: 'oxlint.config.ts', text: "export * from '@narratives/framework';\n" },
  { fails: true, path: 'harness/lib/climb.ts', reason: CLIMB, text: "export * from '../../packages/foundation/src/index';\n" },
  { fails: true, path: 'packages/foundation/src/up.ts', reason: CLIMB, text: "export * from '..';\n" },
  { fails: true, path: 'packages/foundation/src/dot-up.ts', reason: CLIMB, text: "export * from './..';\n" },
  { fails: true, path: 'packages/foundation/src/path-up.ts', reason: CLIMB, text: "export * from './model/..';\n" },
  { fails: true, path: 'packages/foundation/src/up-inside.ts', reason: CLIMB, text: "export * from './model/../index';\n" },
  { fails: true, path: 'packages/foundation/src/up-query.ts', reason: CLIMB, text: "export * from '..?raw';\n" },
  { fails: true, path: 'packages/foundation/src/path-up-query.ts', reason: CLIMB, text: "export * from './model/..?raw';\n" },
  { fails: true, path: 'packages/foundation/src/up-fragment.ts', reason: CLIMB, text: "export * from '..#x';\n" },
  { fails: false, path: 'packages/foundation/src/dots-name.ts', text: "export * from './..x';\n" },
  { fails: true, path: 'harness/checks/climb-within.ts', reason: CLIMB, text: "export * from '../lib/near';\n" },
  { fails: true, path: 'packages/foundation/src/climb-harness.ts', reason: CLIMB, text: "export * from '../../../harness/lib/paths';\n" },
  { fails: true, path: 'packages/foundation/src/climb-unheld.ts', reason: CLIMB, text: "export * from '../../../docs/roadmap/x';\n" },
  { fails: true, path: 'packages/systems/cards/src/bare.ts', text: "export * from 'sandbox';\n" },
  { fails: false, path: 'packages/systems/cards/src/bare-relative.ts', text: "export * from './sandbox';\n" },
  { fails: false, path: 'packages/systems/cards/src/bare-segment.ts', text: "export * from '@narratives/foundation/sandbox';\n" },
  { fails: false, path: 'packages/systems/cards/src/bare-case.ts', text: "export * from 'Sandbox';\n" },
  { fails: false, path: 'packages/systems/cards/src/bare-case-subpath.ts', text: "export * from 'Sandbox/src/a';\n" },
  { fails: false, path: 'harness/lib/bare-scope.ts', text: "export * from '@x/aricanga';\n" },
];

/** Relative climbs, one of each form the climb globs read: the parent alone, before a path, after one, inside one, a query or fragment after it. */
const CLIMB_FORMS: readonly string[] = [
  '..',
  './..',
  '../',
  '../x',
  '../../y/z',
  './a/..',
  './a/../',
  './a/../b',
  './b/../../c',
  '..?raw',
  './a/..?raw',
  '..#x',
];

/** The planted members: two of each role, each a named package, so every cell of the matrix, a role with itself included, has a member on both sides. */
const PLANTED: readonly PlantedMember[] = [
  ['apps/app/', 'experience', { name: '@p/app' }],
  ['apps/app2/', 'experience', { name: '@p/app2' }],
  ['lib/core/', 'foundation', { name: '@p/core' }],
  ['lib/core2/', 'foundation', { name: '@p/core2' }],
  ['lib/sys/', 'system', { name: '@p/sys' }],
  ['lib/sys2/', 'system', { name: '@p/sys2' }],
  ['tools/probe/', 'test-infrastructure', { name: '@p/probe' }],
  ['tools/probe2/', 'test-infrastructure', { name: '@p/probe2' }],
  ['ui/view/', 'view', { name: '@p/view' }],
  ['ui/view2/', 'view', { name: '@p/view2' }],
];

/** The boundary overrides of the planted members: each override's files, and the shipping members its role matrix refuses by name, by hand; the test infrastructure is refused to no importer. */
const BOUNDED: readonly unknown[] = [
  [['apps/app/**'], [['@p/app2']]],
  [['apps/app2/**'], [['@p/app']]],
  [['lib/core/**'], [['@p/app', '@p/app2', '@p/core2', '@p/sys', '@p/sys2', '@p/view', '@p/view2']]],
  [['lib/core2/**'], [['@p/app', '@p/app2', '@p/core', '@p/sys', '@p/sys2', '@p/view', '@p/view2']]],
  [['lib/sys/**'], [['@p/app', '@p/app2', '@p/sys2', '@p/view', '@p/view2']]],
  [['lib/sys2/**'], [['@p/app', '@p/app2', '@p/sys', '@p/view', '@p/view2']]],
  [['tools/probe/**'], []],
  [['tools/probe2/**'], []],
  [['ui/view/**'], [['@p/app', '@p/app2', '@p/sys', '@p/sys2', '@p/view2']]],
  [['ui/view2/**'], [['@p/app', '@p/app2', '@p/sys', '@p/sys2', '@p/view']]],
  [['harness/**', './knip.config.ts', './oxlint.config.ts', './vitest.gate.config.ts'], []],
  [['harness/checks/**'], []],
  [['harness/lib/tools.ts'], []],
];

export { BOUNDED, CLIMB_FORMS, FIXTURES, PLANTED };
export type { Fixture };
