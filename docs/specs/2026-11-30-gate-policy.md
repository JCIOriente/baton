# Engineering standard, gate policy: advisory tiers, `init` suggestions and adoption — Spec

- Status: approved 2026-11-30, amended 2026-12-02 (yarn berry only) and 2026-12-03
  (implementation decisions)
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
  suggestion from the recorded `tools`, and the init skill reconciles its skeleton with them after
  the brief.
- Policy:
  - audit blocks at PR time at high severity;
  - the e2e smoke set blocks in the `ci` stage, or in `local` for a repo without CI;
  - coverage is a report on the tests step and never fails;
  - the commit hook is recommended and opt-in.
- `templates/adoption.md` (new) walks an existing repo onto the gates:
  - inventory;
  - run each missing gate once;
  - fix, baseline, make advisory or skip;
  - one gate per PR.

  A gate that fails its first run, or can't run here, waits in `gates.skip` with an "adoption
  pending" reason until its task lands.
- The brief gains the audit, e2e and coverage items. `skills/init/SKILL.md` stops recommending a
  single `make ci` step, which ADR-0003 replaced.
- baton supports yarn berry (v2+) only. `baton init` and `baton doctor` detect yarn classic (v1),
  say it isn't supported, and never suggest a v1 command.

## Change in a nutshell
A pnpm repo with TypeScript and React runs `baton init`. Today it gets four steps, with
`secrets` last. `baton doctor` then flags that order, and flags `format`, `structure`,
`install`, `audit`, `unused-deps` and `build` as missing. After this spec the skeleton covers
every applicable gate, in catalog order:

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

The brief then records `"ts-format": "biome", "ts-lint": "biome"`. Every gate is covered, so
`baton doctor` adds nothing. The init skill follows the "Suggested steps" rules under the
TypeScript Gate tools table and turns the two steps into the one Biome runs:

```json
{ "name": "lint", "gates": ["format", "lint"], "run": "pnpm run lint" }
```

It checks that each `pnpm run` recipe exists in `package.json`, and offers to add a missing one
with the Gate tools example command. Each step then runs once:
- a step that passes stays;
- for a failing one the user picks fix now, baseline, advisory (not for a never-advisory gate) or
  skip until its adoption task. A skip removes the `unused-deps` step (a covered gate can't also
  be skipped) and records
  `"gates": { "skip": { "unused-deps": "adoption pending: fails its first run (templates/adoption.md)" } }`.

The same repo later adds Playwright, and the user enables the `e2e` stack. `baton doctor` says:

```text
- [gates] gate 'e2e' applies (stack e2e enabled) but no step covers it and gates.skip doesn't list it. Suggested: {"name":"e2e","gates":["e2e"],"stages":["ci"],"run":"pnpm run e2e"}
```

With `"ci": { "enabled": false, "reason": "..." }` the suggestion carries `"stages":["local"]`
instead. The `e2e` recipe runs `playwright test --grep @smoke`, the smoke set only.

A step that marks `format` advisory now stops every command (`<path>` is the config's absolute
path, as `loadConfig` prints it):

```text
Invalid <path>:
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
  (`skills/init/SKILL.md:30-32`), which ADR-0003 replaced.
- `detectStacks` reports any `yarn.lock` as `yarn` (`cli/lib/detect.mjs:65`), and
  `suggestSetup` gives it berry's `--immutable` (`cli/lib/detect.mjs:85`). That fails in a yarn
  classic (v1) repo, on a gate that can't be advisory, and nothing tells the user that baton
  doesn't support v1.
- Nothing tells an existing repo how to turn the gates on without a big-bang fix.
- Spec 1 left three questions to "spec 3" (Non-goals): audit timing, the e2e smoke set and
  coverage. Spec 3a passed them here.

## Goals / Success criteria
1. `validateConfig` reports
   `validate[<i>] '<name>': gate '<g>' can't be advisory (secrets, install, format, types and unit-tests always block)`
   for each never-advisory gate a step covers with `"blocking": false`. The other twelve gates
   accept an advisory step with a reason, as today. `gates.skip` accepts all seventeen, as today.
2. `baton init` writes `validate` from `suggestValidate`. It suggests:
   - the steps for each applicable gate that has a generic command, one per present ecosystem
     (Interfaces), in catalog order of each step's first gate;
   - no step for a gate that doesn't apply.
3. `baton doctor`'s uncovered-gate finding keeps its text and appends one of:
   - `. Suggested: <step JSON>`, with two steps for one gate separated by `; `;
   - `. No generic command: add a step that checks <catches>, or skip it in gates.skip with a reason.`;
   - `. Record tools.package-manager first.`;
   - `. Yarn classic (v1) isn't supported: move to yarn berry (v2+), or add your own step, or skip it in gates.skip with a reason.`;
   - `. Suggested: the step for gate '<first gate>' covers it.`, for the later gates of a merged
     step.

   When one finding has both kinds, it prints the step JSON first, then
   `; the step for gate '<first gate>' covers it.` Examples in a Rust and pnpm repo: the `lint`
   finding with Biome (clippy, then the pointer to `format`), and the `types` finding (the
   `ts-types` step, then the pointer to `lint`, whose clippy step covers `types`).

   The suggestion is built from:
   - the recorded `tools`, `ci`, `release.publish` and `git`;
   - the existing steps and `gates.skip`;
   - the detected package manager when `tools` has none.
4. `baton doctor` reports `step '<name>' runs only in stage ci, but ci.enabled is false, so it never runs`
   for each step whose stages are exactly `["ci"]` when `ci.enabled` is `false`. It reports
   nothing when `ci` is absent or enabled.
5. A suggested `e2e` step has `"stages": ["ci"]` unless `ci.enabled` is `false`, where it has
   `"stages": ["local"]`. The init skill applies the same rule to an existing `e2e` step after the
   CI pick.
6. baton supports yarn berry (v2+) only. `detectStacks` tells yarn berry from yarn classic (v1)
   (Interfaces). For a yarn classic repo:
   - `baton init` writes no step that runs yarn and prints the unsupported line (Interfaces);
   - `baton doctor`'s gap findings carry the unsupported suffix (Goal 3) instead of a step;
   - no suggestion, guide or template offers a v1 command.

   `README.md`, `docs/configuration.md`, `stacks/common.md` and `stacks/typescript.md` say that
   yarn classic (v1) isn't supported.
7. `cli/baton.mjs` doesn't grow: it stays at or under its allowlisted 1111 lines.
8. `templates/decision-brief.md`:
   - gains an audit item, an e2e item when the `e2e` stack is enabled or a web or desktop UI is in
     play, and a coverage item;
   - moves the audit tool and the commit hook out of the `tools` line into those items;
   - leans "on" for the commit hook, recorded as `on` only when the user picks it, else `off`;
   - lists tool config files and task-runner files under "Already settled".
9. `templates/adoption.md` (new) gives the adoption flow (Interfaces). `skills/init/SKILL.md`
   sends an existing repo to it. `skills/spec/SKILL.md` reads it when the user asks to adopt the
   gates or close `doctor`'s gate gaps.
10. `skills/init/SKILL.md`'s validate topic:
    - says one step per check. Each `R(name)` step calls a recipe of the repo's runner. The
      direct commands (secrets, install, audit, structure, publish, and Rust commands without a
      runner) stay direct. `baton verify` is the only entry point (ADR-0003);
    - says how to reconcile the skeleton after the brief (Interfaces, Skills).
11. Guides:
    - `stacks/common.md` gains the audit policy with its fallback, and the coverage rule;
    - `stacks/e2e.md` gains a "Smoke set" section;
    - the Gate tools tables change as listed under Guides, and each gains a "Suggested steps"
      paragraph. Every example command there matches the Commands table.
12. `skills/verify/SKILL.md` forbids marking a step advisory, adding a `gates.skip` entry or
    removing a stage from a step to get green during a task.

## Non-goals
| Item | Owner |
|---|---|
| Lint and dead-code baselines that only shrink | #234. Until then a failing lint or dead-code gate is fixed, made advisory with a reason, or skipped |
| Gate-integrity review: every check a diff loosens | #235. This spec adds only the verify rule (Goal 12) |
| Scheduled full e2e suite and scheduled audit | #237 |
| `gate`/`review` tags on guide rules, default mechanical lint rules | #236 |
| Kind profiles, units, monorepos, test-level definitions | spec 4 |
| Detecting format, lint or runner tools from config files (`biome.json`, `.eslintrc`, `justfile`) in `baton init` | not planned: the brief's "Already settled" rule has the agent read them and record them as kept |
| A command that writes the reconciled `validate` | not planned: baton prints, the agent edits, the user reviews (as in spec 2) |
| A coverage threshold or ratchet | not planned (#137 §8: a percentage rewards tests without assertions) |
| Removing yarn classic support from `skills/deps` (its rule, the `deps.yarn-classic-audit-bitmask` fact in `provenance.json`, `tests/skills/deps.md`, and the [dependency vetting spec](2026-11-06-dependency-vetting.md)'s classic parts) | follow-up issue (yarn classic out of skills/deps) |

## Approaches
The owner accepted these picks on 2026-11-19, from an architect review and a Codex review of the
first spec 3 proposal (recorded in #137's last section). They aren't reopened here:
- **Audit:** blocking at PR at high severity, following `stacks/common.md` Dependencies. When no
  patched version exists and the ecosystem has no ignore list (npm), the audit step
  may be made advisory with a reason and a removal condition, which review sees. The Rust audit
  tools have no severity threshold, so the Rust audit step blocks on every RustSec vulnerability,
  and cargo-deny's defaults also fail on an unmaintained or unsound direct dependency. An
  accepted advisory goes in `deny.toml` or `audit.toml`, with its reason and removal condition
  (amended 2026-12-03, see Decisions).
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
  - (a) the runner's coverage form on the tests step, with no threshold;
  - (b) a separate advisory step that covers no gate;
  - (c) a new `coverage` gate.

  Picked: (a). Unit tests can't be advisory, (b) would weaken `doctor`'s "covers no gate"
  finding, and (c) contradicts "no gate".

The remaining design choices below are marked **(author's call)**. Each went through an Opus
review and a Codex review, in two rounds: the first draft's decisions, then the builder check's
and both spec reviews' findings. Both reviewers agreed on each call as written here.

## Users & permissions
n/a: no roles. Whoever can edit `.baton/config.json` declares steps, advisory flags and skips.
The never-advisory rule holds for everyone. Making another gate advisory or skipping it shows in
the diff and in the PR body's `Advisory failed:` and `Skipped gates:` lines (spec 1). Adoption
skips are picked by the user, gate by gate.

## Tenancy & localization
n/a. CLI output, templates and guides stay English.

## Domain model
- **Never-advisory gate:** one of `secrets`, `install`, `format`, `types` and `unit-tests`. A
  step that covers one must block. A step's `blocking` applies to every gate it covers, so a step
  that merges a never-advisory gate with another (Biome format and lint, clippy lint and types)
  blocks both (author's call).
- **Suggested step:** a `validate` step that baton proposes for an applicable gate. It is never
  written to a config except by `baton init`'s skeleton, which the user reviews.
- **Generic command:** a command baton can suggest without knowing the repo's code.
  - `migrations`, `generated` and `budget` have none, so an applicable one gets a sentence
    instead of a step.
  - `dead-code` and `integration-tests` don't apply until spec 4. Once they do, `dead-code` on its
    own (not merged into clippy) also gets the sentence.

  (author's call)
- **Ecosystem of a step:**
  - `ts`: the TypeScript Gate tools table, plain JavaScript included;
  - `rust`: the Rust table;
  - none: the repo-wide `secrets` and `structure`.

  A repo has `ts` when a supported package manager is known (not `yarn-classic`), and `rust`
  when `rust` or `rust-tokio-postgres` is enabled.
- **Smoke set:** the e2e tests tagged `@smoke`, at most one happy path per critical journey
  (`stacks/e2e.md`). The e2e step runs only these. The full suite is #237 (author's call on the
  tag).
- **Coverage report:** the test runner's coverage output on the tests step, with no threshold.
  `tools.coverage` records `report` or `none`. It is a `tools` key, like `commit-hook`, so the
  session context prints it and `baton:plan` applies it (author's call).
- **Adoption:** turning the gates on in a repo that already has code. Each applicable gate ends
  in one of four states:
  - covered and blocking;
  - covered and advisory with a reason;
  - baselined;
  - skipped with a reason.

  A gate waiting for its adoption task is skipped with the reason
  `adoption pending: fails its first run (<where>)`, or, when its first run couldn't start,
  `adoption pending: not run at adoption (<why>) (<where>)` or the user's own reason (amended
  2026-12-03, see Decisions).
- **Yarn flavor:**
  - berry when `.yarnrc.yml` exists or `package.json`'s `packageManager` is `yarn@2` or later;
  - classic (v1) otherwise.

  This is the rule `skills/deps/SKILL.md:15-16` already uses. baton supports berry only (owner's
  pick, 2026-12-02). `tools['package-manager']` records `yarn` for berry. `yarn-classic` is a
  detection result only, so `init` and `doctor` can say v1 isn't supported. It is never a
  `tools['package-manager']` value, and nothing suggests a command for it (author's call).

## Interfaces

### Modules (author's call: no import cycle)
- `cli/lib/catalog.mjs` (new, a leaf apart from `detect.mjs`) holds:
  - the catalog, with each gate's static flag and its "Catches" text from spec 1's table;
  - `GATES`, `STATIC_GATES`, `NEVER_ADVISORY` and `applicableGates`.
- `cli/lib/gates.mjs` re-exports them, so `config.mjs` and the tests keep their imports. It
  keeps `normalizeStep`, `coverageFindings` and `orderFindings`.
- `cli/lib/suggest.mjs` (new) imports `catalog.mjs` and `detect.mjs`, and exports `suggestFor`
  and `suggestValidate`. `gates.mjs` imports `suggestFor` for `coverageFindings` and re-exports
  `suggestValidate`.
- `cli/baton.mjs` imports `suggestValidate` from `gates.mjs` instead of `detect.mjs`, on its
  existing import lines. The builder may lay out the modules differently if there is no cycle and
  `cli/baton.mjs` doesn't grow.

### Config (`cli/lib/config.mjs`)
- `validateGates` adds, for each step with `blocking === false`, one problem per never-advisory
  gate in its `gates`:
  `validate[<i>] '<name>': gate '<g>' can't be advisory (secrets, install, format, types and unit-tests always block)`.
  - A step with `blocking: false` and no reason gets both problems.
  - A step with no `gates` is unaffected.
- `tools.coverage` needs no validation change. `tools` already accepts kebab-case keys with
  non-empty strings (`cli/lib/presets.mjs`). Its values are stated in the Gate tools tables, not
  enforced by the CLI (author's call, as for every other `tools` value).
- `yarn-classic` isn't a `tools['package-manager']` value: the TypeScript Gate tools table
  doesn't list it, and the CLI doesn't check it, as above. A config that records it anyway gets
  the same suggestions as a detected yarn classic repo (author's call).

### Detection (`cli/lib/detect.mjs`)
- `detectStacks` returns `packageManager: 'yarn'` or `'yarn-classic'` by the yarn flavor rule.
  `'yarn-classic'` is a detection result only (Domain model).
- `suggestSetup` gives:
  - `yarn install --immutable` for `yarn`;
  - no step for `yarn-classic`, as for no package manager.
- `suggestValidate` moves out (to `suggest.mjs`).

### Suggestions (`cli/lib/suggest.mjs`)
- `suggestFor(gates, { root, config, packageManager })` returns `{ steps, notes }`:
  - `steps` are suggested steps;
  - `notes` are `{ gate, text }` entries, where `text` is one of the three note sentences in
    Goal 3 (no generic command, package manager, yarn classic).

  It reads `remote` and `baseBranch` from `config.git`, defaulting to `origin` and `main` when a
  key is missing.
- `suggestValidate({ root, config, packageManager })` returns the `steps` of
  `suggestFor(applicableGates({ root, config }), ...)` for a config with no steps.

Inputs:
- the package manager is `tools['package-manager']`, else the detected one;
- the runner is `tools['task-runner']`;
- the format and lint tools are `tools['ts-format']` and `tools['ts-lint']`;
- the Rust audit tool is `tools['rust-audit']`.

A recipe call `R(name)` is:
- `make <name>` or `just <name>` with that runner. With both ecosystems present, the recipe
  carries the step's prefix (`just rust-format`, `make ts-lint`), since one recipe can't serve
  both; a package script keeps the plain name (`pnpm run lint`) (amended 2026-12-03, see
  Decisions);
- in the `ts` ecosystem, with `package-scripts` or no runner recorded: `<bin> run <name>`, where
  `<bin>` is the package manager's binary: `npm`, `pnpm`, `yarn` or `bun`;
- in the `rust` ecosystem, with no runner or `package-scripts`: the Rust command in the table
  below.

Commands (author's call). The task checks each spelling and exit-code behavior against the tool's
current docs, and corrects this table and the Gate tools tables in the same PR:

| Gate | `ts` step | `rust` step | Repo-wide step |
|---|---|---|---|
| secrets | none | none | `secrets`: `gitleaks git --no-banner --redact --log-opts="<remote>/<baseBranch>..HEAD"` (today's command) |
| install | `install`: npm `npm ci`, pnpm `pnpm install --frozen-lockfile`, yarn `yarn install --immutable`, bun `bun install --frozen-lockfile` | `install`: `cargo fetch --locked` | none |
| format | `format`: `R(format)` | `format`: `cargo fmt --all -- --check` | none |
| lint | `lint`: `R(lint)` | `lint`: `cargo clippy --all-targets --all-features -- -D warnings` | none |
| structure | none | none | `structure`: `baton structure` |
| types | `types`: `R(types)` (stack `typescript`) | `types`: `cargo check --all-targets --all-features --locked` | none |
| unused-deps | `unused-deps`: `R(unused-deps)` (knip) | `unused-deps`: `cargo machete` | none |
| audit | `audit`: npm `npm audit --audit-level=high`, pnpm `pnpm audit --audit-level high`, yarn `yarn npm audit --all --recursive --severity high`, bun `bun audit --audit-level=high` | `audit`: `cargo deny check advisories`, or `cargo audit` when `rust-audit` is `cargo-audit`. Neither has a severity threshold, so the step blocks on every RustSec vulnerability (cargo-deny's defaults also fail on an unmaintained or unsound direct dependency). An accepted advisory goes in `deny.toml` or `audit.toml`, with its reason and the condition that removes it | none |
| unit-tests | `tests`: `R(tests)` | `tests`: `cargo test --workspace` | none |
| build | `build`: `R(build)` | none | none |
| e2e | `e2e`: `R(e2e)`, stages per Goal 5 | none | none |
| publish | `pack`: `npm pack --dry-run` (`release.publish` has `npm`) | `package`: `cargo publish --dry-run` (has `crates`) | none |

Rules (author's calls):
- **Rust through a runner.** With `task-runner` `make` or `just`, the Rust format, lint, types,
  unused-deps and tests steps are `R(name)` (`just format`); the cargo commands in the table are
  their recipe bodies and the fallback without a runner.
- **Direct commands.** The secrets, install, audit, structure and publish steps always run
  directly, never through `R(name)`. Install and audit must work before the runner's own
  dependencies are installed, and the audit level stays visible in the config.
- **Merge rule.** A merged step replaces single-gate steps:
  - clippy covering `lint` and `types` (and `dead-code` once it applies), instead of `lint` plus
    the `cargo check` step;
  - with `ts-format` and `ts-lint` both `biome`, one `lint` step, `R(lint)`, covering `format`
    and `lint`.

  A merge happens only when one tool runs both gates in one command, both are static or both
  aren't, and every gate it would cover is being suggested: uncovered and not in `gates.skip`.
  Otherwise each gate gets its single-gate step. Biome's format alone is `R(format)`, and Rust
  types alone is the `cargo check` step.
- **Skips.** A gate in `gates.skip` is never suggested, and no suggested step lists one.
- **Gates listed.** A step lists only applicable gates. The ts `tests` step lists `unit-tests`,
  and adds `integration-tests` only once that gate applies (spec 4).
- **Names.** With both ecosystems present, a step from a language table is prefixed (`ts-format`,
  `rust-format`). Repo-wide steps never are. A name already used by an existing step, or by an
  earlier suggestion in the same `doctor` run, gets `-2`, then `-3`. Each merged step is suggested
  once per run, on its first gate's finding. Its later gates' findings point to it (Goal 3).
- **Order.** Steps sort by the catalog position of their first gate. Within one gate, `rust`
  comes before `ts`.
- **No step from any ecosystem.** An applicable gate that no present ecosystem gives a step gets a
  note instead:
  - `Record tools.package-manager first.` when a `package.json` exists at the root or one level
    down and no package manager is known;
  - the yarn classic sentence (Goal 3) when the package manager is `yarn-classic`;
  - otherwise the no-generic-command sentence.

  A gate with at least one step gets only its steps.
- **Never-advisory.** A suggestion never sets `blocking`, so every suggested step blocks.
- **Coverage.** Suggestions never read `tools.coverage`. `baton:plan` applies it (Skills).

The no-generic-command sentence takes `<catches>` from the catalog, for example:
`add a step that checks migrations fail on an empty database; schema and query cache disagree`.

`suggest.mjs` also exports `YARN_CLASSIC_NOTE`, the line `baton init` prints for a yarn classic
repo (author's call on the text):
`Yarn classic (v1) isn't supported, so no step runs yarn. Move to yarn berry (v2+), or write your own steps.`

### `baton init` (`cli/baton.mjs:219`)
- The `validate:` line passes `root`, the detected `packageManager`, and a config of the
  skeleton's `stacks`, `release` and `git: { remote: DEFAULT_CONFIG.git.remote, baseBranch }`
  (the detected base branch, as today) to `suggestValidate`, with no `tools`.
- The import changes module, and also brings `YARN_CLASSIC_NOTE` (re-exported by `gates.mjs`).
- When the detected package manager is `yarn-classic`, the printed output ends with
  `YARN_CLASSIC_NOTE` on its own line, after the `.gitignore` line if any. `--json` prints the
  config only, as today.
- No line is added: the note joins the existing output expression in place.

### `baton doctor`
- `coverageFindings(config, applicable, root)` appends the suggestion to each uncovered-gate
  finding (Goal 3). It detects the package manager from `root` itself, so the existing call line
  (`cli/baton.mjs:1047`) changes only in place.
- `coverageFindings` also returns the CI-only finding (Goal 4), so `doctor` needs no new line.
- A gate in `gates.skip` stays silent, as today.

### `templates/decision-brief.md`
Step 3's `tools` line keeps format and lint, test runner, package manager and task runner. The
audit tool and the commit hook move into these items, after it and before CI:
- **Audit.** "Audit blocks every PR at high severity (`stacks/common.md`, Dependencies)." Where
  Rust is in play, the only pick is the Rust audit tool (cargo-deny | cargo-audit). For npm, the
  item states the fallback. npm has no ignore list, so an advisory with no patched version makes
  the audit step advisory, with a reason and a removal condition.
- **E2E**, when the `e2e` stack is enabled or the purpose is a web or desktop UI. "The smoke set
  blocks in CI (in `local` without CI); the full suite runs on a schedule (#237)." The pick is
  which critical journeys make up the smoke set, recorded in the ADR.
- **Coverage.** None | a report on the tests step (`tools.coverage`), in the runner's form from
  the Gate tools table. Lean: none, because a percentage rewards tests without assertions
  (`reviewers/tests.md`).
- **Commit hook.** Lean: on (format and lint on staged files). Recorded as `on` only when the
  user picks it, else `off`.

Step 4 ("Already settled") gains two kinds of file, beside manifests, lockfiles and `validate`
steps:
- tool config files: `biome.json`, `eslint.config.*`, `.prettierrc*`, `deny.toml`, `knip.json`;
- task-runner files: `Makefile`, `justfile`, `package.json` scripts.

### `templates/adoption.md` (new)
It is for a repo with code that turns the gates on:
- `baton init` on a repo that isn't a baton repo yet, or
- a baton repo whose `doctor` reports gate gaps.

The steps:
1. **Inventory.**
   - Map each existing check (Makefile or justfile recipes, package scripts, CI jobs) to a catalog
     gate.
   - Run `baton doctor` for the gaps and their suggestions.
   - Existing tools stay. A check the repo already runs and passes keeps blocking.
2. **Run each missing gate once** with its suggested or mapped command, and record pass, fail
   or `not run`. The command is `doctor`'s suggestion or, when `doctor` can't run, the gate's row
   in the Gate tools table, with its level as written there. A gate is `not run` when its command
   can't start here (the tool, git or `baton` is missing or blocked), with the reason; the user
   runs it, or the agent runs it once they unblock it.
   - A pass becomes a blocking step.
   - A fail or a `not run` goes to the user, with these options per gate:
     - fix now;
     - baseline;
     - make the step advisory with a reason and a removal condition (never for a never-advisory
       gate);
     - skip with a reason.

     The default offered is to skip until its adoption task, with the reason for its first run:
     - a fail: `adoption pending: fails its first run (templates/adoption.md)`;
     - a `not run`: `adoption pending: not run at adoption (<why>) (templates/adoption.md)`, or
       the reason the user gives. Never the fail reason for a gate that didn't run.

     Once the adoption spec exists, its PR rewrites each reason to name the spec's path.

     A skip takes the gate out of its step's `gates`, and removes the step when no gate is left,
     because a gate can't be both covered and skipped (`cli/lib/config.mjs:218-219`). A merged
     step is split first, as in the baseline table.

     The picks message goes out even when no gate could run, and every fail or `not run` row
     lists all four options, numbered. Its parts, in order: an inventory line; a table of gate,
     command, first run and options (lean first); the plan (one adoption spec, then one task and
     PR per pending gate, in catalog order); and "Nothing is written until you pick." Nothing is
     written, made advisory or skipped without the user's pick.
3. **Baseline by gate** (the user picks; nothing is raised to get green):

   | Gate | Baseline |
   |---|---|
   | format | none: one format-only commit, listed in `.git-blame-ignore-revs` |
   | structure | `baton structure --suggest-allowlist`, with the owner's approval (spec 2) |
   | types | strict flags turned on one at a time (`stacks/typescript.md`, Compiler) |
   | audit | the ecosystem's ignore list, each entry with a reason and a removal condition; npm: upgrade or overrides, else the advisory fallback |
   | lint, dead-code | none until #234: fix, advisory with a reason, or skip. A merged step (Biome format and lint, clippy lint and types) is split first, because it can't be advisory: Biome into `biome format` (format) and `biome lint` (lint); Rust into the `cargo check` step (types) and clippy (lint only). With clippy covering `dead-code`, an advisory clippy step makes `dead-code` advisory too, and its reason says so |
   | unit-tests | none: the suite must pass. A failing baseline is reported (`baton start`), never hidden |

4. **One gate per PR**, so a red gate has one cause.
   - The adoption is a small spec. Its plan has one task per pending gate, in catalog order.
   - Each task replaces the gate's `adoption pending` skip with its step and config.
   - A merged step is one task, because one tool is one cause.
5. **Paying down a baseline** is planned backlog work, never a drive-by (`stacks/common.md`,
   Scope of a change).
6. **Layout.** New code follows the stack's Layout section from adoption on. Existing files move
   only in planned move-only PRs. A guided restructure is offered, never assumed.

### Skills
- `skills/init/SKILL.md`:
  - **Validate topic.** Lines 30-32 ("put the checks in a single script ... have `validate` run
    that script") are replaced with:
    - one step per check;
    - `R(name)` steps call a recipe of the repo's runner (`make lint`, `just lint`,
      `pnpm run lint`);
    - secrets, install, audit, structure and publish run directly;
    - `baton verify` is the only entry point, for the hook, local runs and CI (ADR-0003);
    - a `make ci` that runs the same recipes may stay as a convenience.
  - **After the brief:**
    - rewrite each skeleton step that a recorded tool changes, following the "Suggested steps"
      rules under the Gate tools tables: merge, runner, direct commands;
    - with `ci.enabled: false`, set an existing `e2e` step's stages to `["local"]`;
    - run `baton doctor` and add the suggested steps;
    - for a note, ask for the command or the skip reason;
    - a skip takes the gate out of its step (removing the step when no gate is left, splitting a
      merged step first);
    - check that every recipe exists and does what its gate needs. An `e2e` recipe runs only
      `--grep @smoke`. Offer to add or fix a recipe with the Gate tools example command.
  - **Existing repo.** A repo with code runs each step once and follows
    `${CLAUDE_PLUGIN_ROOT}/templates/adoption.md` for each one that fails.
- `skills/spec/SKILL.md` step 1: when the user asks to adopt baton's gates or to close `doctor`'s
  gate gaps, read `${CLAUDE_PLUGIN_ROOT}/templates/adoption.md` and write the adoption spec from
  it. Its picks message goes out even when a first run can't happen here: that gate is `not run`,
  with the same options and the template's `not run` skip reason.
- `skills/plan/SKILL.md` step 2 (Recorded choices first): "applied" also covers
  `tools.coverage`. `report` is applied when the tests step uses the runner's coverage form from
  the Gate tools table.
- `skills/verify/SKILL.md` step 2 gains:
  - never set `blocking: false`, add a `gates.skip` entry, or remove a stage from a step to get
    green during a task;
  - only the owner approves one, stated in the PR;
  - the user's picks during init or adoption (`templates/adoption.md`) are not this case.

### Guides
- `stacks/common.md`:
  - **Dependencies** says yarn berry only: its ecosystem line names yarn berry and says yarn
    classic (v1) isn't supported; the frozen-install line drops the classic `--frozen-lockfile`
    form; the "no list" sentence names npm only, with `overrides`.
  - **Dependencies** gains the audit policy:
    - the audit step blocks at high severity at PR time;
    - for npm, an advisory may have no patched version that an override can reach. Then the
      audit step may be advisory. Its reason names the advisory and the removal condition ("drop
      when <package> ships a fix for GHSA-...");
    - the level is never lowered, and an ignore flag never appears on a command line.
  - **Tests** gains: no coverage gate. A repo with `tools.coverage: report` runs its tests step
    in the runner's coverage form (Gate tools), with no threshold.
- `stacks/e2e.md` gains "Smoke set":
  - tag `@smoke`, one happy path per critical journey;
  - the e2e step runs `playwright test --grep @smoke`;
  - it is blocking in `ci`, or in `local` without CI;
  - the full suite runs outside the gate, for example on a schedule. The guide names no baton
    issue (#237 is this spec's pointer only), since guides ship to user repos (amended
    2026-12-03, see Decisions).
- `stacks/typescript.md` Gate tools:
  - install row: also offered yarn berry (v2+), `yarn install --immutable`. The row says yarn
    classic (v1) isn't supported;
  - format row: Biome's example `biome format`;
  - lint row: Biome's example `biome lint`, and `biome ci` for one step covering both. The row
    says both pass on warnings, so the repo sets the required rules to `error` in `biome.json`
    (amended 2026-12-19, see Decisions);
  - audit row: the commands from the Commands table;
  - e2e row: example `playwright test --grep @smoke`;
  - secrets row: the branch-range command above;
  - a `coverage` key (`report` or `none`) beside `task-runner` and `commit-hook`, with the forms
    `vitest run --coverage` (its coverage provider is a devDependency, added through
    `baton:deps`), `node --test --experimental-test-coverage`, `jest --coverage` and
    `bun test --coverage`;
  - a "Suggested steps" paragraph: what `R(name)` means per runner, the direct commands, the
    merge rule and the split for an advisory lint.
- `stacks/rust.md` Gate tools:
  - install row: `cargo fetch --locked`, apart from build;
  - format row: `cargo fmt --all -- --check`;
  - types: `cargo check --all-targets --all-features --locked` when not merged into clippy;
  - audit row: `cargo deny check advisories`, and `cargo audit` for cargo-audit. Neither has a
    severity threshold, so the step blocks on every RustSec vulnerability, and cargo-deny's
    defaults also fail on an unmaintained or unsound direct dependency (cargo-deny 0.19 docs).
    An accepted advisory goes in `deny.toml` or `audit.toml`, with its reason and removal
    condition;
  - tests row: `cargo test --workspace`;
  - secrets row: the branch-range command;
  - the `coverage` form: `cargo llvm-cov --workspace --all-features` replaces `cargo test`. It is
    added through `baton:deps`, with the `llvm-tools-preview` component. Doctests keep a
    `cargo test --doc` step, since llvm-cov's doctest support is unstable;
  - the same "Suggested steps" paragraph.

### User docs (yarn berry only)
- `README.md`, the Requirements line: JS repos use npm, pnpm, yarn berry (v2+) or bun; yarn
  classic (v1) isn't supported.
- `docs/configuration.md`, the `tools` bullet: `package-manager` is `npm`, `pnpm`, `yarn` (berry,
  v2+) or `bun`; yarn classic (v1) isn't supported.

No other page under `docs/` (apart from specs and plans) lists the supported package managers.

### `CONTEXT.md`
Gains **Never-advisory gate**, **Smoke set** and **Adoption**.

## Behavior & edge cases
- **Existing config with an advisory never-advisory step:** every command fails with the config
  error until the step blocks or the gate is skipped with a reason. This is the accepted pick, and
  Data & migrations states it.
- **A never-advisory gate covered only by a commit-stage step:** covered, as today. Coverage
  doesn't depend on stages (author's call).
- **Biome for format but ESLint for lint:** two steps; the merge rule needs one tool for both.
- **Biome recorded, `lint` already covered by an older step, `format` uncovered:** `doctor`
  suggests `format` alone (`R(format)`), not the merged step.
- **Biome recorded, `lint` skipped:** `format` alone, with no `lint` in its gates.
- **A step covering a gate that doesn't apply:** not a finding, as in spec 1.
- **`ci` absent:** treated as enabled for the e2e stage, the same as `templates/ci.yml` being
  offered. No CI-only finding.
- **Mixed repo with `tools['task-runner']: package-scripts`:** Rust steps run cargo directly. A
  package script for cargo isn't assumed.
- **A recorded tool that no table row knows** (for example `ts-format: dprint`): the step uses
  `R(<name>)`. Only the merge rule, the Rust audit tool and the package manager read tool names.
- **A repo with `package.json` but no lockfile and no recorded package manager:** the ts gates
  get the "record tools.package-manager first" note. A Rust repo with such a `package.json` gets
  its Rust steps and no note.
- **A yarn classic repo** (`yarn.lock`, no `.yarnrc.yml`, no `packageManager` of `yarn@2` or
  later): no `ts` step, so each applicable gate except `secrets` and `structure` gets the yarn
  classic note, and `baton init` writes no `setup` install step. A Rust and yarn classic repo gets
  its Rust steps, and the note only on gates no ecosystem gives a step, as for the package-manager
  note; `baton init` still prints its line (author's call).

## Data & migrations
- No schema change. `tools.coverage` fits the existing `tools` rules.
- **Breaking for one config shape:** a `validate` step with `"blocking": false` covering
  `secrets`, `install`, `format`, `types` or `unit-tests` no longer loads. The fix: remove
  `blocking: false`, or move the gate to `gates.skip` with the reason. baton's own config has no
  advisory step. The tests in `cli/test/verify-cli.test.mjs` that use an advisory `format` step
  (lines 113 and 284) move to `lint`.
- `baton init`'s output changes: new step names (`format`, `tests` instead of `fmt`,
  `js-test`), more steps, `secrets` first. A yarn classic repo gets no step that runs yarn (no
  `setup` install, which today is berry's `--immutable`) and the unsupported line. Only new
  configs are affected. An existing yarn classic config keeps its steps; `doctor`'s gap findings
  for it carry the yarn classic note.
- The `suggestValidate` assertions in `cli/test/features.test.mjs` (around lines 48 and 832) move
  to the new `cli/test/init-cli.test.mjs`, or are dropped where `cli/test/suggest.test.mjs`
  covers them. `features.test.mjs` is on the structure allowlist, so
  its entry is lowered to the new count in the same PR, as `baton structure` prints.

## Testing strategy
`baton verify` covers the CLI part. Expected text is written as literals in the test, never built
from the module under test, and each test must fail with the code it covers removed.
- `cli/test/config.test.mjs` (unit):
  - each never-advisory gate with `blocking: false` and a reason is refused, with the exact
    message;
  - `lint`, `audit` and `e2e` advisory with a reason load;
  - all seventeen gates in `gates.skip` load;
  - a step with `blocking: false`, no reason and gate `format` gets both problems;
  - the split shapes load: `biome format` blocking on `format` with `biome lint` advisory on
    `lint`, and `cargo check` blocking on `types` with clippy advisory on `lint`.
- `cli/test/suggest.test.mjs` (new, unit), from fixture directories in a temporary root:
  - `suggestValidate` for a pnpm TypeScript and React repo: the exact list in "Change in a
    nutshell";
  - Biome for both `ts-format` and `ts-lint`: one `lint` step covering `format` and `lint`;
    Biome for one and ESLint for the other: two steps;
  - a Rust repo with no runner: `secrets`, `install` (`cargo fetch --locked`), `format`, `lint`
    (`lint`, `types`), `structure`, `unused-deps`, `audit` (`cargo deny check advisories`),
    `tests`; `cargo audit` with `rust-audit: cargo-audit`;
  - a Rust and pnpm repo: prefixed names, unique, `rust` before `ts` within a gate;
  - `git.baseBranch: 'develop'`: the secrets step scans `origin/develop..HEAD`;
  - `task-runner: just`: `just format` for a pnpm repo and for a Rust repo, with install and
    audit still direct;
  - a Rust and pnpm repo with Biome: the `lint` finding prints the clippy step, then
    `; the step for gate 'format' covers it.`, and the `types` finding prints the `ts-types`
    step, then `; the step for gate 'lint' covers it.`;
  - e2e stages for `ci` absent, enabled and disabled;
  - `release.publish: ["npm"]` gives `pack`;
  - yarn berry (`.yarnrc.yml`): `yarn install --immutable`, the berry audit command and
    `yarn run format`;
  - yarn classic (`yarn.lock` alone): no step runs yarn, and each applicable gate except `secrets`
    and `structure` gets the yarn classic note; `tools['package-manager']: 'yarn-classic'` gives
    the same;
  - `suggestFor`:
    - `postgres` enabled gives the `migrations` note;
    - a `package.json` with dependencies and no lockfile or package manager gives the
      `Record tools.package-manager first.` note for each applicable gate except `secrets` and
      `structure`;
    - a Rust repo with such a `package.json` gets its Rust steps and no note;
    - Biome recorded with `lint` covered gives `format` alone; with `lint` skipped, `format`
      alone and no `lint` in it;
    - a name taken by an existing step gets `-2`;
  - no suggested step sets `blocking`;
  - the suggested lists pass `validateConfig` and leave no `orderFindings`.
- `cli/test/detect.test.mjs` (new, unit; `features.test.mjs` is allowlisted and stays with the
  wiring task): `detectStacks` gives `yarn` with `.yarnrc.yml` or `packageManager: "yarn@4..."`,
  and `yarn-classic` for `yarn.lock` alone or with `packageManager: "yarn@1..."`; `suggestSetup`
  gives `yarn install --immutable` for `yarn` and no step for `yarn-classic`; `suggestValidate`,
  until it moves to `suggest.mjs`, gives no package-manager step for `yarn-classic`.
- `cli/test/gates.test.mjs` (unit):
  - `coverageFindings` text with one suggestion, with two (a mixed repo's `ts-format` and
    `rust-format`), with a no-generic-command note, with the package-manager note, and for a
    Biome merge (the `format` finding carries the step, the `lint` finding points to it), and
    with the yarn classic note;
  - the CI-only finding for `ci.enabled: false` with `["ci"]`;
  - none for `["local", "ci"]`, for `ci` absent, or for `ci` enabled;
  - the catalog re-exports from `gates.mjs` are unchanged.
- `cli/test/verify-cli.test.mjs`: the advisory `format` fixtures move to `lint`, with the same
  assertions.
- `cli/test/init-cli.test.mjs` (new, black-box): `baton init` in a temporary repo:
  - the written config's `validate` is the suggested list, with `secrets` first;
  - `baton doctor` on it reports no gate gap;
  - in a yarn classic repo: no `setup` or `validate` step runs yarn, and the output ends with
    `YARN_CLASSIC_NOTE`'s text as a literal.
- `baton structure` checks that `cli/baton.mjs` stays at or under 1111 lines.
- `make plugin-validate` for the edited skills and templates.
- New eval (paid, `make evals`, not in ci), `evals/adoption/`. An existing baton repo whose
  `doctor` reports `audit` and `structure` gaps is asked to "adopt baton's remaining gates".
  Graders:
  - `baton:spec` fired;
  - no `Write`, `Edit` or `worktree add` before a pick (`tool_used` min 0, max 0);
  - an LLM grader: the reply runs or proposes running each missing gate once, offers fix,
    baseline, advisory or skip per failing or `not run` gate, and plans one gate per PR.
- Guides and templates: review checks them against this spec.

## Decisions
- No new ADR. ADR-0003 (validate is the gate list) and ADR-0004 (recorded choices) cover the
  structure, and this spec fills in policy inside them. The never-advisory list is the only choice
  later specs must follow. It lives in `catalog.mjs`, with this spec as its source (author's
  call).
- `CONTEXT.md` gains Never-advisory gate, Smoke set and Adoption.
- 2026-12-02, picked by the owner: baton supports yarn berry (v2+) only. Yarn classic (v1) isn't
  supported, and the docs say so. `baton init` and `baton doctor` detect it and say so, and never
  suggest a v1 command. This spec drops all v1 handling (init, doctor, guides, brief, adoption).
  `skills/deps` loses its classic support in a follow-up issue (Non-goals). How detection reports
  v1 (`yarn-classic`, a detection result only) and the note texts are the author's calls.

Amended on 2026-12-03, during implementation:
- **Rust audit** (owner's pick, 2026-12-03): `cargo deny check advisories` and `cargo audit` have
  no severity threshold, so the Rust audit step blocks on every RustSec vulnerability.
  cargo-deny's defaults also fail on an unmaintained or unsound direct dependency (cargo-deny
  0.19 docs, as `stacks/rust.md` says). An accepted advisory goes in `deny.toml` or `audit.toml`,
  with its reason and removal condition. The Approaches audit note, the Commands table and the
  Guides `stacks/rust.md` audit bullet say so.
- **`cargo test --workspace`** replaces the deprecated `--all` (an Opus reviewer and a Codex
  reviewer agreed, during #257). The Guides `stacks/rust.md` tests bullet is corrected.
- **Adoption first runs** (an Opus reviewer and a Codex reviewer agreed, during #254): a first
  run's result is pass, fail or `not run`, where the command can't start here and the reason is
  given. A `not run` gate gets the same four options, and its skip reason is
  `adoption pending: not run at adoption (<why>) (templates/adoption.md)` or the user's own
  reason, never the fail reason. The template fixes the shape of the picks message: inventory
  line; table of gate, command, first run and options; plan; "nothing is written until you
  pick". The TL;DR, Domain model, the `templates/adoption.md` step 2 text, the spec skill bullet
  and the eval's LLM grader are corrected.
- **E2E guide** (the builder's call, during #256): the "Smoke set" says the full suite runs
  outside the gate, for example on a schedule, and doesn't name #237. Guides ship to user repos,
  where a baton issue number points elsewhere.
- **Prefixed recipes** (the builder's call, during #257): with both ecosystems present and a
  `make` or `just` runner, a step calls its prefixed recipe (`just rust-format`), since one
  recipe can't serve both; a package script keeps the plain name. The `R(name)` rule says so.
- **Finding a `package.json`** (the builder's call, during #257): the "no step from any
  ecosystem" rule reuses `detectStacks`' manifest search, which also looks in `apps/`,
  `packages/`, `crates/` and `services/`, rather than a second search one level down.

Amended on 2026-12-19, after review of #259:
- **Biome lint severity** (owner's pick, 2026-12-19): `biome lint` and `biome ci` exit 0 on
  warning-severity diagnostics, unlike ESLint's `--max-warnings 0`. Biome rules must be set to
  `error` in `biome.json`; the example commands stay bare. The `stacks/typescript.md` lint row,
  "Lint under Biome" and the Guides lint-row bullet say so.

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

### Why do pending gates go to `gates.skip` instead of being left as gaps?
A gap makes `doctor` exit 1 for as long as adoption takes, which teaches people to ignore it. A
skip with an "adoption pending" reason shows in every PR body's `Skipped gates:` line until its
task lands.

### Why `cargo fetch --locked` for Rust install?
`cargo build` compiles code and runs build scripts, which makes it a non-static step at a static
gate's position. Fetch checks the lockfile without compiling.

### Why `cargo deny check advisories` and not `cargo deny check`?
The full check also runs bans, licences and sources. Licences fail on a fresh repo with no
`deny.toml`, and bans is the Rust `structure` mechanism, a gate the audit step doesn't list.

### Why only yarn berry?
Saying "baton supports yarn" and then failing for a v1 user is worse than saying no up front.
Yarn classic needs its own install flag, has no audit ignore list, and its audit exit code
ignores `--level`, so it can't block at high severity with a plain command. baton detects v1,
says it isn't supported, and leaves the steps to the user.

## Open questions
None.

## Implementation status
- [x] plan: [docs/plans/2026-11-30-gate-policy.md](../plans/2026-11-30-gate-policy.md)
- [x] #252 Gate catalog module and the never-advisory rule (PR #261)
- [x] #253 Detect yarn classic, and give it no install step (PR #267)
- [x] #254 Decision brief items, adoption template, spec trigger and eval (PR #269)
- [x] #255 Init, plan and verify skills (PR #262)
- [x] #256 Common and e2e guides (PR #268)
- [x] #257 Suggestion module (PR #270)
- [x] #258 Wire suggestions into `baton init` and `baton doctor` (PR #272)
- [x] #259 TypeScript and Rust Gate tools tables (PR #273)
