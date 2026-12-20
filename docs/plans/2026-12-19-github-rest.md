# GitHub over REST — Implementation Plan

- Spec: docs/specs/2026-12-19-github-rest.md
- Date: 2026-12-19
- Status: done (#344-#346 merged: PRs #348, #350, #351)

## Overview
There are three tasks, one per surface. T1 moves the CLI to REST. It goes first because `baton start` and
`baton done` stop failing in cloud sessions only once it merges, and T2 and T3 then run through
them. T2 (skill and template text) and T3 (docs) share no files and run in parallel after T1.
T1 owns `cli/lib/context.mjs` for the rule line, so #210 (same file) runs after T1.

## Contract
- The spec's "Skill command mapping" table is the one list of REST commands. T2 writes the
  skill text from it, and T3 copies it into docs/github.md. Neither invents a command outside it.
  A missing row is a question to the controller, who amends the spec first.
- The session-context rule line is the spec's text, owned by T1. T3 quotes it without changing it.
- `pullRequestStatus(pr)` is new in T1. Nothing else consumes it.

## Impact (risky changes only: schema, auth/permissions, public API, shared modules)
- Affected call paths / consumers: every `GithubProvider` caller in `cli/baton.mjs` (`list`,
  `next`, `show`, `unblock`, `start`, `done`, `handoff`, `labels`, `release`) and
  `cli/lib/worktree-clean.mjs`.
- Data and migrations: none.
- Tests and downstream checks that must stay green: `handoff-cli`, `worktree-cli`, `verify-cli`,
  `tasks`, `context` tests; `baton verify`.
- Rollout and rollback: one squash commit for T1. Reverting it restores porcelain.

## Dependency graph
```
T1 ──> T2
T1 ──> T3
```
Can start immediately: T1. After T1 merges: T2 and T3 in parallel.

## Tasks

### T1: The GitHub provider and the CLI call GitHub over REST  (#344)
- Priority: 1
- Depends on: none
- Owns: `cli/lib/providers/github.mjs`, `cli/test/github-provider.test.mjs` (new),
  `cli/test/handoff-cli.test.mjs`, `cli/test/worktree-cli.test.mjs`, `cli/test/verify-cli.test.mjs`
- Touches (additive only): `cli/baton.mjs` (`handoff` asks `pullRequestStatus` for linked PRs),
  `cli/lib/context.mjs` (`ALWAYS_RULES` line) and the context test that checks the rules
- Interfaces:
  - Produces: `GithubProvider` methods and REST calls as in the spec's Interfaces table, with the
    same return shapes (spec Domain model); `pullRequestStatus(pr: { number, headRefOid }): { reviewDecision: string|null, statusCheckRollup: object[] }`;
    constructor option `{ gh?: (args: string[], opts?: { input?: string, allowFail?: boolean }) => { code, stdout, stderr } }` for tests
- Acceptance:
  - [ ] every spec Interfaces row is implemented with the listed REST call, and nothing in
        `cli/baton.mjs` or `cli/lib/**` runs `gh` with a first argument other than `api`
  - [ ] the fake `gh` in the three CLI test files answers REST paths and exits 1 on any other
        subcommand; the existing scenarios pass unchanged in what they assert about output
  - [ ] `baton handoff --json` output is unchanged for the same data; `pullRequestStatus` is
        called only for PRs linked to an open task
  - [ ] the session context includes the spec's GitHub rule line
  - [ ] in this cloud session, `baton next`, `baton show <n>` and `baton handoff` succeed
- Tests first: `provider_maps_issue_fields`, `provider_list_pages_until_limit`,
  `provider_list_drops_pull_requests`, `provider_list_resolves_me`,
  `provider_edit_ignores_404_on_label_removal`, `provider_ensure_labels_patches_on_422`,
  `provider_uses_tasks_repo`, `provider_encodes_branch_in_head`,
  `provider_get_rejects_pull_request_number`, `review_decision_rules`,
  `status_rollup_shape`, `cli_sources_have_no_gh_porcelain` (unit);
  `handoff_gh_call_count` (integration, replaces `handoff_two_gh_calls`)
- Notes: keep `run()` from `cli/lib/util.mjs`, sending JSON bodies through `--input -` and
  `input`. Use `per_page=100&page=N`, never `--paginate`. The fixture issue and PR builders in
  the CLI tests change to REST JSON (`html_url`, `head.ref`, `user.login`, lowercase `state`).

### T2: Skills and templates call GitHub over REST  (#345)
- Priority: 1
- Depends on: T1
- Owns: `skills/backlog/SKILL.md`, `skills/init/SKILL.md`, `skills/integrate/SKILL.md`,
  `skills/plan/SKILL.md`, `skills/release/SKILL.md`, `skills/release/failures.md`,
  `skills/review/SKILL.md`, `skills/spec/SKILL.md`, `templates/release/release.yml`,
  `.github/workflows/release.yml` (its comment line only, kept identical to the template),
  `cli/test/github-text.test.mjs` (new), `tests/skills/github-rest.md` (new scenario record)
- Interfaces: none (skill text)
- Acceptance:
  - [ ] each porcelain command in the owned files becomes its row in the spec's mapping table,
        with no other change to the step it sits in
  - [ ] `cli/test/github-text.test.mjs` fails on a `gh <subcommand>` other than `api` in
        `skills/**/*.md` or `templates/**` (except `gh auth login`), and passes after the change
  - [ ] red/green scenarios recorded in `tests/skills/github-rest.md`: integrate (merge),
        release (find the release PR and its latest run), backlog (PR state by branch), init
        (preconditions). Red runs the old text in this cloud session, green the new
  - [ ] word count per skill stays within 10% of before (`wc -w`)
- Tests first: `shipped_text_has_no_gh_porcelain` (unit)
- Notes: load `.claude/skills/writing-skills`. The controller runs the red/green subagents. No
  router or description change, so `make evals` doesn't apply.

### T3: docs/github.md documents GitHub access over REST  (#346)
- Priority: 2
- Depends on: T1
- Owns: `docs/github.md` (new); `README.md` and `docs/configuration.md` (one link each: README's
  requirements, configuration's `tasks.repo`)
- Interfaces: none (docs)
- Acceptance:
  - [ ] docs/github.md covers: the rule and why (GraphQL refused in cloud sessions), the mapping
        table copied from the spec, repo resolution (`tasks.repo`, `{owner}`/`{repo}`),
        pagination, the `reviewDecision` difference, authentication locally (`gh auth login`),
        in CI (`GH_TOKEN`) and in Claude Code cloud sessions (the GitHub connection and the
        Claude GitHub App; no token in the repo), and the MCP FAQ
  - [ ] every command in it was run once in this cloud session with read-only arguments, or is
        a write marked as not run
- Tests first: none (docs). The doc's commands are checked by running them.
- Notes: the #265 docs/configuration.md change may land first; rebase. The configuration line is a link only.

## Coverage check
| Spec requirement | Task(s) |
|---|---|
| Goal 1 CLI on REST | T1: `cli_sources_have_no_gh_porcelain`, fake gh fails non-api |
| Goal 2 same shapes | T1: `provider_maps_issue_fields`, existing CLI scenarios |
| Goal 3 skills and templates | T2: `shipped_text_has_no_gh_porcelain` |
| Goal 4 docs | T3 |
| Goal 5 context rule | T1 |
| Failure mode: a PR number passed as a task | T1: `provider_get_rejects_pull_request_number` |
| Failure mode: more than 100 open issues | T1: `provider_list_pages_until_limit` |
| Failure mode: branch name with `/` | T1: `provider_encodes_branch_in_head` |
| Failure mode: removing a label the issue doesn't have | T1: `provider_edit_ignores_404_on_label_removal` |
| Failure mode: `baton labels` re-run | T1: `provider_ensure_labels_patches_on_422` |
