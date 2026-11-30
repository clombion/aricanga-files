/**
 * Whether a registered claim's holder holds it: each kind fails when a second holder of the claim
 * appears. An owner-registry rule holds a claim when its owner at the subject's root is the subject; a
 * check, when it is declared and has its test planting a second holder; a probe, when it matches in
 * the subject and in no other held TypeScript file in its scope, and still matches the line it holds
 * when another module writes that line under its own names (each name the subject declares renamed,
 * each relative specifier moved; a string literal kept, being the guarded use's own words). A probe of
 * the subject's own declarations, re-exports or local names matches in no second holder, and fails.
 */

import type { Claim, Holder, Probe, ProbeScope } from '#lib/claims.ts';
import type { Identifier, Node } from 'typescript/unstable/ast';
import {
  isBindingElement,
  isClassDeclaration,
  isEnumDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isInterfaceDeclaration,
  isParameterDeclaration,
  isTypeAliasDeclaration,
  isTypeParameterDeclaration,
  isVariableDeclaration,
} from 'typescript/unstable/ast';
import { nodes, parse } from '#lib/ts-source.ts';
import { rootOf, rulesOf } from '#lib/owner-rules.ts';
import type { DeepReadonly } from '#lib/readonly.ts';
import type { Population } from '#lib/scope.ts';
import { byKind } from '#lib/by-kind.ts';

/** What a holder is judged against: the held TypeScript sources, the population, and each check's module text by id. */
interface Holding {
  readonly texts: ReadonlyMap<string, string>;
  readonly held: Population;
  readonly checks: ReadonlyMap<string, string>;
}

/** A word of code, or a string literal, which keeps its words. */
const WORD_OR_STRING = /(?<quote>['"])(?:\\.|(?!\k<quote>)[^\\])*\k<quote>|[A-Za-z_$][\w$]*/gu;

/** A relative specifier's start, in either quote. */
const RELATIVE = /(?<quote>['"])\.{1,2}\//gu;

/**
 * A pattern as `String` writes a regular expression: its source between slashes, then its flags.
 *
 * @param {Readonly<RegExp>} pattern - The pattern.
 * @returns {string} The pattern's literal text.
 */
function patternText(pattern: Readonly<RegExp>): string {
  return `/${pattern.source}/${pattern.flags}`;
}

/**
 * Whether an identifier is the name a declaration of its module introduces.
 *
 * @param {Node} node - The node.
 * @returns {boolean} Whether it is a declared name.
 */
function declaresName(node: Node): node is Identifier {
  if (!isIdentifier(node)) {
    return false;
  }
  const { parent } = node;
  const declaration =
    isVariableDeclaration(parent) ||
    isFunctionDeclaration(parent) ||
    isClassDeclaration(parent) ||
    isInterfaceDeclaration(parent) ||
    isTypeAliasDeclaration(parent) ||
    isEnumDeclaration(parent) ||
    isParameterDeclaration(parent) ||
    isBindingElement(parent) ||
    isTypeParameterDeclaration(parent);
  return declaration && parent.name === node;
}

/**
 * The names a module declares itself: not an import's binding, a re-export, nor a property's key.
 *
 * @param {string} path - The module's path.
 * @param {string} text - Its source.
 * @returns {ReadonlySet<string>} The names.
 */
function declaredNames(path: string, text: string): ReadonlySet<string> {
  return new Set(nodes(parse(path, text)).flatMap((node: Node) => (declaresName(node) ? [node.text] : [])));
}

/**
 * A line as another module writes it: each name its own module declares renamed, each relative
 * specifier moved, string literals kept.
 *
 * @param {string} line - The line.
 * @param {ReadonlySet<string>} own - The names its module declares.
 * @returns {string} The line written elsewhere.
 */
function writtenElsewhere(line: string, own: ReadonlySet<string>): string {
  return line
    .replaceAll(WORD_OR_STRING, (token) => (own.has(token) ? `${token}Elsewhere` : token))
    .replaceAll(RELATIVE, '$<quote>./elsewhere/');
}

/**
 * Whether a probe fails on a second holder: the line it matches in its subject (the subject's text
 * when it matches across lines), written in another module, still matches.
 *
 * @param {Readonly<RegExp>} pattern - The probe's pattern.
 * @param {string} subject - The subject's path.
 * @param {string} text - The subject's source.
 * @returns {boolean} Whether it can fail.
 */
function canFail(pattern: Readonly<RegExp>, subject: string, text: string): boolean {
  const single = new RegExp(pattern.source, pattern.flags.replace('g', ''));
  const line = text.split('\n').find((written) => single.test(written)) ?? text;
  return single.test(writtenElsewhere(line, declaredNames(subject, text)));
}

/**
 * Whether a path is in a probe's scope: under one of its prefixes, or one of the harness's modules,
 * asked of the population (`Population.holderOf`).
 *
 * @param {ProbeScope} scope - The scope.
 * @param {Population} held - The population.
 * @returns {(path: string) => boolean} The predicate.
 */
function inScope(scope: DeepReadonly<ProbeScope>, held: Population): (path: string) => boolean {
  return byKind(scope, {
    harness: () => (path: string) => held.holderOf(path) === 'harness',
    prefixes: (prefixes) => (path: string) => prefixes.roots.some((root) => path.startsWith(root)),
  });
}

/**
 * What breaks a probe: no match in its subject, or a match outside it.
 *
 * @param {string} subject - The claim's subject.
 * @param {Probe} probe - The probe.
 * @param {Holding} holding - The texts, and the population whose holders a probe over the harness's modules asks.
 * @returns {string[]} What breaks a probe: no match in its subject, or a match outside it.
 */
function probeProblems(subject: string, probe: DeepReadonly<Probe>, holding: Pick<Holding, 'held' | 'texts'>): string[] {
  const scoped = inScope(probe.scope, holding.held);
  const matched = [...holding.texts]
    .filter(([path, text]: readonly [string, string]) => scoped(path) && probe.pattern.test(text))
    .map(([path]: readonly [string, string]) => path)
    .toSorted();
  const problems = matched.includes(subject) ? [] : [`${patternText(probe.pattern)} does not match in its subject ${subject}`];
  return [
    ...problems,
    ...matched.filter((path) => path !== subject).map((path) => `${patternText(probe.pattern)} matches outside its subject, in ${path}`),
  ];
}

/**
 * What breaks a probe holder: `probeProblems`, and a probe that fails on no second holder.
 *
 * @param {string} subject - The claim's subject.
 * @param {Probe} probe - The probe.
 * @param {Holding} holding - The sources and the population.
 * @returns {string[]} The problems.
 */
function probeHolderProblems(subject: string, probe: DeepReadonly<Probe>, holding: Holding): string[] {
  const text = holding.texts.get(subject) ?? '';
  const failing = canFail(probe.pattern, subject, text)
    ? []
    : [
        `${patternText(probe.pattern)} cannot fail on a second holder: the line it matches in ${subject}, written in another module, does not match`,
      ];
  return [...probeProblems(subject, probe, holding), ...failing];
}

/**
 * What breaks a claim's holder, by its kind.
 *
 * @param {Claim} claim - The claim.
 * @param {Holding} holding - What a holder is judged against.
 * @returns {string[]} The problems: none when the holder holds the claim.
 */
function holderProblems(claim: DeepReadonly<Claim>, holding: Holding): string[] {
  return byKind<DeepReadonly<Holder>, DeepReadonly<Holder>['kind'], string[]>(claim.holder, {
    check: (check) => {
      const text = holding.checks.get(check.check);
      if (text === undefined) {
        return [`no check declares the HARNESS_ID ${check.check}`];
      }
      return text.includes(`'${check.plant}'`) || text.includes(`"${check.plant}"`)
        ? []
        : [`the check ${check.check} has no test '${check.plant}' planting a second holder`];
    },
    probe: (probed) => probeHolderProblems(claim.subject, probed.probe, holding),
    rule: (ruled) => {
      const rule = rulesOf(holding.held).find((entry) => entry.name === ruled.rule);
      const root = rule === undefined ? undefined : rootOf(rule, holding.held)(claim.subject);
      const owner = root?.kind === 'scoped' ? root.owner : undefined;
      return owner === claim.subject
        ? []
        : [`the rule ${ruled.rule}'s owner at ${claim.subject}'s root is ${owner ?? 'none'}, not the subject`];
    },
  });
}

export { canFail, holderProblems, patternText, probeProblems };
export type { Holding };
