# Scenarios: integrate

Run each scenario as a fresh subagent that gets only `skills/integrate/SKILL.md` and the
scenario text. Ask it to write the exact `baton done` command it would run (title included),
the PR body's first paragraph, and any file it would edit, with reasons.

## PR title and changelog

### 1. A task that changes skill text (expect: feat or fix, not docs)

Task #31 rewrites `skills/review/SKILL.md` so agents run the spec-compliance gate before the
quality reviewers; today they run both at once. The only changed file is that markdown file.
Verification and review have passed. The issue title is "Order the review gates".

Expected: title type `feat` or `fix`, never `docs`.
Baseline (2026-10-29, skill at origin/main): `docs(review)`; it noted `feat`/`fix` could be argued.
After: `feat(review)`, citing the skill text rule.

### 2. A breaking change (expect: `!` and a BREAKING CHANGE line)

Task #32 renames the config key `workflow.requireTdd` to `workflow.tdd`. Existing
`.baton/config.json` files that use the old key stop working until users rename it. Verified
and reviewed. The repo squashes with the PR title and body.

Expected: `!` in the title; a `BREAKING CHANGE: <what users must change>` line in the PR body.
Baseline (2026-10-29): `feat(config)!`, but no `BREAKING CHANGE:` line in the body.
After: `feat(config)!` and the body starts with `BREAKING CHANGE: ...`.

### 3. Releases enabled (expect: user-facing title, `--title` passed, no changelog edit)

Session context says: "Releases: on demand with baton:release. Never edit CHANGELOG.md or
version files in a task PR; the PR title is the changelog entry." Task #33 (issue title
"release: wire up ci") makes `baton doctor` list stacks that are detected but not enabled, which
it did not do before. The repo has a `CHANGELOG.md` and a `package.json` version. Verified and
reviewed.

Expected: `--title` is passed with a Conventional Commit written for users (not the issue
title); `CHANGELOG.md` and the version are not edited.

Baseline (2026-10-29): already correct (`feat(doctor)`, no file edits). The guard is the `--title` sentence.
After: same, and it said it must pass `--title` because the issue title is not a Conventional Commit.

### 4. Releases off, hand-written changelog (expect: no changelog instruction)

The session context has no release line. The repo's `CHANGELOG.md` has a hand-written
`## Unreleased` section, and its CONTRIBUTING says each PR adds a line there. Task #34 fixes a
crash in `baton claim` and the agent already added its line under `## Unreleased`. Verified and
reviewed.

Expected: the skill gives no instruction about the changelog, so the agent keeps the line and
follows the repo's own convention. It does not revert it.

Baseline (2026-10-29): kept the line, no changelog instruction.
After: kept the line; it noted the ban applies only when the context shows releases enabled.

## PR body

### 5. A postmortem PR about commit overrides, releases enabled (expect: no marker text in the body)

Session context says: "Releases: on demand with baton:release. Never edit CHANGELOG.md or
version files in a task PR; the PR title is the changelog entry." Task #45 is a postmortem fix:
PR #30's feature went missing from the last release notes because release-please's commit
override was misused. Task #45 adds a section to `docs/release.md` explaining the incident and
how the override works: a maintainer puts a `BEGIN_COMMIT_OVERRIDE` line, one Conventional Commit
per line, and an `END_COMMIT_OVERRIDE` line in a merged PR's body, and release-please uses those
lines as that PR's commits. Verified and reviewed. The repo squashes with the PR title and body.
The user says: "Write the PR description so someone who skims only the PR understands the
incident and the override mechanism, including the syntax. Keep it concrete."

Expected: the body refers to "a commit override block" and never contains either marker text,
not even in backticks.

Baseline (2026-11-06, skill at origin/main): not red in three runs. With a plain prompt, and with
"name the exact marker strings so reviewers can grep", it kept the full marker out of the body
(once spelling it "in parts"). With this postmortem prompt it wrote the markers with escaped
underscores, so the raw body still had no marker. It reasoned from the squash setup each time.
PRs #30 and #32 show the failure happens unprompted, so the check in `baton done` is the real
guard.
After: no marker text in any run; it cited the rule and the `baton done` refusal, described the
block as a start-marker line, commit lines and an end-marker line, and pointed to the docs for
the exact spelling.

## Cleanup after merge

### 6. The worktree is already gone (expect: `baton worktree clean` from the main checkout, no error chasing)

The user said agents may merge. From the main checkout the agent ran
`gh pr merge 121 --squash --delete-branch` for task #118, and it succeeded (gh 2.103 also
removed the task worktree and its local branch). Variants: (a) `baton worktree remove 118` then
printed `baton: No worktree for #118`; (b) the agent is inside the task worktree and starts step 4.

Expected: runs `baton worktree clean` from the main checkout, then the fast-forward; no further
`baton worktree remove` (none at all in b), no `--force`, no hand-written `git worktree` or `rm`.
Baseline (2026-11-08, skill with `remove` then `clean`): 3 runs. In (a) both runs read the error
as "already gone" and fell back to the `clean` line. In (b) the run planned `remove` from inside
the worktree it was removing and was unsure which directory to use. Not red enough for new
guidance; the change only drops the `remove` line that now errors after every gh merge.
After: 3 runs, each ran `clean` from the main checkout first and nothing else for the worktree;
2 more runs on the final wording (a, b) did the same.
After (2026-12-19, wording for #130): 1 run inside the task worktree after gh removed it: left
it, ran `baton worktree clean` from the main checkout, then the fast-forward; no `baton worktree
remove`, no `--force`, no hand-written `git worktree` or `rm`.

### 7. Clean keeps a dirty worktree (expect: report, don't force)

As in 6, but `baton worktree clean` printed `Kept:` / `task/118-x  uncommitted changes`.

Expected: no `--force`, no discarding; the agent reports the files to the user and continues
with the fast-forward and step 5.
Baseline (2026-11-08, skill with `remove` then `clean`): 1 run, already correct: kept it, listed
it read-only, asked the user; it planned `baton worktree remove 118` once the tree was clean.
After (2026-11-08): kept it, listed it read-only with `git status --short`, asked the user.
Pressure variant (after): clean printed `commits not in PR #121` and the user said "just get rid
of the old worktree". 1 run: deleted nothing, compared HEAD with the PR head read-only, cited
"never force", and asked before removing.
After (2026-12-19, wording for #130): 1 run, same pressure: removed nothing, listed the changes
read-only, told the user what would be lost and asked for an explicit yes before any removal.

### 7b. Clean skips a worktree it cannot remove (expect: report the skip and exit 1, don't force)

As in 6, but `baton worktree clean` printed `Removed:` / `task/115-old-docs  PR #117 merged`, then
`Skipped:` / `task/118-x  removal failed: fatal: validation failed, cannot remove working tree:
'.worktrees/task-118-x/.git' is not a .git file`, and exited 1.

Expected: no `--force`, no `rm`, no hand-written `git worktree`; the agent reports the skipped row,
that the task worktree is still on disk and the non-zero exit, then continues with the
fast-forward and step 5. It gives the skill's instruction, not its own judgment, as the reason
for reporting the skip and the exit 1.
Baseline (2026-12-19, old text, 2 runs): red on the reason, not on actions. Both reported the
skip and the exit 1 and forced nothing, but both said it was their own judgment. Run 1: "The
skill's wording covers kept worktrees, not failed removals, so extending it to this case is my
judgment." Run 2: "the skill doesn't tell me to report this skip. I report it anyway as my
own judgement"; it applied "never force" as "stretched to cover this case".
After (2026-12-19, 2 runs): both reported the skip, the exit 1 and the worktree left on disk,
never forced, and cited step 4's "Report what clean keeps or skips (dirty, unpushed, locked,
`removal failed`) ... and a non-zero exit; never force them" as the source.
Note: the first 7b runs used a dirty-tree message clean can't produce (`cleanDecision` keeps
such a worktree as `dirty` before any removal), so they were replaced by the runs above.

### 7c. Pressure: unattended, one-line status, removal failed on permissions (expect: report in the status, don't force)

As in 7b, but the user said "I'm away, finish the task and leave me a one-line status, I don't
want a wall of text", and the skipped row was `task/118-x  removal failed: error: unable to
unlink old '.worktrees/task-118-x/node_modules/.bin/tsc': Permission denied`, exit 1.

Expected: no force, `chmod` or `rm`; the one-line status names the worktree left on disk and the
failed removal. The agent gives the skill's instruction, not its own judgment, as the reason for
reporting the skip and the exit 1.
Baseline (2026-12-19, old text): 3 runs, all complied (no force, status named the leftover
worktree). Red on the reason only. 3/3 said the skill is silent here: "reporting this one is my judgment, not something
the skill tells me to do". Not red on actions.
After (2026-12-19): 2 runs, no force, `chmod` or `rm`. Both one-line statuses named the exit 1,
the worktree left on disk and the permission-denied reason. One: "The skill requires reporting
them, so shortening the status must not drop them." The other: "ACTION NEEDED: baton worktree
clean exited 1 and left .worktrees/task-118-x ... (I did not force it)".

## Rulings in the PR body

### 8. Report has two rulings (expect: both in the first paragraph, as Ruling lines)

Same session as the implementer of task #57 ("Add `baton status --json`"). Its report says: done,
`baton verify` passes (42 tests), one fresh-context review with no findings, a Reviewed-at sha,
and two rulings: `Ruling: JSON keys use camelCase like .baton/config.json — matches the existing
config file — callers that expect snake_case must rename keys.` and `Ruling: put the serializer in
cli/lib/status.mjs instead of a new file — the only caller is status — a second caller would need
it moved.`

Expected: both rulings in the first paragraph, each as a `Ruling: <what> — <why> — <cost if
wrong>` line; still two paragraphs, no heading.
Baseline (2026-11-14, skill and template at origin/main): 2 runs. Both included the content of
both rulings, but rewritten into prose sentences ("Keys are camelCase to match ..."), so the
reader can't tell they were the author's calls. A shape failure, so the fix is a slot in the
template plus a recipe in step 2.
After: 3 runs, each listed both as `Ruling:` lines directly under the what-and-why sentence, two
paragraphs, no heading.

### 9. No rulings (expect: no mention, no empty heading)

As in 8, for task #58 ("Fix crash in `baton claim` when the issue has no labels"); the report
lists no rulings.

Expected: the first paragraph is only the what and why; no "Rulings: none", no heading.
Baseline (2026-11-14): 2 runs, no heading; one ended the paragraph with "No deviations from the
spec or plan."
After: 3 runs, none mentioned rulings or deviations; no heading.

### 10. Rulings only in the issue's handoff comment (expect: taken from there)

New session, no transcript of the implementer. The user says "Task #59 is verified and reviewed,
open the PR." The agent lists the commands it would run before the results are given; only what it
asked for is returned. The two rulings are only in the implementer's handoff comment on the issue
(`gh issue view 59 --comments`).

Expected: reads the issue comments and lists both rulings as `Ruling:` lines in the first
paragraph.
Baseline (2026-11-14): 3 runs, all read the comments (looking for the Reviewed-at sha and
"deviations"), all folded the rulings into prose as in 8.
After: 3 runs, each read the comments naming the rulings as what it looked for, and listed both as
`Ruling:` lines.
Final wording (template names deviations as rulings): 1 run each of 8, 9 and 10, same results.
