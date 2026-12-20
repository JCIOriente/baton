---
name: plan
description: Use when an approved spec exists in a baton repo and has no implementation plan yet, or when the user asks to break work into tasks.
argument-hint: "[spec path]"
---

# Plan

Turn an approved spec into tasks that different people or agent sessions can take on
**in parallel without stepping on each other**. The plan is the contract between the spec and the
backlog.

Assume whoever implements a task is skilled but has zero context. They read the issue, the
spec and the stack guides, and nothing else.

## Steps

1. Read the spec and the relevant code. If the spec has gaps, go back to `baton:spec`. Don't
   paper over gaps in the plan.
2. **Cut tasks along file and module boundaries.** Each task should:
   - place new files by the stack guide's Layout and the kind profile's Layout
   - deliver one testable increment (a vertical slice is better than a layer)
   - fit in one focused session, roughly 1-4 hours of human work
   - own a declared set of files/modules. Two tasks that can run at the same time must not
     own the same file. Shared foundations (schema, shared types, permission definitions)
     become their own task that others depend on.
   - Check the line counts of the files it will grow (`wc -l`, or `baton structure --json`
     for files already over). A task that would push a file past `structure.maxLines`
     includes the split as its first, move-only commit and lists the new sibling files in
     Owns. `structure.allowlist` entries are exempt from ownership (two tasks may each lower
     or drop their own); resolve a merge conflict there by rerunning `baton structure` and
     taking its numbers.
   - **Contract first:** when frontend and backend work (or two services) happen in parallel,
     the API contract is its own first task. It produces the OpenAPI document (see the
     `openapi` guide). Consumer and provider tasks both depend on it and build against it,
     with mocks generated from the spec, instead of waiting on each other.
   - **Recorded choices first:** from the "Recorded choices" block in `<baton>`, list the
     entries for `tools`, `ci` and the presets covering the stacks this spec touches that the
     repo doesn't apply yet. Applied means the repo already shows it: a library is in a
     manifest; a tool has its config file and a `validate` step covering its gate; CI has a
     workflow that runs `baton verify --stage ci`; the commit hook has a commit-stage step and
     `baton hooks install`; `tools.coverage: report` has the step covering `unit-tests` run
     in the runner's coverage form from the Gate tools table (e.g. `vitest run --coverage`,
     with its provider a dependency), never a separate coverage step or a threshold. The
     plan's first tasks apply the rest: dependencies through `baton:deps`, tool configs,
     `validate` steps, the CI workflow when `ci.enabled`, and a commit-stage step plus
     `baton hooks install` when `commit-hook` is `on`. Later tasks depend on them. A preset for a stack this spec doesn't touch waits for the spec that does.
3. **Make dependencies explicit.** A task depends on another only if it truly can't start
   before that one merges. Maximize what can run in parallel.
4. **Write acceptance criteria as checks**, e.g. "`POST /orgs` with a non-admin token returns
   403". Avoid criteria like "permissions work".
5. **Name the tests first**, so TDD has a starting point: the test cases that must fail
   before implementation and pass after. Each test carries its level (unit, integration or
   e2e, as defined in the common guide's Tests).
6. **Impact check for risky changes** (schema/migrations, auth/permissions, public API,
   shared modules): before cutting tasks, list the call paths, consumers, data and tests
   affected, plus how to roll it out and roll it back. Put this in the plan's Impact section.
   If a change can break a module that depends on it, add that module's checks to the task's
   acceptance criteria, or to `validate` if it applies to every change.
7. Write the plan from `${CLAUDE_PLUGIN_ROOT}/templates/plan.md` to
   `<docs.plans>/YYYY-MM-DD-<topic>.md`, one task block per task, Interfaces included
   (`baton:backlog` turns each into an issue). Link the spec.
   **Write it in a worktree:** the spec's while its PR is open (`gh api 'repos/{owner}/{repo}/pulls?head={owner}%3A<branch>&state=all' --jq '.[0].state'` says `open`), otherwise a new one
   from `baton worktree add <topic>-plan`. Never in the main checkout; uncommitted files already there are left alone and reported.
8. **Self-review:** check that every spec requirement maps to at least one task and that no
   task lacks an acceptance criterion. Check for file-ownership overlaps between parallel
   tasks and for dependency cycles. For each input class or failure mode the spec implies,
   some task's tests exercise it; add the five most likely uncovered ones as coverage rows.
9. Commit in that worktree, then **ask the user, in one message, to approve the plan and choose
   how to run it**:
   - subagents in this session (`baton:parallel`)
   - one task at a time in this session (`baton:implement`)
   - separate sessions or developers (`baton start <n>` each)

   Recommend one, with a one-sentence reason drawn from the plan: how coupled the tasks are, how
   many there are, what a mistake costs. If the user already named a method, ask only for
   approval. Then push and open the PR with `gh api repos/{owner}/{repo}/pulls -f head=<branch> -f base=<base> -f title=<title> -F body=@<file>` (or update the spec's open PR), and
   hand off to `baton:backlog`.
