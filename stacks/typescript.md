# TypeScript guide

Applies to all TypeScript code (frontend and backend). Project conventions override this.

## Compiler

- `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` where the
  codebase already compiles with them, and `noImplicitOverride`. Don't relax compiler flags to
  make an error go away.
- `typecheck` (`tsc --noEmit`) is part of validation. Code that only builds through a
  bundler that strips types is not type-checked.

## Types

- **No `any`.** Use `unknown` at trust boundaries and narrow it. `any` is allowed only in a
  typed wrapper around an untyped library, with a comment.
- **No `@ts-ignore`.** `@ts-expect-error` with a reason, only when the compiler is wrong.
- **No non-null `!`** unless an invariant guarantees it, with a comment. Prefer narrowing.
- **Validate external data at the boundary** (HTTP bodies, env vars, `localStorage`, API
  responses) with a schema library (zod/valibot) and derive the type from the schema:
  `type Org = z.infer<typeof OrgSchema>`. Never cast with `as` to claim untrusted data is typed.
- Model states as **discriminated unions**, not bags of optional fields:
  ```ts
  type Load<T> = { status: 'idle' } | { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error'; error: Error };
  ```
  Use exhaustive `switch` with a `never` check in `default`.
- Prefer `type` aliases for unions and data shapes and `interface` for extendable object contracts.
  Follow whatever the codebase already does.
- Brand IDs that are easy to mix up: `type OrgId = string & { readonly __brand: 'OrgId' }`.
- `readonly` for data that must not be mutated, `as const` for literal tables.
- Avoid `enum`. Use string-literal unions or `as const` objects.

## Functions and modules

- Explicit return types on exported functions. Inferred types are fine for local helpers.
- Small, pure functions. Side effects at the edges.
- Named exports, no default exports (unless a framework requires them, e.g. route files).
- No barrel files that re-export whole directories in app code. They hurt tree-shaking and
  create import cycles.
- Use `import type` for type-only imports.

## Layout

- Folders by feature, not by file type. The `structure` gate enforces file size, not layout.
  Review checks the layout.
- One import alias per layer, in package.json `imports` (`#domain/*`) rather than tsconfig
  `paths`: subpath imports also resolve at runtime without a bundler. Review checks it.
- Generated code lives in one folder, listed in `structure.exclude`.
- Tests sit beside the file and split by behavior: `<File>.<behavior>.test.ts`. Review checks
  the split by behavior. The `structure` gate checks only the size of each test file.
- Layers import only downward, enforced by the linter. The default is ESLint's
  `import/no-restricted-paths` zones (`eslint-plugin-boundaries` also works). Biome:
  `overrides` per layer folder with `noRestrictedImports` patterns. Plain
  `no-restricted-imports` can't say "from layer X", so it isn't the directional rule.
- Each enforcing rule has a fixture, a recipe to copy: a file that breaks the rule, kept out of
  the normal lint run, plus a small script that lints it and fails if the linter passes. The
  script runs as its own `validate` step with `gates: ["structure"]`, beside the
  `baton structure` step, never instead of it. The fixture folder goes in `structure.exclude`.
- Monorepo root rule 2 (imports only through a deployable's public entry) is a restriction on
  deep paths, so plain `no-restricted-imports` fits here. ESLint: `no-restricted-imports` with
  `patterns: [{ group: ["@scope/pkg/src/*"], message }]`. Biome: `noRestrictedImports` (style
  group, `patterns` need v2.2.0 or later) with `patterns: [{ group: ["@scope/pkg/src/*"],
  message }]`. Both group values are gitignore-style, so the package's bare name stays allowed.
  Also cover relative paths into sibling deployables, which the package-name pattern misses:
  add one `group` entry per sibling that names its path. A group matches the import specifier
  as written, not the resolved path, so each entry must fit the path as the importing
  deployable writes it, such as `"**/api/src/*"` for a sibling under the same parent (adjust
  to the layout). It cannot match a deployable's own `../src`. The fixture recipe above
  applies, and its fixture includes a relative deep-import case.

## Errors

- Throw `Error` subclasses (or return a `Result` union where the codebase uses that), never
  strings. Preserve the cause: `new AppError('...', { cause: err })`.
- Don't swallow errors. `catch (e) {}` needs a comment explaining why ignoring it is correct.
- In `catch`, the error is `unknown`. Narrow it before use.

## Async

- No floating promises (`@typescript-eslint/no-floating-promises`). Either `await`, `return`,
  or `void` with a comment.
- `Promise.all` for independent work. Sequential `await` in a loop only when order matters.
- Pass `AbortSignal` through for cancellable work (fetch, long tasks).

## Security

- No `eval`, `new Function` or string arguments to `setTimeout`.
- Untrusted objects are parsed with a schema before being merged or spread. Never
  deep-merge raw input (prototype pollution). Use `Map` or `Object.create(null)` for
  dictionaries keyed by user input, and `Object.hasOwn` to check keys.
- Don't build regexes from user input without escaping, and keep regexes that run on user
  input free of catastrophic backtracking.
- Secrets never reach browser code. Anything bundled for the client is public.

## Dates and locale

Format dates, numbers and currency with `Intl` (or the project's i18n library), never by
hand. Pass time zones explicitly. Don't depend on the machine's zone or locale. See the i18n
guide.

## Testing

- Vitest (or the project's runner). Test behavior through public APIs.
- Control time with fake timers or an injected clock. Pin `TZ` in the test environment so
  results don't depend on the machine.
- Type-level tests (`expectTypeOf`) for non-trivial generic utilities.
- No snapshot tests of large objects as the only assertion.

## Lint

typescript-eslint with type-aware rules (`recommendedTypeChecked`). Don't disable rules
inline without a reason in the same comment. Gate tools below names the lint tool, and under
Biome the companion for each rule it doesn't cover.

## Gate tools

The tool that runs each catalog gate. The decision brief (`templates/decision-brief.md`) offers
each row's alternatives and records the pick under its `tools` key in `.baton/config.json`, as
the tool's name in kebab-case (`prettier`, `biome`, `pnpm`). A recorded pick overrides the
default. A row with nothing offered needs no pick. Commands are examples: the `validate` steps
hold the real ones, and versions come from `baton:deps`. A plain-JavaScript repo records its
picks under the same `ts-` keys, and skips the rows for gates it doesn't run.

| Gate | `tools` key | Default | Also offered | Example command |
|---|---|---|---|---|
| install | `package-manager` | pnpm, frozen install | npm, yarn berry (v2+), bun. Yarn classic (v1) isn't supported | `pnpm install --frozen-lockfile`, `npm ci`, `yarn install --immutable`, `bun install --frozen-lockfile` |
| format | `ts-format` | Prettier | Biome | `prettier --check .`, Biome `biome format` |
| lint | `ts-lint` | ESLint with typescript-eslint type-aware rules, plus `noUnusedLocals` and `noUnusedParameters` in tsconfig. React adds `eslint-plugin-react-hooks` and `eslint-plugin-jsx-a11y` | Biome, with the companions below. `biome lint` and `biome ci` pass on warnings, so the repo sets the rules the guides require to `error` in `biome.json`, as `--max-warnings 0` does for ESLint | `eslint . --max-warnings 0`, Biome `biome lint`, or `biome ci` for one step covering format and lint |
| structure | `ts-structure` | `baton structure`, plus `import/no-restricted-paths` with the fixture recipe (Layout) | Biome `noRestrictedImports` overrides | `baton structure` |
| types | `ts-types` | `tsc --noEmit` | none | `tsc --noEmit` |
| dead-code, unused-deps | `ts-dead-code` | knip, files and exports | none | `knip` |
| audit | `ts-audit` | the package manager's audit at high severity | none | `pnpm audit --audit-level high`, `npm audit --audit-level=high`, `yarn npm audit --all --recursive --severity high`, `bun audit --audit-level=high` |
| unit-tests, integration-tests | `ts-tests` | Vitest | `node:test`, for a package with no bundler or JSX | `vitest run` |
| build | `ts-build` | the bundler's production build (Vite for the web frontend) | none | `vite build` |
| e2e | `ts-e2e` | Playwright | none | `playwright test --grep @smoke` |
| secrets | `secrets`, repo-wide: gitleaks scans the whole repo | gitleaks | none | `gitleaks git --no-banner --redact --log-opts="<remote>/<baseBranch>..HEAD"` |

Three repo-wide picks run no gate: `task-runner` (`package-scripts`, `just` or `make`),
`commit-hook` (`on` runs format and lint on staged files, or `off`) and `coverage` (`report` or
`none`). With `report`, the tests step runs the test runner's coverage form, with no threshold:
`vitest run --coverage` (its coverage provider, `@vitest/coverage-v8` by default, is a
devDependency added through `baton:deps`), `node --test --experimental-test-coverage` (coverage
is still experimental in `node:test`), `jest --coverage` or `bun test --coverage`.

### Suggested steps

`baton init` and `baton doctor` suggest one `validate` step per check, named for it (`format`,
`lint`, `tests`) and prefixed `ts-` when Rust steps are suggested too (`stacks` lists `rust` or
`rust-tokio-postgres`). The format, lint, types, unused-deps, dead-code, tests, build and e2e steps call a
recipe, `R(name)`: `just <name>` or `make <name>` when `task-runner` is `just` or `make`, else
`<bin> run <name>` (`npm`, `pnpm`, `yarn` or `bun`), a package script that holds the row's command.
With Rust steps too, a just or make recipe is prefixed (`just ts-format`), while a package script
keeps the plain name (`pnpm run types`). The secrets, install, audit, structure and publish
(`npm pack --dry-run`) steps run their command directly, never through a recipe: install and audit
must work before the runner's own dependencies are installed, and the audit level stays visible in
the config. One step covers two gates only when one tool checks both in one command and both are
being suggested (uncovered and not in `gates.skip`): with `ts-format` and `ts-lint` both `biome`,
one `lint` step, `R(lint)` with `biome ci` as its body, covers `format` and `lint`. Format always
blocks, so a repo whose lint step must be advisory splits that step: `biome format` in a blocking
`format` step and `biome lint` in an advisory `lint` step. Likewise one `dead-code` step,
`R(dead-code)` with `knip` as its body, covers `dead-code` and `unused-deps` when both are
suggested; with only `dead-code` suggested, the step covers that gate alone.

### Lint under Biome

The rules the TypeScript and React guides require, checked against Biome's rule docs
(biomejs.dev) on 2026-11-30. A nursery rule is experimental and off until enabled: keep its
companion until Biome marks it stable.

`biome lint` and `biome ci` exit 0 on warning-severity diagnostics, so set each rule the
guides require to `"error"` in `biome.json`, for example
`{"linter": {"rules": {"suspicious": {"noExplicitAny": "error"}}}}`. A rule left at its default
severity, or set to `"warn"`, passes the gate. The exit-code behavior and the `biome.json` shape
come from the existing guide and issue #271, not rechecked against biomejs.dev on 2026-12-20
(the host was blocked).

| Rule | ESLint (default) | Biome | Beside Biome |
|---|---|---|---|
| No floating promises | `@typescript-eslint/no-floating-promises` | `noFloatingPromises`, nursery | typescript-eslint |
| Other type-aware rules (`no-misused-promises`, `await-thenable`, `no-unsafe-*`) | typescript-eslint `recommendedTypeChecked` | a few, nursery (`noMisusedPromises`, `useAwaitThenable`, `noUnsafeReturn`) | typescript-eslint |
| No `any` | `@typescript-eslint/no-explicit-any` | `noExplicitAny` | none |
| No `@ts-ignore`, `@ts-expect-error` with a reason | `@typescript-eslint/ban-ts-comment` (`allow-with-description`) | partial: `noTsIgnore` bans `@ts-ignore` but accepts a bare `@ts-expect-error` | `@typescript-eslint/ban-ts-comment`, or check the reason in review |
| No non-null `!` | `@typescript-eslint/no-non-null-assertion` | `noNonNullAssertion` | none |
| `import type` | `@typescript-eslint/consistent-type-imports` | `useImportType` | none |
| Named exports | `import/no-default-export` | `noDefaultExport` | none |
| No `eval`, `new Function`, string timers | `no-eval`, `no-new-func`, `no-implied-eval` | `noGlobalEval`; `noImpliedEval`, nursery | ESLint `no-new-func`, `no-implied-eval` |
| Layers import downward | `import/no-restricted-paths` | `noRestrictedImports` overrides | none |
| A feature only through its public entry (React) | `import/no-restricted-paths` zones with `except` for the entry | `noRestrictedImports` `patterns`, with a negated pattern for the entry | none |
| Rules of hooks, exhaustive deps | `eslint-plugin-react-hooks` | `useHookAtTopLevel`, `useExhaustiveDependencies` | none |
| React Compiler rules (`purity`, `refs`, `immutability`, `set-state-in-render`, ...) | `eslint-plugin-react-hooks` recommended | none | `eslint-plugin-react-hooks` |
| Accessibility | `eslint-plugin-jsx-a11y` | `a11y` group, a few rules nursery (`useControlLabel`) | `eslint-plugin-jsx-a11y`, for the rules Biome has only in nursery or lacks |
| Tailwind arbitrary values (Preset, styling) | `eslint-plugin-tailwindcss` `no-arbitrary-value` | `noTailwindArbitraryValue`, nursery | `eslint-plugin-tailwindcss` |
