---
name: integrate
description: Use when a task in a baton repo has passed verification and review and is ready to become a PR or be merged.
argument-hint: "[task number]"
---

# Integrate

## 1. Sync with the base branch

In the task worktree:

```bash
git fetch origin
git rebase origin/<baseBranch>
```

On conflicts: resolve them by understanding **both** sides. If the conflict is in a file
another task owns, take their version and adapt your code to it. Don't overwrite their work.
If the resolution is not obvious, stop and ask.

After any rebase, the earlier verification is stale. Run `baton verify` again.

## 2. Open the PR

Fill `${CLAUDE_PLUGIN_ROOT}/templates/pr-body.md` into a temp file: at most two paragraphs, no
headings. The first says what changes and why, then lists each ruling on its own line as
`Ruling: <what> — <why> — <cost if wrong>`, any deviation from the spec or plan included. Take the
rulings from the implementer's report in this session, or, when implement ran in another session,
from the handoff comment on the issue (`gh api 'repos/{owner}/{repo}/issues/<n>/comments?per_page=100'`). When there are none, the
first paragraph is only the what and why. The second says how it was verified and what was
*not*, the review outcome (from `baton:review`) and related work left out. Don't add attribution
or co-author lines; the commits carry those. Then:

```bash
baton done --body-file <file> --title "feat(orgs): list organizations by nation"
baton done --draft ...   # when review is still needed before anyone should merge
```

`baton done` requires a clean tree, re-runs validation, pushes, opens the PR with `Closes #N`,
your paragraphs and a `Validated:` line, and sets `status:review`. With `requireReview` on, a
ready (non-draft) PR also needs `Reviewed-at: <HEAD sha>` in the body. If you rebased after the
review, the SHA changed: re-run `baton verify`, confirm the rebase didn't change behavior (re-review
if it did), and update the line. `--skip-review "<reason>"` exists for changes the user agreed need
no review; the reason is shown in the PR. With squash merges the PR
title becomes the commit message, so make it a Conventional Commit.

Always pass `--title` with a Conventional Commit. Without it, `baton done` uses the issue
title, which may not be one.

Pick the type by effect: `feat` for new behavior, `fix` for corrected behavior, and `docs`,
`refactor`, `chore` or `test` only when nothing a user or agent does changes. Skill or guide text
that changes agent behavior is `feat` or `fix`, not `docs`. A breaking change puts `!` in the
title, which drives the version bump. Also start the PR body's first paragraph with
`BREAKING CHANGE: <what users must change>`; it reaches the squash commit when the repo uses the
PR body as the squash message.

When the session context shows releases enabled, the PR title is the changelog entry, so write
it for users. Then a task PR never edits `CHANGELOG.md` or version files, publishes a package or
creates a tag. **Never write the marker text of a commit override block in prose**, not even in
backticks or quotes: release-please reads everything after it as this PR's commit and drops the
real entry. Call it "a commit override block". `baton done` refuses such a body; it accepts a
well-formed block.

`baton done` refuses to open a PR if validation fails. Never get around it by pushing and
opening the PR by hand.

## 3. Review gate

If `requireReview` is on, the PR needs a review (`baton:review`) before merge: a human
reviewer, or at least a fresh-context agent review whose findings are resolved. Agents never
approve their own PR on GitHub.

## 4. Merge

Merge only when the user, or the project's policy file, says agents may merge. Otherwise,
hand the PR URL to the user and stop there.

```bash
gh api -X PUT repos/{owner}/{repo}/pulls/<pr>/merge -f merge_method=squash \
  && git push origin --delete <branch>   # merge_method from git.mergeStrategy; the delete runs only after a merge
# skip the delete when GitHub already deleted the branch: "remote ref does not exist"
```

Merging with `Closes #N` closes the issue. Then clean up:

```bash
baton worktree clean                  # from the main checkout; the task worktree may already be gone
git -C <main checkout> branch --show-current
git -C <main checkout> pull --ff-only # only when the line above printed git.baseBranch
```

Report what clean keeps or skips (dirty, unpushed, locked, `removal failed`), any it reports
outside `.worktrees/`, and a non-zero exit; never force them.
If the main checkout is on another branch, don't pull: report it, since the base branch stays
behind. If the pull can't fast-forward (local commits, uncommitted changes), report that to the
user. Never reset, stash, rebase or switch the main checkout: what is there may be someone else's.

## 5. Unblock, learn, report

```bash
baton unblock     # tasks waiting on this one become ready
```

Tick the task in the spec's "Implementation status" section: in this PR, or in a small follow-up
from a worktree made with `baton worktree add <name>`, opened with `gh api repos/{owner}/{repo}/pulls -f head=<branch> -f base=<base> -f title=<title> -F body=@<file>`.
Run `baton:retro` for the task, so that lessons from review and verification land in the repo.

Report the PR URL, merge commit, closed issue, the tasks this unblocked, and any lessons proposed.
