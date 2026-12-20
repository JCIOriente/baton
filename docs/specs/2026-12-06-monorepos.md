# Engineering standard, monorepos: several deployables, per-deployable gates and runs — Spec

- Status: approved 2026-12-06 (Opus reviewer, under the owner's rule for autonomous runs; the owner ruled the two splits)
- Date: 2026-12-06
- Owner: Arnold Gandarillas
- Related: #137 (umbrella; this is spec 4b of its spec 4), [kind profiles spec](2026-12-03-kind-profiles.md)
  (4a), [gates core spec](2026-11-16-gates-core.md), [structure spec](2026-11-17-structure-guards.md),
  [gate policy spec](2026-11-30-gate-policy.md), [ADR-0003](../adr/0003-validate-is-the-gate-list.md),
  [ADR-0005](../adr/0005-deployables-scope-gates.md) (new), #289 (deferred 4a item)

## TL;DR
- `deployables` takes several entries. Entries may nest (a Rust service at `.` with a web app at
  `web`); a file belongs to the deepest deployable whose path holds it. Each entry may list its own
  `stacks` (a subset of the repo's), its own `skip`, and `dependsOn`, the deployables it may use.
- With two or more deployables, `secrets`, `install`, `audit` and `structure` stay repo-level
  gates; every other gate applies, and must be covered or skipped, per deployable. A step names
  the deployables it covers with a new `deployables` key, or covers the one its `cwd` is in, or,
  with neither, every deployable.
- `baton verify --deployable <path>` and `baton verify --repo` run one slice each, so a CI matrix
  of one `--repo` job and one job per deployable runs every step once. An optional
  `verify.maxMinutes` prints the trigger to split the gate when a full run takes longer.
- The monorepo root rules: one lockfile per ecosystem (a `baton doctor` finding), imports only
  through a deployable's public entry (a guide rule the repo's linter enforces), the declared
  direction between deployables (`baton structure` checks `dependsOn` against the manifests), and
  one root entry point (`baton verify`, already).
- A config with zero or one deployable behaves exactly as under spec 4a (a single entry's own
  `stacks` and `skip`, new keys, apply to it), apart from one new session-context line for
  package directories no deployable holds.

## Change in a nutshell
A repo with a Rust service at the root and a React app in `web/` records:

```json
"stacks": ["rust", "postgres", "typescript", "react"],
"deployables": [
  { "path": ".", "kind": "rust-service", "stacks": ["rust", "postgres"] },
  { "path": "web", "kind": "web-app", "stacks": ["typescript", "react"] }
],
"tools": { "package-manager": "pnpm" }
```

`baton doctor` then reports gaps per deployable, each with a step scoped to it:

```text
gate 'build' applies to deployable 'web' (stack react enabled) but no step covers it there and no skip lists it. Suggested: {"name":"web-build","gates":["build"],"deployables":["web"],"run":"pnpm run build","cwd":"web"}
```

A step without `cwd` or `deployables` (`just tests`, running both test suites) counts for both
deployables; a step that tests only one names it (`"deployables": ["."]` on
`cargo test --workspace`). Once the full gate is slow, CI runs it in parallel slices, and nothing runs twice:

```text
baton verify --stage ci --repo
baton verify --stage ci --deployable .
baton verify --stage ci --deployable web
```

`web` depends on no other deployable, so its entry has no `dependsOn`. If the repo also
recorded `{ "path": "packages/ui", "kind": "library" }` and `web/package.json` depended on that
package, `@acme/ui`, without `"dependsOn": ["packages/ui"]` on the `web` entry, `baton structure`
would fail with
`✖ web/package.json: depends on deployable 'packages/ui' (@acme/ui), which deployables[1].dependsOn doesn't list`.

## Problem
- Spec 4a records at most one deployable: a second entry is a config error
  (`cli/lib/kinds.mjs:31-33`). A repo shipping a service and a web app can record only one kind, so
  the other's gates (`build` and `e2e` for the web app, `integration-tests` for the service) apply
  only when both kinds happen to want them, and the session shows one profile.
- Coverage is repo-wide (`cli/lib/gates.mjs:31-34`): a `tests` step that runs only the Rust tests
  covers `unit-tests` for the web app too, and `baton doctor` reports no gap.
- `baton verify` runs every step in one sequence (`cli/lib/verify.mjs:48-60`). When the full gate
  outgrows a session's or CI's time (#137 §6: Orientate split `backend-ci-static` for that
  reason), the only selector is `--only`, one step or gate at a time, which is never a gate run.
- #137 §5's four monorepo root rules have no home in a guide or a check.

## Goals / Success criteria
1. `validateDeployables` accepts any number of entries and reports these problems, where `i` is
   the entry's index (a key or a value that isn't a kebab-case string, or a path that isn't valid,
   is JSON-quoted as 4a does). The 4a problem
   `deployables: only one deployable is supported (...)` is removed; every other 4a problem keeps
   its text, with `[0]` becoming `[i]`:
   - `deployables[i].<key>: unknown key (known: path, kind, stacks, skip, dependsOn)`;
   - `deployables[i].path: duplicate of deployables[j].path`, for the later of two equal paths;
   - `deployables[i].stacks must be a non-empty array of stack names`;
   - `deployables[i].stacks: '<s>' isn't in the top-level stacks (<stacks>)`, `none` when the
     top-level list is empty;
   - `deployables[i].stacks: duplicate stack '<s>'`;
   - `deployables[i].skip must be an object`, and for each entry the `gates.skip` problems with
     `deployables[i].skip` in place of `gates.skip` (unknown gate, empty reason, newline), and
     `deployables[i].skip.<gate>: '<gate>' is repo-level; skip it in gates.skip` for `secrets`,
     `install`, `audit` or `structure`;
   - `deployables[i].dependsOn must be an array of deployable paths`;
   - `deployables[i].dependsOn: '<p>' isn't a recorded deployable path`;
   - `deployables[i].dependsOn: '<p>' is the entry itself`;
   - `deployables[i].dependsOn: duplicate path '<p>'`;
   - `deployables: dependsOn has a cycle: <p1> -> <p2> -> <p1>`, once per strongly connected
     component of two or more entries: the cycle a depth-first walk finds when it starts at the
     component's first path in config order and follows each `dependsOn` in its listed order.
2. `validateConfig` also reports, for a step's `deployables` key, the problems `listProblems`
   gives today for `gates` and `stages`: `validate[i] '<name>': deployables must be an array`,
   `... must be non-empty when present`, `... unknown deployable '<p>' (known: <paths>)` (`none`
   when no deployable is recorded) and `... duplicate deployable '<p>'`; and, for a step whose
   `deployables` key lists a path whose entry's `skip` lists one of the step's gates,
   `validate[i] '<name>': gate '<g>' is covered for deployable '<p>' and skipped in deployables[j].skip`
   (author's call: only the explicit key, since a root step may cover a gate one deployable skips). And for the new `verify`
   key: `verify must be an object`, `verify.<key>: unknown key (known: maxMinutes)` and
   `verify.maxMinutes: must be an integer ≥ 1 (got <json>)`.
3. With zero or one deployable, `applicableGates`, `coverageFindings` and `suggestFor` return what
   they return under 4a. With exactly one entry that lists its own `stacks` or `skip`, the three
   evaluate the deployable gates with that entry's stacks in effect and its `skip` added to
   `gates.skip`; the four repo-level gates read the top-level `stacks`; rows carry no
   `deployable`. With neither key on the entry, results equal 4a's, and a regression test runs
   the 4a test configs unchanged.
4. With two or more deployables, `applicableGates` returns one row per repo-level gate that
   applies (today's rule and `why`, no `deployable`), and one row
   `{ gate, why, deployable: <path> }` per deployable and per other gate that applies to it by the
   rules of the Applicability section (Domain model); and, when `release.publish` is set and no
   deployable qualifies for `publish`, one row `{ gate: 'publish', why: 'release.publish is set' }`
   with no `deployable`.
5. `coverageFindings` reports, for two or more deployables, each (deployable, gate) row no step
   covers and neither `gates.skip` nor that entry's `skip` lists, as
   `gate '<gate>' applies to deployable '<path>' (<why>) but no step covers it there and no skip lists it<suggestion>`,
   with the suggestion suffix of today. Repo-level rows keep today's message.
6. `suggestFor` suggests, for each uncovered (deployable, gate) row, the steps of the
   Suggestions section: an explicit `deployables: [<path>]`, `cwd: <path>` when the path isn't `.`
   and no task runner is recorded, and a name prefixed with the deployable's slug.
7. `baton verify` accepts `--deployable <path>` and `--repo` (Interfaces, `baton verify`),
   composes each with `--stage` and `--only` (intersection), refuses the two together, and marks
   both runs narrowed: `Narrowed run (<flags>): not a gate run.`, `<flags>` being
   `--deployable <path>` or `--repo`, then `--only <name>` when given. `--json` is unchanged
   apart from `narrowed: true`.
8. With `verify.maxMinutes` set, a `baton verify` run in text mode (not `--json`) that is not
   narrowed, ran every step it selected (none `not-run`, so a run that fails on its last step
   still counts), and took longer than the limit prints, after the summary:
   `verify took <m> min, over verify.maxMinutes (<n>): split the gate (stacks/common.md, Size and structure): static checks and tests in separate steps, per-deployable runs with --repo and --deployable, CI jobs in parallel (templates/ci.yml).`
   `<m>` is the run's wall time in minutes with one decimal. No timing is stored. `baton start`'s
   baseline and `baton done` never print it.
9. `baton structure` reports each manifest edge from one deployable to another that the first's
   `dependsOn` doesn't list (Domain model, Direction), as
   `✖ <manifest path>: depends on deployable '<path>' (<dependency name>), which deployables[i].dependsOn doesn't list`,
   and fails on any. `--json` gains `direction: [{ manifest, from, to, dependency }]`. With zero
   or one deployable there is no edge and no line.
10. `baton doctor` reports, with two or more deployables, each ecosystem with more than one
    lockfile among the repo root and the deployable paths, as
    `one lockfile per ecosystem: found <files> (<ecosystem>)`, kind `deployables`, `<files>`
    repo-relative, sorted and joined with `, `, `<ecosystem>` `npm` or `cargo`; and, for every
    entry, 4a's path finding as `deployables[i].path '<path>' is not a directory in this repo`.
11. The session context prints one `Kind:` line per entry, in config order, with 4a's text. With
    a non-empty `deployables`, package directories no deployable holds print
    `Package directories outside every recorded deployable: <dirs>. baton:spec records them with the decision brief (templates/decision-brief.md).`
    with at most five directories, then `and <n> more`. An absent key and `[]` behave as in 4a.
12. The publish note for a publishable Cargo library with no Rust stack in effect is
    `Enable the 'rust' stack for its publish step (cargo publish --dry-run).` (#289's open item).
13. `stacks/common.md` gains a Monorepos section with the four root rules and two rows in the
    structure-trigger table; `stacks/typescript.md` names the lint rule for root rule 2;
    `templates/ci.yml` gains a commented matrix; `templates/decision-brief.md`,
    `skills/spec/SKILL.md`, `skills/init/SKILL.md` and `docs/configuration.md` are updated as
    Interfaces says. `cli/baton.mjs` stays at or under 1111 lines.

## Non-goals
| Item | Owner |
|---|---|
| `baton init` detecting several deployables | not planned: `init` records one or none as in 4a; the decision brief records the rest, prompted by the new context line |
| Narrowing guides and reviewers to the deployable a diff touches | not planned yet: the session context lists the union of stacks' guides, and `baton reviewers` stays repo-wide |
| A built-in check for relative imports into another deployable (root rule 2) | not planned: aliases, `paths` and index files make it a linter's job; the guides name the rule |
| A `--static` / `--tests` selector for the "two targets" split | not planned: the repo's steps or recipes split them, and the trigger line says so |
| A per-deployable time limit, or stored timings | not planned |
| Install and audit for a lockfile outside the repo root | not planned: the suggestions read the root lockfile as today; a repo keeping it elsewhere writes its own step |
| Workspace-level dependency versions as a check | not planned: a guide rule review checks (pnpm catalogs, Cargo `[workspace.dependencies]`) |

## Approaches
Settled on 2026-12-06 under the owner's rule for autonomous runs at the time: an Opus reviewer
and a Sonnet reviewer answered each question; a pick both made is the author's call, agreed by
both, and the two splits went to the owner.
- **Nesting: forbidden, or allowed with the deepest path owning a file.** Allowed: the reference
  repos put a Cargo workspace at `.` with a frontend in a subfolder. The path stays the identity;
  no `name` key.
- **Per-entry `stacks`: a subset of the top-level list, or independent.** Subset: top-level
  `stacks` stays the union, so guide loading and reviewer selection don't change.
- **Gate scope: every gate per deployable, or repo-level `secrets`, `install`, `audit` and
  `structure`.** Repo-level for those four: one lockfile per ecosystem makes install and audit
  repo-wide, and secrets and structure are about the whole tree.
- **How a step names what it covers: a `deployables` key with `cwd` inference, the key alone, or
  no key (repo-wide coverage).** The key, inferred from a `cwd` other than `.` when absent;
  without either, every deployable. Repo-wide coverage would hide the gaps 4b exists to show.
- **Suggestions: one step per deployable, or one workspace-wide step per ecosystem
  (`pnpm -r`).** Per deployable: it makes per-deployable gaps, runs and CI jobs line up.
- **Per-deployable runs: `--deployable`, reusing `--only`, or CI-only.** `--deployable`, with
  `--repo` for the steps that cover every deployable, so a matrix runs nothing twice; both are
  narrowed runs.
- **`--deployable` with `--only`: intersect or refuse.** Split: Opus intersect, Sonnet refuse.
  **The owner picked intersect** (2026-12-06).
- **Root rule 1: doctor finding, guide only, or `baton structure`.** A doctor finding, with
  workspace-level versions as a guide rule.
- **Root rule 2: a built-in import check, or a guide rule the linter enforces.** Guide rule.
- **Root rule 3: `dependsOn` checked from manifests, or review only; and where.** `dependsOn`,
  checked by `baton structure` so the `structure` gate fails on it.
- **Absent `dependsOn`: depends on nothing, or not checked.** Split: Opus "depends on nothing"
  ("declared and checked" holds by default; 4a's single entries have no edges), Sonnet "not
  checked" (a smoother first run). **The owner picked "depends on nothing"** (2026-12-06).
- **Root rule 4:** already met by `baton verify`; per-deployable coverage makes "every
  deployable's gates" checkable.
- **Time trigger: `verify.maxMinutes` and one line; plus `--static`/`--tests`; or guide text
  only.** The key and the line.
- **`init`: detect several deployables, or stay at one.** Stay; a context line covers new package
  directories.
- **#289's open item: suggest the publish step without the stack, name the stack to enable, or
  drop it.** Name the stack in the note: suggestions keep coming from enabled stacks.
- **ADR:** ADR-0005, since every later gate, suggestion and `verify` change must follow
  per-deployable coverage.

Every other choice below is marked **(author's call)**.

## Users & permissions
n/a: no roles. Whoever edits `.baton/config.json` records deployables; review sees it.

## Tenancy & localization
n/a. CLI output and guides stay English.

## Domain model
- **Deployable** (4a): anything the repo ships, with a `path` and a `kind`. Now any number per
  repo, each optionally with `stacks`, `skip` and `dependsOn`.
- **Owner of a path:** the entry with the longest path that is `.`, equal to the path, or a
  parent of it segment by segment (`web` holds `web/src`, not `web-admin`). A path no entry holds
  has no owner. `ownerOf(path, deployables)` returns the entry's path or `null`. With `.`
  recorded, every path has an owner: package directories nobody recorded belong to `.`
  (author's call: one rule; a Rust workspace's `crates/*` belong to the service at `.` without
  being listed, and an internal package that should stand apart is recorded as its own entry).
- **Repo-level gate:** `secrets`, `install`, `audit`, `structure`. Checked once for the repo with
  two or more deployables. Every other gate is a **deployable gate**.
- **Stacks in effect** for a deployable: its `stacks`, or the top-level `stacks` when it lists
  none.
- **Deployable manifests:** the manifest search of 4a (the path itself, `*/`, and
  `apps|packages|crates|services/*/`), rooted at the deployable's path, skipping any directory
  that is a recorded deployable's path other than the one searched (author's call: one walker,
  with pruning, for applicability, library checks and the outside-directories line).
- **Step coverage:** the deployables a step covers are its `deployables` key when present; else,
  with a `cwd` other than `.` that a deployable holds, that owner; else every deployable. A
  **repo step** covers every deployable without a `deployables` key (no `cwd`, `cwd` `.`, or a
  `cwd` no deployable holds); every other step is a **deployable step**. A step covers (deployable D, gate g) when it lists g and
  covers D.
- **Edge** (root rule 3): deployable A depends on deployable B (A ≠ B) when a manifest among A's
  deployable manifests has:
  - a `package.json` dependency (`dependencies`, `devDependencies`, `peerDependencies` or
    `optionalDependencies`) whose name is the `name` of a `package.json` among B's manifests, or
    whose specifier is `file:`, `link:` or `workspace:` with a path resolving into B; or
  - a `Cargo.toml` dependency with `path = "..."` resolving into B, in the inline form
    (`x = { path = "../b" }`) or the table form (`[dependencies.x]` then `path = ...`), under
    `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]` or a
    `[target.*.dependencies]` table; or `x = { workspace = true }` (or `x.workspace = true`)
    where the repo root's `Cargo.toml` `[workspace.dependencies]` gives `x` a `path`, resolved from the
    root.

  "Resolving into B" means B is the owner of the resolved path. The edge is allowed when B is in
  A's `dependsOn`; an absent `dependsOn` is `[]` (the owner's pick). (Author's call on which
  manifest forms count; a form not listed is not read.)

### Applicability with two or more deployables
- Repo-level gates: today's rules over the whole repo, with the top-level `stacks` (author's
  call: `install`, `audit` follow the root lockfile and every manifest).
- Deployable gate g for deployable D: today's rule for g evaluated with D's stacks in effect, D's
  kind, D's deployable manifests for the dependency rules (`unused-deps`), and D's path for the
  library publish check; `publish` through `release.publish` applies to every deployable whose
  kind is `library` or `cli` and that `isPublishable(root, D.path)`; when no deployable
  qualifies, `publish` is a repo-level row with `why` `release.publish is set` (author's call:
  `release.publish` names registries, which only those kinds ship to). The `why` is today's text.
- A gate that applies to no deployable and isn't repo-level is not in the result.

### Lockfiles (root rule 1)
Ecosystems and their lockfiles: npm-family (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`,
`bun.lock`, `bun.lockb`) and Cargo (`Cargo.lock`). The places checked are the repo root and each
deployable's path, directly; a `.` entry is the root, checked once (author's call: a lockfile deeper inside a deployable, such as a
Tauri app's `src-tauri/Cargo.lock`, belongs to that deployable's own layout and isn't read).

## Interfaces

### Modules (author's call)
- `cli/lib/deployables.mjs` (new): `REPO_LEVEL_GATES`, `ownerOf`, `deployableManifests(root, path, deployables, name)`,
  `stepCoverage(step, deployables)` (the covered paths, and whether it is a repo step),
  `lockfileFindings({ root, config })` and `outsideDirs({ root, config })` (package directories
  with no owner). It imports `detect.mjs`, `kinds.mjs` and Node built-ins only.
- `cli/lib/direction.mjs` (new; amended 2026-12-06 by the plan, so the direction check is its own
  task's file): `directionFindings({ root, config })`, the edges `dependsOn` doesn't allow.
- `cli/lib/kinds.mjs`: `validateDeployables` for several entries; `kindContextLines` gains the
  per-entry lines and the outside-directories line (`outside` passed in, so it reads no files);
  `deployablePathFinding` becomes `deployablePathFindings`, one per entry.
- `cli/lib/config.mjs`: the step `deployables` key and the `verify` key.
- `cli/lib/catalog.mjs`, `cli/lib/suggest.mjs`, `cli/lib/gates.mjs`: per-deployable rows,
  suggestions and coverage. `cli/lib/verify.mjs`: selection by `--deployable` and `--repo`, the
  narrowed line, the run's duration and the trigger line. `cli/lib/structure.mjs`: the direction
  lines and `--json` field.
- `cli/baton.mjs`: parses the two flags and calls the above. It stays at or under 1111 lines: the
  builder moves code out (move-only) in the same PR where needed.

### Config (`.baton/config.json`)
| Field | Type | Rule |
|---|---|---|
| `deployables` | array | optional; any number of entries |
| `deployables[i].path` | string | required; 4a's path rule; unique |
| `deployables[i].kind` | string | required; one of `KINDS` |
| `deployables[i].stacks` | array | optional; non-empty, each in the top-level `stacks`, no duplicates |
| `deployables[i].skip` | object | optional; `{ gate: reason }`, `gates.skip`'s rules; skips g for this deployable only |
| `deployables[i].dependsOn` | array | optional; recorded paths, not itself, no duplicates, no cycle; absent = `[]` |
| `validate[i].deployables` | array | optional; recorded paths, non-empty, no duplicates |
| `verify.maxMinutes` | integer ≥ 1 | optional |

`gates.skip` skips a gate for the repo and every deployable; an entry's `skip` only for that
entry (author's call: a desktop app may skip `e2e` while the web app runs it). Validation stays
file-free: whether a path exists stays doctor's finding.

### Suggestions (`cli/lib/suggest.mjs`)
With two or more deployables (author's calls):
- Repo-level gates get today's steps from the top-level stacks and the root package manager,
  as repo steps.
- For each deployable D, in config order, the uncovered deployable gates get today's ecosystem
  rules evaluated with D's stacks in effect (`hasRust` and the `types` check from them; the TS
  steps when a package manager is known and D's stacks in effect include `typescript` or
  `javascript`), and each step:
  - is named `<slug>-<name>`, where `<name>` is today's name with its `rust-`/`ts-` prefix
    (`root-rust-tests`) and the slug is D's last path segment, or `root` for `.`; a name already
    taken gets today's `-2` suffix;
  - carries `"deployables": [<D>]` right after `gates`;
  - when today's step calls a recipe: with a task runner (`make`, `just`), the recipe
    `<runner> <slug>-<name>` (the name before any `-2` suffix) from the root, with no `cwd`;
    without one, today's fallback command with `"cwd": "<D>"` when D isn't `.`;
  - when today's step runs a fixed command (`npm pack --dry-run`, `cargo publish --dry-run`, the
    audit and install commands), that command with `"cwd": "<D>"` when D isn't `.`, with or
    without a runner.
- The library `pack` and `package` steps read D's path, as 4a does for its one entry.
- Steps are ordered by gate, then by deployable in config order.
- The 4a publish note rules hold per deployable, with one addition before the generic note: a
  publishable `Cargo.toml` library manifest in D's path with no Rust stack in effect gets
  `Enable the 'rust' stack for its publish step (cargo publish --dry-run).`
  (`RUST_PUBLISH_TEXT`), with zero, one or several deployables (Goal 12).

### `baton verify`
```text
verify [--stage S] [--only NAME] [--deployable PATH | --repo]
```
- `--deployable PATH` keeps the deployable steps that cover PATH; `--repo` keeps the repo steps.
  Each composes with `--stage` (first) and `--only` (then), so `--deployable web --only tests`
  keeps the deployable steps covering `web` that are named `tests` or cover gate `tests`.
- With both flags: `BatonError: --deployable and --repo can't be used together`.
- `--deployable` with no recorded deployable, or a path that isn't one:
  `BatonError: No deployable '<path>' (recorded: <paths>)`, `none` when there are none.
- An empty selection: today's error, with the selector in its text:
  `No step or gate named '<only>' in stage '<stage>' for deployable '<path>'` (or `for the repo
  steps`), and, without `--only`, `No steps for deployable '<path>' in stage '<stage>'` or
  `No repo steps in stage '<stage>'`; the hint lists the candidate steps as today.
- Both are narrowed runs: the summary's last line is
  `Narrowed run (--deployable <path>): not a gate run.`, `Narrowed run (--repo): not a gate run.`,
  or, with `--only`, `Narrowed run (--deployable <path> --only <name>): not a gate run.` and
  `Narrowed run (--repo --only <name>): not a gate run.`. `--json` is unchanged apart from
  `narrowed: true`.
- The summary's `skipped gates:` line lists an entry's skips as `<gate> (<path>: <reason>)`
  after the `gates.skip` ones (author's call).
- `baton start`'s baseline and `baton done` run the full stage, as today, and print no trigger
  line (author's call: the trigger belongs to the run a user times).
- A CI matrix of `--repo` plus one `--deployable` job per entry runs every step exactly once,
  except a step whose `deployables` key lists several paths, which runs in each of their jobs.

### `baton structure`
After the size findings, the direction findings from `directionFindings`, one line each, sorted
by manifest path then target. Any finding makes the command exit non-zero, as a size finding
does. `--json` adds `direction` (Goal 9).

### `baton doctor`
Adds `lockfileFindings` and `deployablePathFindings` as findings of kind `deployables`, and the
per-deployable gap messages (Goal 5).

### Session context
After the presets lines, as 4a places its line:
- one `Kind: <kind> (path: <path>). Read its profile with the stack guides: <pluginRoot>/kinds/<kind>.md`
  per entry, in config order;
- with a non-empty `deployables` and package directories no deployable holds (`packageDirs`
  minus those with an owner): the Goal 11 line, directories JSON-quoted when they contain
  anything but `[A-Za-z0-9._/-]`;
- `deployables` absent: 4a's `No recorded kind` line; `[]`: nothing.

### Guides and templates
- `stacks/common.md`: a **Monorepos** section: each deployable has its kind and profile; the four
  root rules (one lockfile per ecosystem at the root, with workspace-level versions where the
  package manager has them: pnpm catalogs, Cargo `[workspace.dependencies]`; imports only through
  a deployable's public entry, enforced by the stack's lint rule; direction declared in
  `dependsOn` and checked by `baton structure`; one entry point, `baton verify`). The trigger table
  gains:
  | Trigger | Change |
  |---|---|
  | A second deployable or publishable thing appears | It gets its own entry in `deployables` with a kind; the repo becomes a workspace |
  | The full gate passes `verify.maxMinutes` | Static checks and tests become separate steps; gates run per deployable (`--repo`, `--deployable`); CI jobs run in parallel |
- `stacks/typescript.md` Layout: root rule 2's lint rule for each lint tool in its Gate tools table
  (ESLint `no-restricted-imports`, Biome `noRestrictedImports`), checked against each tool's docs
  when written. `stacks/rust.md`: one line: crates depend on each other only through `Cargo.toml`,
  so rule 2 holds by construction.
- `templates/ci.yml`: a commented `strategy.matrix` example over `--repo` and one
  `--deployable <path>` per entry, with the trigger it answers.
- `templates/decision-brief.md`: step 1 asks the kind per deployable when the repo has, or the
  user names, more than one; step 6 records each entry, its `stacks` when they differ from the
  repo's, and `dependsOn`. The brief also runs on the outside-directories line.
- `skills/spec/SKILL.md`: the brief's trigger list gains the outside-directories line (only step
  1's kind question and step 6's record run, as for `No recorded kind`).
- `skills/init/SKILL.md`: after the brief, a repo with several deployables reruns `baton doctor`
  and takes the per-deployable suggestions.
- `CONTEXT.md` (done in this spec's PR): Deployable loses "one per repo until monorepos are
  supported"; new rows Owner, Repo-level gate and Repo step (whose row defines a deployable
  step); Narrowed run names `--deployable` and `--repo`.
- `docs/configuration.md`: the new fields; the CLI section's `verify` flags.
- `cli/baton.mjs` usage: the `verify` line gains `[--deployable PATH | --repo]` and one line
  explaining them.
- `docs/adr/0005-deployables-scope-gates.md` (new, in this spec's PR): with two or more
  deployables, coverage is per (deployable, gate) except the repo-level gates, steps name what
  they cover, and `--repo` plus `--deployable` slice a stage; it amends ADR-0003 without
  replacing it.

## Behavior & edge cases
- **Zero or one deployable:** applicability, coverage, suggestions and doctor messages are 4a's.
  `--deployable .` with one entry at `.` runs only the deployable steps (those with a
  `deployables` key or a non-root `cwd`); `--repo` runs the rest.
- **Nested deployables:** `.` holds every file no deeper entry holds. Its manifest search skips
  `web`, so `web/package.json` counts for `web` only.
- **A step with `cwd` outside every deployable** (no `.` entry, `cwd: docs`): a repo step, like a
  root step; it covers every deployable and `--repo` runs it.
- **A step covering a repo-level gate and a deployable gate** (`lint` covering `format` and
  `lint` at the root): one step, coverage per gate as above; its kind (repo or deployable step)
  follows its `deployables` and `cwd`, not its gates.
- **A repo-level gate covered only by a deployable step:** covered (any step that lists it
  covers it, as today).
- **A deployable whose stacks have no ecosystem step** (kind `rust-service` with stacks
  `["postgres"]`): its gates get notes, as 4a's "kind with no matching stack".
- **`dependsOn` on a deployable that is nested inside A, or A's parent:** an edge between distinct
  deployables, checked like any other.
- **A dependency on a package no deployable holds** (a `packages/shared` with no entry, and no
  `.` entry): no edge; the outside-directories line asks to record it. With `.` recorded,
  `packages/shared` belongs to `.`, so `web` depending on it is an edge to `.` that
  `"dependsOn": ["."]` allows, and no outside line shows.
- **An unparseable manifest:** read as having no dependencies, as `detectStacks` does.
- **Time trigger on a run that stopped early** (a blocking failure before its last step): no
  line, since not every step ran.
- **`--json` and the trigger:** the line goes to stdout only in text mode; `--json` output is
  unchanged (author's call).

## Data & migrations
- No migration: every new key is optional, and 4a configs load and behave as before (Goal 3).
  The one visible change for a 4a repo is the outside-directories line when its single entry
  isn't `.` and other package directories exist; that is the "second deployable appears"
  trigger.
- baton's own config is unchanged: one deployable at `.`.

## Testing strategy
Each item names its level.
- `cli/test/deployables.test.mjs` (new):
  - unit: `ownerOf` (deepest wins, segment match: `web` vs `web-admin`, `.` alone, no owner,
    and with `.` recorded an unrecorded package directory belongs to `.`);
  - unit: `stepCoverage` for a `deployables` key, a nested `cwd`, a root `cwd`, no `cwd`, and a
    `cwd` outside every deployable (a repo step);
  - integration (filesystem, temporary directories): `deployableManifests` with pruning of a
    nested deployable; `lockfileFindings` (two npm-family lockfiles, root plus `web`; one each of
    npm and Cargo: none; a `src-tauri/Cargo.lock` two levels down: none);
- `cli/test/direction.test.mjs` (new; amended 2026-12-06 by the plan):
  - integration: `directionFindings` for each edge form of the Domain model (name match from each
    dependency section, `file:`, `link:`, `workspace:`, Cargo inline, table, target table and
    `workspace = true`), an allowed edge, an edge inside one deployable (none), a parent to a
    nested child, and an unrecorded package under a `.` entry (an edge to `.`);
- `cli/test/deployables.test.mjs` also covers:
  - integration: `outsideDirs` with recorded and unrecorded package directories.
- `cli/test/kinds.test.mjs` (unit): each Goal 1 problem by its exact text, including a cycle of
  three and a component with two cycles (one problem), and two entries that are valid; `kindContextLines` with two entries and with the
  outside line (five and seven directories).
- `cli/test/config.test.mjs` (unit): the Goal 2 problems.
- `cli/test/catalog-deployables.test.mjs` (new, for applicability; amended 2026-12-06 by the
  plan), `cli/test/gates.test.mjs`, `cli/test/suggest-kinds.test.mjs` and
  `cli/test/suggest-deployables.test.mjs` (new) (unit): the 4a configs give 4a
  results (Goal 3); one entry with its own `stacks` and `skip`; the repo-level `publish` row when
  `release.publish` is set and no deployable qualifies; two deployables give repo-level rows once and per-deployable rows with
  stacks in effect; coverage by key, by `cwd` and by a root step; an entry's `skip`; the
  suggestion names, `deployables`, `cwd` and the runner form; `RUST_PUBLISH_TEXT`.
- `cli/test/verify-select.test.mjs` (new, unit): `runStage` selection by `--deployable`,
  `--repo`, with `--only`, the errors, the narrowed lines, and the trigger line with an injected
  clock (over, under, a run failing on its last step, a run that stopped early, narrowed run).
- `cli/test/verify-cli.test.mjs` (integration, the CLI in a temporary repo): a two-deployable
  config where `--repo` plus each `--deployable` together run every step once, and both flags
  together fail.
- `cli/test/structure-cli.test.mjs` (integration): a direction finding fails `baton structure`,
  and `--json` lists it.
- `cli/test/context-kinds.test.mjs` (integration, `baton context` in a temporary repo): two
  `Kind:` lines and the outside-directories line.
- `cli/test/doctor-deployables.test.mjs` (new, integration, `baton doctor` in a temporary repo):
  the lockfile and per-entry path findings, and a per-deployable gap.
- `baton structure` keeps `cli/baton.mjs` at or under 1111 lines; `make plugin-validate` for the
  edited skills and templates.
- Evals (paid, not in ci): rerun `preset-brief`, `spec-new-feature` and `adoption` with `--case`
  after the brief and skill changes. `spec-monorepo` (added in #315 at the owner's request)
  checks the outside-directories trigger and step 1's per-directory kind question.

## Decisions
- ADR-0005 (new): deployables scope gate coverage and runs.
- `CONTEXT.md` gains Owner, Repo-level gate and Repo step, and updates Deployable and Narrowed run.
- Owner rulings 2026-12-06: `--deployable` with `--only` intersects; an absent `dependsOn` means
  "depends on nothing".
- During implementation (2026-12-06 and 2026-12-07), task rulings the Opus reviews accepted:
  - The `deployables[i].skip` problems keep Goal 1's texts but come from `validateConfig`
    (`config.mjs`'s shared skip checker), not `validateDeployables`: `kinds.mjs` can't import the
    gate catalog (the plan's import-cycle note). `loadConfig` reports them as before (#303).
  - A problem line shows a config string as `'x'` when plain and JSON-quoted otherwise, for the
    new step `deployables` items and entry `skip` keys, and, through the shared helpers, for
    unknown items in `gates`, `stages` and keys in `gates.skip`; plain values keep 4a's text.
    A security review found a forged line and raw escape codes otherwise (#303).
  - A cycle found through a back edge to a node other than the walk's start is printed from that
    node (#303).
  - With two or more entries, an entry with no `stacks` uses the top-level `stacks` (#306).
  - Entries' skips reach the summary through a `deployableSkips` result field, so `stageJson`
    stays unchanged; `repo` is read as a boolean (#308).
  - When two deployables share a last path segment, the step name is de-duplicated
    (`web-build-2`) and a runner recipe follows that name. `RUST_PUBLISH_TEXT` also shows next
    to an npm `pack` step for a library that has a publishable crate. A scoped deployable gets
    TS steps only with `typescript` or `javascript` in its stacks in effect (#307).
  - `baton structure --json` has `direction` only with two or more deployables, sets `ok: false`
    with a finding, and the summary counts direction findings as failures (#309).
  - The outside-directories line is left out when its scan fails, so a filesystem error can't
    replace the session context. `cli/baton.mjs` is 1027 lines after the move to
    `cli/lib/worktree-clean.mjs`, and its allowlist entry fell to match (#310).
  - The plan's usage line was corrected to the spec's slices before #310: "`--deployable PATH`
    runs the deployable steps covering PATH; `--repo` the repo steps" (#312).
  - `preset-brief` scored 0.89 with and without #305 (3 runs each); `adoption` 1.00 with it
    against 0.89 on main; `spec-new-feature` 1.00.
  - Known departure, closed: the round-1 fix in #309 stopped reading the table form under a
    target table (`[target.*.dependencies.x]`), which Domain model lists; #331 (#320) restores it.
  - Review minors reported after a task's fix round were cleared on 2026-12-19 in #329 (#317),
    #330 (#313), #331 (#320) and #333 (#315). Owner rulings that day: a config with one
    deployable keeps 4a's root-or-one-level-down manifest rule, so a single entry at a deep path
    still gets no `install`, `audit` or `unused-deps` rows (#327); the step-6 record eval was
    dropped because git fails in the eval sandbox (#332). `spec-monorepo` and `preset-brief`
    scored 1.00 (3 runs each).

## FAQ
### Why are `secrets`, `install`, `audit` and `structure` repo-level?
One lockfile per ecosystem means one install and one audit; a secret or an oversized file is a
problem wherever it sits. Per-deployable copies would run the same command several times.

### Why does a step with no `cwd` and no `deployables` cover every deployable?
That is how monorepo steps are often written (`just tests` running every suite, `pnpm -r run tests` in a TypeScript-only workspace), and
it keeps 4a configs valid. A step that covers less says so with `deployables`. baton can't tell
from a command which deployables it really checks.

### Why must internal packages be recorded too?
The direction check only sees recorded deployables. An unrecorded package belongs to `.` when `.`
is recorded, and to no deployable otherwise (then the outside-directories line names it). An
internal package recorded as a `library` deployable (private, so `publish` doesn't apply) is what
lets `dependsOn` check who uses it.

### Why is `--deployable` a narrowed run?
A slice isn't the whole gate. CI reaches a full gate run only when every matrix job passes, which
the matrix's required checks express, not one job's summary.

## Open questions
None.

## Implementation status
- [x] plan: [docs/plans/2026-12-06-monorepos.md](../plans/2026-12-06-monorepos.md)
- [x] #303 Deployables module, ownership and config validation
- [x] #306 Applicability per deployable
- [x] #307 Coverage per deployable and per-deployable suggestions
- [x] #308 Verify slices and the time trigger
- [x] #309 Direction check in `baton structure`
- [x] #310 Wiring: session context, doctor and the verify flags
- [x] #304 Guides, CI template and user docs
- [x] #305 Decision brief and the spec and init skills
