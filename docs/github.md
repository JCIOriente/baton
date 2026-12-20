# GitHub access

baton talks to GitHub only through `gh api` with REST paths. It never calls `gh issue`, `gh pr`,
`gh repo` or other `gh` subcommands, in the CLI or in the skills. That holds on a laptop, in CI and
in a Claude Code cloud session, so there is one rule to follow and to check.

Example: `baton next` in a cloud session sends

```
gh api 'repos/{owner}/{repo}/issues?state=open&labels=status%3Aready&per_page=100&page=1'
```

instead of `gh issue list --label status:ready`.

## Why

Claude Code cloud sessions refuse GitHub's GraphQL API with a 403. Most `gh` porcelain calls
GraphQL: `gh issue view/list/create/edit`, `gh pr view/list/checks/create`, `gh repo view`,
`gh release list/view`, `gh run view`, `gh label list` and `gh auth status` (measured with
`GH_DEBUG=api` on gh 2.89). `gh run list`, `gh workflow list/run` and `gh pr diff` use REST, but
that changes between gh releases, so the rule is "`gh api` only", not "the subcommands that
happen to work". REST works wherever `gh` works.

The session context (`baton context`) carries the same rule for agents:

> GitHub: call `gh api` with REST paths (`repos/{owner}/{repo}/...`), never `gh issue`, `gh pr`, `gh repo` or other gh subcommands: they use GraphQL, which Claude Code cloud sessions refuse. See docs/github.md.

`gh auth login` is the one `gh` subcommand text may mention: it is how a user signs in, not a call
baton makes. Workflows in `.github/workflows/` run in GitHub Actions, where GraphQL works, and
aren't covered.

## Command mapping

`{owner}` and `{repo}` are literal placeholders that gh fills in (see Repo resolution). Quote
paths that contain `?` or `&`. The write rows listed below the table were not run when this page
was written; every other command was run once against this repository.

| Porcelain (removed) | REST (`gh api ...`) |
|---|---|
| `gh auth status` | `gh api user --jq .login` |
| `gh repo view --json owner,name,visibility` | `gh api repos/{owner}/{repo} --jq '{owner: .owner.login, name, visibility}'` |
| `gh issue view <n> --comments` | `gh api repos/{owner}/{repo}/issues/<n>` and `gh api 'repos/{owner}/{repo}/issues/<n>/comments?per_page=100'` |
| `gh issue comment <n> --body-file <f>` | `gh api repos/{owner}/{repo}/issues/<n>/comments -F body=@<f>` |
| `gh pr create --head <b> --base <base> --title <t> --body-file <f>` | `gh api repos/{owner}/{repo}/pulls -f head=<b> -f base=<base> -f title=<t> -F body=@<f>` |
| `gh pr view <pr> --json state` (by branch) | `gh api 'repos/{owner}/{repo}/pulls?head={owner}%3A<branch>&state=all' --jq '.[0] \| {state, merged: (.merged_at != null)}'` |
| `gh pr view <pr> --json headRefOid` | `gh api repos/{owner}/{repo}/pulls/<pr> --jq .head.sha` |
| `gh pr view <pr> --json mergeStateStatus` | `gh api repos/{owner}/{repo}/pulls/<pr> --jq .mergeable_state` (`clean`, `behind`, `dirty`, `blocked`, `unstable`; `unknown` while GitHub computes it: read again) |
| `gh pr view <pr> --json body -q .body` | `gh api repos/{owner}/{repo}/pulls/<pr> --jq .body` |
| `gh pr edit <pr> --body-file <f>` | `gh api -X PATCH repos/{owner}/{repo}/pulls/<pr> -F body=@<f>` |
| `gh pr diff <pr>` | `gh api repos/{owner}/{repo}/pulls/<pr> -H 'Accept: application/vnd.github.diff'` |
| `gh pr list --label <l>` (labels URL-encoded: `autorelease%3A%20pending`) | `gh api 'repos/{owner}/{repo}/issues?state=open&labels=<l>' --jq '.[] \| select(.pull_request) \| .number'` |
| `gh pr list --label <l> --state merged -L 1 --json mergedAt` | `gh api 'repos/{owner}/{repo}/issues?state=closed&labels=<l>&per_page=1' --jq '.[0].number'`, then `gh api repos/{owner}/{repo}/pulls/<n> --jq .merged_at` (`<l>` URL-encoded: `autorelease%3A%20tagged`) |
| `gh issue edit <n> --add-label <l>` / `--remove-label <l>` | `gh api repos/{owner}/{repo}/issues/<n>/labels -f 'labels[]=<l>'` / `gh api -X DELETE repos/{owner}/{repo}/issues/<n>/labels/<l>` (the label as is in the body; URL-encoded in the DELETE path (`priority%3Ap1`)) |
| `gh pr view <pr> --json headRefName` | `gh api repos/{owner}/{repo}/pulls/<pr> --jq .head.ref` |
| `gh pr list --state merged --search 'merged:><t>'` | `gh api -X GET search/issues -f q='repo:<owner>/<repo> is:pr is:merged base:<base> merged:><t>' --jq '.items[] \| {number, title}'` (search needs the literal owner and repo) |
| `gh pr checks <pr> [--watch]` | `gh api 'repos/{owner}/{repo}/commits/<sha>/check-runs?per_page=100' --jq '.check_runs[] \| {name, status, conclusion}'`, re-read every 30 s until every `status` is `completed` |
| `gh pr update-branch <pr>` | `gh api -X PUT repos/{owner}/{repo}/pulls/<pr>/update-branch -f expected_head_sha=<sha>` |
| `gh pr merge <pr> --squash [--match-head-commit <sha>]` | `gh api -X PUT repos/{owner}/{repo}/pulls/<pr>/merge -f merge_method=squash [-f sha=<sha>]` |
| `--delete-branch` | `<merge call> && git push origin --delete <branch>` (chained: a refused merge must not delete the head branch; skip when GitHub already deleted the branch on merge: the push says "remote ref does not exist"; the REST DELETE of the ref is refused by the Claude Code cloud proxy) |
| `gh run list --workflow <w> --branch <b> -L 1` | `gh api 'repos/{owner}/{repo}/actions/workflows/<w>/runs?branch=<b>&per_page=1' --jq '.workflow_runs[] \| {id, status, conclusion, head_sha, created_at}'` (also `event=`, `head_sha=`) |
| `gh run watch <id> [--exit-status]` | re-read `gh api repos/{owner}/{repo}/actions/runs/<id> --jq '.status + " " + (.conclusion // "")'` every 30 s until `completed`; success is conclusion `success` |
| `gh run view <id> [--json jobs]` | `gh api repos/{owner}/{repo}/actions/runs/<id>` and `gh api repos/{owner}/{repo}/actions/runs/<id>/jobs` |
| `gh run view <id> --log-failed` | the failed job ids from `.../runs/<id>/jobs`, then `gh api repos/{owner}/{repo}/actions/jobs/<job-id>/logs` |
| `gh run rerun <id> --failed` | `gh api -X POST repos/{owner}/{repo}/actions/runs/<id>/rerun-failed-jobs` |
| `gh workflow run <w> [--ref <b>] [-f k=v]` | `gh api -X POST repos/{owner}/{repo}/actions/workflows/<w>/dispatches -f ref=<b> -f 'inputs[k]=v'` (`ref` is required: the base branch when none is named) |
| `gh release list -L 1 --exclude-drafts` | `gh api 'repos/{owner}/{repo}/releases?per_page=10' --jq '[.[] \| select(.draft \| not)][0].tag_name'` |
| `gh release view <tag>` | `gh api repos/{owner}/{repo}/releases/tags/<tag>` |

Writes (not run): the comment, label add and remove, `pulls` create and edit, `update-branch`,
`merge`, `rerun-failed-jobs`, `workflow dispatches` and `git push origin --delete` rows.

A workflow dispatch doesn't return the run it starts. List runs with `event=workflow_dispatch` and
match `created_at`.

## Repo resolution

With `tasks.repo` set in `.baton/config.json` (`"owner/name"`), the CLI writes those values into
the path. With `null` (the default), it leaves `{owner}` and `{repo}` for gh, which fills them
from the git remote of the current repo without a network call. Search is the exception: its
query needs the literal owner and repo (`repo:JCIOriente/baton`).

## Pagination

List endpoints return at most 100 items per page. baton asks for `per_page=100&page=N` and
stops at the wanted count, at a page shorter than 100, or once it has read the `total_count`
the response reports (not for commit statuses, whose count it doesn't rely on). It never uses
`--paginate`, so a call makes a known number of requests.

```
gh api 'repos/{owner}/{repo}/issues?state=open&labels=status%3Aready&per_page=100&page=2'
```

The issues endpoint also returns pull requests (items with a `pull_request` key). baton drops them
from issue lists.

## Review decision

`baton handoff` reports `reviewDecision` per PR. GitHub's GraphQL field weighs branch protection's
required review count. baton computes it from `pulls/<n>/reviews`: per reviewer, the latest
`APPROVED`, `CHANGES_REQUESTED` or `DISMISSED` review counts (`COMMENTED` and `PENDING` don't).
Any `CHANGES_REQUESTED` gives `CHANGES_REQUESTED`, else any `APPROVED` gives `APPROVED`, else
requested reviewers or teams give `REVIEW_REQUIRED`, else `null`. It does not know how many
approvals the branch requires, so `APPROVED` means "someone approved", not "the rule is met".

`handoff` makes 2 paged list calls (issues, PRs) plus 3 calls per PR linked to a task: reviews,
check runs and the combined status of the head commit.

## Errors

`gh api` exits 1 on an HTTP error, prints `gh: <message> (HTTP <code>)` on stderr and the response
body on stdout:

```
$ gh api repos/{owner}/{repo}/issues/999999
{"message":"Not Found",...,"status":"404"}gh: Not Found (HTTP 404)
```

The CLI treats two statuses as expected: a 404 when removing a label the issue doesn't have, and
a 422 `already_exists` when creating a label that exists (it then updates it). Each call times out
after 60 s.

## Pitfalls

gh substitutes the old-style placeholders `:owner`, `:repo` and `:branch` anywhere in an endpoint,
including inside a query value. So `head={owner}:repo-x` is sent as `head=JCIOrientebaton-x`, which
matches nothing, and GitHub returns every open PR. Write the colon as `%3A`, and URL-encode branch
names (`feature%2Fx`):

```
gh api 'repos/{owner}/{repo}/pulls?head={owner}%3Arepo-x&state=open'
```

To see the request gh really sends, run with `GH_DEBUG=api`:

```
$ GH_DEBUG=api gh api 'repos/{owner}/{repo}/pulls?head={owner}:repo-x&state=open' --jq length
> GET /repos/JCIOriente/baton/pulls?head=JCIOrientebaton-x&state=open HTTP/1.1
$ GH_DEBUG=api gh api 'repos/{owner}/{repo}/pulls?head={owner}%3Arepo-x&state=open' --jq length
> GET /repos/JCIOriente/baton/pulls?head=JCIOriente%3Arepo-x&state=open HTTP/1.1
```

## Authentication

`gh api` uses whatever `gh` is signed in with. baton adds no credential of its own.

- **Locally:** `gh auth login`, then `gh api user --jq .login` prints your login.
- **In CI:** set `GH_TOKEN` (in GitHub Actions, `${{ github.token }}` or a token with the
  scopes baton needs: issues, pull requests, contents, and actions (read for the run rows,
  write for rerun and dispatch)). Nothing else to configure.
- **In Claude Code cloud sessions:** connect GitHub in Claude Code and install the Claude GitHub
  App on the repository. The environment sets `GH_TOKEN` and the session proxy adds credentials,
  so `gh api user --jq .login` answers as the connected account with no `gh auth login`. Don't put
  a token in the repo or in `.baton/config.json`.

Any GitHub error, a 401 or 403 included, stops the command with gh's message. `baton handoff` and
`baton worktree clean` also add a hint to run `gh auth login`.

## FAQ

### Why not the GitHub MCP server?

baton is a Node CLI, and a subprocess can't call the agent's MCP tools. Moving the GitHub steps
into skill text would lose the tested claim race, label and PR checks. MCP servers also differ by
setup, while `gh` with a token works locally, in CI and in cloud sessions.

### Why not use porcelain where it happens to use REST?

Which subcommand uses GraphQL changes between gh releases. One rule (`gh api` only) is checkable
by a test, and an agent can follow it without knowing gh's internals.
