---
name: verify
description: Use before claiming any task, fix or change is done, passing, fixed or ready for review, and before committing to a PR.
---

# Verify

**No completion claim without fresh evidence.** "Should pass", "looks correct" and "I fixed
it" are not evidence. Output from a command you ran after your last change is.

## Steps

1. Run the full validation in the task's worktree:
   ```bash
   baton verify
   ```
   It runs every command in `.baton/config.json` `validate`, in order, and stops at the
   first failure (exit code 1).
2. **On failure:** read the actual error and fix the cause, not the symptom. Don't weaken,
   skip or delete a test to get green. Don't add `#[allow]`, `eslint-disable`, `any` or
   `@ts-ignore` to silence a check, unless the stack guide permits it for that case and you
   explain why. **Never raise `structure.maxLines`, add or raise a `structure.allowlist`
   entry, or add a `structure.exclude` glob to get green.** The one exception is a purely
   mechanical change (formatter, codegen, a `baton:deps` upgrade) that adds lines, with the
   owner's approval stated in the PR; otherwise stop and ask the owner. Lowering or removing
   an entry, as `baton structure` prints, is expected. **Never set a step's `"blocking": false`,
   add a `gates.skip` entry, or remove a stage from a step to get green during a task**, even
   for a failure the task didn't cause and even when the work is urgent: only the owner
   approves one, stated in the PR, so stop and ask. `secrets`, `install`, `format`, `types`
   and `unit-tests` can't be advisory at all: baton refuses to load such a config. The user's
   per-gate picks during `baton:init` or an adoption (`templates/adoption.md`) are not this
   case. Repeat until it passes. If the cause is unclear, use `baton:debug`.
3. **Check the acceptance criteria one by one** against the task (`baton show <n>`). For each
   one, name the test or the command output that proves it. A criterion with no proof is not
   met.
4. **Report** with the evidence: which commands ran, their pass/fail result, and the
   criteria -> proof mapping. If something was not verified (no test DB available, a UI not
   checked in a browser), say exactly that.

## Red flags. Stop and run the checks:

- You are about to say "done", "fixed", "all tests pass" or "ready for review".
- You changed code after the last test run.
- You are relying on the result of a run from before a rebase or merge.
- A subagent reported success. Verify it yourself, don't relay it.
