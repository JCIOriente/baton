# GitHub over REST — Spec

- Status: approved
- Date: 2026-12-19
- Owner: Arnold Gandarillas
- Related: docs/specs/2026-11-15-session-handoffs.md (its "one PR list" call count is superseded
  here), docs/specs/2026-10-28-release-phase.md

## TL;DR
- Everywhere baton itself talks to GitHub (the CLI and the shipped skill text), it calls `gh api` with a REST path. `gh`
  porcelain (`gh issue`, `gh pr`, `gh repo`, `gh release`, `gh run`, `gh workflow`, `gh label`,
  `gh auth status`) goes, because most of it calls GitHub's GraphQL API.
- This makes baton work in Claude Code cloud sessions, which refuse GraphQL. Local machines and CI
  behave as before.
- Authentication doesn't change: `gh api` uses whatever `gh` is signed in with (`gh auth login`,
  `GH_TOKEN`, or a cloud session's GitHub connection).
- New `docs/github.md` documents the rule, the command mapping and authentication per environment.
  The session context gains one rule line, so agents don't improvise porcelain either.
- The owner's call: REST everywhere, not a fallback that runs after a GraphQL call fails.

## Change in a nutshell
`baton next` in a Claude Code cloud session, today:

```
$ baton next
baton: gh issue list --state open --limit 200 --json number,title,... --label status:ready failed (exit 1)
non-200 OK status code: 403 Forbidden body: "{"message":"GitHub GraphQL is not available from Claude Code sessions; ..."}"
```

After this change, the provider sends the REST call instead and prints the ready tasks:

```
gh api 'repos/{owner}/{repo}/issues?state=open&labels=status%3Aready&per_page=100&page=1'
```

The skills follow the same rule. `baton:integrate` merges with
`gh api -X PUT repos/{owner}/{repo}/pulls/<pr>/merge -f merge_method=squash -f sha=<head-sha>`
instead of `gh pr merge <pr> --squash`.

## Problem
Claude Code cloud sessions refuse GitHub's GraphQL API with a 403. Only REST gets through. Measured
with `GH_DEBUG=api` on gh 2.89: `gh issue view/list/create/edit`, `gh pr view/list/checks/create`,
`gh repo view`, `gh release list/view`, `gh run view`, `gh label list` and `gh auth status` all
call `/graphql`. Only `gh run list`, `gh workflow list/run` and `gh pr diff` use REST. So in a
cloud session `baton next`, `start`, `done`, `list`, `show`, `unblock`, `handoff`, `worktree clean`
and `labels` fail, and so do the skills' `gh pr` / `gh issue` steps. Cloud sessions are a common
way to run baton's agents, and nothing in baton needs GraphQL.

## Goals / Success criteria
1. Every `gh` call in `cli/baton.mjs` and `cli/lib/**` is `gh api` on a REST path. A test scans
   those files and fails on a `gh` porcelain call, and the CLI tests' fake `gh` fails every call
   that isn't `api`.
2. `GithubProvider` methods return the same shapes as before (Domain model), so callers don't
   change. The one exception is `handoff`, which asks for review and check state per linked PR
   (Interfaces).
3. No shipped skill or template (`skills/**/*.md`, `templates/**`) contains a `gh` porcelain
   command. A test scans them for `gh <subcommand>` with any subcommand other than `api` and fails.
   `gh auth login` is the one exception: it is how a user signs in, not a call baton makes.
4. `docs/github.md` documents the rule, the porcelain → REST mapping (below), pagination,
   repo resolution and authentication locally, in CI and in Claude Code cloud sessions.
   `README.md` and `docs/configuration.md` (`tasks.repo`) link to it.
5. The session context's always-rules include the GitHub rule line (Interfaces).

## Non-goals
- A GitHub MCP server as the transport. The CLI can't call MCP tools, and MCP servers aren't set up
  in every environment (docs/github.md says so in its FAQ).
- Workflows in `.github/workflows/` other than the release template's comment. They run in GitHub
  Actions, where GraphQL works (`drift.yml` keeps `gh issue`).
- Rewriting history: approved specs, plans, ADRs and `tests/skills/*.md` scenario records keep the
  commands they recorded.
- A fallback mode that tries porcelain first. There are no two code paths.
- Other task providers. `getProvider` keeps rejecting anything but `github`.

## Approaches
- **REST everywhere vs porcelain with a REST fallback vs GitHub MCP:** a fallback keeps two code
  paths and two test surfaces, and still fails first in every cloud session. MCP isn't reachable
  from a Node CLI. REST works in every environment where gh works. Picked by the owner: REST
  everywhere.

## Users & permissions
Unchanged: every call runs as the account `gh` is authenticated as. A 401 or 403 from GitHub
surfaces as today, with the `gh auth login` hint.

| Role | Can | Cannot |
|---|---|---|
| Any baton user | Everything baton did before, in more environments | Use baton without `gh` |

## Tenancy & localization
n/a.

## Domain model
The provider maps REST JSON to the fields callers already read:

| Value | Fields | From REST |
|---|---|---|
| Issue | `number`, `title`, `body` (`''` when null), `state` (`OPEN` / `CLOSED`), `assignees` `[{ login }]`, `labels` `[{ name }]`, `url` | `state` upper-cased, `url` from `html_url`. Items with a `pull_request` key are dropped from lists |
| Comment (`get(n, { comments: true })`) | `author` `{ login }`, `body`, `createdAt` | `user.login`, `body`, `created_at`, oldest first |
| PR in `listPullRequests` | `number`, `title`, `headRefName`, `isDraft`, `labels` `[{ name }]`, `url` | `head.ref`, `draft`, `html_url` |
| PR in `findPullRequest` | `number`, `url`, `title` | as above |
| PR in `latestPullRequest` | `number`, `state` (`OPEN` / `CLOSED` / `MERGED`), `url`, `headRefOid` | `MERGED` when `merged_at` is set, `headRefOid` from `head.sha` |
| PR status (`pullRequestStatus`) | `reviewDecision`, `statusCheckRollup` | below |

`reviewDecision` from `pulls/<n>/reviews`: per reviewer, their latest `APPROVED`, `CHANGES_REQUESTED`
or `DISMISSED` review counts (`COMMENTED` and `PENDING` don't change it). Any `CHANGES_REQUESTED`
gives `CHANGES_REQUESTED`, else any `APPROVED` gives `APPROVED`, else a non-empty
`requested_reviewers` or `requested_teams` gives `REVIEW_REQUIRED`, else `null`. GitHub's GraphQL
field also weighs branch protection's required review count. This one doesn't, and
docs/github.md says so.

`statusCheckRollup` is the check runs of the head commit (`{ status, conclusion }`, upper-cased),
followed by the contexts of its combined status (`{ state }`, upper-cased). That is the shape
`summarizeChecks` reads today.

## Interfaces
`cli/lib/providers/github.mjs`. Each method sends one or more `gh api` calls (`{owner}` and
`{repo}` are gh's placeholders, see Repo resolution):

| Method | REST |
|---|---|
| `currentUser()` | `GET user` |
| `list({ state, label, assignee, limit })` | `GET repos/{owner}/{repo}/issues?state=&labels=&assignee=&per_page=100&page=N`. `assignee: '@me'` becomes `currentUser()`. Pages until `limit` issues (PRs excluded) or a page shorter than 100 |
| `openNumbers()` | `list({ state: 'open', limit: 1000 })` |
| `get(n, { comments })` | `GET repos/{owner}/{repo}/issues/<n>`, plus `GET .../issues/<n>/comments?per_page=100&page=N` |
| `create({ title, body, labels, priority })` | `POST repos/{owner}/{repo}/issues` with `{ title, body, labels }` (JSON on stdin, `--input -`) |
| `comment(n, body)` | `POST .../issues/<n>/comments` with `{ body }` |
| `edit(n, {...})` | `POST .../issues/<n>/labels` `{ labels }`; `DELETE .../issues/<n>/labels/<name>` per label, a 404 ignored; `POST` / `DELETE .../issues/<n>/assignees` `{ assignees }` |
| `ensureLabels()` | `POST repos/{owner}/{repo}/labels` `{ name, color, description }`; on 422 (exists), `PATCH .../labels/<name>` with `{ color, description }` |
| `openPullRequest({ branch, title, body, base, draft })` | `POST .../pulls` `{ head, base, title, body, draft }`, returns `html_url` |
| `findPullRequest(branch)` | `GET .../pulls?head=<owner>:<branch>&state=open` |
| `listPullRequests({ limit })` | `GET .../pulls?state=open&per_page=100&page=N` |
| `latestPullRequest(branch)` | `GET .../pulls?head=<owner>:<branch>&state=all&per_page=100` |
| `pullRequestStatus(pr)` (new) | `GET .../pulls/<n>/reviews?per_page=100`, `GET .../commits/<head-sha>/check-runs?per_page=100`, `GET .../commits/<head-sha>/status` |

`listPullRequests` keeps `head.sha` on each PR as `headRefOid`, for `pullRequestStatus`.
Path segments and query values (branch, label names) are URL-encoded. Pagination uses explicit
`page=N`, never `--paginate`.

**Repo resolution.** With `tasks.repo` set (`"owner/name"`), the provider writes those values into
the path. With `null`, it leaves `{owner}` and `{repo}` for gh, which fills them from the git
remote of the repo root without a network call. `head=<owner>:<branch>` uses the same owner.

**`baton handoff`.** It lists issues and PRs as before, then calls `pullRequestStatus` only for PRs
linked to an open task (`linkPullRequests`' rule), and attaches `reviewDecision` and
`statusCheckRollup` before linking. The JSON and the prompt don't change. That is 2 paged list
calls plus 3 calls per linked PR, which supersedes the session-handoffs spec's
"one issue list and one PR list".

**Session context.** `ALWAYS_RULES` gains this line, after the worktree rule:
`GitHub: call \`gh api\` with REST paths (\`repos/{owner}/{repo}/...\`), never \`gh issue\`, \`gh pr\`, \`gh repo\` or other gh subcommands: they use GraphQL, which Claude Code cloud sessions refuse. See docs/github.md.`

**Skill command mapping.** This is the contract the skill and docs tasks both use. `{owner}/{repo}`
are literal placeholders that gh fills in:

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

## Behavior & edge cases
- `gh api` exits non-zero on HTTP 4xx and 5xx. The provider raises a `BatonError` that carries
  gh's message, as it does today. The two expected statuses are absorbed: 404 on removing a label
  that isn't on the issue, and 422 on creating a label that exists (followed by a PATCH).
- An issue number that isn't an issue (a PR number): `get` raises
  `#<n> is a pull request, not an issue`.
- `list` with `assignee: '@me'` costs one extra `GET user`, cached per provider as today.
- An empty `labels` filter or a missing assignee is left out of the query, not sent empty.
- Branch names with `/` are encoded in the `head=` value (`feature%2Fx`).
- A dispatched workflow run isn't returned by the dispatch call. The skills list runs with
  `event=workflow_dispatch` and match `created_at` as they do today.

## Data & migrations
None. Config, labels and claim comments are unchanged.

## Testing strategy
- Unit (`cli/test/github-provider.test.mjs`): the provider with an injected `gh` runner. It
  checks the mapping of each Domain model row, paging (stops at `limit`, stops on a short page,
  drops PRs), `@me`, label add and remove including the absorbed 404, `ensureLabels` 422 →
  PATCH, `tasks.repo` substitution, URL encoding, the `reviewDecision` rules (changes requested
  beats approved, dismissed clears, requested reviewers → `REVIEW_REQUIRED`), and the rollup shape.
  It also scans `cli/baton.mjs` and `cli/lib/**` for porcelain (Goal 1).
- Integration: the existing CLI tests (`handoff-cli`, `worktree-cli`, `verify-cli`) keep their
  scenarios. Their fake `gh` answers REST paths and fails anything but `api`.
  `handoff_two_gh_calls` becomes a call-count test: 2 list calls plus 3 per linked PR.
- Text: `cli/test/github-text.test.mjs` scans `skills/**/*.md` and `templates/**` for porcelain
  (Goal 3).
- Skills: red/green subagent scenarios per `.claude/skills/writing-skills`, in this cloud session.
  The baseline runs the old text and hits the 403. The green run uses the mapping.

## Decisions
- Supersedes one line of docs/specs/2026-11-15-session-handoffs.md: `handoff` no longer reads
  `reviewDecision` and `statusCheckRollup` from one PR list call.
- CONTEXT.md: no new term.

## FAQ
### Why not the GitHub MCP server?
`baton` is a Node CLI, and a subprocess can't call the agent's MCP tools. Moving the GitHub steps
into skill text would lose the tested claim race, label and PR checks. MCP servers also differ by
setup, while `gh` with a token works locally, in CI and in cloud sessions.

### Why not keep porcelain where it happens to use REST (`gh run list`, `gh pr diff`)?
Which subcommand uses GraphQL changes between gh releases. One rule (`gh api` only) is checkable
by a test, and an agent can follow it without knowing gh's internals.

## Open questions
None.

## Implementation status
- [x] Plan: docs/plans/2026-12-19-github-rest.md
- [x] T1 provider and CLI on REST (#344, PR #348)
- [x] T2 skills and templates on REST (#345, PR #350)
- [x] T3 docs/github.md (#346, PR #351)
