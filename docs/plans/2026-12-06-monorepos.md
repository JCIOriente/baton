# Monorepos: several deployables, per-deployable gates and runs — Implementation Plan

- Spec: [docs/specs/2026-12-06-monorepos.md](../specs/2026-12-06-monorepos.md)
- Date: 2026-12-06
- Status: in backlog (#303-#310), approved 2026-12-06 (Opus reviewer, under the owner's rule for autonomous runs)

## Overview
Eight tasks: six CLI tasks and two docs tasks.

CLI tasks:
- **T1, config shape and ownership.** A new `cli/lib/deployables.mjs` with ownership, step
  coverage, the deployable manifest search, the outside directories and the lockfile check;
  `validateDeployables` for several entries; the step `deployables` key and the `verify` key in
  `config.mjs`. Everything else reads these, so it goes first.
- **T2, applicability.** `applicableGates` per deployable (`catalog.mjs`).
- **T3, coverage and suggestions.** `coverageFindings` per (deployable, gate) and the
  per-deployable suggestions, plus #289's `RUST_PUBLISH_TEXT` (`gates.mjs`, `suggest.mjs`).
- **T4, verify slices and the time trigger** in `verify.mjs`, as library functions (no CLI flag
  parsing).
- **T5, the direction check** in a new `cli/lib/direction.mjs` and `baton structure`.
- **T6, wiring.** The session-context lines, the doctor findings and the `verify` flags in
  `cli/baton.mjs`, `context.mjs` and `kinds.mjs`. It waits for T1-T4, because its black-box
  tests need their behavior (a per-deployable doctor gap needs T2's rows and T3's message).

T2, T3, T4 and T5 wait for T1 only and run in parallel: T3 builds against T2's row shape from
the Contract, and feeds rows to `coverageFindings` directly in its unit tests.

Docs tasks, both startable at once:
- **T7, guides, CI template and user docs.**
- **T8, the decision brief and the spec and init skills.**

**Zero file sharing (owner's rule).** No file belongs to two tasks that can run at the same
time, not even as an additive touch:
- `cli/lib/deployables.mjs` and `cli/test/deployables.test.mjs`: T1 only. Later tasks import it.
- `cli/lib/kinds.mjs` and `cli/test/kinds.test.mjs`: T1 (validation), then T6 (context lines,
  path findings). T6 depends on T1, so they never overlap.
- `cli/lib/config.mjs`, `cli/test/config.test.mjs`: T1 only.
- `cli/lib/catalog.mjs`: T2 only, with a new `cli/test/catalog-deployables.test.mjs`, so
  `cli/test/gates.test.mjs` (373 lines) is owned by T3.
- `cli/lib/suggest.mjs`, `cli/lib/gates.mjs`, `cli/test/gates.test.mjs`,
  `cli/test/suggest-kinds.test.mjs` and a new `cli/test/suggest-deployables.test.mjs`: T3 only.
- `cli/lib/verify.mjs` and a new `cli/test/verify-select.test.mjs`: T4 only.
- `cli/lib/direction.mjs` (new), `cli/lib/structure.mjs`, `cli/test/direction.test.mjs` (new)
  and `cli/test/structure-cli.test.mjs`: T5 only.
- `cli/baton.mjs`, `cli/lib/context.mjs`, `cli/test/context-kinds.test.mjs`,
  `cli/test/verify-cli.test.mjs` and a new `cli/test/doctor-deployables.test.mjs`: T6 only.
- Docs: T7 owns `stacks/common.md`, `stacks/typescript.md`, `stacks/rust.md`,
  `templates/ci.yml` and `docs/configuration.md`; T8 owns `templates/decision-brief.md`,
  `skills/spec/SKILL.md` and `skills/init/SKILL.md`.

The spec, ADR-0005 and the `CONTEXT.md` terms merged in PR #301. This plan merges in its own PR,
before any task. The spec's Implementation status is ticked by the controller in one
`docs(spec)` PR after the last task merges.

### Runtime coupling (not only file ownership)
- **The docs tasks and T6 quote names and lines other tasks produce.** The Contract lists every
  one. Both sides copy them from there, and the CLI tests pin them as literals.
- **`cli/baton.mjs` must not grow.** It is allowlisted at exactly 1111 lines. T6 adds the
  `--deployable` and `--repo` flags and the usage line, passes `verify.maxMinutes`, and wires the
  lockfile and per-entry path findings into `doctor`. It first moves code out of
  `cli/baton.mjs` in a move-only commit to make room for its 8-12 new lines: for example
  `cleanDecision` (about 42 lines, near `cli/baton.mjs:708`) together with `noPrReason`, both
  moved unchanged to a new module of their own. The allowlist entry never rises.
- **A departure from the spec amends the spec before the code that departs merges.** The spec
  file belongs to no task: a task that has to change a spec text (a message, a rule) stops and
  tells the controller, who amends `docs/specs/2026-12-06-monorepos.md` in its own `docs(spec)`
  PR after an Opus decision round. The task's PR then cites that PR and merges after it.
- **Departures from the spec's file layout, amended in the spec by this plan's PR** (which
  merges before T1 starts): `directionFindings` lives in `cli/lib/direction.mjs` with
  `cli/test/direction.test.mjs`, and T2's applicability tests in
  `cli/test/catalog-deployables.test.mjs`, so T1, T2, T3 and T5 own disjoint files.
- **Import cycles:** `catalog.mjs` imports `kinds.mjs`, so `kinds.mjs` can't import the gate
  catalog. `deployables.mjs` imports `kinds.mjs` (for `packageDirs`); `kinds.mjs` never imports
  `deployables.mjs`. The `deployables[i].skip` problems come from `config.mjs`'s `gates.skip`
  checker, given the prefix as a parameter.
- **Model roles (owner, 2026-12-06):** implementer subagents run on Sonnet; reviewers and
  decision rounds run on Opus.
- **Commands named:** `baton verify --stage ci --repo` and `--deployable <path>` are new (T6).
  No task prescribes a third-party tool flag; T7 checks the ESLint `no-restricted-imports` and
  Biome `noRestrictedImports` rule names against each tool's docs when writing them.

## Contract
Every name, message and line more than one task uses. The owning task is in brackets; the others
copy it exactly.

**`cli/lib/deployables.mjs` exports [T1]:**
- `REPO_LEVEL_GATES`: `['secrets', 'install', 'audit', 'structure']`, frozen.
- `ownerOf(path: string, deployables: {path: string}[]): string | null`: the deepest recorded
  path holding `path`, segment by segment.
- `stepCoverage(step: Step, deployables: {path: string}[]): { paths: string[], repoStep: boolean }`:
  the covered deployable paths (in config order) and whether it is a repo step.
- `deployableManifests(root: string, path: string, deployables: {path: string}[], name: string): string[]`:
  absolute manifest paths of `name` from the 4a search rooted at `path`, minus those whose
  directory's owner isn't `path`.
- `outsideDirs({ root, config }): string[]`: `packageDirs(root)` with no owner, sorted.
- `lockfileFindings({ root, config }): string[]`: the Goal 10 lockfile texts; `[]` with fewer
  than two deployables.
- `LOCKFILES`: `{ npm: ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'], cargo: ['Cargo.lock'] }`.

**`cli/lib/kinds.mjs` [T1 validation; T6 the rest]:**
- `validateDeployables(config): string[]` [T1], with the Goal 1 texts below.
- `kindContextLines({ config, pluginRoot, detected, outside }): string[]` [T6]; `outside` is
  `outsideDirs`' result, passed in.
- `deployablePathFindings({ root, config }): string[]` [T6], replacing `deployablePathFinding`.

**Config problems [T1]** (exact; `i`, `j` indexes; `<s>`, `<p>` JSON-quoted when not plain, as 4a):
- `deployables[i].<key>: unknown key (known: path, kind, stacks, skip, dependsOn)`
- `deployables[i].path: duplicate of deployables[j].path`
- `deployables[i].stacks must be a non-empty array of stack names`
- `deployables[i].stacks: '<s>' isn't in the top-level stacks (<stacks>)` (`none` when empty)
- `deployables[i].stacks: duplicate stack '<s>'`
- `deployables[i].skip must be an object`; `gates.skip`'s problems with `deployables[i].skip` in
  place of `gates.skip`
- `deployables[i].skip.<gate>: '<gate>' is repo-level; skip it in gates.skip`
- `deployables[i].dependsOn must be an array of deployable paths`
- `deployables[i].dependsOn: '<p>' isn't a recorded deployable path`
- `deployables[i].dependsOn: '<p>' is the entry itself`
- `deployables[i].dependsOn: duplicate path '<p>'`
- `deployables: dependsOn has a cycle: <p1> -> <p2> -> <p1>` (once per strongly connected
  component, the spec's walk)
- `validate[i] '<name>': deployables must be an array`, `... deployables must be non-empty when present`,
  `... unknown deployable '<p>' (known: <paths>)` (`none`), `... duplicate deployable '<p>'`
- `validate[i] '<name>': gate '<g>' is covered for deployable '<p>' and skipped in deployables[j].skip`
- `verify must be an object`, `verify.<key>: unknown key (known: maxMinutes)`,
  `verify.maxMinutes: must be an integer ≥ 1 (got <json>)`
- Every other 4a problem keeps its text, with `[0]` becoming `[i]`. The `deployables[i].skip`
  problems are `gates.skip`'s with the prefix: `deployables[i].skip key '<g>' is not a known gate (known: <gates>)`,
  `deployables[i].skip.<g> must be a non-empty reason`,
  `deployables[i].skip.<g> reason must not contain a newline`.
- Removed: `deployables: only one deployable is supported (...)`.

**Applicability rows [T2]:** `applicableGates({ root, config }): { gate, why, deployable? }[]`.
With zero or one deployable: no `deployable` field. With two or more: repo-level rows (and the
`publish` fallback row, why `release.publish is set`) without it, then per-deployable rows with
`deployable: <path>`, ordered by catalog order, then deployables in config order. `why` texts are
4a's.

**Coverage and suggestions [T3]:**
- `suggestFor(wanted: (string | { gate: string, deployable: string })[], { root, config, packageManager }): { steps, notes, byGate }`:
  a plain gate name is a repo-level (or zero/one-deployable) gate, as today; a row is a
  deployable gate. `byGate` keys are `<gate>` for the first and `<gate>@<path>` for the second.
  `coverageFindings` passes the uncovered rows in that form.
- `suggestValidate` maps each `applicableGates` row to
  `row.deployable ? { gate: row.gate, deployable: row.deployable } : row.gate` before
  `suggestFor`.
- Gap message: `gate '<gate>' applies to deployable '<path>' (<why>) but no step covers it there and no skip lists it<suggestion>`;
  repo-level rows keep `gate '<gate>' applies (<why>) but no step covers it and gates.skip doesn't list it<suggestion>`.
- Suggested step key order: `name`, `gates`, `deployables`, `stages`, `run`, `cwd`. Names
  `<slug>-<name>` (slug: last path segment, `root` for `.`; `<name>` with its `rust-`/`ts-`
  prefix). Runner form `<runner> <slug>-<name>`.
- `RUST_PUBLISH_TEXT`: `Enable the 'rust' stack for its publish step (cargo publish --dry-run).`

**`cli/lib/verify.mjs` [T4]:**
- `runStage(steps, top, { stage, only, label, skip, deployable, repo, deployables, now })`:
  `deployable` (a path) or `repo` (boolean) select the slice using `stepCoverage`; `deployables`
  is `config.deployables ?? []`, whose entries' `skip` the summary's skipped line also lists;
  `now` defaults to `() => Date.now()`, read at call time (never a reference captured when the
  module loads), and is injected for tests. The result gains `elapsedMs` and, when
  narrowed by a slice, `deployable` or `repo`.
- Errors: `--deployable and --repo can't be used together`;
  `No deployable '<path>' (recorded: <paths>)` (`none`);
  `No step or gate named '<only>' in stage '<stage>' for deployable '<path>'`;
  `No step or gate named '<only>' in stage '<stage>' for the repo steps`;
  `No steps for deployable '<path>' in stage '<stage>'`; `No repo steps in stage '<stage>'`. The
  hint stays `Steps in stage '<stage>': <names>.`, listing that stage's steps, as today.
- Narrowed lines: `Narrowed run (--deployable <path>): not a gate run.`,
  `Narrowed run (--repo): not a gate run.`, and with `--only`:
  `Narrowed run (--deployable <path> --only <name>): not a gate run.`,
  `Narrowed run (--repo --only <name>): not a gate run.`
- `timeTriggerLine(res, maxMinutes): string | null`:
  `verify took <m> min, over verify.maxMinutes (<n>): split the gate (stacks/common.md, Size and structure): static checks and tests in separate steps, per-deployable runs with --repo and --deployable, CI jobs in parallel (templates/ci.yml).`
- Skipped line entries for an entry's skip: `<gate> (<path>: <reason>)`, after the `gates.skip`
  ones.
- `stageJson(res).narrowed` is `true` for a slice; `stageJson` is otherwise unchanged.

**`cli/lib/direction.mjs` [T5]:** `directionFindings({ root, config }): { manifest, from, to, dependency }[]`,
sorted by manifest then target; `baton structure` line
`✖ <manifest path>: depends on deployable '<path>' (<dependency name>), which deployables[i].dependsOn doesn't list`;
`--json` field `direction`.

**Session context lines [T6]:**
- `Kind: <kind> (path: <path>). Read its profile with the stack guides: <pluginRoot>/kinds/<kind>.md` (one per entry)
- `Package directories outside every recorded deployable: <dirs>. baton:spec records them with the decision brief (templates/decision-brief.md).`
  with `<dirs>` joined by `, `, at most five, then ` and <n> more`: in full,
  `Package directories outside every recorded deployable: a, b, c, d, e and 2 more. baton:spec records them with the decision brief (templates/decision-brief.md).`;
  a dir JSON-quoted when it has anything but `[A-Za-z0-9._/-]`
- 4a's `No recorded kind (detected <kind>: <evidence>): ...` unchanged.

**Doctor findings [T1 lockfile text, T6 path text and wiring]:** kind `deployables`:
`one lockfile per ecosystem: found <files> (<ecosystem>)` and
`deployables[i].path '<path>' is not a directory in this repo`.

**CLI usage line [T6]:** `verify [--stage S] [--only NAME] [--deployable PATH | --repo]`, then
`--deployable PATH runs the steps covering that deployable; --repo the steps covering every one`.

**Docs names [T7, T8]:** the common guide's new section `## Monorepos`; its two trigger rows as
in the spec's Guides and templates; the config key names above.

## Impact
Shared modules and a public interface (the config and step shape, ADR-0003, ADR-0005):
- **Affected call paths:** `loadConfig` (every command) validates the new keys;
  `applicableGates` and `coverageFindings` feed `baton doctor`; `runStage` runs `verify`,
  `start`'s baseline and `done`; `buildContext` runs on every session start; `runStructure` runs
  in every repo's `structure` step.
- **Data:** no migration. Zero- and one-deployable configs keep 4a's results (spec Goal 3); a
  4a repo whose one entry isn't `.` may see the outside-directories line.
- **Must stay green:** `config.test.mjs`, `kinds.test.mjs`, `gates.test.mjs`,
  `suggest.test.mjs`, `suggest-kinds.test.mjs`, `context-kinds.test.mjs`, `features.test.mjs`,
  `init-cli.test.mjs`, `verify-cli.test.mjs`, `structure-cli.test.mjs`,
  `release-templates.test.mjs` (reads `templates/ci.yml`), and `baton doctor` on baton's own repo
  (one deployable at `.`, so no new finding).
- **Rollout and rollback:** each task is one squash PR. Reverting T2-T6 leaves the new keys
  validated but without effect. 0.8.0 ships after all eight (owner, 2026-12-03).

## Dependency graph
```
T1 ──> T2 ──> T6
T1 ──> T3 ──> T6
T1 ──> T4 ──> T6
T1 ──> T5
T7, T8 (independent)
```
Can start immediately in parallel: T1, T7, T8. Then T2, T3, T4 and T5 in parallel; T6 last.

## Tasks

### T1: Deployables module, ownership and config validation  (#303)
- Priority: 1
- Depends on: none
- Owns: `cli/lib/deployables.mjs` (new), `cli/test/deployables.test.mjs` (new),
  `cli/lib/kinds.mjs` (`validateDeployables` only), `cli/test/kinds.test.mjs`,
  `cli/lib/config.mjs`, `cli/test/config.test.mjs`
- Touches (read-only or additive): `cli/lib/detect.mjs` (read), `packageDirs` from `kinds.mjs`
- Interfaces:
  - Consumes: `manifests(root, name)` from `cli/lib/detect.mjs`; `packageDirs(root)`,
    `KINDS` from `cli/lib/kinds.mjs`
  - Produces: every `deployables.mjs` export in the Contract; `validateDeployables` with the
    Contract's problem texts; `validateConfig` problems for a step's `deployables` key, the
    covered-and-skipped check and the `verify` key
- Acceptance:
  - [ ] Two valid entries (`.` and `web`) load with no problem; each Contract problem appears for
        its case with its exact text; the 4a "only one deployable" problem is gone.
  - [ ] `ownerOf('web-admin/x', [{path:'.'},{path:'web'}])` is `'.'`; with no `.` entry it is
        `null`.
  - [ ] `stepCoverage` treats a `cwd` no deployable holds as a repo step.
  - [ ] `deployableManifests` for `.` leaves out `web/package.json` when `web` is recorded.
  - [ ] `lockfileFindings` reports `package-lock.json, web/pnpm-lock.yaml (npm)` and ignores
        `src-tauri/Cargo.lock` two levels down.
  - [ ] `DEFAULT_CONFIG` has no `verify` key.
  - [ ] A `.` entry's lockfile is counted once (the root is not listed twice).
- Tests first:
  - `validateDeployables reports each several-entry problem by its exact text` (unit), including
    a cycle of three and a component with two cycles (one problem)
  - `validateConfig checks a step's deployables key and the verify key` (unit, `config.test.mjs`)
  - `ownerOf picks the deepest entry by segments` (unit)
  - `stepCoverage infers coverage from deployables, cwd or neither` (unit)
  - `deployableManifests prunes nested deployables` (integration, filesystem)
  - `outsideDirs lists package directories no deployable holds` (integration, filesystem)
  - `lockfileFindings reports a second lockfile of one ecosystem` (integration, filesystem)
- Notes: `validateConfig` stays file-free. The `deployables[i].skip` problems come from
  `config.mjs`'s `gates.skip` checker (today inside `validateGates`) with the prefix as a
  parameter; `config.mjs` imports `REPO_LEVEL_GATES` from `deployables.mjs`. The cycle walk is a DFS from each component's first
  path in config order, following `dependsOn` in listed order. Keep `kinds.mjs`'s
  `kindContextLines` and `deployablePathFinding` as they are: T6 changes them.

### T2: Applicability per deployable  (#306)
- Priority: 1
- Depends on: T1
- Owns: `cli/lib/catalog.mjs`, `cli/test/catalog-deployables.test.mjs` (new)
- Touches: none
- Interfaces:
  - Consumes: `REPO_LEVEL_GATES`, `deployableManifests` from `cli/lib/deployables.mjs` (T1);
    `isPublishable` from `cli/lib/kinds.mjs`
  - Produces: `applicableGates({ root, config })` with the Contract's row shape
- Acceptance:
  - [ ] The 4a configs in `gates.test.mjs` give the same rows (run that file unchanged).
  - [ ] One entry with `"stacks": ["rust"]` in a repo whose top-level stacks add `react`: no
        `build` row from `react`; `install` still applies from the root manifests.
  - [ ] The nutshell config (`.` rust-service, `web` web-app with `react`) gives `build` for
        `web` with why `stack react enabled`, `integration-tests` for both, and `secrets`,
        `install`, `audit`, `structure` once without `deployable`.
  - [ ] `release.publish` set with a private library and a web app: one repo-level `publish` row,
        why `release.publish is set`.
- Tests first:
  - `applicableGates gives repo-level rows once and deployable rows per entry` (unit)
  - `applicableGates uses a deployable's own stacks and manifests` (integration, filesystem)
  - `applicableGates falls back to a repo-level publish row` (integration, filesystem)
  - `a single entry with its own stacks narrows only the deployable gates` (unit)

### T3: Coverage per deployable and per-deployable suggestions  (#307)
- Priority: 1
- Depends on: T1
- Owns: `cli/lib/gates.mjs`, `cli/lib/suggest.mjs`, `cli/test/gates.test.mjs`,
  `cli/test/suggest-kinds.test.mjs`, `cli/test/suggest-deployables.test.mjs` (new)
- Touches: none
- Interfaces:
  - Consumes: `stepCoverage`, `REPO_LEVEL_GATES`, `deployableManifests` from
    `cli/lib/deployables.mjs` (T1); the Contract's applicability row shape (T2), fed directly in
    unit tests
  - Produces: `coverageFindings(config, applicable, root)`, `suggestFor(wanted, ctx)` and
    `suggestValidate`'s row mapping, with the Contract's gap message, step shape, names and
    `RUST_PUBLISH_TEXT`
- Acceptance:
  - [ ] With two deployables, a root step covering `unit-tests` covers both; a step with
        `"deployables": ["."]` leaves `web`'s gap, reported with the Contract message.
  - [ ] An entry's `skip` silences that entry's gap only; with one entry, its `skip` adds to
        `gates.skip`.
  - [ ] The nutshell's suggestion is exactly
        `{"name":"web-build","gates":["build"],"deployables":["web"],"run":"pnpm run build","cwd":"web"}`;
        with `tools.task-runner` `just`, `{"name":"web-build","gates":["build"],"deployables":["web"],"run":"just web-build"}`.
  - [ ] A publishable `Cargo.toml` library with no Rust stack in effect gets `RUST_PUBLISH_TEXT`,
        with one or two deployables.
  - [ ] `cli/test/suggest.test.mjs` passes unchanged.
  - [ ] `suggestValidate` maps hand-written rows (with and without `deployable`) as the Contract
        says; its two-deployable end-to-end case is T6's.
- Tests first:
  - `coverageFindings reports a per-deployable gap with its message` (unit)
  - `a root step covers every deployable and a scoped step covers its own` (unit)
  - `suggestFor scopes steps to a deployable with its slug, key and cwd` (integration,
    filesystem)
  - `suggestFor uses the runner recipe without cwd` (integration, filesystem)
  - `suggestFor names the rust stack for an unbuildable crate publish` (integration, filesystem)
- Notes: `suggest-kinds.test.mjs` gets only the `RUST_PUBLISH_TEXT` case; the rest go in
  `suggest-deployables.test.mjs`, so no test file passes 500 lines.

### T4: Verify slices and the time trigger  (#308)
- Priority: 1
- Depends on: T1
- Owns: `cli/lib/verify.mjs`, `cli/test/verify-select.test.mjs` (new)
- Touches: none
- Interfaces:
  - Consumes: `stepCoverage` from `cli/lib/deployables.mjs` (T1)
  - Produces: `runStage`'s new options and result fields, the errors, narrowed lines,
    `timeTriggerLine` and the skipped-line format, all as in the Contract
- Acceptance:
  - [ ] `--repo` plus one `--deployable` per entry select every step exactly once for a config
        with a root step, a `cwd: web` step and a `deployables: ["."]` step.
  - [ ] `deployable` with `only` keeps the intersection; an empty one throws the Contract text.
  - [ ] `deployable` and `repo` together throw `--deployable and --repo can't be used together`.
  - [ ] `timeTriggerLine` returns the line for a 12.4-minute full run with `maxMinutes` 10,
        including one that failed on its last step, and `null` for a run under the limit, a run
        with a `not-run` step, and a narrowed run.
  - [ ] `formatSummary` ends with the Contract's narrowed line for each slice.
  - [ ] With a single `.` entry, `deployable: '.'` keeps only the steps with a `deployables` key
        or a non-root `cwd`, and `repo` keeps the rest.
  - [ ] The skipped line lists `e2e (web: no browser)` after the `gates.skip` entries.
- Tests first:
  - `runStage slices by deployable and repo without overlap` (unit)
  - `runStage intersects a slice with --only` (unit)
  - `runStage refuses both slices and unknown deployables` (unit)
  - `timeTriggerLine fires only for a full run over the limit` (unit, injected clock)
  - `formatSummary prints the narrowed line for a slice` (unit)
- Notes: no `cli/baton.mjs` change here; T6 parses the flags.

### T5: Direction check in `baton structure`  (#309)
- Priority: 1
- Depends on: T1
- Owns: `cli/lib/direction.mjs` (new), `cli/test/direction.test.mjs` (new),
  `cli/lib/structure.mjs`, `cli/test/structure-cli.test.mjs`
- Touches: none
- Interfaces:
  - Consumes: `ownerOf`, `deployableManifests` from `cli/lib/deployables.mjs` (T1)
  - Produces: `directionFindings` and the `baton structure` line and `--json` field from the
    Contract
- Acceptance:
  - [ ] Each edge form of the spec's Domain model is found: npm name match in each of the four
        dependency sections, `file:`, `link:`, `workspace:`; Cargo inline, table,
        `[target.*.dependencies]`, and `workspace = true` through the root's
        `[workspace.dependencies]`.
  - [ ] An edge listed in `dependsOn` is allowed; an edge inside one deployable is none; an
        unrecorded package under a `.` entry gives an edge to `.`.
  - [ ] `baton structure` exits non-zero on a direction finding and prints the Contract line;
        `--json` has `direction`.
  - [ ] With zero or one deployable, `baton structure` output is unchanged.
  - [ ] Findings are sorted by manifest, then target; an unparseable `package.json` or
        `Cargo.toml` yields no edge.
- Tests first:
  - `directionFindings finds each npm edge form` (integration, filesystem)
  - `directionFindings finds each Cargo edge form` (integration, filesystem)
  - `directionFindings allows declared edges and ignores edges inside one deployable`
    (integration, filesystem)
  - `baton structure fails on an undeclared edge` (integration, CLI in a temporary repo)
- Notes: read `Cargo.toml` line by line by section headers, as `kinds.mjs` does; no TOML parser
  and no new dependency.

### T6: Wiring: session context, doctor and the verify flags  (#310)
- Priority: 1
- Depends on: T1, T2, T3, T4
- Owns: `cli/baton.mjs`, `cli/lib/context.mjs`, `cli/lib/kinds.mjs` (`kindContextLines`,
  `deployablePathFindings`), `cli/test/kinds.test.mjs` (their cases),
  `cli/test/context-kinds.test.mjs`, `cli/test/verify-cli.test.mjs`,
  `cli/test/doctor-deployables.test.mjs` (new), and whichever `cli/lib/*.mjs` module receives
  the code moved out of `cli/baton.mjs`, as long as no task running at the same time owns it
- Touches: none
- Interfaces:
  - Consumes: `outsideDirs`, `lockfileFindings` (T1); `applicableGates` (T2);
    `coverageFindings` (T3); `runStage`
    options and `timeTriggerLine` (T4)
  - Produces: the Contract's session-context lines, doctor findings and CLI usage line;
    `verify --deployable PATH | --repo`
- Acceptance:
  - [ ] First commit is move-only (`git diff --color-moved` shows only moves), and `cli/baton.mjs`
        ends at or under 1111 lines with the allowlist unchanged.
  - [ ] `baton context` in a two-deployable repo prints two `Kind:` lines and, with an
        unrecorded `packages/x`, the outside line; seven outside dirs print five and `and 2 more`.
  - [ ] `baton doctor` reports the lockfile finding, a per-entry path finding and a per-deployable
        gap.
  - [ ] `baton verify --repo` plus each `--deployable` run every step once in a temporary
        two-deployable repo; both flags together exit non-zero with the Contract error.
  - [ ] With `verify.maxMinutes` 1, `baton verify` spawned with `--import <fixture>` (a fixture
        that moves `Date.now` forward 61 s after its first call) prints the trigger line; with
        `--json` it doesn't; `baton start`'s baseline and `baton done` never print it.
  - [ ] A directory with a space in the outside line is JSON-quoted; `deployables: []` prints no
        kind line and no outside line.
  - [ ] `baton init` on a two-deployable-shaped repo is unchanged (one entry or none), and
        `suggestValidate` with a two-deployable config gives the per-deployable steps
        (end-to-end, in `doctor-deployables.test.mjs`).
  - [ ] `baton doctor` on baton's own repo reports no new finding.
- Tests first:
  - `kindContextLines prints one Kind line per entry and the outside line` (unit)
  - `deployablePathFindings reports each missing path by its index` (integration, filesystem)
  - `baton context prints the kind and outside lines for two deployables` (integration)
  - `baton doctor reports lockfile, path and per-deployable gap findings` (integration)
  - `baton verify --repo and --deployable split a stage without overlap` (integration)
  - `baton verify prints the time trigger after a slow full run` (integration)

### T7: Guides, CI template and user docs  (#304)
- Priority: 2
- Depends on: none
- Owns: `stacks/common.md`, `stacks/typescript.md`, `stacks/rust.md`, `templates/ci.yml`,
  `docs/configuration.md`
- Touches: none
- Interfaces:
  - Consumes: the Contract's config keys, flags and trigger rows
  - Produces: none (docs)
- Acceptance:
  - [ ] `stacks/common.md` has `## Monorepos` with the four root rules and the two new trigger
        rows, word for word as the spec's Guides and templates.
  - [ ] `stacks/typescript.md` names ESLint `no-restricted-imports` and Biome
        `noRestrictedImports`, checked against each tool's docs; `stacks/rust.md` has the one
        line on rule 2.
  - [ ] `templates/ci.yml` has a commented `strategy.matrix` over `--repo` and
        `--deployable <path>`; `release-templates.test.mjs`, `features.test.mjs` and
        `package.test.mjs` pass unchanged.
  - [ ] `docs/configuration.md` documents `deployables` (several entries, `stacks`, `skip`,
        `dependsOn`), the step `deployables` key, `verify.maxMinutes` and the `verify` flags.
- Tests first: none (docs); `make plugin-validate` and `make test` pass.

### T8: Decision brief and the spec and init skills  (#305)
- Priority: 2
- Depends on: none
- Owns: `templates/decision-brief.md`, `skills/spec/SKILL.md`, `skills/init/SKILL.md`
- Touches: none
- Interfaces:
  - Consumes: the Contract's outside-directories line and config keys
  - Produces: none (skill text)
- Acceptance:
  - [ ] The brief's step 1 asks the kind per deployable when there are several; step 6 records
        each entry with `stacks` when they differ and `dependsOn`; the brief runs on the
        outside-directories line.
  - [ ] `skills/spec/SKILL.md`'s trigger list quotes the outside-directories line's start
        (`Package directories outside every recorded deployable:`) and runs only step 1's kind
        question and step 6's record for it.
  - [ ] `skills/init/SKILL.md` says a repo with several deployables reruns `baton doctor` and
        takes the per-deployable suggestions.
  - [ ] `make plugin-validate` passes; the `preset-brief`, `spec-new-feature` and `adoption`
        evals are rerun with `--case` and their scores reported in the PR (paid, not in ci).
- Tests first: none (skill text).
- Notes: load `writing-skills` before editing the skills.

## Coverage check
| Spec requirement | Task(s) |
|---|---|
| Goal 1 (entry problems) | T1 |
| Goal 2 (step key, `verify` key, covered and skipped) | T1 |
| Goal 3 (zero or one deployable as 4a; one entry's stacks and skip) | T2, T3 |
| Goal 4 (applicability rows) | T2 |
| Goal 5 (per-deployable gaps) | T3 |
| Goal 6 (suggestions) | T3 |
| Goal 7 (`--deployable`, `--repo`) | T4 (logic), T6 (flags) |
| Goal 8 (time trigger) | T4 (line), T6 (printing) |
| Goal 9 (direction) | T5 |
| Goal 10 (lockfile, per-entry path) | T1 (lockfile), T6 (path, wiring) |
| Goal 11 (session context) | T1 (`outsideDirs`), T6 |
| Goal 12 (#289 note) | T3 |
| Goal 13 (guides, templates, skills, docs, `cli/baton.mjs` size) | T7, T8, T6 |
| Failure mode: a path sharing a prefix but not a segment (`web` vs `web-admin`) | T1: `ownerOf picks the deepest entry by segments` |
| Failure mode: a dependency on an unrecorded package under a `.` entry | T5: `directionFindings allows declared edges and ignores edges inside one deployable` |
| Failure mode: `cwd` names a directory no deployable holds | T1: `stepCoverage infers coverage from deployables, cwd or neither` |
| Failure mode: a run that fails on its last step, over the time limit | T4: `timeTriggerLine fires only for a full run over the limit` |
| Failure mode: an unparseable `package.json` among a deployable's manifests | T5: `directionFindings finds each npm edge form` (add the case: read as no dependencies) |
