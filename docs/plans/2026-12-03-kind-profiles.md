# Kind profiles, deployables and test levels — Implementation Plan

- Spec: [docs/specs/2026-12-03-kind-profiles.md](../specs/2026-12-03-kind-profiles.md)
- Date: 2026-12-03
- Status: in backlog (#278-#287), approved 2026-12-03 (Opus and Codex reviewers, under the owner's rule for autonomous runs)

## Overview
Nine tasks: four CLI tasks, four docs tasks and the dogfood task.

CLI tasks:
- **T1, the kinds module.** `cli/lib/kinds.mjs` (new) holds the kind list, config validation,
  detection, the private-library rule, the context lines and the path finding. `config.mjs`
  calls its validation. Everything else reads it, so it goes first.
- **T2, applicability.** `applicableGates` adds the kind rows and `generated` with `openapi`.
- **T3, suggestions.** The knip merge, the Rust build step, the library publish steps with
  `cwd`, and the two new notes. T2 and T3 both wait for T1 only, and run in parallel.
- **T4, wiring.** The session context, `baton init` and `baton doctor`. It waits for T1-T3,
  because its black-box test needs `doctor` to report no gap on what `init` writes.

Docs tasks, all startable at once:
- **T5, the six kind profiles** and packing `kinds/`.
- **T6, test levels** in the common guide, the spec and plan templates, the plan, implement and
  review skills, and the tests reviewer.
- **T7, the brief and the init and spec skills.**
- **T8, the TypeScript and Rust Suggested steps, and the user docs.**

Then **T9** records baton's own kind and skips `dead-code` (Goal 11). It waits for T4, T5
(the profile its context line points to) and T7 (the brief that line names). Its skip reason
names the knip follow-up issue (#283, the owner's decision), which doesn't block it.

**Zero file sharing (owner's rule).** No file belongs to two tasks that can run at the same
time, not even as an additive touch:
- `cli/lib/detect.mjs` (exporting `manifests`): T1 only.
- `cli/lib/catalog.mjs` and `cli/test/gates.test.mjs`: T2 only.
- `cli/lib/suggest.mjs`: T3 only. Its new tests go in a new `cli/test/suggest-kinds.test.mjs`,
  so `cli/test/suggest.test.mjs` (403 lines) isn't pushed toward the size limit; T3 owns both.
- `cli/baton.mjs`, `cli/lib/git.mjs`, `cli/lib/context.mjs`: T4 only. The session-context tests
  go in a new `cli/test/context-kinds.test.mjs`, so `cli/test/features.test.mjs` (allowlisted
  at 898) isn't touched by anyone.
- `package.json` and `cli/test/package.test.mjs`: T5 only.
- `.baton/config.json`: T9 only. No other task changes baton's own config or its allowlist.

The spec, this plan and the `CONTEXT.md` terms merge together in PR #277, before any task. The
spec's Implementation status is ticked by the controller in one `docs(spec)` PR after the last
task merges, as #275 did for spec 3b.

### Runtime coupling (not only file ownership)
- **The docs tasks quote names and lines the CLI tasks produce.** The Contract lists every one.
  Both sides copy them from there, and the CLI tests pin them as literals, so T5-T8 can merge
  before T1-T4.
- **`cli/baton.mjs` must not grow.** It is allowlisted at exactly 1111 lines. T4 adds the
  `detectKind` call, the `deployables` key, the `Kind:` output line and the path finding, and
  moves `detectBaseBranch` (`cli/baton.mjs:237-242`, used only at `:212`) into `cli/lib/git.mjs`
  in a move-only first commit to make room. If that isn't enough, T4 moves another helper the
  same way; the allowlist entry never rises.
- **A departure from the spec amends the spec before the code that departs merges** (lesson
  candidate on PR #275). The spec file belongs to no task, so parallel tasks never share it: a
  task that has to change a spec text (a message, a command) stops and tells the controller,
  who amends `docs/specs/2026-12-03-kind-profiles.md` in its own `docs(spec)` PR, after an Opus
  and Codex decision round. The task's PR then cites that PR and merges after it.
- **Commands are checked at spec time.** `cargo build --locked`, `cargo publish --dry-run` and
  `npm pack --dry-run` were checked with `--help` during the spec review. knip and
  `cargo semver-checks` aren't installed here: T5 names `cargo semver-checks` only as an example
  and checks its spelling against its README; no task prescribes a knip flag (the step runs a
  repo recipe).

## Contract
Every name, message and line that more than one task uses. Each is owned by the task in
brackets; the others copy it exactly.

**`cli/lib/kinds.mjs` exports [T1]:**
- `KINDS`: `['web-app', 'node-service', 'rust-service', 'desktop-app', 'library', 'cli']`, in
  this order.
- `validateDeployables(config): string[]`.
- `detectKind(root: string): { kind: string, evidence: string } | null`.
- `libraryManifests(root: string, path: string): { npm: 'publishable' | 'private' | 'none', cargo: 'publishable' | 'private' | 'none' }`.
- `isPublishable(root: string, path: string): boolean`.
- `packageDirs(root: string): string[]` (sorted, repo-relative, POSIX).
- `kindContextLines({ config, pluginRoot, detected }): string[]`.
- `deployablePathFinding({ root, config }): string | null`.
- `detect.mjs` exports `manifests(root, name)` unchanged in behavior [T1].

**Existing functions whose behavior changes:**
- `applicableGates({ root, config }): { gate: string, why: string }[]` [T2], in catalog order,
  with the spec's Applicability rows. T4 consumes it unchanged in signature.
- `suggestFor(gates, { root, config, packageManager }): { steps, notes, byGate }` and
  `suggestValidate({ root, config, packageManager }): Step[]` [T3], unchanged in signature; a
  `config` with `deployables` gives the kind's steps and notes. T4 passes `deployables` in
  `init`'s config.

**Config problems [T1]** (exact, from spec Goal 1):
- `deployables must be an array`
- `deployables: only one deployable is supported (several deployables, a monorepo, aren't supported yet)`
- `deployables[0] must be an object`
- `deployables[0].<key>: unknown key (known: path, kind)`
- `deployables[0].<key>: required`
- `deployables[0].kind: unknown kind '<k>' (known: web-app, node-service, rust-service, desktop-app, library, cli)`
- `deployables[0].path: must be '.' or a repo-relative directory: segments joined by '/', none empty, '.' or '..', and no backslash`

**Detection evidence texts [T1]:** `tauri found`, `react found`, `<crate> found`,
`<package> found`, `binary target found`, `manifest without an app framework or binary`.

**Session context lines [T1 builds them, T4 prints them]:**
- `Kind: <kind> (path: <path>). Read its profile with the stack guides: <pluginRoot>/kinds/<kind>.md`
- `No recorded kind (detected <kind>: <evidence>): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).`

**Doctor finding [T1 text, T4 wiring]:** kind `deployables`, text
`deployables[0].path '<path>' is not a directory in this repo`.

**`init` output line [T4]:** `Kind: <kind> (<evidence>). The decision brief confirms it.`

**Applicability `why` [T2]:** `kind <kind>` for a gate the kind's rule makes apply;
`stack openapi enabled` for `generated`.

**Suggestions [T3]:**
- step `dead-code` (prefixed `ts-` with Rust present), gates `["dead-code", "unused-deps"]` or
  `["dead-code"]`, run `R(dead-code)`;
- step `build` (prefixed `rust-` with TypeScript present), gates `["build"]`, run `R(build)` or
  `cargo build --locked`;
- steps `pack` (`npm pack --dry-run`) and `package` (`cargo publish --dry-run`) with
  `"cwd": "<path>"` when the path isn't `.`;
- `RUST_DEAD_CODE_TEXT`:
  `Add 'dead-code' to the gates of the step that runs clippy with -D warnings, which fails on dead code.`
- `LIBRARY_PATH_TEXT` (a function of the candidates):
  `The library's own directory isn't recorded: set deployables[0].path to it (candidates: <dirs>).`,
  with `<dirs>` joined by `, `, or `none found`.

**Files and section names [T5, T6]:** `kinds/<kind>.md` with sections `## Layout`,
`## Test levels`, `## Gates`. The common guide's section is `## Tests`, with a `### Test levels`
subsection. Level names: `unit`, `integration`, `e2e`.

## Impact
Shared modules and a public interface (the config shape, ADR-0003):
- **Affected call paths:** `loadConfig` (every command) gains `validateDeployables`;
  `applicableGates` feeds `baton doctor`, `baton init` and the suggestions; `buildContext` runs
  on every session start.
- **Data:** no migration. A config without `deployables` loads and behaves as today, except
  `generated` with the `openapi` stack, which becomes a `doctor` gap by design.
- **Must stay green:** `cli/test/config.test.mjs`, `gates.test.mjs`, `suggest.test.mjs`,
  `init-cli.test.mjs`, `features.test.mjs` (session context without `deployables`),
  `verify-cli.test.mjs`, and `baton doctor` on baton's own repo (T9 closes its one new gap).
- **Rollout and rollback:** each task is one squash PR; reverting a CLI task leaves
  `deployables` either unvalidated (T1) or without effect (T2-T4). 0.8.0 ships after all nine.

## Dependency graph
```
T1 ──> T2 ──> T4 ──> T9
T1 ──> T3 ──> T4
T1 ──────────> T4
T5 ──> T9
T7 ──> T9
T6, T8 (independent)
```
Can start immediately in parallel: T1, T5, T6, T7, T8. Then T2 and T3 in parallel.

## Tasks

### T1: Kinds module and `deployables` validation  (#278)
- Priority: 1
- Depends on: none
- Owns: `cli/lib/kinds.mjs` (new), `cli/test/kinds.test.mjs` (new), `cli/lib/detect.mjs`,
  `cli/lib/config.mjs`, `cli/test/config.test.mjs`
- Touches (read-only or additive): none
- Interfaces:
  - Consumes: `manifests(root, name)` from `cli/lib/detect.mjs` (exported here)
  - Produces: every `kinds.mjs` export in the Contract, with its exact texts
- Acceptance:
  - [ ] `validateConfig` returns no problem for `deployables` absent, `[]`, and
        `[{ "path": ".", "kind": "cli" }]`, and each Contract problem text for its case.
  - [ ] `detectKind` follows the spec's Detection table, first match wins, and returns `null`
        with no manifest.
  - [ ] `libraryManifests` ignores an npm workspace root (`workspaces`) and a Cargo virtual root
        (`[workspace]`, no `[package]`), and counts a Cargo root with both.
  - [ ] `kindContextLines` reads no files; `deployablePathFinding` resolves symlinks and rejects
        a path outside the root.
  - [ ] `DEFAULT_CONFIG` has no `deployables` key.
- Tests first:
  - `validateDeployables reports each problem by its exact text` (unit), with `..`, `/abs`,
    `./x`, `x/`, `a//b`, `a/./b`, `a\b`, `""`, a missing key, an unknown key, an unknown kind
    and two entries
  - `kindContextLines prints the recorded kind, the detected trigger, or nothing` (unit)
  - `detectKind picks the first matching rule` (integration, filesystem), one case per row plus
    Tauri with React, a member crate's `src/main.rs`, `axum` with `rocket` (`axum found`), and
    no manifest
  - `libraryManifests and isPublishable classify private, publishable and workspace roots`
    (integration, filesystem)
  - `deployablePathFinding flags a missing path and a symlink out of the repo` (integration,
    filesystem)
  - `packageDirs lists package manifest directories sorted, without workspace roots`
    (integration, filesystem)
  - `validateConfig includes deployables problems` (unit, `config.test.mjs`)
- Notes: follow `presets.mjs`'s shape for problem lists. `validateConfig` reads no files; the
  path's existence is `deployablePathFinding`'s job.

### T2: Applicability by kind  (#284)
- Priority: 1
- Depends on: T1
- Owns: `cli/lib/catalog.mjs`, `cli/test/gates.test.mjs`
- Touches: none
- Interfaces:
  - Consumes: `isPublishable(root: string, path: string): boolean` from `cli/lib/kinds.mjs` (T1)
  - Produces: `applicableGates({ root, config }): { gate: string, why: string }[]`, unchanged in
    signature, with the spec's Applicability rows and the Contract `why` texts
- Acceptance:
  - [ ] For each kind, the applicable set matches the spec's Applicability table.
  - [ ] `build` applies to `library` and `cli` only with `typescript`, `rust` or
        `rust-tokio-postgres`; `publish` doesn't apply to a private library; `budget` never.
  - [ ] A gate that already applied keeps today's `why`.
  - [ ] With `deployables` absent or `[]`, the result equals today's apart from `generated`
        with `openapi`.
- Tests first (unit, except where marked; a case that reads temporary manifests is integration,
  filesystem):
  - `applicableGates adds each kind's gates`
  - `build applies to a library only with typescript or rust`
  - `publish skips a private library` (integration, filesystem)
  - `generated applies with the openapi stack and no kind`
  - `a config without deployables keeps today's gates`
- Notes: `catalog.mjs` must not import `suggest.mjs` or `gates.mjs` (no cycle).

### T3: Suggestions for the kind gates  (#285)
- Priority: 1
- Depends on: T1
- Owns: `cli/lib/suggest.mjs`, `cli/test/suggest.test.mjs`, `cli/test/suggest-kinds.test.mjs`
  (new)
- Touches: none
- Interfaces:
  - Consumes: `libraryManifests(root, path)` and `packageDirs(root)` from `cli/lib/kinds.mjs` (T1)
  - Produces: `RUST_DEAD_CODE_TEXT`, `LIBRARY_PATH_TEXT`, the steps in the Contract, and
    `suggestFor` / `suggestValidate` unchanged in signature
- Acceptance:
  - [ ] With `dead-code` and `unused-deps` wanted and `ts-dead-code` knip or unrecorded, one
        `dead-code` step covers both; otherwise `dead-code` alone; another `ts-dead-code` value
        gets the note rules.
  - [ ] A Rust repo with `lint` covered gets `RUST_DEAD_CODE_TEXT`; with `lint` skipped, the
        no-generic-command sentence; with a TypeScript knip step covering `dead-code`, no note.
  - [ ] `build` gets `R(build)` / `cargo build --locked` with Rust; a mixed repo gets
        `rust-build` before `ts-build`.
  - [ ] For `kind library`, `pack` and `package` follow `libraryManifests`, with `cwd` when the
        path isn't `.`; none when private; `LIBRARY_PATH_TEXT` with candidates when both are
        `'none'`, before the other note rules.
  - [ ] `suggest.test.mjs`'s existing cases pass unchanged.
- Tests first (unit, except the library cases, which read temporary manifests: integration,
  filesystem):
  - `knip covers dead-code and unused-deps in one step`
  - `dead-code alone when unused-deps is covered`
  - `another ts-dead-code value gets a note, not a knip step`
  - `rust dead-code note when lint is covered`
  - `no rust dead-code note when lint is skipped`
  - `no rust dead-code note when the knip step covers dead-code`
  - `rust build step with and without a runner`
  - `library pack and package steps carry cwd`
  - `no publish step for a private library`
  - `library path note lists candidate directories`
- Notes: Spec Suggestions section. If a check against a tool's docs changes a command, stop and tell
  the controller, whose `docs(spec)` PR amends the spec and merges before this one (Runtime
  coupling).

### T4: Wire kinds into the context, `init` and `doctor`  (#286)
- Priority: 1
- Depends on: T1, T2, T3
- Owns: `cli/lib/context.mjs`, `cli/baton.mjs`, `cli/lib/git.mjs`, `cli/test/init-cli.test.mjs`,
  `cli/test/context-kinds.test.mjs` (new)
- Touches: none
- Interfaces:
  - Consumes: `detectKind`, `kindContextLines`, `deployablePathFinding` from `cli/lib/kinds.mjs`
    (T1); `applicableGates` (T2); `suggestValidate` (T3)
  - Produces: the `init` output line and the `deployables` doctor finding (Contract)
- Acceptance:
  - [ ] `baton init` in a React repo writes `deployables` right after `stacks` with
        `web-app`, the kind's steps, and the `Kind:` line; `baton doctor` then reports no gate
        gap.
  - [ ] `baton init` in a repo with no manifest writes no `deployables`.
  - [ ] The session context prints the kind line after the preset lines, the trigger line for
        an absent key with a detection, and nothing for `[]`.
  - [ ] `baton doctor` prints the `deployables` finding for a missing path.
  - [ ] `cli/baton.mjs` stays at or under 1111 lines; the first commit only moves
        `detectBaseBranch` to `git.mjs`.
- Tests first (integration, the built CLI in a temporary repo):
  - `init records the detected kind and doctor reports no gap`
  - `init writes no deployables without a manifest`
  - `context prints the recorded kind line`
  - `context prints the trigger line when deployables is absent`
  - `context prints nothing for an empty deployables`
  - `doctor flags a deployables path that isn't a directory`
- Notes: the context reads detection through a try/catch like `safeDetect`.

### T5: The six kind profiles  (#279)
- Priority: 2
- Depends on: none
- Owns: `kinds/web-app.md`, `kinds/node-service.md`, `kinds/rust-service.md`,
  `kinds/desktop-app.md`, `kinds/library.md`, `kinds/cli.md` (all new), `package.json`,
  `cli/test/package.test.mjs`
- Touches: none
- Interfaces: none
- Acceptance:
  - [ ] Each profile opens with one line on what the kind is and which guides it reads with,
        then `## Layout`, `## Test levels`, `## Gates`, with the content of the spec's profile
        table, stack references conditional on the stack being enabled.
  - [ ] No profile restates a stack guide's Layout; each names it.
  - [ ] `package.json` `files` includes `kinds`; `package.test.mjs` checks `kinds/` is packed.
  - [ ] Each profile tells the user to check that the tests step really runs the integration
        suite (kinds with `integration-tests`).
- Tests first: `package files include kinds/` (integration, `npm pack --dry-run`), failing
  until `kinds/` exists and is in `files`
- Notes: keep each profile short (the three without a reference repo especially); name
  `cargo semver-checks` only as an example, spelled per its README.

### T6: Test levels in the guide, templates, skills and tests reviewer  (#280)
- Priority: 2
- Depends on: none
- Owns: `stacks/common.md`, `templates/spec.md`, `templates/plan.md`, `skills/plan/SKILL.md`,
  `skills/implement/SKILL.md`, `skills/review/SKILL.md`, `reviewers/tests.md`
- Touches: none
- Interfaces: none
- Acceptance:
  - [ ] `stacks/common.md` `## Tests` has `### Test levels` with the spec's three definitions,
        their gates, and "set by the boundary the test crosses, not by its folder".
  - [ ] `templates/spec.md`, `templates/plan.md` and `skills/plan/SKILL.md` step 5 carry the
        spec's texts; plan step 2 also places files by the kind profile's Layout.
  - [ ] `skills/implement/SKILL.md:57` and `skills/review/SKILL.md` name the kind profile.
  - [ ] `reviewers/tests.md` has the level check, a finding when an acceptance criterion relies
        on the level and a note otherwise.
  - [ ] `make plugin-validate` passes; evals `plan-approved-spec`, `implement-issue`,
        `review-pr` and `spec-new-feature` pass with `--case`.
- Tests first: `grep -q '^### Test levels' stacks/common.md` and
  `grep -q 'kind profile' skills/implement/SKILL.md` fail before the change and pass after; then
  the four eval cases, run before and after
- Notes: this plan's own Tests first lines already carry levels, as the new template asks.

### T7: Decision brief, init and spec skills  (#281)
- Priority: 2
- Depends on: none
- Owns: `templates/decision-brief.md`, `skills/init/SKILL.md`, `skills/spec/SKILL.md`
- Touches: none
- Interfaces: none
- Acceptance:
  - [ ] Brief step 1 settles the kind in the same question, showing the recorded kind and the
        current detection separately; step 3 doesn't ask it again; step 6 records
        `deployables`; "none of these" records `[]`; a recorded kind changes only on request.
  - [ ] The brief says the kind and the preset are separate records.
  - [ ] `skills/spec/SKILL.md` runs step 1's kind question and step 6 on the
        `No recorded kind` line (Contract text).
  - [ ] `skills/init/SKILL.md` asks the kind question even with no preset stack, reruns
        `baton doctor` after a changed kind, and checks that a tests step listing
        `integration-tests` runs that suite.
  - [ ] `make plugin-validate` passes; evals `preset-brief`, `preset-brief-new-stack`,
        `spec-new-feature` and `adoption` pass with `--case`.
- Tests first: `grep -q 'No recorded kind' skills/spec/SKILL.md` and
  `grep -q 'deployables' templates/decision-brief.md` fail before the change and pass after;
  then the four eval cases, run before and after
- Notes: `spec-new-feature` is run by both T6 and T7; whichever merges second reruns it.

### T8: Suggested steps and user docs  (#282)
- Priority: 2
- Depends on: none
- Owns: `stacks/typescript.md`, `stacks/rust.md`, `docs/configuration.md`, `README.md`
- Touches: none
- Interfaces: none
- Acceptance:
  - [ ] TypeScript Suggested steps names the knip merge beside the Biome one; Rust Suggested
        steps adds `build` to the recipe steps and describes `RUST_DEAD_CODE_TEXT` (Contract).
  - [ ] `docs/configuration.md` Key fields documents `deployables`, and a Kinds line lists the
        six kinds and `kinds/<kind>.md`.
  - [ ] `README.md:33` also names kind profiles.
  - [ ] `provenance.json`'s facts for `stacks/rust.md` and `stacks/typescript.md` still match
        (`make test` covers it).
- Tests first: `grep -q 'deployables' docs/configuration.md` and
  `grep -q 'which fails on dead code' stacks/rust.md` fail before the change and pass after; `make test` (provenance) before and after
- Notes: copy the Contract texts exactly.

### T9: Record baton's own kind  (#287)
- Priority: 2
- Depends on: T4, T5, T7 (the knip follow-up, #283, is named in the skip reason, not a blocker)
- Owns: `.baton/config.json`
- Touches: none
- Interfaces: none
- Acceptance:
  - [ ] `.baton/config.json` has `"deployables": [{ "path": ".", "kind": "cli" }]` and
        `gates.skip["dead-code"]` =
        `adoption pending: knip would be a new dependency, the owner's call (#283)`.
  - [ ] `baton doctor` reports no gate gap; `build` no longer applies (plain JS), and the
        `plugin` step keeps covering it.
  - [ ] The session context shows the `Kind: cli (path: .)` line.
- Tests first: `baton doctor` output before (the trigger line and, once T2 lands, the
  `dead-code` gap) and after
- Notes: no other change to baton's config.

## Coverage check
| Spec requirement | Task(s) |
|---|---|
| Goal 1 config problems | T1 |
| Goal 2 applicability | T2 |
| Goal 3 suggestions | T3 |
| Goal 4 `detectKind` | T1 |
| Goal 5 `baton init`, 1111 lines | T4 |
| Goal 6 session context | T1 (lines), T4 (printing) |
| Goal 7 doctor path finding | T1 (text), T4 (wiring) |
| Goal 8 profiles, packing | T5 |
| Goal 9 test levels | T6 |
| Goal 10 brief, spec, implement, review skills | T7, T6 |
| Goal 11 baton's own config | T9 |
| Private library and workspace roots | T1, T2, T3 |
| Failure mode: a `deployables` entry with a trailing slash path | T1: `validateDeployables reports each problem by its exact text` |
| Failure mode: a Tauri app that also depends on React | T1: `detectKind picks the first matching rule` |
| Failure mode: a mixed Rust and TypeScript repo where knip covers dead code | T3: `no rust dead-code note when the knip step covers dead-code` |
| Failure mode: a symlinked deployable path escaping the repo | T1: `deployablePathFinding flags a missing path and a symlink out of the repo` |
| Failure mode: a config with `deployables: []` on a repo with a detectable kind | T4: `context prints nothing for an empty deployables` |
