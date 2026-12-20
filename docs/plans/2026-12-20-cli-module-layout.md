# CLI module layout — Implementation Plan

- Spec: issue #362 (the issue is the spec; its layout is recorded as ADR-0006 by T1)
- Date: 2026-12-20
- Status: in backlog (#363-#375)

## Overview
One task per step of #362, each one PR and behavior-preserving: command names, options, output
(text and `--json`), exit codes and the entry path `cli/baton.mjs` stay as they are, no dependency
is added, and every commit only moves code or only changes it (`stacks/common.md`). A move commit
may also edit the import and export lines the move needs, nothing else. Commit type is `refactor:`
(`test:` for T12 and T13, which only touch tests).

T1 lands the guard first: a test over the import graph under `cli/` and a test that no
`cli/lib/` module does terminal I/O. Both start with exception lists for today's offenders, which
only shrink: each task that fixes an offender deletes its entry, and T11 leaves both lists empty.

The library is untangled before commands move (T2-T5), so the command modules import from their
final homes. T2 and T4 share no file and run in parallel; T3 edits `config.mjs` after T2 and the
import lines of `cli/baton.mjs` and `features.test.mjs` after T4; T5 touches most importers, so it
runs last of the four. T6-T11 each cut a group of commands out of `cli/baton.mjs`, so they run in
order. T12 and T13 split test files that no other task touches after T11, and run together.

Layout (ADR-0006): `cli/baton.mjs` keeps the usage text, the command table, `main()` and the
top-level error handler. `cli/commands/<group>.mjs` holds one module per group of the usage text
(setup, backlog, execution, handoff, integration, maintenance) plus `shared.mjs` for argument
parsing and printing helpers used by two or more groups. `cli/lib/` stays flat: logic only, no
terminal I/O, no exit codes, never importing `cli/commands/`.

## Contract
- Every command's text output, `--json` shape, stderr text and exit code are unchanged. The
  spawned-CLI tests (`*-cli.test.mjs`, `features.test.mjs`, `git-guard.test.mjs`, `init-cli`,
  `doctor-deployables`, `context-kinds`, `top-level-errors`) pass without changes to what they
  assert. Moving a test between files (T12, T13) keeps its name and body.
- `cli/commands/shared.mjs` (T6) is the one home for `opts`, `issueArg`, `requireConfig`,
  `branchWithoutConfig`, `currentTask`, `print` and `PLUGIN_ROOT`; later command modules import
  from it, and add to it only what two or more command modules need.

## Impact (risky changes only: schema, auth/permissions, public API, shared modules)
- Affected call paths / consumers: every command in `cli/baton.mjs`; every importer of
  `config.mjs`, `tasks.mjs`, `gates.mjs`, `detect.mjs`, `git.mjs`, `util.mjs`,
  `worktree-clean.mjs`, `structure.mjs`, `verify.mjs`; `hooks/` scripts do not import `cli/lib/`
  and are out of scope. The package ships `cli/` whole (`package.json` `files`), so new folders
  are packed without a change there.
- Data and migrations: none. `.baton/config.json` changes only in `structure.allowlist`
  (entries lowered or removed as `baton structure` prints).
- Tests and downstream checks that must stay green: the whole `make test` suite, `baton verify`,
  `npm pack --dry-run`, `package.test.mjs`.
- Rollout and rollback: one squash commit per task; reverting one restores the previous layout,
  later tasks revert in reverse order.

## Dependency graph
```
T1 ──> T2 ──┐
T1 ──> T4 ──┴──> T3 ──> T5 ──> T6 ──> T7 ──> T8 ──> T9 ──> T10 ──> T11 ──> T12
                                                                        └──> T13
```
Can start immediately: T1. After T1: T2 and T4 in parallel. After T11: T12 and T13 in parallel.

## Tasks

### T1: Import-graph and terminal-I/O tests, and ADR-0006 for the CLI layout  (#363)
- Priority: 1
- Depends on: none
- Owns: `cli/test/imports.test.mjs` (new), `docs/adr/0006-cli-module-layout.md` (new)
- Touches (read-only or additive): none
- Interfaces:
  - Produces: in `cli/test/imports.test.mjs`, `KNOWN_CYCLES` (array of cycles, each an array of
    `cli/`-relative paths) and `KNOWN_LIB_IO` (array of `cli/lib/` paths) as the shrinking
    exception lists later tasks edit
- Acceptance:
  - [ ] the test reads every `.mjs` under `cli/` except `cli/test/`, follows relative static
        `import`/`export ... from` specifiers, and fails on any cycle not in `KNOWN_CYCLES`
  - [ ] it fails when a file under `cli/lib/` imports one under `cli/commands/` (proved with an
        in-memory graph, since `cli/commands/` doesn't exist yet)
  - [ ] it fails when a file under `cli/lib/` mentions `process.stdout`, `process.stderr`,
        `console.`, `process.exit` or `process.exitCode` and is not in `KNOWN_LIB_IO`; today's
        list is `cli/lib/structure.mjs`, `cli/lib/util.mjs`, `cli/lib/verify.mjs`
  - [ ] it fails when an entry of either list no longer applies (stale exception)
  - [ ] `KNOWN_CYCLES` holds exactly `cli/lib/config.mjs` ↔ `cli/lib/presets.mjs`
  - [ ] `docs/adr/0006-cli-module-layout.md` follows `templates/adr.md`, Status accepted,
        Deciders Arnold Gandarillas, records the #362 layout and the rejected options
        (one file; grouping `cli/lib/` into folders now), and links #362
- Tests first: `find_cycles_reports_a_two_module_cycle` (unit), `lib_importing_commands_fails`
  (unit), `cli_import_graph_has_no_unlisted_cycles` (unit), `lib_modules_do_no_terminal_io`
  (unit), `exception_lists_have_no_stale_entries` (unit)
- Notes: zero dependencies; parse specifiers with a regex over `import`/`export` statements
  (multi-line imports included). Keep helpers inside the test file.

### T2: Move KNOWN_STACKS to cli/lib/stacks.mjs  (#364)
- Priority: 2
- Depends on: T1
- Owns: `cli/lib/stacks.mjs` (new), `cli/lib/config.mjs`, `cli/lib/presets.mjs`,
  `cli/test/imports.test.mjs`
- Touches (read-only or additive): test files that import `KNOWN_STACKS` (import line only)
- Interfaces:
  - Consumes: `KNOWN_CYCLES` from `cli/test/imports.test.mjs` (T1)
  - Produces: `KNOWN_STACKS` exported from `cli/lib/stacks.mjs`; `config.mjs` no longer exports it
- Acceptance:
  - [ ] `presets.mjs` imports nothing from `config.mjs`; `KNOWN_CYCLES` is empty
  - [ ] every importer of `KNOWN_STACKS` imports it from `stacks.mjs`; no re-export from `config.mjs`
  - [ ] `baton verify` passes
- Tests first: remove the `config.mjs` ↔ `presets.mjs` entry from `KNOWN_CYCLES` first and see
  `exception_lists_have_no_stale_entries` stay green and `cli_import_graph_has_no_unlisted_cycles` fail;
  the move makes it pass
- Notes: move-only commit (plus the imports), then the test-list change.

### T3: Move reviewer selection and STACK_PATHS to cli/lib/reviewers.mjs  (#366)
- Priority: 2
- Depends on: T2, T4
- Owns: `cli/lib/reviewers.mjs` (new), `cli/lib/config.mjs`
- Touches (read-only or additive): `cli/baton.mjs` and `cli/test/features.test.mjs` (import
  lines only), other importers of the moved names (import lines only)
- Interfaces:
  - Produces: `STACK_PATHS`, `STACK_REVIEWERS`, `reviewersFor(...)`, `reviewerFocus(...)` exported
    from `cli/lib/reviewers.mjs` with today's signatures; `config.mjs` no longer exports them
- Acceptance:
  - [ ] `config.mjs` holds config loading, defaults and validation only; the four names live in
        `reviewers.mjs` and every importer imports them from there
  - [ ] `baton reviewers --json` output is unchanged (existing tests)
  - [ ] the import-graph test passes with `KNOWN_CYCLES` empty; `baton verify` passes
- Tests first: the existing `reviewersFor`/`reviewerFocus` tests, re-pointed at `reviewers.mjs`
  (they fail until the move lands)
- Notes: if `config.mjs` itself uses a moved name, it imports it from `reviewers.mjs`; that
  must not create a cycle.

### T4: Split tasks.mjs into tasks, claims, pull-request and release modules  (#365)
- Priority: 2
- Depends on: T1
- Owns: `cli/lib/tasks.mjs`, `cli/lib/claims.mjs` (new), `cli/lib/pull-request.mjs` (new),
  `cli/lib/release.mjs` (new), `cli/test/tasks.test.mjs` and per-module test files split from
  it (new: `claims.test.mjs`, `pull-request.test.mjs`, `release.test.mjs`)
- Touches (read-only or additive): import lines only in `cli/baton.mjs`,
  `cli/lib/providers/github.mjs`, `cli/lib/handoff.mjs`, `cli/test/features.test.mjs`,
  `cli/test/github-provider*.test.mjs`, `cli/test/helpers/provider-fixture.mjs`
- Interfaces:
  - Produces: `tasks.mjs`: backlog logic (`labelNames`, `parseDependencies`, `rankClaimable`,
    `statusOf`, `unblockable` and their helpers); `claims.mjs`: `activeClaim`, `claimComment`,
    `releaseComment`; `pull-request.mjs`: `prBody`, `reviewState`; `release.mjs`:
    `changelogGuard`, `overrideFindings`, `RELEASE_FILES`, `releaseEnabledIn`,
    `releaseFindings`. Same signatures as today.
- Acceptance:
  - [ ] each export lives in exactly one of the four modules, as listed; no re-exports
  - [ ] `providers/github.mjs` imports claim markers from `claims.mjs`
  - [ ] no new cycle (import-graph test); `baton verify` passes
- Tests first: existing `tasks.test.mjs` cases re-pointed (and moved) to the module they cover;
  they fail on the import until the split lands
- Notes: one move-only commit per new module is easiest to review. Helpers used by two modules
  stay where most callers are and are imported by the other.

### T5: Move the stray helpers, drop re-exports, fix CONTEXT.md  (#367)
- Priority: 2
- Depends on: T3
- Owns: `cli/lib/detect.mjs`, `cli/lib/files.mjs` (new), `cli/lib/worktree-clean.mjs`,
  `cli/lib/git.mjs`, `cli/lib/gates.mjs`, `cli/lib/util.mjs`, `CONTEXT.md`
- Touches (read-only or additive): import lines only in `cli/baton.mjs`, `cli/lib/*.mjs`,
  `cli/lib/providers/github.mjs` and `cli/test/*.mjs`
- Interfaces:
  - Produces: `read(path)`, `readJson(path)` in `cli/lib/files.mjs`; `fetchRemote(args, { cwd })`
    in `cli/lib/git.mjs`; `oneLine(text)` in `cli/lib/util.mjs`; `fromGithub(lookup, opts)` in
    `cli/lib/providers/github.mjs`; `gates.mjs` exports only what it defines; `git.mjs` no
    longer exports `join`
- Acceptance:
  - [ ] `detect.mjs` no longer exports `read`/`readJson`; `worktree-clean.mjs` no longer exports
        `fetchRemote`, `oneLine`, `fromGithub`
  - [ ] no `export ... from` re-export remains in `gates.mjs` or `git.mjs`; importers import
        from `catalog.mjs`, `suggest.mjs` and `node:path`
  - [ ] `CONTEXT.md` names `cli/lib/catalog.mjs` as the gate catalog's home
  - [ ] no new cycle; `baton verify` passes
- Tests first: the existing tests of the moved helpers (`worktree-fetch.test.mjs`,
  `detect.test.mjs`, `gates.test.mjs`) re-pointed at the new homes
- Notes: `grep -rn "export .* from" cli/lib` comes back empty.

### T6: cli/commands/shared.mjs and setup.mjs (init, labels, config, context, hooks)  (#368)
- Priority: 2
- Depends on: T5
- Owns: `cli/commands/shared.mjs` (new), `cli/commands/setup.mjs` (new), `cli/baton.mjs`,
  `cli/lib/util.mjs` (`print` moves out)
- Touches (read-only or additive): `cli/test/package.test.mjs` (add `under('cli/commands/')`),
  `.baton/config.json` (lower the `cli/baton.mjs` allowlist entry as `baton structure` prints)
- Interfaces:
  - Produces: `opts(argv, options)`, `issueArg(positionals, i)`, `requireConfig()`,
    `branchWithoutConfig({ root, top })`, `currentTask(config)`, `print(obj, { json })`,
    `PLUGIN_ROOT` from `cli/commands/shared.mjs`; `init`, `labels`, `showConfig`, `context`,
    `hooks` (each `(argv) => void`) from `cli/commands/setup.mjs`
- Acceptance:
  - [ ] `cli/baton.mjs` imports the five setup commands from `setup.mjs`; their code is gone from it
  - [ ] `PLUGIN_ROOT` still resolves to the package root (`../..` from `cli/commands/`)
  - [ ] `print` lives in `shared.mjs`; `util.mjs` no longer writes to stdout (its `KNOWN_LIB_IO`
        entry stays only if `runShell` still mentions `process.stderr`; T10 removes it)
  - [ ] the packed files include `cli/commands/`; `baton verify` passes
- Tests first: `package files include every path the CLI reads at runtime` with the new
  `under('cli/commands/')` line (fails until the folder exists)

### T7: cli/commands/backlog.mjs (list, next, show, create, status-set, unblock)  (#369)
- Priority: 2
- Depends on: T6
- Owns: `cli/commands/backlog.mjs` (new), `cli/baton.mjs`, `cli/commands/shared.mjs`
- Touches (read-only or additive): `.baton/config.json` (allowlist entry lowered)
- Interfaces:
  - Consumes: `opts`, `issueArg`, `requireConfig`, `print` from `cli/commands/shared.mjs` (T6)
  - Produces: `list`, `next`, `show`, `create`, `statusSet`, `unblock` from
    `cli/commands/backlog.mjs`; `summarize(t, labelsCfg)` and `table(rows)` in `shared.mjs` if
    `handoff` or `status` still uses them
- Acceptance:
  - [ ] the six commands' code is gone from `cli/baton.mjs`; output unchanged (existing tests)
  - [ ] `baton verify` passes

### T8: cli/commands/execution.mjs, with worktree helpers in cli/lib/worktrees.mjs returning data  (#370)
- Priority: 2
- Depends on: T7
- Owns: `cli/commands/execution.mjs` (new), `cli/lib/worktrees.mjs` (new), `cli/baton.mjs`,
  `cli/commands/shared.mjs`, `cli/test/worktrees.test.mjs` (new)
- Touches (read-only or additive): `.baton/config.json` (allowlist entry lowered)
- Interfaces:
  - Produces: `claim`, `release`, `start`, `worktree`, `status` from `cli/commands/execution.mjs`;
    in `cli/lib/worktrees.mjs`: `pruneStale(root, w)`, `removeWorktree(root, w, { force })`,
    `createWorktree(root, config, branch): { path, created, warnings: string[] }`,
    `cleanWorktrees(root, config, values)` returning its rows plus `warnings: string[]` instead
    of writing; `runValidation(config, top, opts)` in `shared.mjs` (used by `start` now and by
    `verify`/`done` in T10)
- Acceptance:
  - [ ] nothing in `cli/lib/worktrees.mjs` writes to the terminal; the command writes each
        returned warning to stderr as `warning: <text>\n`, in the same order and at the same
        point as today
  - [ ] `worktree-cli.test.mjs`, `worktree-fetch.test.mjs`, `worktree-guard.test.mjs` pass unchanged
  - [ ] `baton verify` passes
- Tests first: `create_worktree_returns_fetch_warning` (unit, a repo whose remote can't be
  fetched), `create_worktree_returns_exclude_warning` (unit)
- Notes: first commit moves the helpers as they are (move-only), second changes them to return
  warnings (change-only).

### T9: cli/commands/handoff.mjs  (#371)
- Priority: 2
- Depends on: T8
- Owns: `cli/commands/handoff.mjs` (new), `cli/baton.mjs`, `cli/commands/shared.mjs`
- Touches (read-only or additive): `.baton/config.json` (allowlist entry lowered)
- Interfaces:
  - Produces: `handoff(argv)` from `cli/commands/handoff.mjs`, with `GITHUB_LIST_LIMIT`,
    `readSpec`, `canonicalSpec` moved alongside
- Acceptance:
  - [ ] `handoff-cli.test.mjs` and `handoff.test.mjs` pass unchanged; `baton verify` passes

### T10: cli/commands/integration.mjs (verify, structure, reviewers, done), with donePreflight()  (#372)
- Priority: 2
- Depends on: T9
- Owns: `cli/commands/integration.mjs` (new), `cli/baton.mjs`, `cli/commands/shared.mjs`,
  `cli/lib/pull-request.mjs`, `cli/lib/structure.mjs`, `cli/lib/verify.mjs`, `cli/lib/util.mjs`
  (`runShell`), `cli/test/imports.test.mjs`, `cli/test/pull-request.test.mjs`,
  `cli/test/structure.test.mjs`, `cli/test/verify-select.test.mjs`
- Touches (read-only or additive): `.baton/config.json` (allowlist entry lowered)
- Interfaces:
  - Consumes: `prBody`, `reviewState` from `cli/lib/pull-request.mjs` (T4); `changelogGuard`,
    `overrideFindings`, `releaseEnabledIn` from `cli/lib/release.mjs` (T4)
  - Produces: `verify`, `structure`, `reviewers`, `done` from `cli/commands/integration.mjs`;
    `donePreflight({ config, top, body, draft, skipReview }): { body, releaseEnabled, warnings: string[] }`
    and `checkOverrides(body, releaseEnabled)` in `cli/lib/pull-request.mjs`, throwing the same
    `BatonError`s as today; `runStructure(...)` returning `{ ok, text, json }` instead of
    writing; `runStage`/`runSetup` taking an `onLine(text)` reporter for step progress and
    `runShell` taking the child's stdout target from its caller
- Acceptance:
  - [ ] `done` runs the same gates in the same order with the same messages; its gates are
        unit-tested through `donePreflight` (changelog gate, review gate, skip-review text,
        override gate, unresolvable base warning)
  - [ ] `structure.mjs`, `verify.mjs` and `util.mjs` mention no `process.stdout`/`process.stderr`;
        their `KNOWN_LIB_IO` entries are removed
  - [ ] `verify-cli`, `structure-cli`, `git-guard` and `features` CLI tests pass unchanged;
        `baton verify` passes
- Tests first: `done_preflight_refuses_changelog_edit_when_release_enabled`,
  `done_preflight_requires_reviewed_at_head`, `done_preflight_appends_skip_review_reason`,
  `done_preflight_refuses_override_marker`, `done_preflight_warns_without_base` (unit);
  `run_structure_returns_text_and_json` (unit); `run_stage_reports_progress_through_callback` (unit)
- Notes: move-only commit for the commands first; then one change-only commit per lib module.

### T11: cli/commands/maintenance.mjs (doctor, upstream), doctorFindings() in cli/lib/doctor.mjs; cli/baton.mjs off the allowlist  (#373)
- Priority: 2
- Depends on: T10
- Owns: `cli/commands/maintenance.mjs` (new), `cli/lib/doctor.mjs` (new), `cli/baton.mjs`,
  `cli/commands/shared.mjs`, `cli/test/doctor.test.mjs` (new), `cli/test/imports.test.mjs`,
  `.baton/config.json` (remove the `cli/baton.mjs` allowlist entry)
- Interfaces:
  - Produces: `doctor`, `upstream` from `cli/commands/maintenance.mjs`;
    `doctorFindings({ loaded, pluginRoot }): { kind: string, message: string }[]` in
    `cli/lib/doctor.mjs`, same findings in the same order as today
- Acceptance:
  - [ ] `cli/baton.mjs` is under 200 lines: usage, command table, `main()`, error handler only
  - [ ] `cli/baton.mjs` is not in `structure.allowlist`; `baton structure` passes
  - [ ] `KNOWN_CYCLES` and `KNOWN_LIB_IO` are empty and the test asserts they stay empty
  - [ ] `doctor-deployables`, the doctor cases in `features.test.mjs` and `git-guard.test.mjs`
        pass unchanged; `baton verify` passes
- Tests first: `doctor_findings_reports_missing_config` (unit),
  `doctor_findings_reports_tool_not_on_path` (unit), `baton_entry_is_under_200_lines` (unit)

### T12: Split features.test.mjs into per-module tests  (#374)
- Priority: 3
- Depends on: T11
- Owns: `cli/test/features.test.mjs` (deleted), new test files named after the module or
  command they cover (not `worktree-*`), and existing test files of those modules (appended)
- Touches (read-only or additive): `.baton/config.json` (remove the `features.test.mjs` entry)
- Interfaces: none
- Acceptance:
  - [ ] every test in `features.test.mjs` exists once in its new file with the same name and
        body; the total test count of `npm test` is unchanged
  - [ ] no new or grown file passes 500 lines; `features.test.mjs` is gone from the allowlist
  - [ ] `baton verify` passes
- Tests first: none new (move-only); compare `npm test` counts before and after

### T13: Split worktree-cli.test.mjs by subcommand  (#375)
- Priority: 3
- Depends on: T11
- Owns: `cli/test/worktree-cli.test.mjs` (deleted), new `cli/test/worktree-<subcommand>-cli.test.mjs`
  files, `cli/test/helpers/worktree-fixture.mjs` (new, shared setup moved from the old file)
- Touches (read-only or additive): `.baton/config.json` (remove the `worktree-cli.test.mjs` entry)
- Interfaces: none
- Acceptance:
  - [ ] every test in `worktree-cli.test.mjs` exists once in a subcommand file with the same
        name and body; the total test count of `npm test` is unchanged
  - [ ] every new file is under 500 lines; `worktree-cli.test.mjs` is gone from the allowlist
  - [ ] `baton verify` passes
- Tests first: none new (move-only); compare `npm test` counts before and after

## Coverage check
| Spec requirement | Task(s) |
|---|---|
| `cli/baton.mjs` under 200 lines, off the allowlist | T6-T11 (T11 asserts) |
| No import cycles; `cli/lib/` never imports `cli/commands/`, enforced by a test | T1, T2 |
| No `cli/lib/` module writes to stdout/stderr or sets the exit code | T1, T6, T8, T10, T11 |
| Commands, options, output, exit codes, entry path unchanged | every task (spawned-CLI tests unchanged) |
| Move-only or change-only PRs; `baton verify` passes on each | every task |
| Problem 2: tasks.mjs split | T4 |
| Problem 3: stack and reviewer catalog out of config.mjs | T2, T3 |
| Problem 5: stray helpers, re-exports, CONTEXT.md | T5 |
| Problem 7: oversized test files | T12, T13 (`git-guard.test.mjs` and `release-templates.test.mjs` stay allowlisted: #362 has no step for them) |
| ADR for the layout | T1 |
| Failure mode: a `cli/commands/` module computes `PLUGIN_ROOT` one level too shallow | T6: `package files include every path the CLI reads at runtime`, plus doctor/upstream CLI tests |
| Failure mode: a moved warning is printed in a different order or not at all | T8: `create_worktree_returns_fetch_warning` |
| Failure mode: `done` gate order changes so a different error wins | T10: `done_preflight_*` |
| Failure mode: a stale exception list hides a regression | T1: `exception_lists_have_no_stale_entries` |
| Failure mode: a test is lost in a split | T12, T13: test count unchanged |
