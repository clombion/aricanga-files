# ADR-0009: The whole chain holds that a production module imports no non-production module

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The role matrix of the import boundaries is a name lint: oxlint's `no-restricted-imports`
overrides refuse a module a member it may not import, by the specifier it writes, and grant every
module the test infrastructure by name (`harness/lib/import-boundaries.ts`). A name lint cannot hold
that a production module (`isProduction`) imports no test support and no test infrastructure: the
specifier that names a non-production file can be spelt many ways (a relative path, a `#` alias, an
exported `./testing` subpath), and the file can be reached through a chain of production imports,
within a member or across members. A rule held both by the lint and by a scan would be stated
twice.

## Decision

- A production module imports no non-production module, by any form and through any chain of
  imports. The scan over the TypeScript program (`harness/lib/production-imports.ts`, the
  `boundaries` check) alone holds the relation; no lint rule holds it beside the scan.
- The verdict is the file list of a TypeScript project rooted at the production modules: a held
  non-production file in it is the finding, so every form TypeScript loads is one case however it
  is spelt. On a failing run each finding is named from the production modules whose own project
  reaches it.
- The project lists every file a module can name: untyped JavaScript (`allowJs`, one level into
  `node_modules`), and each file TypeScript does not load itself (a stylesheet, a file with no
  extension, held or installed), declared by rule while the scan runs. A declared file is an empty
  module, so what it names in turn (a stylesheet's `@import`) is not read: the verdict is the
  project's file list. The project sets `noUncheckedSideEffectImports` and reads its diagnostic.
- In a production module the scan refuses what it cannot read: an `import.meta` member outside
  `env`, `dirname` and `filename`; a specifier with a query; an `import()` whose specifier is not a
  literal (a wrapped, asserted, folded or conditional literal included, which Vite bundles); a
  specifier only a pattern declaration answers; and a specifier no file answers, its refusal naming
  the four ways none does (an absent package, a file its package does not export, a file offered only
  under a condition TypeScript does not apply, a route only the bundler knows). A script and an
  ambient declaration are not refused.
- A use the production project cannot resolve but the scan's whole program answers only by
  test-support declarations (an augmentation, a global) is reported as an import of each, under
  whatever diagnostic the production project gives it; a use nothing answers is refused.
- Loading that is not `import` syntax stays outside the relation: `createRequire(…)(path)`, a
  `Worker` by path, an installed loader handed a path, an HTML page's `<script src>` and `<link
  href>`.

## Consequences

- The scan rests on `typescript/unstable/*` and tracks it across TypeScript 7.x.
- A new spelling of a specifier needs no new rule: TypeScript resolves it, and the file list says
  whether it reaches a non-production file.
- The planted chain (`harness/checks/boundaries-chain.test.ts`) plants every form, spelling,
  importer kind and case of the relation, each importer with what the chain finds there.
