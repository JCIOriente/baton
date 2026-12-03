# Engineering standard, kind profiles: deployables, kinds and test levels — Spec

- Status: implemented 2026-12-03 (PRs #290, #292-#299); approved 2026-12-03 (Opus and Codex reviewers, under the owner's rule for autonomous runs)
- Date: 2026-12-03
- Owner: Arnold Gandarillas
- Related: #137 (umbrella; this is spec 4a of its spec 4), [gates core spec](2026-11-16-gates-core.md),
  [structure spec](2026-11-17-structure-guards.md), [presets spec](2026-11-30-presets-brief.md),
  [gate policy spec](2026-11-30-gate-policy.md), [ADR-0003](../adr/0003-validate-is-the-gate-list.md),
  [ADR-0004](../adr/0004-presets-record-stack-choices.md), #234 (lint and dead-code baselines)

## TL;DR
- A repo records what it ships as one **deployable** with a **kind**:
  `"deployables": [{ "path": ".", "kind": "web-app" }]`. The six kinds are `web-app`,
  `node-service`, `rust-service`, `desktop-app`, `library` and `cli`. Zero or one entry in this
  spec; several deployables (monorepos) are spec 4b.
- Each kind has a profile, `kinds/<kind>.md`, shipped with the plugin. It names the stack Layout
  sections that apply, adds only what the kind needs on top, and lists its test levels and extra
  gates. The session context lists the recorded kind's profile beside the stack guides.
- A recorded kind makes more gates apply: `dead-code` for every kind, `integration-tests`,
  `build`, `e2e` and `publish` by kind; `generated` applies with the `openapi` stack.
  `baton init` and `baton doctor` suggest steps for them.
- `baton init` detects a kind and writes it; the decision brief confirms or changes it.
- The three test levels (unit, integration, e2e) are defined once in `stacks/common.md`. Specs,
  plans and the tests reviewer use them by name.

## Change in a nutshell
A pnpm repo with React and TypeScript runs `baton init`. Besides the steps it writes today, the
config gets:

```json
"deployables": [{ "path": ".", "kind": "web-app" }]
```

and the output says `Kind: web-app (react found). The decision brief confirms it.` The
decision brief's first question now confirms the kind. The skeleton also covers the gates the
kind adds, with knip running dead code and unused dependencies in one step:

```json
{ "name": "dead-code", "gates": ["dead-code", "unused-deps"], "run": "pnpm run dead-code" },
{ "name": "tests", "gates": ["unit-tests", "integration-tests"], "run": "pnpm run tests" },
{ "name": "build", "gates": ["build"], "run": "pnpm run build" },
{ "name": "e2e", "gates": ["e2e"], "stages": ["ci"], "run": "pnpm run e2e" }
```

Every session in that repo then shows, after the stack guides:

```text
Kind: web-app (path: .). Read its profile with the stack guides: <plugin>/kinds/web-app.md
```

An existing baton repo with no `deployables` key whose manifests show a Rust web framework sees
instead:

```text
No recorded kind (detected rust-service: axum found): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).
```

## Problem
- #137 §5 gives each kind of project its own layout, test levels and extra gates. baton has no
  record of what a repo ships, so:
  - `dead-code`, `integration-tests` and `generated` never apply (`cli/lib/catalog.mjs:31-55`),
    and `build` applies only with the `react` stack (`cli/lib/catalog.mjs:48`). A Rust CLI or a
    TypeScript library is never asked for a build step, and no repo is asked for a dead-code
    check;
  - the Layout sections are per stack (`stacks/react.md:31`, `stacks/node.md:27`,
    `stacks/rust.md:65`). A desktop app spans the Rust and React ones, and a library or CLI has
    no layout rule at all (#137 §5: "public surface is explicit", "logic does no process I/O").
- Specs, plans and reviews say "unit", "integration" and "e2e" without one definition.
  `templates/spec.md:53` lists the three words with only "integration (real DB)" as a hint, and
  `stacks/rust.md:135` says integration tests live in `tests/`, a folder rather than a boundary. A test that mocks the database can be called
  an integration test, and nothing flags it.
- The presets spec left the Node service's backend-for-frontend vs standalone layout to this
  spec (`docs/specs/2026-11-30-presets-brief.md:151`).

## Goals / Success criteria
1. `validateConfig` accepts `deployables` absent, `[]`, or one entry `{ path, kind }`, and
   reports each of these problems (Interfaces, Config):
   - `deployables must be an array`;
   - `deployables: only one deployable is supported (several deployables, a monorepo, aren't supported yet)`;
   - `deployables[0] must be an object`;
   - `deployables[0].<key>: unknown key (known: path, kind)`;
   - `deployables[0].<key>: required`, for a missing `path` or `kind`;
   - `deployables[0].kind: unknown kind '<k>' (known: web-app, node-service, rust-service, desktop-app, library, cli)`;
   - `deployables[0].path: must be '.' or a repo-relative directory: segments joined by '/', none empty, '.' or '..', and no backslash`.

   A path with a control character gets the path problem too, and a key or a kind that isn't a
   kebab-case string is printed JSON-quoted (`deployables[0]."Bad\nKey": ...`,
   `unknown kind {"toString":1}`), as `presets.mjs` prints keys, so no value can break a problem
   or context line (amended 2026-12-03, see Decisions).
2. `applicableGates` adds, for a recorded kind, the rows of the Applicability table (Domain
   model). A gate the kind's rule makes apply has a `why` naming the kind (`kind web-app`); a gate
   that already applied keeps today's `why`. With `deployables` absent or `[]`,
   its result is today's, apart from `generated` with the `openapi` stack.
3. `suggestFor` suggests a step for each newly applicable gate as the Suggestions section says:
   the knip merge, the Rust build step, the library `publish` step, the Rust dead-code note and
   the library path note.
4. `detectKind(root)` returns `{ kind, evidence }` by the detection order (Domain model), or
   `null` when the manifest search (Detection) finds no `package.json` or `Cargo.toml`.
5. `baton init` writes `"deployables": [{ "path": ".", "kind": <detected> }]` when
   `detectKind` finds one, passes it to `suggestValidate`, and prints
   `Kind: <kind> (<evidence>). The decision brief confirms it.` It writes no `deployables` when
   detection finds none. `cli/baton.mjs` stays at or under its allowlisted 1111 lines.
6. The session context prints one of (Interfaces, Session context):
   - `Kind: <kind> (path: <path>). Read its profile with the stack guides: <pluginRoot>/kinds/<kind>.md`
     for a recorded kind;
   - `No recorded kind (detected <kind>: <evidence>): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).`
     when the key is absent and `detectKind` finds one;
   - nothing when `deployables` is `[]`, or absent with nothing detected.
7. `baton doctor` reports `deployables[0].path '<path>' is not a directory in this repo` when
   the recorded path doesn't resolve to a directory inside the repo root (symlinks resolved).
   A missing path, a non-directory segment or a symlink loop is that finding; any other error
   (a permissions error) is raised, not reported as a missing directory (amended 2026-12-03, see
   Decisions).
8. `kinds/` holds six profiles, one per kind, each with the sections Layout, Test levels and
   Gates (Interfaces, Kind profiles). `package.json` `files` includes `kinds`, and
   `cli/test/package.test.mjs` checks it is packed.
9. `stacks/common.md` Tests defines the three test levels and the gate each maps to.
   `templates/spec.md` Testing strategy, `templates/plan.md` and `skills/plan/SKILL.md` name the
   level of each test, and `reviewers/tests.md` gains the level check (Interfaces, Guides and
   templates).
10. `templates/decision-brief.md` step 1 confirms or changes the kind, and step 6 records
    `deployables`. `skills/spec/SKILL.md` runs the brief on the `No recorded kind` line.
    `skills/implement/SKILL.md` and `skills/review/SKILL.md` read the kind profile with the stack
    guides.
11. baton's own `.baton/config.json` records `"deployables": [{ "path": ".", "kind": "cli" }]`
    and skips `dead-code` with
    `adoption pending: knip would be a new dependency, the owner's call (#<follow-up>)`, so
    `baton doctor` reports no gate gap.

## Non-goals
| Item | Owner |
|---|---|
| Several deployables: per-deployable `stacks`, applicability and runs, the monorepo root rules (one lockfile per ecosystem, imports only through a deployable's public entry, declared direction between deployables, one root entry point), and the "full gate passes an agreed time" trigger | spec 4b |
| `budget` applying by kind | not planned: it stays opt-in, applying once a step covers it ("blocking once set", #137 §8) |
| A generic command for the public-API break check of a library | not planned: the library profile names the tools, and the step is the repo's own, covering `publish`, advisory with a reason |
| An OS matrix and cross-target `cargo check` for desktop apps | not planned as gates: the desktop profile describes them as CI jobs |
| Lint and dead-code baselines that only shrink | #234. Until then a failing `dead-code` step is fixed, made advisory with a reason, or skipped |
| Adding knip to baton's own repo | follow-up issue (Goal 11) |
| Detecting a kind for a repo whose manifests sit outside the manifest search | not planned: the brief records it |

## Approaches
Settled on 2026-12-03 under the owner's rule for autonomous runs: an Opus reviewer and a Codex
reviewer each answered every question, and each pick below is one both made. None was the
owner's own pick, so each is the author's call, agreed by both reviewers.
- **Scope of spec 4: one spec; split into 4a (kinds, test levels, one deployable) then 4b
  (monorepos); or split the other way (deployable records and per-deployable runs first, kinds
  after).** Split, 4a first. Most repos ship one thing and get the value first, and kinds are
  what each monorepo deployable will declare. Condition from both: 4a's record is already a list,
  so 4b adds entries and keys without a migration.
- **The word for one shipped thing ("unit" is taken in `CONTEXT.md`): deployable, component,
  project, package.** Deployable: "component" clashes with UI components, "project" already
  means the whole repo, and "package" is wrong for a Rust service made of several crates.
  Defined as anything shipped, deployed or published.
- **Where profiles live: `kinds/<kind>.md` files, a Kind section per stack guide, or one
  `stacks/kinds.md`.** `kinds/<kind>.md`. A desktop app or a CLI spans stacks, so a stack guide
  is no home for it, and one file would load all six kinds into every session. The structure
  spec's pick (layering in per-stack Layout sections) stands: a profile names those sections and
  never restates them.
- **Kinds shipped: all six, or only those with a reference repo.** All six. Library and CLI are
  short, and baton itself is a CLI. The three with no reference repo (Node service, library,
  CLI) stay minimal until a real repo shows what they need.
- **Record: `deployables` list now, per-entry `stacks` now, or a top-level `kind` string.** The
  list, with zero or one entry and no per-entry `stacks`; 4b adds an optional per-entry `stacks`
  that defaults to the repo's. `[]` is treated like an absent key for applicability.
- **Applicability by kind:** the table under Domain model, with web-app in `integration-tests`
  (component tests with a mocked network are integration tests), `build` for library and CLI only
  with TypeScript or Rust (a plain-JS package has nothing to build), and `publish` not applying to
  a library marked private (else `doctor` reports a gap it can't suggest a step for).
- **A library laid out as a workspace (root manifest is a workspace root): ignore workspace
  roots and have the brief record the member's directory; have `init` detect the member
  directory; or read the root manifest only.** Ignore workspace roots, with a note naming the
  candidate directories (Domain model, Private library).
- **Choosing the kind: detect and confirm in the brief, or ask with no default.** Detect, then
  confirm. The brief shows what detection matched and never overwrites a recorded kind.
- **Test levels: classified by the boundary the test really crosses.** An integration test
  crosses at least one real boundary and may fake what lies beyond it.
- **baton's own repo: skip `dead-code` with a follow-up, or add knip now.** Skip: knip is a new
  dependency, the owner's call.

Each remaining design choice below is marked **(author's call)**. The draft then went through a
builder check, two Codex reviews and an Opus review; every finding is folded in, and both
reviewers approved the result.

## Users & permissions
n/a: no roles. Whoever can edit `.baton/config.json` records the deployable and its kind.
Changing a recorded kind is a brief and a config edit in one PR, which review sees.

## Tenancy & localization
n/a. CLI output, profiles and guides stay English.

## Domain model
- **Deployable:** anything the repo ships, deployed or published: an app, a service, a library,
  a CLI. It is backed by one or more manifests (a Rust service may be several crates) and has a
  `path` (the directory holding it, `.` for the root) and a `kind`. This spec supports one per
  repo.
- **Kind:** one of `web-app`, `node-service`, `rust-service`, `desktop-app`, `library`, `cli`.
  The list is fixed in the CLI, like the gate catalog, so a typo is a config error. A repo that
  fits none records `"deployables": []`.
- **Kind profile:** `kinds/<kind>.md`: which stack Layout sections apply, the rules the kind adds,
  its test levels and its extra gates.
- **Recorded kind:** `deployables[0].kind`. `deployables` absent means "not recorded yet" and
  shows the trigger line when a kind is detected; `[]` means "recorded: none fits" and shows
  nothing (author's call: it gives a repo that fits no kind a way to silence the line). For
  applicability both mean no kind.
- **Test level** (author's call on the wording; the content is #137 §8):
  - *unit*: no I/O; the code under test with its collaborators faked at most at an I/O edge.
    Beside the code. Gate `unit-tests`.
  - *integration*: crosses at least one real boundary with real collaborators: the database
    (real Postgres), the HTTP router, IPC, the filesystem, the built binary, or UI components
    rendered with a mocked network. What lies beyond the boundaries under test may be faked. A
    router test against real Postgres crosses two and is one integration test. Gate
    `integration-tests`.
  - *e2e*: the real app in a browser or window, critical journeys only. Gate `e2e`.

  A test's level is set by the boundary it really crosses, not by its folder. A test named for
  the database that mocks the database client claims a boundary it doesn't cross: if it crosses
  no other real boundary it is a unit test, and either way it doesn't prove the database
  behavior it names.

### Applicability
A recorded kind adds these rows to the ones `applicableGates` has today. A kind never removes a
gate the stacks or manifests make apply (author's calls, agreed by both reviewers):

| Gate | Applies with a recorded kind when | `why` |
|---|---|---|
| `dead-code` | any kind | `kind <kind>` |
| `integration-tests` | `web-app`, `node-service`, `rust-service`, `desktop-app`, `cli` | `kind <kind>` |
| `build` | `web-app` or `desktop-app`; `library` or `cli` with stack `typescript`, `rust` or `rust-tokio-postgres` enabled | `kind <kind>` |
| `e2e` | `web-app`, `desktop-app` | `kind <kind>` |
| `publish` | `library`, unless its manifests mark it private | `kind library` |
| `generated` | stack `openapi` enabled, with or without a kind | `stack openapi enabled` |
| `budget` | never by kind | |

- When a gate already applies through today's rule (`build` with `react`, `e2e` with the `e2e`
  stack, `publish` with `release.publish`), today's `why` is kept (author's call: one `why` per
  gate, the first rule that matches, as today).
- **Private library:** the library is private when every package manifest directly in the
  deployable's `path` marks it unpublishable: `"private": true` in `package.json`, or
  `publish = false` under `[package]` in `Cargo.toml`.
  - A **workspace root** isn't a package manifest and is ignored: a `package.json` with
    `workspaces`, or a `Cargo.toml` with a `[workspace]` table and no `[package]` (a root with
    both is a package and counts). So a private npm workspace root can't hide the gate, and no
    publish command is ever suggested for a Cargo virtual root.
  - With no package manifest left in `path` (none at all, or only a workspace root), the library
    counts as publishable, and the `publish` gap gets a note instead of a step (Suggestions).
  - Picked by both reviewers over detecting the member directory in `init`: guessing "the one
    member" is fragile, and the brief already confirms the kind and can record the path.
- A `cli` gets `publish` only through `release.publish`, as today: an internal CLI isn't
  published.
- `desktop-app` `e2e` may be skipped with a reason (Tauri's WebDriver doesn't run on macOS); the
  desktop profile says so.

### Detection
`detectKind(root)` reads the manifests the **manifest search** finds, the same search
`detectStacks` uses (`cli/lib/detect.mjs:21`): `<name>` at the root, `*/<name>`, and
`apps/*/<name>`, `packages/*/<name>`, `crates/*/<name>`, `services/*/<name>`, skipping
dot-folders, `node_modules` and `target`. The first rule that matches wins (author's call
on the order: the most specific framework first):

| # | Evidence | Kind | `evidence` text |
|---|---|---|---|
| 1 | a `Cargo.toml` depending on `tauri`, or a `package.json` depending on `@tauri-apps/api` | `desktop-app` | `tauri found` |
| 2 | a `package.json` depending on `react` | `web-app` | `react found` |
| 3 | a `Cargo.toml` depending on `axum`, `actix-web`, `poem` or `rocket` | `rust-service` | `<crate> found`, the first in that list that matches |
| 4 | a `package.json` depending on `express`, `fastify`, `hono` or `@nestjs/core` | `node-service` | `<package> found`, the first in that list that matches |
| 5 | a `package.json` with `bin`, or a `Cargo.toml` with a `[[bin]]` table or a `src/main.rs` beside it | `cli` | `binary target found` |
| 6 | any other `package.json` or `Cargo.toml` | `library` | `manifest without an app framework or binary` |

"Depending on" means `dependencies` or `devDependencies` in `package.json`, and a
`<name> =` line in `Cargo.toml` (the regex `detectStacks` already uses). Detection is a default
the brief confirms, never a ruling: a React component library is detected as `web-app`.

## Interfaces

### Modules (author's call)
- `cli/lib/kinds.mjs` (new) exports:
  - `KINDS`, the six kinds in the order of the Kind list above;
  - `validateDeployables(config)`, returning the Goal 1 problems;
  - `detectKind(root)`;
  - `libraryManifests(root, path)`, returning `{ npm, cargo }`, each `'publishable'`,
    `'private'` or `'none'`: the package manifest of that ecosystem directly in `path`, workspace
    roots ignored (Domain model, Private library);
  - `isPublishable(root, path)`: true when either ecosystem is `'publishable'`, or both are
    `'none'`;
  - `packageDirs(root)`: the directories of the package manifests the manifest search finds,
    workspace roots left out, sorted, as `LIBRARY_PATH_TEXT`'s candidates;
  - `kindContextLines({ config, pluginRoot, detected })`, the Goal 6 lines, with `detected` the
    result of `detectKind(top)` (passed in, so the function reads no files);
  - `deployablePathFinding({ root, config })`, the Goal 7 text or `null`.

  It imports only `detect.mjs` and Node built-ins. `detect.mjs` exports its manifest search
  (`manifests`, `cli/lib/detect.mjs:21`) for it.
- `cli/lib/config.mjs` calls `validateDeployables` from `validateConfig`, after
  `validatePresets`. `DEFAULT_CONFIG` gains no `deployables`, so absent stays absent.
- `cli/lib/catalog.mjs` reads `config.deployables?.[0]?.kind` in `applicableGates` and imports
  `isPublishable` from `kinds.mjs`. `cli/lib/suggest.mjs` imports `libraryManifests` and
  `packageDirs` from it. `kinds.mjs` imports neither, so there is no cycle.
- `cli/lib/context.mjs` prints `kindContextLines` right after `presetContextLines`.
- `baton doctor` adds `deployablePathFinding` as a finding of kind `deployables`.
- `cli/baton.mjs` `init` calls `detectKind`. It stays at or under 1111 lines: the builder offsets
  the added lines by moving code out of `cli/baton.mjs` (for example `detectBaseBranch` into
  `git.mjs`), move-only, in the same PR.

### Config (`.baton/config.json`)
```json
"deployables": [{ "path": ".", "kind": "cli" }]
```

| Field | Type | Rule |
|---|---|---|
| `deployables` | array | optional; zero or one entry |
| `deployables[0].path` | string | required; `.`, or segments joined by `/` with none empty, `.` or `..`, and no backslash (so no leading or trailing `/`) |
| `deployables[0].kind` | string | required; one of `KINDS` |

Unknown keys in the entry are problems, so 4b's `stacks` is a deliberate addition, not a
silently accepted key today. A missing `path` or `kind` gives
`deployables[0].<key>: required`. Whether the path exists is `doctor`'s finding (Goal 7), since
`validateConfig` reads no files (author's call).

### Suggestions (`cli/lib/suggest.mjs`)
Additions to the gate policy spec's rules (author's calls, agreed by both reviewers):
- **TS dead code.** When `dead-code` is wanted and `tools['ts-dead-code']` is `knip` or not
  recorded:
  - with `unused-deps` also wanted, one step `dead-code`, `R(dead-code)`, covers `dead-code` and
    `unused-deps` (knip checks both in one command: the merge rule);
  - otherwise `dead-code` alone gets `R(dead-code)`, and `unused-deps` keeps its own step.

  Another recorded `ts-dead-code` value gets no TS step, so the gate falls to the note rules.
- **Rust dead code.** The clippy `lint` step covers it when `lint` is wanted too (today's merge).
  When an existing step covers `lint`, `dead-code` has no suggested step and the repo has Rust,
  the gate's note is
  `Add 'dead-code' to the gates of the step that runs clippy with -D warnings, which fails on dead code.`
  (`RUST_DEAD_CODE_TEXT`, exported for the tests) instead of the no-generic-command sentence.
  With `lint` in `gates.skip` there is no clippy step, so the no-generic-command sentence stays.
  Notes stay per gate, as today: in a repo with TypeScript too, the knip step gives `dead-code` a
  step and no note shows, and clippy with `-D warnings` still fails on Rust dead code whatever
  its step lists (author's call). Clippy doesn't catch an unused public item of a library crate;
  the Rust guide already leaves that to review.
- **Rust build.** `build`: `R(build)` with `cargo build --locked` as its body and fallback,
  ordered at the `build` gate, whenever `build` is wanted and the repo has Rust. A repo with both
  ecosystems (a `desktop-app`) gets both build steps, `rust-build` before `ts-build`, as for
  every other gate.
- **Publish for a library.** With `publish` wanted through `kind library`, the TS `pack` step
  (`npm pack --dry-run`) is suggested when a publishable `package.json` package manifest is in
  the deployable's path, and the Rust `package` step (`cargo publish --dry-run`) when a
  publishable `Cargo.toml` one is. Each carries `"cwd": "<path>"` when the path isn't `.`. With
  no package manifest in the path, the gate's note is
  `The library's own directory isn't recorded: set deployables[0].path to it (candidates: <dirs>).`
  (`LIBRARY_PATH_TEXT`), where `<dirs>` is `packageDirs(root)` joined with `, `, or `none found`.
  This note comes before the other note rules: with both `libraryManifests` results `'none'`,
  the gate gets `LIBRARY_PATH_TEXT` whatever the package manager. With a package manifest in the
  path but no step from its ecosystem (no package manager known, or no Rust stack), the existing
  note rules apply as today. With `release.publish` set, today's rule holds.
  Both steps are readiness checks: they never publish.
- **Integration tests.** The tests step lists `integration-tests` once it applies (the gate
  policy spec's `testGates`, unchanged). The init skill and each profile tell the user to check
  that the command really runs the integration suite, or to add a separate step covering it.
- The note rules, merge rule, names and order are unchanged.

### Session context
After the recorded choices and unrecorded-preset lines:
- recorded kind: `Kind: <kind> (path: <path>). Read its profile with the stack guides: <pluginRoot>/kinds/<kind>.md`;
- `deployables` absent and `detectKind(top)` not `null`:
  `No recorded kind (detected <kind>: <evidence>): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).`;
- otherwise nothing. A detection error prints nothing, as `safeDetect` does today.

### `baton init`
- `deployables` goes right after `stacks` in the written config when detection finds a kind.
- `suggestValidate` receives it in its `config`, so the skeleton covers the kind's gates.
- The output gains `Kind: <kind> (<evidence>). The decision brief confirms it.` after the
  config, before the `.gitignore` and yarn classic lines.

### Kind profiles (`kinds/<kind>.md`)
Each file opens with one line saying what the kind is and which stack guides it reads with, then
three sections. It never restates a stack guide's Layout; it names it.
- **Layout:** which stack Layout sections apply, each "when the `<stack>` stack is enabled",
  and only the rules this kind adds.
- **Test levels:** which levels the kind has, and what its integration tests cross.
- **Gates:** the gates the kind adds (the Applicability table), each with what its step runs or
  where the tool row is (the stack's Gate tools), and when a skip with a reason is expected.

Content per kind (from #137 §5; the three without a reference repo stay this short):

| Kind | Layout | Test levels | Gates added, with notes |
|---|---|---|---|
| `web-app` | `stacks/react.md` Layout (with `react`) and `stacks/typescript.md` Layout (with `typescript`) | unit (domain and shared logic); integration (components rendered with the network mocked, MSW with `react`); e2e (the `@smoke` set) | `dead-code`, `integration-tests`, `build`, `e2e`; `generated` with `openapi` (the generated client); a bundle budget may cover `budget` |
| `node-service` | `stacks/node.md` Structure, and `stacks/typescript.md` Layout with `typescript`. A backend-for-frontend has the same layout; its routes serve its one frontend, each downstream service gets one client module, and it holds no rule a downstream service owns | unit; integration through HTTP, against real Postgres when it has a database | `dead-code`, `integration-tests`; `migrations` with `postgres`; `generated` with `openapi` |
| `rust-service` | `stacks/rust.md` Layout, which it names. The kind adds the starting point: one crate with `modules/<name>/{routes,handlers,model,repository,errors}` (#137 §5), growing into the guide's crate kinds on its triggers | unit (`#[cfg(test)]`); integration through the router (`tower::ServiceExt::oneshot`), against real Postgres when it has a database | `dead-code` (clippy), `integration-tests`; `migrations` with `postgres` |
| `desktop-app` | `stacks/rust.md` Layout and `stacks/react.md` Layout, which it names (the crate kinds and `surfaces/` per window are already there) | unit; integration at the service crate; e2e with the real engine | `dead-code`, `integration-tests`, `build`, `e2e` (skip with a reason where the platform can't run it); generated bindings may cover `generated`. An OS matrix in CI: the primary OS required, others advisory |
| `library` | `stacks/typescript.md` Layout (with `typescript`) or `stacks/rust.md` Layout (with `rust`), which it names. The kind adds: `src/` with one public entry; the public surface is explicit and internals aren't exported | unit, including tests through the public entry | `dead-code`, `build` (TypeScript or Rust), `publish` unless private. A public-API break check (for example `cargo semver-checks`) may cover `publish`, advisory with a reason |
| `cli` | `stacks/typescript.md` Layout (with `typescript`) or `stacks/rust.md` Layout (with `rust`), which it names. The kind adds: entry (argument parsing) → commands → logic; logic does no process I/O (no `process.exit`, argv or stdout in logic) | unit; integration as black-box runs of the binary in a temporary directory | `dead-code`, `integration-tests`, `build` (TypeScript or Rust); `publish` with `release.publish` |

A tool command a profile names is checked against the tool's `--help` or docs when the profile
is written, as the gate policy spec did for its Commands table.

### Guides and templates
- `stacks/common.md` Tests gains "Test levels": the three definitions above, the gate each maps
  to, and "the level is set by the boundary the test crosses, not by its folder".
- `stacks/typescript.md` Suggested steps: the knip merge joins the Biome one as a case where
  one step covers two gates. `stacks/rust.md` Suggested steps: `build` joins the steps that call
  a recipe, and the dead-code note is described.
- `templates/spec.md` Testing strategy: "Name the level (unit, integration, e2e, as defined in
  the common guide's Tests) that proves each acceptance criterion."
- `templates/plan.md`: the Tests first line becomes
  ``- Tests first: `test_name_describing_behavior` (unit | integration | e2e)``.
- `skills/plan/SKILL.md` step 5: each test named first carries its level; a task places new files
  by the kind profile's Layout as well as the stack's.
- `reviewers/tests.md` gains a check: a test whose name, path or plan entry claims a level or a
  boundary its body contradicts (a test named for the database that mocks the database client). It is a finding when the
  task or spec relies on that level for an acceptance criterion, and a `[minor]` finding otherwise,
  since the reviewer's report has no notes (author's call, from the Opus reviewer; amended
  2026-12-03, see Decisions).
- `skills/implement/SKILL.md:57` becomes "Place new files by the stack guide's Layout section and
  the kind profile's Layout."
- `skills/review/SKILL.md`: the guide paths passed to reviewers include the kind profile from
  `<baton>`.
- `skills/init/SKILL.md`: step 1 asks the brief's kind question whenever `init` detected a kind
  or the repo has manifests, even when no preset stack (`react`, `node`, `rust`) is enabled, so
  a plain TypeScript library or CLI also confirms its kind; the rest of the brief runs only for
  preset stacks, as today. After the brief, a changed kind means rerunning `baton doctor` and
  reconciling the skeleton with its suggestions; a tests step listing `integration-tests` is
  checked to run that suite.

### `templates/decision-brief.md`
- Step 1, Purpose, settles the kind in the same question, and step 3's message doesn't ask it
  again (author's call). The question states the recorded kind, if any, and what detection
  finds now, separately ("recorded: web-app; detection now: react found → web-app"), and asks
  the user to confirm or change it. Without a recorded kind, the purpose answer maps to one of
  the six. "None of these" records `"deployables": []`. A recorded kind is never changed unless
  the user asks.
- The kind and the preset are separate records: the purpose answer picks the kind, and, for a
  preset stack, the preset as today. Their names differ on purpose: a `web-app` uses the
  `web-frontend` preset, and a `desktop-app` uses `web-frontend` and `rust-service`.
- Step 6 records `deployables` with `path` `.` or the directory the user names.

### `skills/spec/SKILL.md`
The brief trigger list gains: the session context prints
`No recorded kind (detected <kind>: <evidence>): ...`. Only the kind runs then: step 1's
kind question, then step 6's `deployables` record, unless another trigger also holds
(author's call: one question, not a whole brief).

### `CONTEXT.md`
Gains Deployable, Kind, Kind profile and Test level. The Unit row's "Not" column gains
"a deployable".

### User docs
`docs/configuration.md` Key fields gains `deployables`, and a "Kinds" line after "Stacks and
guides" lists the six kinds and `kinds/<kind>.md`. `README.md`'s line "Stack guides and reviewers load only in repos that enable them" (`README.md:33`)
also names kind profiles.

## Behavior & edge cases
- **Two detection rules match** (a Tauri app also depends on React): the first in the order
  wins, so it is `desktop-app`.
- **A repo with a kind and no matching stack** (kind `rust-service`, no `rust` stack): the kind's
  rows apply; suggestions come from the ecosystems present, as today, so a gate with no
  ecosystem step gets a note.
- **`deployables` present but invalid:** the config doesn't load, like every other config error.
- **A kind recorded on a repo with steps already:** the newly applicable gates show as `doctor`
  gaps with suggestions; adoption (`templates/adoption.md`) covers turning them on one per PR.
- **`dead-code` already covered** by an existing clippy step that lists it: no gap, no note.
- **`path` other than `.`:** applicability and suggestions stay repo-wide in this spec, except
  the private-library check and the library publish suggestions, which read the manifests in
  `path` and give the step its `cwd`. Gates still run from the repo
  root or the step's `cwd` (per-deployable runs are 4b).
- **`init --force` on a repo with a recorded kind:** `init` overwrites the whole config today;
  it writes the detected kind, and the brief's "never overwrite" rule is the skill's, not the
  CLI's (author's call: `--force` already means overwrite).

## Data & migrations
- No config migration: `deployables` is optional, and a config without it loads and behaves as
  today, apart from `generated` applying with the `openapi` stack.
- **`generated` with `openapi`:** repos with that stack get a new `doctor` gap with the
  no-generic-command note. That is intended: #137 §8 lists it for repos with generated files.
- baton's own config gains `deployables` and the `dead-code` skip in the last task (Goal 11).

## Testing strategy
Each item names its level.
- `cli/test/kinds.test.mjs` (new):
  - unit: `validateDeployables`: absent, `[]` and one valid entry give no problem; each Goal 1
    problem by its exact text, including `..`, `/abs`, `./x`, `x/`, `a//b`, `a/./b`, `a\b`, `""`,
    a missing key and two entries;
  - unit: `kindContextLines` with the detection passed in, for a recorded kind, for absent with
    a detection, for `[]`, and for absent with nothing detected;
  - integration (filesystem, temporary directories): `detectKind`, one per row of the Detection table, plus the Tauri and
    React overlap, a workspace member crate with `src/main.rs`, and no manifest (`null`);
  - integration: `isPublishable`: `"private": true`, `publish = false`, both manifests with one
    private, no manifest, an npm workspace root marked private, a Cargo virtual root, and a Cargo
    root with both `[workspace]` and `[package]`;
  - integration: `deployablePathFinding` for an existing directory, a missing one, and a symlink resolving
    outside the repo.
- `cli/test/gates.test.mjs` (unit): `applicableGates` for each kind against the Applicability
  table, `build` for `library` with and without `typescript`, `publish` for a private library,
  `generated` with `openapi` and no kind, and unchanged results for a config with no
  `deployables`.
- `cli/test/suggest-kinds.test.mjs` (unit; the plan's split, so `suggest.test.mjs` stays under
  the size guard): the knip merge (both wanted), knip alone (unused-deps
  covered), another `ts-dead-code` value (note), the Rust dead-code note (and none when `lint` is
  skipped), the Rust build step with and without a runner, library `pack` and `package` steps
  with `cwd` for a path other than `.`, none for a private library, and the `LIBRARY_PATH_TEXT`
  note for a workspace root with its candidate directories.
- `cli/test/config.test.mjs` (unit): `validateConfig` reports `validateDeployables` problems.
- `cli/test/init-cli.test.mjs` (integration, the built CLI in a temporary repo): a React repo's
  config has `deployables` with `web-app` and the kind's steps, the output has the `Kind:` line,
  and `baton doctor` reports no gate gap; a repo with no manifest has no `deployables`.
- Session context (integration, `baton context` in a temporary repo): the three Goal 6 cases.
- `cli/test/package.test.mjs` (integration): `kinds/` is packed.
- `baton structure` keeps `cli/baton.mjs` at or under 1111 lines; `make plugin-validate` for the
  edited skills and templates.
- Evals (paid, not in ci): rerun the cases whose skills change, with `--case`: `preset-brief`,
  `preset-brief-new-stack`, `plan-approved-spec`, `spec-new-feature`, `implement-issue`,
  `review-pr` and `adoption`. No new eval (author's
  call: the CLI tests cover the trigger line, and the brief change is one item).
- Profiles, guides and templates: review checks them against this spec.

## Decisions
- No new ADR. The record follows ADR-0004 (recorded choices in config, printed in the session
  context); the kind list is a fixed catalog like ADR-0003's gates. Spec 4b must keep
  `deployables` additive, which this spec states (author's call).
- `CONTEXT.md` gains Deployable, Kind, Kind profile and Test level.
- During implementation (2026-12-03), each agreed by an Opus and a Codex reviewer under the
  owner's rule, or a task ruling the reviews accepted:
  - The tests reviewer reports the level mismatch no acceptance criterion relies on as a
    `[minor]` finding, the spec's "note" (#280).
  - The kind-gate suggestion tests live in `cli/test/suggest-kinds.test.mjs`, as the plan said,
    not `suggest.test.mjs` (#285).
  - `validateDeployables` rejects control characters in `path` and JSON-quotes a non-kebab key or
    kind, after the security and JS reviews found a crash on an object `kind` and a forged
    problem line (#278).
  - `deployablePathFinding` reports ENOENT, ENOTDIR and ELOOP and raises other errors (#278).
  - `plan-approved-spec` scored 0.667 before and after #280, a pre-existing eval problem filed
    as #291, not a blocker for #280.
  - Review minors reported after a task's fix round are collected in #289, with one that needs a
    spec decision: a publishable library whose ecosystem isn't an enabled stack gets the generic
    `publish` note instead of a step.

## FAQ
### Why `kinds/` and not a Kind section in each stack guide?
A desktop app reads the Rust and React guides, and a CLI or library may be in either language.
Neither has one stack guide to live in. The profiles point to the Layout sections, so layering
still has one home.

### Why does `[]` differ from an absent key?
Both mean "no kind" for gates. Only absent shows the trigger line, so a repo that fits no kind
can record that once and stop seeing it.

### Why doesn't a kind make `budget` apply?
A budget is a number the repo picks. Applying it by kind would force every web app to write a
skip reason before it has a number. A step that covers `budget` turns it on.

### Why is `build` not applied to a plain-JavaScript library or CLI?
There is nothing to compile or bundle, so the gate would only collect skips. baton's own repo is
one, and its `plugin` step may keep covering `build`.

## Open questions
None.

## Implementation status
- [x] plan: [docs/plans/2026-12-03-kind-profiles.md](../plans/2026-12-03-kind-profiles.md)
- [x] #278 Kinds module and `deployables` validation
- [x] #284 Applicability by kind
- [x] #285 Suggestions for the kind gates
- [x] #286 Wire kinds into the context, `init` and `doctor`
- [x] #279 The six kind profiles
- [x] #280 Test levels in the guide, templates, skills and tests reviewer
- [x] #281 Decision brief, init and spec skills
- [x] #282 Suggested steps and user docs
- [x] #287 Record baton's own kind
