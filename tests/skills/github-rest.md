# GitHub over REST: skill scenarios (#345)

Each scenario was run by a fresh Sonnet subagent, given only the skill file and the task, in a Claude Code cloud session (GitHub GraphQL refused, gh 2.89). Read-only steps only.

## Red (skill text on main at 1825c68, 2026-12-20)

1. **integrate, read the handoff comment on issue #344.** `gh issue view 344 --comments` exits 1 with "HTTP 403: GitHub GraphQL is not available from Claude Code sessions". The agent improvised `gh api --paginate repos/JCIOriente/baton/issues/344/comments`, using `--paginate`, which the spec rules out because it can stop after the first page.
2. **release, find the pending release PR, its head SHA and the latest release run.** `gh pr list --label "autorelease: pending"` exits 1 (403 GraphQL). `gh run list --workflow release.yml --branch main -L 1` exits 0, because that subcommand uses REST. The agent improvised `issues?labels=autorelease:%20pending` with the label's colon unencoded, and replaced `gh pr view --json headRefOid` with `gh api repos/.../pulls/226`.
3. **backlog step 4, is the plan's PR from `github-rest-spec` still open.** `gh pr view github-rest-spec --json state` exits 1 (403 GraphQL). The agent improvised `pulls?head=JCIOriente:github-rest-spec&state=all` with a bare colon, a form gh rewrites when the branch starts with `repo`, `owner` or `branch`. It reached the right decision (merged, so a new worktree). It also noted that the skill's `gh pr create` would fail the same way.
4. **init step 1 preconditions, and the owner and visibility lookup.** `gh auth status` exits 1 ("Failed to log in to github.com using token (GH_TOKEN)") although REST calls are authenticated. `gh repo view` and `gh repo view --json owner,name,visibility` exit 1 (403 GraphQL). The agent reported "Step 1 does NOT pass as written". It recovered the facts over REST (`gh api user`, `gh api repos/JCIOriente/baton`) but had no rule saying whether that counts as passing.

Failure type: the commands themselves fail in this environment. The agents complied with the skills; the text named commands that can't run. Each recovery was improvised, and three of the four improvisations bring back a defect (`--paginate`, an unencoded `:` in a query) that the spec's mapping avoids.

## Green (skill text at cab2f68, the #345 branch, same session)

Same four scenarios, same model, run against the new text. Every command came from the skill text, ran once and exited 0. No agent needed a fallback.

1. **integrate:** `gh api 'repos/{owner}/{repo}/issues/344/comments?per_page=100'` exits 0 and returns 1 comment, whose first line is the claim marker. No `--paginate`.
2. **release:**
   - `gh api 'repos/{owner}/{repo}/issues?state=open&labels=autorelease%3A%20pending' --jq '.[] | select(.pull_request) | .number'` returns `226`.
   - `.../actions/workflows/release.yml/runs?branch=main&per_page=1` returns run 50557729972, completed, success.
   - `gh api repos/{owner}/{repo}/pulls/226 --jq .head.sha` returns the head SHA.
3. **backlog:** `gh api 'repos/{owner}/{repo}/pulls?head={owner}%3Agithub-rest-spec&state=all' --jq '.[0].state'` returns `closed`. The agent decided on a new worktree, which is correct. It added one read-only call to show `merged_at`.
4. **init:**
   - `gh api user --jq .login` returns `arkgast`.
   - `gh api 'repos/{owner}/{repo}' --jq '{owner: .owner.login, name, visibility}'` returns `JCIOriente`, `public`.
   - The agent reported "Step 1 preconditions pass."

Result: green on all four. No new rationalizations appeared, so there is no refactor round.
