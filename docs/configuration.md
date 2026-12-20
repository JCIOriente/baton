# Configuration

Each project describes its workflow in `.baton/config.json`. `/baton:init` writes it with you;
anything left out falls back to the defaults. See
[`templates/config.example.json`](../templates/config.example.json) for a full example.

## Key fields

- `stacks`: which guides and reviewers apply
- `setup`: `[{ name, run, cwd? }]`, run in every new task worktree (e.g. dependency install)
- `validate`: `[{ name, run, cwd?, gates?, stages?, blocking?, reason? }]`, the project's
  checks. `gates` names the catalog gates a step covers. `stages` picks where it runs: `commit`
  (the pre-commit hook), `local` (`baton verify`) and `ci` (`baton verify --stage ci`); the
  default is `local` and `ci`. Every blocking step must pass before `baton done` opens a PR. A
  step with `blocking: false` needs a `reason`; when it fails, the failure is reported and the
  run goes on. A step that covers `secrets`, `install`, `format`, `types` or `unit-tests` must
  block: `blocking: false` on it makes the config fail to load. Such a gate may still be skipped
  with a reason in `gates.skip`, if no step covers it. The PR body uses
  [`templates/pr-body.md`](../templates/pr-body.md): at most two paragraphs, plus a `Validated:`
  line
- `gates.skip`: `{ "<gate>": "<reason>" }`, catalog gates this repo deliberately doesn't run
- `structure`: `{ maxLines?, exclude?, allowlist? }`, the file size limit `baton structure`
  enforces for the `structure` gate, which applies to every repo. `maxLines` is the most lines a
  counted file may have (default 500); `exclude` lists globs for generated or vendored code that
  isn't counted; `allowlist` maps a repo-relative path to the exact line count a long file may
  keep, and only shrinks
- `presets`: `{ "<name>": { choices, platforms?, stacks?, adr } }`, the recorded stack choices
  from the decision brief (`templates/decision-brief.md`). `web-frontend`, `node-service` and
  `rust-service` are baton's presets; any other name is a custom preset and lists its `stacks`.
  `choices` hold libraries only. An enabled `react`, `node` or `rust` stack no entry covers
  prints a trigger line in the session context
- `tools`: `{ "<key>": "<tool>" }`, the repo-wide tool picks, keyed as in the stack guides' Gate
  tools tables (`ts-lint`, `rust-audit`, `package-manager`, `secrets`, ...). `package-manager` is
  `npm`, `pnpm`, `yarn` (berry, v2+) or `bun`; yarn classic (v1) isn't supported
- `deployables`: `[{ path, kind, stacks?, skip?, dependsOn? }]`, one entry per thing the repo
  ships (several make a monorepo). `path` is the repo-relative directory (`.` or `/`-joined
  segments, unique) and `kind` one of the kinds under Kinds below. Entries may nest: a file
  belongs to the deepest deployable holding it. `stacks` is a non-empty subset of the top-level
  `stacks` that applies to this deployable. `skip` is `{ "<gate>": "<reason>" }` like
  `gates.skip`, for this deployable only. `dependsOn` lists the deployable paths this one may
  use (not itself, no duplicates, no cycle; absent means none), and `baton structure` checks
  it against the manifests. The repo-level gates `secrets`, `install`, `audit` and `structure`
  can't be skipped in a deployable's `skip` (only in `gates.skip`), whatever the number of
  entries. With two or more deployables, every other gate must be covered or skipped per
  deployable
- a `validate` step's `deployables`: an array of recorded deployable paths the step covers.
  Without it, a step with a `cwd` other than `.` that a deployable holds covers that deployable.
  A step with no `cwd`, `cwd` `.`, or a `cwd` no deployable holds is a repo step and covers
  every deployable
- `verify`: `{ maxMinutes? }`, an integer of at least 1. When a full `baton verify` run (not
  narrowed, every selected step run, in text mode and not `--json`) takes longer, it prints a
  line asking you to split the gate: static checks and tests in separate steps,
  per-deployable runs with `--repo` and `--deployable`, CI jobs in parallel
  ([`templates/ci.yml`](../templates/ci.yml))
- `ci`: `{ enabled, reason? }`, whether the repo has CI; `reason` is required when it hasn't
- `tasks.repo`: `"owner/name"`, or `null` to use the git remote. How baton reaches GitHub:
  [GitHub access](github.md)
- `workflow.phases`: reorder or drop built-in phases, or add your own with
  `workflow.custom: { "<phase>": "docs/process/<phase>.md" }`
- `workflow.requireSpec | requireTdd | requireReview | baselineOnStart`: the gates
- `review.scopeToDiff`: off by default (every stack reviewer runs). When on, a stack reviewer is
  skipped only when the diff provably doesn't touch its stack
- `hooks.factGate`: opt-in investigate-before-edit gate
- `hooks.worktreeOnly`: on by default; every change happens in a linked worktree (see
  [Worktree guard](architecture.md#worktree-guard-on-by-default)). `false` turns both guards off
- `conventions`: project rule files that override the stack guides

## Stacks and guides

`typescript`, `javascript`, `react`, `node`, `rust`, `rust-tokio-postgres`, `postgres`,
`api`, `openapi`, `i18n`, `e2e`, plus the always-on `common` baseline.

## Kinds

A kind profile describes what the repo ships: `web-app`, `node-service`, `rust-service`,
`desktop-app`, `library` or `cli`. Set it in `deployables`; the profile is `kinds/<kind>.md`, read
with the stack guides.

## Releases

Releases and publishing are opt-in. The release step of `baton:init` turns them on: it sets
`release.enabled` and `release.publish` in `.baton/config.json` and writes the release-please
files and workflow. When enabled, release-please maintains a release PR with the next version
(from the merged PR titles) and the generated changelog. Merging that PR tags `vX.Y.Z`
(e.g. `v0.2.0`, no package name), and CI publishes that version to the configured registries.
`baton:release` merges the release PR when you ask. See the
[release phase spec](specs/2026-10-28-release-phase.md).

## CLI

`baton help` lists every command. Read commands accept `--json`.

`baton verify [--stage S] [--only NAME] [--deployable PATH | --repo]`: `--deployable PATH` runs
the deployable steps covering PATH; `--repo` the repo steps. They can't be used
together, compose with `--stage` and `--only`, and make a narrowed run (not a gate run). A CI
matrix of `baton verify --stage ci --repo` plus one `--deployable <path>` job per entry runs
every step once, except a step whose `deployables` lists several paths, which runs in each of
their jobs.
