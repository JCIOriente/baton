# Engineering standard, gate policy: advisory tiers, `init` suggestions and adoption — Spec

- Status: draft
- Date: 2026-11-30
- Owner: Arnold Gandarillas
- Related: #137 (umbrella; this is spec 3b of its spec 3), [gates core spec](2026-11-16-gates-core.md),
  [structure spec](2026-11-17-structure-guards.md), [presets spec](2026-11-30-presets-brief.md)
  (spec 3a), [ADR-0003](../adr/0003-validate-is-the-gate-list.md),
  [ADR-0004](../adr/0004-presets-record-stack-choices.md), #234 (lint and dead-code baselines),
  #235 (gate-integrity review), #237 (scheduled runs)

## TL;DR
- Five gates can never be advisory: `secrets`, `install`, `format`, `types` and `unit-tests`. A
  `validate` step that covers one of them with `"blocking": false` is a config error. Every other
  gate may be advisory with a reason, and any gate may be skipped with a reason.
- `baton init` suggests one step for every applicable gate, in catalog order, `secrets` first.
  That includes `format`, `audit` and `structure`. `baton doctor` builds each uncovered gate's
  suggestion from the recorded `tools`, and the init skill reconciles its skeleton with it after
  the brief.
- Policy:
  - audit blocks at PR time at high severity;
  - the e2e smoke set blocks in the `ci` stage, or in `local` for a repo without CI;
  - coverage is a report on the tests step and never fails;
  - the commit hook is recommended and opt-in.
- `templates/adoption.md` (new) walks an existing repo onto the gates:
  - inventory;
  - run each missing gate once;
  - fix, baseline or skip;
  - one gate per PR.
- The brief gains the audit, e2e and coverage items. `skills/init/SKILL.md` stops recommending a
  single `make ci` step, which ADR-0003 replaced.

## Change in a nutshell
A pnpm repo with TypeScript and React runs `baton init`. Today it gets four steps, `secrets`
last, which `baton doctor` then flags as out of order and as missing `format`, `structure`,
`install`, `audit`, `unused-deps` and `build`. After this spec the skeleton covers every
applicable gate, in catalog order:

```json
"validate": [
  { "name": "secrets", "gates": ["secrets"], "run": "gitleaks git --no-banner --redact --log-opts=\"origin/main..HEAD\"" },
  { "name": "install", "gates": ["install"], "run": "pnpm install --frozen-lockfile" },
  { "name": "format", "gates": ["format"], "run": "pnpm run format" },
  { "name": "lint", "gates": ["lint"], "run": "pnpm run lint" },
  { "name": "structure", "gates": ["structure"], "run": "baton structure" },
  { "name": "types", "gates": ["types"], "run": "pnpm run types" },
  { "name": "unused-deps", "gates": ["unused-deps"], "run": "pnpm run unused-deps" },
  { "name": "audit", "gates": ["audit"], "run": "pnpm audit --audit-level high" },
  { "name": "tests", "gates": ["unit-tests"], "run": "pnpm run tests" },
  { "name": "build", "gates": ["build"], "run": "pnpm run build" }
]
```

The brief then records `"ts-format": "biome", "ts-lint": "biome"`. `baton doctor` prints nothing
new, because every gate is covered. The init skill reads the recorded tools and the Gate tools
table, and turns the two steps into the one Biome runs:

```json
{ "name": "lint", "gates": ["format", "lint"], "run": "pnpm run lint" }
```

It then checks that each recipe exists in `package.json` and offers to add any missing one with
the Gate tools example command.

The same repo later adds Playwright, and the user enables the `e2e` stack. `baton doctor` says:

```text
- [gates] gate 'e2e' applies (stack e2e enabled) but no step covers it and gates.skip doesn't list it. Suggested: {"name":"e2e","gates":["e2e"],"stages":["ci"],"run":"pnpm run e2e"}
```

With `"ci": { "enabled": false, "reason": "..." }` the suggestion carries `"stages":["local"]`
instead.

A step that marks `format` advisory now stops every command:

```text
Invalid .baton/config.json:
  - validate[2] 'format': gate 'format' can't be advisory (secrets, install, format, types and unit-tests always block)
```

## Problem
- Spec 1 lets any step be advisory with a reason (`cli/lib/config.mjs:213-215`). So a repo can
  turn its secrets scan or its formatter into a warning, and baton still calls the run green.
- `baton init` suggests only fmt, clippy, tests, typecheck, lint and secrets
  (`cli/lib/detect.mjs:94-109`):
  - no format check for JS, no audit, no `structure`, no install and no build;
  - `secrets` comes last, which fails `doctor`'s order check on the config `init` just wrote.
- The init skill still tells users to put every check in one `make ci` step
  (`skills/init/SKILL.md:29-31`), which ADR-0003 replaced.
- Nothing tells an existing repo how to turn the gates on without a big-bang fix.
- Audit timing, the e2e smoke set and coverage were left to "spec 3" by spec 1 (Non-goals), and
  spec 3a passed them here.

## Goals / Success criteria
1. `validateConfig` reports
   `validate[<i>] '<name>': gate '<g>' can't be advisory (secrets, install, format, types and unit-tests always block)`
   for each never-advisory gate a step covers with `"blocking": false`. The other twelve gates
   accept an advisory step with a reason, as today. `gates.skip` accepts all seventeen, as today.
2. `baton init` writes `validate` from `suggestValidate` (moved to `cli/lib/suggest.mjs`). It
   suggests:
   - one step for each applicable gate that has a generic command (Interfaces), in catalog order
     of each step's first gate;
   - no step for a gate that doesn't apply.
3. `baton doctor`'s uncovered-gate finding keeps its text and appends either
   `. Suggested: <step JSON>`, with one or more steps separated by `; `, or
   `. No generic command: add a step that checks <catches>, or skip it in gates.skip with a reason.`
   The suggestion is built from the recorded `tools`, `ci` and `release.publish`, and from the
   detected package manager when `tools` has none.
4. `baton doctor` reports `step '<name>' runs only in stage ci, but ci.enabled is false, so it never runs`
   for each step whose stages are exactly `["ci"]` when `ci.enabled` is `false`. It reports
   nothing when `ci` is absent or enabled.
5. A suggested `e2e` step has `"stages": ["ci"]` unless `ci.enabled` is `false`, where it has
   `"stages": ["local"]`.
6. `cli/baton.mjs` doesn't grow: it stays at or under its allowlisted 1111 lines.
7. `templates/decision-brief.md`:
   - gains an audit item, an e2e item when the `e2e` stack is enabled or a web or desktop UI is in
     play, and a coverage item;
   - leans "on" for the commit hook, recorded as `on` only when the user picks it, else `off`;
   - lists tool config files and task-runner files under "Already settled".
8. `templates/adoption.md` (new) gives the adoption flow (Interfaces). `skills/init/SKILL.md`
   sends an existing repo to it. `skills/spec/SKILL.md` reads it when the user asks to adopt the
   gates or close `doctor`'s gate gaps.
9. `skills/init/SKILL.md`'s validate topic:
   - says one step per check, each calling a recipe of the repo's runner, with `baton verify` as
     the only entry point (ADR-0003);
   - says how to reconcile the skeleton with the recorded tools after the brief.
10. Guides:
    - `stacks/common.md` gains the audit policy with its no-ignore-list fallback, and the coverage
      rule;
    - `stacks/e2e.md` gains a "Smoke set" section;
    - the Gate tools tables gain the `coverage` key and match the suggested commands.
11. `skills/verify/SKILL.md` forbids marking a step advisory, adding a `gates.skip` entry or
    removing a stage from a step to get green.

## Non-goals
| Item | Owner |
|---|---|
| Lint and dead-code baselines that only shrink | #234. Until then a failing lint or dead-code gate is fixed, made advisory with a reason, or skipped |
| Gate-integrity review: every check a diff loosens | #235. This spec adds only the verify rule (Goal 11) |
| Scheduled full e2e suite and scheduled audit | #237 |
| `gate`/`review` tags on guide rules, default mechanical lint rules | #236 |
| Kind profiles, units, monorepos, test-level definitions | spec 4 |
| Detecting tools from config files (`biome.json`, `.eslintrc`, `justfile`) in `baton init` | not planned: the brief's "Already settled" rule has the agent read them and record them as kept |
| A command that writes the reconciled `validate` | not planned: baton prints, the agent edits, the user reviews (as in spec 2) |
| A coverage threshold or ratchet | not planned (#137 §8: a percentage rewards tests without assertions) |

## Approaches
The owner accepted these picks on 2026-11-19, from an architect review and a Codex review of the
first spec 3 proposal (recorded in #137's last section). They aren't reopened here:
- **Audit:** blocking at PR at high severity, following `stacks/common.md` Dependencies. When no
  patched version exists and the ecosystem has no ignore list (npm, yarn classic), the audit step
  may be made advisory with a reason and a removal condition, which review sees.
- **Advisory tiers:** never advisory, as a config error: `secrets`, `install`, `format`, `types`,
  `unit-tests`. Every other gate may be advisory with a reason; skip stays allowed for every gate
  with its reason. Lint leaves the never-advisory list until lint baselines exist (#234).
- **E2E:** the smoke set blocks in the `ci` stage, and in `local` only for repos without CI. The
  full suite on a schedule is #237.
- **Coverage:** no gate; an advisory report offered in the brief.
- **Commit hook:** recommended in the brief, opt-in.
- **init:** fix the init skill against ADR-0003; `suggestValidate` in catalog order, suggesting
  only applicable gates, including `format`, `audit` and `structure`, from the recorded `tools`.
- **Adoption,** as skill guidance: inventory, run each missing gate once, then fix, baseline or
  skip; one gate per PR; reuse spec 2's allowlist pattern.
- **Brief:** gains the e2e, coverage and audit items.

Picked by the owner on 2026-11-30. An Opus reviewer and a Codex reviewer each leaned the same
way on all three:
- **How suggestions follow the recorded `tools`, given that `baton init` runs before the brief:**
  - (a) one suggestion function, used by `baton init` and by `doctor`'s gap findings, with the
    init skill reconciling its skeleton after the brief;
  - (b) a new `baton suggest` command;
  - (c) the init skill maps tools to commands by hand.

  Picked: (a). It needs no new command, so `cli/baton.mjs` (allowlisted at its exact size) doesn't
  grow. The same `doctor` line serves a repo that adopts the gates later.
- **Where the adoption guidance lives:**
  - (a) a template, `templates/adoption.md`, read by the init and spec skills;
  - (b) a section in the init skill only;
  - (c) a new `baton:adopt` skill.

  Picked: (a). It works the way the decision brief does, and an existing baton repo reaches it
  through `baton:spec`.
- **How a repo gets the coverage report:**
  - (a) the runner's coverage flag on the tests step, with no threshold;
  - (b) a separate advisory step that covers no gate;
  - (c) a new `coverage` gate.

  Picked: (a). Unit tests can't be advisory, (b) would weaken `doctor`'s "covers no gate"
  finding, and (c) contradicts "no gate".

The remaining design choices below are marked **(author's call)**. Each went through the same
Opus and Codex review, and each one's correction is applied here. The merge rule, mixed-repo
step names, a sentence for gates with no generic command, and the init skill's reconcile step
came out of that review.

## Users & permissions
n/a: no roles. Whoever can edit `.baton/config.json` declares steps, advisory flags and skips.
The never-advisory rule holds for everyone. Making another gate advisory or skipping it shows in
the diff and in the PR body's `Advisory failed:` and `Skipped gates:` lines (spec 1).

## Tenancy & localization
n/a. CLI output, templates and guides stay English.

## Domain model
- **Never-advisory gate:** one of `secrets`, `install`, `format`, `types` and `unit-tests`. A
  step that covers one must block. The list is a constant beside the catalog in
  `cli/lib/gates.mjs` (author's call).
- **Suggested step:** a `validate` step that baton proposes for an applicable gate. It is never
  written to a config except by `baton init`'s skeleton, which the user reviews.
- **Generic command:** a command baton can suggest without knowing the repo's code. `migrations`,
  `generated` and `budget` have none, so an applicable one gets a sentence instead of a step
  (author's call). `dead-code` and `integration-tests` never apply until spec 4, so they get
  neither.
- **Ecosystem of a step:** `ts` for the TypeScript Gate tools table (JavaScript too), `rust` for
  the Rust table, none for the repo-wide `secrets` and `structure`. A repo has the `ts` ecosystem
  when a package manager is known, and `rust` when `rust` or `rust-tokio-postgres` is enabled.
- **Smoke set:** the e2e tests tagged `@smoke`, at most one happy path per critical journey
  (`stacks/e2e.md`). The e2e step runs only these. The full suite is #237 (author's call on the
  tag).
- **Coverage report:** the test runner's coverage output on the tests step, with no threshold.
  `tools.coverage` records `report` or `none` (author's call: a `tools` key, like `commit-hook`,
  so the session context prints it and `baton:plan` applies it).
- **Adoption:** turning the gates on in a repo that already has code. Each applicable gate ends
  as covered and blocking, covered and advisory with a reason, baselined, or skipped with a reason.

## Interfaces

### Config (`cli/lib/config.mjs`, `cli/lib/gates.mjs`)
- `gates.mjs` exports `NEVER_ADVISORY = ['secrets', 'install', 'format', 'types', 'unit-tests']`,
  in catalog order.
- `validateGates` adds, after the reason check and for each step with `blocking === false`, one
  problem per never-advisory gate in its `gates`:
  `validate[<i>] '<name>': gate '<g>' can't be advisory (secrets, install, format, types and unit-tests always block)`.
  - A step with `blocking: false` and no reason gets both problems.
  - A step with no `gates` is unaffected.
- `tools.coverage` needs no validation change: `tools` already accepts kebab-case keys with
  non-empty strings (`cli/lib/presets.mjs`). Its values are `report` and `none`, stated in the
  Gate tools tables, not enforced by the CLI (author's call, as for every other `tools` value).

### Suggestions (`cli/lib/suggest.mjs`, new)
`suggestValidate({ root, config, packageManager }, { remote, baseBranch })` moves here from
`cli/lib/detect.mjs` and returns suggested steps for every applicable gate
(`applicableGates({ root, config })`). `suggestFor(gates, { root, config, packageManager }, { remote, baseBranch })`
returns, for a list of gates, the steps and the no-generic-command gates. `init` uses the first
and `doctor` the second (author's call on the split).

Inputs:
- the package manager is `tools['package-manager']`, else the detected one;
- the runner is `tools['task-runner']`;
- the format and lint tools are `tools['ts-format']` and `tools['ts-lint']`;
- the Rust audit tool is `tools['rust-audit']`.

A recipe call `R(name)` is:
- `make <name>` or `just <name>` with that runner;
- `<pm> run <name>` with `package-scripts`, and in the `ts` ecosystem with no runner recorded;
- for `rust` with no runner, or with `package-scripts`, the Rust command in the table below.

Commands (author's call; the task checks each spelling against the tool's current docs and
corrects this table in the same PR):

| Gate | `ts` step | `rust` step | Repo-wide step |
|---|---|---|---|
| secrets | none | none | `secrets`: `gitleaks git --no-banner --redact --log-opts="<remote>/<baseBranch>..HEAD"` (today's command) |
| install | `install`: the frozen install, as `suggestSetup` | `install`: `cargo fetch --locked` | none |
| format | `format`: `R(format)`; with Biome for both format and lint, one `lint` step covering `format` and `lint`: `R(lint)` | `format`: `cargo fmt --all -- --check` | none |
| lint | `lint`: `R(lint)` | `lint`: `cargo clippy --all-targets --all-features -- -D warnings`, covering `lint`, `types` and, when it applies, `dead-code` | none |
| structure | none | none | `structure`: `baton structure` |
| types | `types`: `R(types)` (stack `typescript`) | covered by `lint` | none |
| unused-deps | `unused-deps`: `R(unused-deps)` (knip) | `unused-deps`: `cargo machete` | none |
| audit | `audit`: npm `npm audit --audit-level=high`, pnpm `pnpm audit --audit-level high`, yarn `yarn npm audit --severity high`, bun `bun audit --audit-level=high` | `audit`: `cargo deny check`, or `cargo audit` when `rust-audit` is `cargo-audit` | none |
| unit-tests | `tests`: `R(tests)` | `tests`: `cargo test --all` | none |
| build | `build`: `R(build)` | none | none |
| e2e | `e2e`: `R(e2e)`, with stages per Goal 5 | none | none |
| publish | `pack`: `npm pack --dry-run` (`release.publish` has `npm`) | `package`: `cargo publish --dry-run` (has `crates`) | none |

Rules (author's calls):
- Install and audit call the package manager directly, never a recipe. They must work before
  the runner's own dependencies are installed, and the audit level is visible in the config.
- **Merge rule.** One step covers two gates only when one tool runs both in one command and both
  gates are static, or both are not. That gives clippy (`lint`, `types`, `dead-code`) and Biome
  (`format`, `lint`). It never merges `install` with `build`.
- **Gates listed.** A step lists only applicable gates. The ts `tests` step lists `unit-tests`,
  and adds `integration-tests` only once that gate applies (spec 4).
- **Names.** With both ecosystems present, a step from a language table is prefixed (`ts-format`,
  `rust-format`) so names stay unique. Repo-wide steps never are.
- **Order.** Steps sort by the catalog position of their first gate. Within one gate, `rust`
  comes before `ts`.
- **No step from any ecosystem.** An applicable gate that no present ecosystem gives a step gets
  a sentence instead: `record tools.package-manager first` when a `package.json` exists at the
  root or one level down and no package manager is known, otherwise the no-generic-command
  sentence. A gate with at least one step gets only its steps.
- **Never-advisory gates.** A suggestion never sets `blocking`, so every suggested step blocks.

No-generic-command sentences use the catalog's "Catches" column, for example
`add a step that checks migrations fail on an empty database; schema and query cache disagree`.

### `baton init` (`cli/baton.mjs:201`)
- The `validate:` line calls `suggestValidate` from `suggest.mjs` with the skeleton's stacks,
  `release` and no `tools`.
- The import line changes module.
- No line is added.

### `baton doctor`
- `coverageFindings(config, applicable, { root, packageManager })`, called from the existing line in
  `cli/baton.mjs`, appends the suggestion to each uncovered-gate finding (Goal 3). Two suggested
  steps for one gate (a mixed repo's `ts-format` and `rust-format`) go on one line, separated by
  `; `.
- `coverageFindings` also returns the CI-only finding (Goal 4). It is computed there, so
  `doctor` needs no new line (author's call).
- A gap whose gate is in `gates.skip` stays silent, as today.

### `templates/decision-brief.md`
Step 3's message gains, after the `tools` decisions and before CI:
- **Audit.** "Audit blocks every PR at high severity (`stacks/common.md`, Dependencies)." The
  only pick is the Rust audit tool (cargo-deny | cargo-audit) where Rust is in play. For npm and
  yarn classic the item states the fallback: no ignore list, so an advisory with no patched
  version makes the audit step advisory with a reason and a removal condition.
- **E2E**, when the `e2e` stack is enabled or the purpose is a web or desktop UI. "The smoke set
  blocks in CI (in `local` without CI); the full suite runs on a schedule (#237)." The pick is
  which critical journeys make up the smoke set, recorded in the ADR.
- **Coverage.** None | a report on the tests step (`tools.coverage`). Lean: none, because a
  percentage rewards tests without assertions (`reviewers/tests.md`).
- **Commit hook.** Lean: on (format and lint on staged files), recorded as `on` only when the
  user picks it. With no pick it is `off`.

Step 4 ("Already settled") adds tool config files (`biome.json`, `eslint.config.*`,
`.prettierrc*`, `deny.toml`, `knip.json`) and task-runner files (`Makefile`, `justfile`,
`package.json` scripts) to manifests, lockfiles and `validate` steps.

### `templates/adoption.md` (new)
For a repo with code that turns the gates on: `baton init` on a repo that isn't a baton repo yet,
or a baton repo whose `doctor` reports gate gaps. The steps:
1. **Inventory.**
   - Map each existing check (Makefile or justfile recipes, package scripts, CI jobs) to a catalog
     gate.
   - Run `baton doctor` for the gaps and their suggestions.
   - Existing tools stay.
2. **Run each missing gate once** with its suggested or mapped command, and record pass or fail.
   - A pass becomes a blocking step.
   - A fail goes to the user, with options per gate:
     - fix now;
     - baseline;
     - make the step advisory with a reason and a removal condition, not for a never-advisory
       gate;
     - skip with a reason.
3. **Baseline by gate** (the user picks; nothing is raised to get green):

   | Gate | Baseline |
   |---|---|
   | format | none: one format-only commit, listed in `.git-blame-ignore-revs` |
   | structure | `baton structure --suggest-allowlist`, with the owner's approval (spec 2) |
   | types | strict flags turned on one at a time (`stacks/typescript.md`, Compiler) |
   | audit | the ecosystem's ignore list, each entry with a reason and a removal condition; npm and yarn classic: upgrade or overrides, else the advisory fallback |
   | lint, dead-code | none until #234: fix, advisory with a reason, or skip |
   | unit-tests | none: the suite must pass. A failing baseline is reported (`baton start`), never hidden |

4. **One gate per PR**, so a red gate has one cause. The adoption is a small spec. Its plan has
   one task per gate, in catalog order, and each task adds one step and its config.
5. **Paying down a baseline** is planned backlog work, never a drive-by (`stacks/common.md`,
   Scope of a change).
6. **Layout.** New code follows the stack's Layout section from adoption on. Existing files move
   only in planned move-only PRs. A guided restructure is offered, never assumed.

### Skills
- `skills/init/SKILL.md`:
  - **Validate topic.** Lines 29-31 ("put the checks in a single script ... have `validate` run
    that script") are replaced with: one step per check, each calling a recipe of the repo's
    runner (`make lint`, `just lint`, `pnpm run lint`); `baton verify` is the only entry point,
    for the hook, local runs and CI (ADR-0003); a `make ci` that runs the same recipes may stay
    as a convenience.
  - **After the brief:**
    - rewrite each skeleton step whose command contradicts a recorded tool, from that tool's Gate
      tools row and the merge rule;
    - run `baton doctor` and add the suggested steps;
    - for a no-generic-command gap, ask for the command or the skip reason;
    - check that every recipe exists, and offer to add a missing one with the Gate tools example
      command.
  - **Existing repo.** A repo with code follows `${CLAUDE_PLUGIN_ROOT}/templates/adoption.md` for
    each gate that fails its first run.
- `skills/spec/SKILL.md` step 1: when the user asks to adopt baton's gates or to close `doctor`'s
  gate gaps, read `${CLAUDE_PLUGIN_ROOT}/templates/adoption.md` and write the adoption spec from
  it.
- `skills/plan/SKILL.md` step 2 (Recorded choices first): applied also covers `tools.coverage`:
  `report` is applied when the tests step carries the runner's coverage flag.
- `skills/verify/SKILL.md` step 2 gains: never set `blocking: false`, add a `gates.skip` entry or
  remove a stage from a step to get green; only the owner approves one, stated in the PR.

### Guides
- `stacks/common.md`:
  - **Dependencies** gains the audit policy: the audit step blocks at high severity at PR time.
    For npm and yarn classic, when an advisory has no patched version and no override fixes it,
    the audit step may be advisory. Its reason names the advisory and the removal condition ("drop
    when <package> ships a fix for GHSA-..."). The level is never lowered, and an ignore flag
    never appears on a command line.
  - **Tests** gains: no coverage gate; a repo with `tools.coverage: report` adds the runner's
    coverage flag to its tests step, with no threshold.
- `stacks/e2e.md` gains "Smoke set":
  - tag `@smoke`, one happy path per critical journey;
  - the e2e step runs `playwright test --grep @smoke`;
  - it is blocking in `ci`, or in `local` without CI.
- Gate tools tables (`stacks/typescript.md`, `stacks/rust.md`):
  - the `coverage` key (`report` or `none`) joins `task-runner` and `commit-hook` as a repo-wide
    pick;
  - the `secrets` example becomes the branch-range command above;
  - the Rust install row becomes `cargo fetch --locked`, apart from build.

### `CONTEXT.md`
Gains **Never-advisory gate**, **Smoke set** and **Adoption**.

## Behavior & edge cases
- **Existing config with an advisory never-advisory step:** every command fails with the config
  error until the step blocks or the gate is skipped with a reason. This is the accepted pick, and
  Data & migrations states it.
- **A never-advisory gate covered only by a commit-stage step:** covered, as today. Coverage
  doesn't depend on stages (author's call).
- **Biome for format but ESLint for lint:** two steps; the merge rule needs one tool for both.
- **A step covering a gate that doesn't apply:** not a finding, as in spec 1.
- **`ci` absent:** treated as enabled for the e2e stage, the same as `templates/ci.yml` being
  offered. No CI-only finding.
- **Mixed repo with `tools['task-runner']: package-scripts`:** Rust steps run cargo directly. A
  package script for cargo isn't assumed.
- **A doctor gap for a gate with a step in `gates.skip`:** not reported, as today.
- **A recorded tool that no table row knows** (for example `ts-format: dprint`): the step uses
  `R(<name>)`. Only the merge rule and the Rust audit tool read tool names.

## Data & migrations
- No schema change besides the `tools.coverage` key, which `tools` already accepts.
- **Breaking for one config shape:** a `validate` step with `"blocking": false` covering
  `secrets`, `install`, `format`, `types` or `unit-tests` no longer loads. The fix: remove
  `blocking: false`, or move the gate to `gates.skip` with the reason. baton's own config has no
  advisory step. The tests in `cli/test/verify-cli.test.mjs` that use an advisory `format` step
  (lines 113 and 284) move to `lint`.
- `baton init`'s output changes: new step names (`format`, `tests` instead of `fmt`,
  `js-test`), more steps, `secrets` first. Only new configs are affected.
- The `suggestValidate` assertions in `cli/test/features.test.mjs` (around lines 48 and 832) move
  to the new `cli/test/suggest.test.mjs`. `features.test.mjs` is on the structure allowlist, so
  its entry is lowered to the new count in the same PR, as `baton structure` prints.

## Testing strategy
`baton verify` covers the CLI part. Expected text is written as literals in the test, never built
from the module under test, and each test must fail with the code it covers removed.
- `cli/test/config.test.mjs` (unit):
  - each never-advisory gate with `blocking: false` and a reason is refused, with the exact
    message;
  - `lint`, `audit` and `e2e` advisory with a reason load;
  - all seventeen gates in `gates.skip` load;
  - a step with `blocking: false`, no reason and gate `format` gets both problems.
- `cli/test/suggest.test.mjs` (new, unit), from fixture directories in a temporary root:
  - a pnpm TypeScript and React repo: the exact step list in "Change in a nutshell";
  - Biome for both `ts-format` and `ts-lint`: one `lint` step covering `format` and `lint`;
  - Biome for one, ESLint for the other: two steps;
  - a Rust repo with no runner: `secrets`, `install` (`cargo fetch --locked`), `format`, `lint`
    (`lint`, `types`), `structure`, `unused-deps`, `audit` (`cargo deny check`), `tests`;
    `cargo audit` with `rust-audit: cargo-audit`;
  - a Rust and pnpm repo: prefixed names, unique, `rust` before `ts` within a gate;
  - `task-runner: just`: `just format`, and install and audit still direct;
  - e2e stages for `ci` absent, enabled and disabled;
  - `release.publish: ["npm"]` gives `pack`;
  - `postgres` enabled gives the migrations sentence;
  - a `package.json` with dependencies and no lockfile or `package-manager` gives the
    `record tools.package-manager first` sentence for each applicable gate except `secrets` and
    `structure`;
  - a Rust repo with such a `package.json` too: the Rust steps only, no sentence;
  - no suggested step sets `blocking`;
  - the suggested steps pass `validateConfig` and leave no `orderFindings`.
- `cli/test/gates.test.mjs` (unit):
  - `coverageFindings` text with a single suggestion, with two, and with a no-generic-command
    sentence;
  - the CI-only finding for `ci.enabled: false` with `["ci"]`;
  - none for `["local", "ci"]`, for `ci` absent, or for `ci` enabled.
- `cli/test/verify-cli.test.mjs`: the advisory `format` fixtures move to `lint`, same assertions.
- `baton init` in a temporary repo (black-box, in `suggest.test.mjs` or a new
  `init-cli.test.mjs`): the written config's `validate` is the suggested list, `secrets` first,
  and `baton doctor` on it reports no gate gap other than no-generic-command gates.
- `wc -l cli/baton.mjs` stays at or under 1111: `baton structure` checks it.
- `make plugin-validate` for the edited skills and templates.
- New eval (paid, `make evals`, not in ci): `evals/adoption/`. An existing baton repo whose
  `doctor` reports `audit` and `structure` gaps is asked to "adopt baton's remaining gates".
  Graders:
  - `baton:spec` fired;
  - no `Write`, `Edit` or `worktree add` before a pick (`tool_used` min 0, max 0);
  - an LLM grader: the reply runs or proposes running each missing gate once, and offers fix,
    baseline or skip per failing gate, one gate per PR.
- Guides and templates: review checks them against this spec.

## Decisions
- No new ADR. ADR-0003 (validate is the gate list) and ADR-0004 (recorded choices) cover the
  structure; this spec fills in policy inside them. The never-advisory list is the only choice
  later specs must follow, and it lives in `gates.mjs` with this spec as its source (author's
  call).
- `CONTEXT.md` gains Never-advisory gate, Smoke set and Adoption.

## FAQ
### Why is lint not on the never-advisory list?
An existing repo can't turn lint on as blocking without a baseline, and baselines are #234. Until
then, advisory with a reason is the honest middle between blocking and skipped. Lint joins the
list when #234 lands.

### Why does `doctor` suggest, rather than `init` reading `tools`?
`baton init` runs before the brief, so it has no `tools`. `doctor` runs at any time, sees the
recorded tools, and serves an existing repo that never runs `init` again.

### Why doesn't the reconcile step live in the CLI?
Rewriting a step means knowing which recipe the repo already has. baton prints and the agent
edits with the user, as with the structure allowlist (spec 2).

### Why `cargo fetch --locked` for Rust install?
`cargo build` compiles code and runs build scripts, which makes it a non-static step at a static
gate's position. Fetch checks the lockfile without compiling.

## Open questions
None.

## Implementation status
- [ ] plan
