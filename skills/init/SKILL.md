---
name: init
description: Use when the user wants to set up or reconfigure the baton workflow in a repository.
disable-model-invocation: true
---

# Set up baton in this repo

1. **Preconditions:** this is a git repo, `gh api user --jq .login` succeeds, and a GitHub remote
   exists (`gh api repos/{owner}/{repo}`). If any of these fails, explain what is missing and stop.
2. **Generate the config:** `baton init`. It detects stacks from `package.json`, `Cargo.toml`
   and OpenAPI files (root and `apps/*`, `packages/*`, `crates/*`, `services/*`), and suggests
   setup and validation commands.
3. **Review it with the user**, one topic at a time. Show the detected values, don't just
   accept them:
   - **stacks**: `typescript`, `javascript`, `react`, `node`, `rust`, `rust-tokio-postgres`,
     `postgres`, `api`, `openapi`, `i18n`, `e2e`. Only enabled guides and reviewers load. The
     `common` baseline always loads.
   - **decision brief**: for the enabled preset stacks (`react`, `node`, `rust`), run the brief
     from `${CLAUDE_PLUGIN_ROOT}/templates/decision-brief.md`, one message for all of them, and
     record the picks as it says. With no preset stack, run only step 1's kind question and
     step 6's `deployables` record. When `baton init` detected a kind, it printed
     `Kind: <kind> (<evidence>). The decision brief confirms it.` and the brief confirms or
     changes it; with none detected, ask the question with "detection now: none". The skeleton
     `baton init` wrote in step 2 (detected stacks, suggested commands) is scaffolding for this
     review, not a recorded choice. **Write `presets`, `tools`, `ci` and `deployables` only
     after the user picks, and commit nothing before step 9.**
   - **setup**: commands for every new task worktree, e.g. dependency install. Add a `cwd` for
     monorepo packages.
   - **validate**: commands that must pass before a PR, in order, fastest first. Make sure every
     command really exists. Add a `cwd` for packages:
     `{ "name": "web-test", "run": "pnpm test", "cwd": "apps/web" }`. The suggested `secrets`
     step needs [gitleaks](https://github.com/gitleaks/gitleaks). For a public repo, keep it.
     **One step per check, and `baton verify` is the only entry point** for the commit hook,
     local runs and CI (ADR-0003). A recipe step (`R(name)` in the Gate tools tables) calls the
     repo runner's recipe: `make <name>`, `just <name>` or `<bin> run <name>` (`npm`, `pnpm`,
     `yarn`, `bun`). Secrets, install, audit, structure and publish run directly, and so do Rust
     commands in a repo without a runner. A `make ci` that runs the same recipes may stay as a
     convenience; `validate` never runs it in place of the steps.
     Unless `ci.enabled` is `false`, offer `${CLAUDE_PLUGIN_ROOT}/templates/ci.yml` as
     `.github/workflows/ci.yml` (replace
     `<base-branch>` with `git.baseBranch` and `{{version}}` with `version` from
     `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`; uncomment the tool-install slot for
     what `validate` needs). It runs `baton verify`, so CI uses the same entry point.
     Modules that others depend on can add their own downstream checks here.
     After the brief, reconcile the skeleton with the recorded `tools` and `ci`:
     - Rewrite each step a recorded tool changes, following "Suggested steps" under the Gate
       tools table of `${CLAUDE_PLUGIN_ROOT}/stacks/<language>.md`: the merge, the runner, the
       direct commands.
     - With `ci.enabled: false`, set an existing `e2e` step's `stages` to `["local"]`, and for
       doctor's `runs only in stage ci, but ci.enabled is false` finding, move the step to
       `local` or skip its gate with a reason.
     - Run `baton doctor` and add each step it prints after `. Suggested: ` (two steps are
       joined by `; `). When the suggestion is `the step for gate '<g>' covers it`, add the
       gate to that step's `gates` instead of adding a step.
     - For a note (`. No generic command: ...`), ask the user for the command or the skip
       reason. For `. Record tools.package-manager first.`, record it and rerun `baton doctor`.
     - A skip takes the gate out of its step's `gates`: split a merged step first, and remove a
       step with no gate left. A covered gate can't also be in `gates.skip`.
     - After a changed kind, rerun `baton doctor` and handle its new gate gaps as above. A repo
       with several deployables reruns `baton doctor` too and takes the per-deployable suggestions
       (steps with a `deployables` key, named `<slug>-<name>`).
     - Check that a `tests` step listing `integration-tests` runs that suite, not only the unit
       tests.
     - Check that every recipe a step calls exists and does what its gate needs. The `e2e`
       recipe runs only the smoke set, `playwright test --grep @smoke` ("Smoke set" in
       `stacks/e2e.md`). Offer to add or fix a recipe with the Gate tools example command.

     **Existing repo:** a repo with code runs each step's command once, and for each one that
     fails follows `${CLAUDE_PLUGIN_ROOT}/templates/adoption.md`, where the user picks per gate.
   - **structure**: show `structure.maxLines` as the brief set it (500 unless the user changed
     it). The structure gate fails a file over that many lines.
   - **workflow**: phases and gates (`requireSpec`, `requireTdd`, `requireReview`,
     `baselineOnStart`). For a project-specific phase, add it to `phases` and point
     `workflow.custom.<phase>` to an instructions file in the repo (e.g.
     `docs/process/security-audit.md`). Offer to draft that file.
   - **review.scopeToDiff**: off by default, so every enabled stack's reviewer runs on every
     change. Turning it on skips a stack reviewer only when the diff provably doesn't touch that
     stack. Leave it off unless review cost becomes a problem.
   - **hooks.factGate**: opt-in. Before the first edit of each file in a session, the agent must
     state facts (importers, affected API, the user's instruction). It improves care on large
     codebases, but adds one round trip per file.
   - **conventions**: project rule files that override the guides (e.g. `docs/conventions.md`).
     Offer to create it. `baton:retro` adds lessons to it over time.
   - **git**: base branch, branch prefix, worktree root, merge strategy.
   - **release.enabled**: opt-in, off by default. Generated versions, CHANGELOG and releases.
     Step 8 sets it up; leave it `false` here.
4. **Validate:** `baton config` must print the config without errors, and `baton doctor` reports
   missing tools, stacks not enabled, and dependency versions older than the guides assume.
5. **Labels:** `baton labels` creates the status/priority labels on GitHub. Confirm with the
   user first, since this writes to the remote repo.
6. **Protect the base branch** (suggest; run only after the user confirms). It is enforced by
   GitHub, so no agent or local hook can skip it: require a pull request, require the CI checks
   that run the same commands as `validate`, and block force-pushes and deletion. For example:
   ```bash
   gh api -X PUT repos/{owner}/{repo}/branches/<baseBranch>/protection --input - <<'JSON'
   { "required_status_checks": { "strict": true, "contexts": ["<ci check name>"] },
     "enforce_admins": true,
     "required_pull_request_reviews": { "required_approving_review_count": 0 },
     "restrictions": null, "allow_force_pushes": false, "allow_deletions": false }
   JSON
   ```
   Raise `required_approving_review_count` to 1 once the project has a second maintainer.
   With `ci.enabled: false`, still require the pull request, but send
   `"required_status_checks": null` and tell the user why: the repo has no CI check, and a
   required check that never reports blocks every merge.
7. **Squash commit message** (when `git.mergeStrategy` is `squash`; suggest, run only after the
   user confirms). GitHub's default squash message stacks every commit message and trailer in
   the PR. Use the PR title and body instead, so the commit on the base branch is the
   Conventional Commit title plus the short PR body:
   ```bash
   gh api -X PATCH repos/{owner}/{repo} -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY
   ```
8. **Releases** (only when `git.mergeStrategy` is `squash`). Ask whether the project wants
   generated releases: release-please keeps a release PR open, and merging it bumps the version,
   updates `CHANGELOG.md`, tags `v<version>` and creates the GitHub Release. The trade-off:
   versions and notes come from PR titles, and it needs a token only a maintainer can create.
   **Default no.** On no, leave `release.enabled: false` and write nothing. On yes:
   1. Set `release.enabled: true` in `.baton/config.json`.
   2. Read the current version: root `package.json` (`release-type: node`), else root
      `Cargo.toml` (`rust`), else `version.txt` (`simple`, which keeps the version there). With
      none, use `0.0.0`.
   3. Write the three files from `${CLAUDE_PLUGIN_ROOT}/templates/release/`:
      - `release-please-config.json`: set `release-type`. List other files that carry the
        version in `extra-files`, e.g.
        `{ "type": "json", "path": ".claude-plugin/plugin.json", "jsonpath": "$.version" }`.
        Set `"last-release-sha"` (top level) to the last release's commit when release-please
        can't find it from a `v<version>` tag, or it lists every past commit:
        - latest tag (`git describe --tags --abbrev=0`) isn't `v<version>`: its commit
          (`git rev-list -n 1 <tag>`);
        - no tags and the version isn't `0.0.0`: the commit that set the current version,
          confirmed with the user. Find it with
          `git log -1 --format=%H -S'"version": "<version>"' -- package.json`
          (`-S'version = "<version>"' -- Cargo.toml`, or `git log -1 --format=%H -- version.txt`).
          Never default to `HEAD` while `## Unreleased` has entries: release-please ignores
          commits at or before `last-release-sha`, so those entries would be lost;
        - no tags and `0.0.0`: leave it out.
      - `.release-please-manifest.json`: `{ ".": "<version>" }`.
      - `.github/workflows/release.yml`: replace `<base-branch>` with `git.baseBranch`. If the
        file exists and lacks the "Written by baton:init" header, show it and ask before
        replacing it.
   4. If `CHANGELOG.md` has a `## Unreleased` section, match each entry to the commits since
      the last release (`git log <last release commit>..HEAD`, or `git log HEAD` for `0.0.0`).
      For each entry no `feat` or `fix` commit covers, propose an override on its source PR's
      body, and edit the body only after the user confirms. Check first that the PR's merge
      commit comes after the last release commit
      (`git merge-base --is-ancestor <last release commit> <merge commit>` and not equal to it);
      release-please never reads an older PR, so its entry can't be kept this way:
      ```text
      BEGIN_COMMIT_OVERRIDE
      <feat or fix>(<scope>): <the entry>
      END_COMMIT_OVERRIDE
      ```
      The block replaces that PR's commit message, so keep the PR's own line in it if it had
      one. An entry with no source PR goes as an extra line in another PR's block, or ask the
      user what to do with it.
      **Remove `## Unreleased` only once every uncovered entry has a confirmed override on a PR
      after the last release.**
      Otherwise keep the section and list the entries the generated notes would lose. Keep the
      header and older sections; release-please adds new versions above them. Never create
      `CHANGELOG.md`; release-please does on the first release.
   5. The token lives in a `release` environment limited to the base branch, so a workflow on
      another branch can't read it. **The environment must exist with that branch policy before
      the token is saved.** Offer to create it, and run only after the user confirms (on a
      re-run, skip the POST if `gh api repos/{owner}/{repo}/environments/release/deployment-branch-policies`
      already lists the base branch):
      ```bash
      gh api -X PUT repos/{owner}/{repo}/environments/release --input - <<'JSON'
      { "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
      JSON
      gh api -X POST repos/{owner}/{repo}/environments/release/deployment-branch-policies -f name=<baseBranch>
      ```
      If the user declines or a call fails (e.g. 403), tell them to create it in Settings >
      Environments: name `release`, deployment branches "Selected branches" with
      `git.baseBranch`. Never fall back to a repo secret, and don't let the first workflow run
      create the environment, since that one has no branch limit.
      Then tell the user to create a fine-grained personal access token: Repository access
      "Only select repositories" with this repo; permissions Contents, Pull requests and Issues
      set to read and write (Metadata read is added automatically); and an expiry. Save it as the environment secret
      `RELEASE_PLEASE_TOKEN` in the repo's Settings > Environments > release > Environment secrets. Note the expiry date. The release
      PR's author is the token owner, so once approvals are required, another maintainer
      approves it.
   6. **Publishing.** Ask whether to publish packages from the release tag. Offer only what
      the repo can publish: `npm` for a root `package.json` without a truthy `private`,
      `crates` for a root `Cargo.toml` without `publish = false`. If the user asks for a target
      that isn't offered, say why. **Default none.** Set `release.publish` to the answer
      (`[]`, `["npm"]`, `["crates"]` or both). Trim `.github/workflows/release.yml` by its
      markers. A line `# baton:init: keep this <job|step> only when release.publish has "<target>"`
      marks the block below it: the comment lines right under the marker, the job key or
      `- ` step line, every more-indented line after it, and the blank lines that follow. For a
      chosen target delete only the marker line; otherwise delete the marker and its block.
      Remove each deleted job's name from `publish`'s `needs:` line. If `publish` has no step
      left, delete it with the comment above it, and the `# Publishing:` comment block with the
      blank lines after it. The build and verify jobs run dependency and build
      code without credentials; `publish`, the only job with id-token, publishes what they built,
      npm before crates.io, after one approval. The jobs set up Node 26; if the project has
      `.nvmrc`, `.node-version` or an `engines.node` floor, use that version instead, but never
      below 24 (npm trusted publishing needs npm 11.5.1+). Keep the file header ("Written by
      baton:init"). Then tell the user, per target:
      - `build-npm` installs with `npm ci` only when `package-lock.json` exists, then runs
        `npm run build --if-present` and `npm pack`. A repo using pnpm, yarn or bun must adapt
        the install step.
      - A package not yet on the registry: the first release still happens, and its `publish`
        job fails because no trusted publisher exists yet. The registry only accepts one for a
        package that exists, so the maintainer clones that release's tag into a clean directory
        (`git clone --depth 1 --branch v<version> <repo-url> <tmp dir>`), reviews
        `npm pack --dry-run` / `cargo package --list`, publishes that version by hand with their
        own 2FA, then adds the trusted publisher. **Never create a CI token for it**, even if
        asked. Only a maintainer who can't publish interactively uses a granular token that
        bypasses 2FA: short-lived, used once from their machine, deleted right after. CI
        publishes every later version; a re-run skips a version already on the registry. Agents
        never tag or publish.
      - To retry a failed publish, use "Re-run failed jobs" (`gh api -X POST repos/{owner}/{repo}/actions/runs/<id>/rerun-failed-jobs`) within
        7 days; "Re-run all jobs" doesn't publish. A re-run skips a version the registry has.
      - After the first CI publish, revoke any old registry tokens.
      - Add `npm publish --dry-run` / `cargo publish --dry-run` to the repo's CI script
        on a fresh checkout, before any build step, so a package that can't publish or a missing
        build fails before the release.
   7. **The `publish` environment** (when `release.publish` isn't empty). Read
      `gh api repos/{owner}/{repo} --jq '{owner: .owner.login, name, visibility}'` and the environment as it is:
      `gh api repos/{owner}/{repo}/environments/publish` (404: it doesn't exist) and
      `gh api repos/{owner}/{repo}/environments/publish/deployment-branch-policies --jq '.branch_policies[].name'`.
      **If it exists, show its reviewers, `prevent_self_review` and branch policy, and propose
      only what is missing. Never remove a reviewer, turn a protection off or widen the branch
      policy.** A PUT replaces the whole protection, so a PUT to an existing `publish` sends
      its current reviewers, `prevent_self_review` and `wait_timer` together with the addition,
      never the new piece alone. Otherwise offer to create it with the user as required
      reviewer and deployments limited to the base branch. Run each write only after the user
      confirms:
      ```bash
      id=$(gh api user --jq .id) || exit 1
      gh api -X PUT repos/{owner}/{repo}/environments/publish --input - <<JSON
      { "reviewers": [ { "type": "User", "id": $id } ], "prevent_self_review": false,
        "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
      JSON
      gh api -X POST repos/{owner}/{repo}/environments/publish/deployment-branch-policies -f name=<baseBranch> -f type=branch
      ```
      If `gh api user` fails, stop and have the user sign in again (`gh auth login`); never guess the id.
      Skip the POST when the list above already has the base branch. Leave "prevent
      self-review" off: a solo maintainer merges and approves. Suggest turning it on when the
      repo has more than one maintainer. Decide by GitHub's answer, not by visibility:
      - **GitHub rejects `reviewers`** (on Free, Pro and Team they work only in public repos):
        report the error, repeat the PUT without `reviewers`, add the branch policy, and say
        there is no approval step: merging the release PR is then the only gate.
      - **The environment or branch-policy calls fail** (a private repo on Free has neither):
        say plainly that `publish` then has no approval and no branch limit, so anyone with
        write access can publish through OIDC from any branch. Suggest making the repo public,
        upgrading the plan, or not publishing from CI (`release.publish: []`). Don't let the
        first workflow run create `publish`.
      For any other failure, report it and give the same settings for Settings > Environments.
      Then print, for each configured package, the trusted publisher to add on the registry
      (no registry token is stored):

      | Field | Value |
      |---|---|
      | Owner | `owner.login` from `gh api repos/{owner}/{repo}`, exact case (`AcmeLabs`, not the remote's `acmelabs`) |
      | Repository | `name` |
      | Workflow | `release.yml` |
      | Environment | `publish` |
      | npm only: allowed actions | "npm publish" ticked; "npm dist-tag" not needed |

      crates.io has no allowed-actions setting. A mismatch in any field fails the publish with
      `E403 ... OIDC permission denied` (npm) or a 403 (crates.io).
      **Re-running this step on the old layout** (`publish-npm` / `publish-crates` jobs, which
      `baton doctor` reports): tell the user to change the environment of each existing
      trusted publisher, on every registry, from `release` to `publish`, or the next publish
      fails.
   8. Suggest, and run only after the user confirms, protecting tags and releases. The ruleset
      blocks updating and deleting `v*` tags, and may also restrict creating them. With the
      `creation` rule, the owner of `RELEASE_PLEASE_TOKEN` must be a bypass actor, or
      release-please can't tag. That owner may not be the person running `gh`: ask the user
      which account created `RELEASE_PLEASE_TOKEN`. If
      `gh api repos/{owner}/{repo}/rulesets --jq '.[] | select(.name=="release tags") | .id'`
      prints an id, don't POST: show `gh api repos/{owner}/{repo}/rulesets/<id>` and, for a
      change the user confirms, `gh api -X PUT repos/{owner}/{repo}/rulesets/<id> --input -`
      with its current rules and bypass actors plus the addition. Otherwise:
      ```bash
      owner_id=$(gh api users/<token owner login> --jq .id) || exit 1
      gh api -X POST repos/{owner}/{repo}/rulesets --input - <<JSON
      { "name": "release tags", "target": "tag", "enforcement": "active",
        "bypass_actors": [ { "actor_id": $owner_id, "actor_type": "User", "bypass_mode": "always" } ],
        "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
        "rules": [ { "type": "creation" },
                   { "type": "update", "parameters": { "update_allows_fetch_and_merge": false } },
                   { "type": "deletion" } ] }
      JSON
      gh api -X PUT repos/{owner}/{repo}/immutable-releases
      ```
      Without `creation`, drop that rule and `bypass_actors`.
   9. Run `baton doctor`; it must report no release mismatch.

   To turn releases on later, or after a config change, run step 1 (preconditions) and then
   all of step 8, skipping `baton init` (it refuses when a config exists). Step 8 rewrites the
   three files from the templates and the current config.
9. **Commit** `.baton/config.json` (and the docs dirs) so every contributor and session
   shares the same workflow. This adoption commit is the one commit made in the main checkout:
   the guards allow it because `HEAD` has no config yet.
10. **Install the git guard:** run `baton hooks install` and show the user its output. It
    refuses later commits in the main checkout while `hooks.worktreeOnly` is on. When it prints
    a line to add to an existing hook or hook manager, show that line and let the user add it.

**Re-runs** of single steps after adoption (for example step 8 alone) happen in a worktree
from `baton worktree add <name>`, never in the main checkout, and reach the base branch by PR.

The full schema with defaults is in `${CLAUDE_PLUGIN_ROOT}/templates/config.example.json`.
