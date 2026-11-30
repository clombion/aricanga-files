/**
 * Claims of a single holder in current text, each registered with the holder that keeps it true.
 *
 * The census reads claims in these forms, and in no other: the reserved form, `the one`, `the only`,
 * `the single` or `the sole` before any word, read in current text as written, so a word written as
 * a code span is read (an occurrence that starts inside a code span is a quotation); the kept phrases
 * `nowhere else` and `stated once`; and `alone holds` and `held by … alone`. A sentence in the
 * reserved form is registered or reworded: no list of its words is exempt. Every other wording of a
 * single holder ("used only by its owner", "one module owns …") is not read.
 *
 * `CLAIMS` registers each claim by its path and clause, with its subject (the module the sentence
 * says holds the relation) and its `Holder`, which fails when a second holder appears: an owner-registry
 * rule (`RuleName`) whose owner at the subject's root is the subject; a check (its `HARNESS_ID`) with
 * its test that plants a second holder and fails; or a `Probe`, a pattern that matches in the subject
 * and in no other held TypeScript file in its scope, and still matches the line it holds when another
 * module writes that line under its own names. A claim with no entry, an entry whose clause is gone,
 * and a holder that does not hold fail `harness/checks/one-claims.test.ts`.
 */

import { HARNESS_CHECKS, HARNESS_LIB, HARNESS_LINT_RULES } from './test-globs.ts';
import type { RuleName } from './owner-rules.ts';

/**
 * A claim up to the end of its clause, or a code span, which the census skips whole: a phrase that
 * starts inside a span is a quotation, and a span inside a clause is part of it.
 */
const CLAIM =
  /`+[^`]*`+|\b(?:the (?:one|only|single|sole) (?:`[^`]+`|[\w'-]+)|nowhere else\b|stated once\b|alone holds\b|held by (?:`[^`]*`|[^.;:`])*?\balone\b)(?:`[^`]*`|[^.;:`])*/giu;

/**
 * Where else a probe's pattern must not match: in the held TypeScript files under some path prefixes,
 * or in the harness's modules, its holder's code wherever it sits (`harnessModules`).
 */
type ProbeScope = Readonly<{ kind: 'prefixes'; roots: readonly string[] }> | Readonly<{ kind: 'harness' }>;

/** The harness's modules: the scope of the probes that hold claims made of the harness's code. */
const HARNESS_MODULES: ProbeScope = { kind: 'harness' };

/** A pattern that must match in a claim's subject and in no other held TypeScript file in its `scope`. */
interface Probe {
  readonly pattern: Readonly<RegExp>;
  readonly scope: ProbeScope;
}

/**
 * What holds a claim, tagged: an owner-registry rule, a check with the title of its test that plants
 * a second holder, or a probe.
 */
type Holder =
  | Readonly<{ kind: 'rule'; rule: RuleName }>
  | Readonly<{ kind: 'check'; check: string; plant: string }>
  | Readonly<{ kind: 'probe'; probe: Probe }>;

/** A registered claim: where it is written, its clause, the module it says holds the relation, and its holder. */
interface Claim {
  readonly path: string;
  readonly clause: string;
  readonly subject: string;
  readonly holder: Holder;
}

/**
 * The claim clauses of one line of current text as written, each without its spans' backticks.
 *
 * @param {string} text - The line, its code spans kept.
 * @returns {readonly string[]} Each claim clause, trimmed.
 */
function clauses(text: string): readonly string[] {
  const found: string[] = [];
  for (const [match] of text.matchAll(CLAIM)) {
    if (!match.startsWith('`')) {
      found.push(match.replaceAll('`', '').trim());
    }
  }
  return found;
}

/**
 * A probe of `pattern` over the harness's modules.
 *
 * @param {Readonly<RegExp>} pattern - What must match in the subject and in no other of the harness's modules.
 * @returns {Holder} The holder.
 */
function probe(pattern: Readonly<RegExp>): Holder {
  return { kind: 'probe', probe: { pattern, scope: HARNESS_MODULES } };
}

/**
 * A probe pattern of a run of a locked tool, by the tool's name in every spelling of a run of it:
 * a run read whole (`tool('<tool>'`), a planted project's run after the expectation it is read by
 * (`.tool(SUCCEEDS, '<tool>'`), a script's run (`toolOutcome('<tool>'`), and its `.bin` path joined (tools.ts'
 * own).
 *
 * @param {string} tool - The tool's binary.
 * @returns {RegExp} The pattern.
 */
function runsTool(tool: string): RegExp {
  return new RegExp(String.raw`(?:\btool\(\s*(?:[\w.]+(?:\([^()]*\))?,\s*)?|\btoolOutcome\(|'\.bin',\s*)'${tool}'`, 'u');
}

/** The spawn check and its test that plants a locked binary run outside `harness/lib/tools.ts`. */
const SPAWNS: Holder = { check: 'spawns', kind: 'check', plant: 'sees %s, keyed on the locked binaries' };

/** The repository-path check and its test that plants a module finding where it is on disk. */
const REPO_PATHS: Holder = { check: 'repo-paths', kind: 'check', plant: 'sees the planted locator in %s: %j' };

/** Every registered claim. */
const CLAIMS: readonly Claim[] = [
  {
    clause: 'The one owner of exemption lists',
    holder: {
      check: 'exemption-lists',
      kind: 'check',
      plant: "an undeclared list planted in a module of each directory of the harness's code is refused there",
    },
    path: `${HARNESS_LINT_RULES}exemptions.ts`,
    subject: `${HARNESS_LINT_RULES}exemptions.ts`,
  },
  { clause: 'nowhere else in the harness', holder: REPO_PATHS, path: `${HARNESS_LIB}paths.ts`, subject: `${HARNESS_LIB}paths.ts` },
  {
    clause: 'The one module allowed to compute where the repository is',
    holder: REPO_PATHS,
    path: `${HARNESS_CHECKS}repo-paths.test.ts`,
    subject: `${HARNESS_LIB}paths.ts`,
  },
  {
    clause: "The one module of the harness's scripts that writes to the standard streams",
    holder: { kind: 'rule', rule: 'standard-streams' },
    path: `${HARNESS_LIB}output.ts`,
    subject: `${HARNESS_LIB}output.ts`,
  },
  {
    clause: 'The one owner of building the product from the gate',
    holder: probe(runsTool('vite')),
    path: `${HARNESS_LIB}build.ts`,
    subject: `${HARNESS_LIB}build.ts`,
  },
  {
    clause: 'The one owner of the unused-code scan',
    holder: probe(runsTool('knip')),
    path: `${HARNESS_LIB}deadcode.ts`,
    subject: `${HARNESS_LIB}deadcode.ts`,
  },
  {
    clause: 'The one owner of the Node floor',
    holder: probe(/\['engines'\]/u),
    path: `${HARNESS_LIB}node-floor.ts`,
    subject: `${HARNESS_LIB}node-floor.ts`,
  },
  {
    clause: "The one owner of the harness's stylesheet scans",
    holder: probe(/\bstylelint\.lint\(/u),
    path: `${HARNESS_LIB}stylesheets.ts`,
    subject: `${HARNESS_LIB}stylesheets.ts`,
  },
  {
    clause: "the one reader of a sheet's comments",
    holder: probe(/\.walkComments\(/u),
    path: `${HARNESS_LIB}stylesheets.ts`,
    subject: `${HARNESS_LIB}stylesheets.ts`,
  },
  {
    clause: "the one module of the harness that names a locked binary's path",
    holder: SPAWNS,
    path: `${HARNESS_LIB}tools.ts`,
    subject: `${HARNESS_LIB}tools.ts`,
  },
  { clause: "the one place a locked binary's path is joined", holder: SPAWNS, path: 'harness.md', subject: `${HARNESS_LIB}tools.ts` },
  {
    clause: 'The one owner of starting a child process',
    holder: { kind: 'rule', rule: 'process-start' },
    path: `${HARNESS_LIB}process.ts`,
    subject: `${HARNESS_LIB}process.ts`,
  },
  {
    clause: 'the one read of process.env in the harness',
    holder: { kind: 'rule', rule: 'settings' },
    path: `${HARNESS_LIB}process.ts`,
    subject: `${HARNESS_LIB}process.ts`,
  },
  {
    clause: "the one writer of the repository's own files, for the fixers",
    holder: probe(/\bwrite\w*\((?:path\.join\(REPO_ROOT|fromRoot\()/u),
    path: `${HARNESS_LIB}source-files.ts`,
    subject: `${HARNESS_LIB}source-files.ts`,
  },
];

export { CLAIMS, clauses };
export type { Claim, Holder, Probe, ProbeScope };
