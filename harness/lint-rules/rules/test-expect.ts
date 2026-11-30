/**
 * A test asserts with its context's `expect`, never `vitest`'s exported one: the exported one counts the assertions of
 * every test running beside it, so `hasAssertions` and `assertions` lie under concurrent tests (`test:stress`). No module
 * imports it, and none re-exports it (`export { expect }`, `export *`) for a test to import from there.
 */

import type { Node, Rule } from '#lint-rules/ast.ts';
import { child, children, nameOf, problemMeta } from '#lint-rules/ast.ts';
import { onImports, refuse } from '#lint-rules/rules/imports.ts';

/**
 * Whether a declaration naming `vitest` hands on its `expect`: an import or a re-export of it by name, or a re-export of all.
 * @param {Node} node - An import, a re-export or an `import()` of `vitest`.
 * @param {readonly string[]} imported - The names an import declaration imports.
 * @returns {boolean} Whether it takes or hands on `expect`.
 */
function handsExpect(node: Node, imported: readonly string[]): boolean {
  if (node.type === 'ExportAllDeclaration') {
    return true;
  }
  if (node.type === 'ExportNamedDeclaration') {
    return children(node, 'specifiers').some((specifier) => nameOf(child(specifier, 'local')) === 'expect');
  }
  return imported.includes('expect');
}

export const testExpect: Rule = {
  create(context) {
    return onImports((imported) => {
      if (imported.source === 'vitest' && handsExpect(imported.node, imported.names)) {
        refuse(context, imported, "assert with the test context's expect, not the one vitest exports");
      }
    });
  },
  meta: problemMeta("A test asserts with its context's expect, never vitest's exported expect."),
};
