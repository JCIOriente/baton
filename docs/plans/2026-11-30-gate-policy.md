# Gate policy, init suggestions and adoption — Implementation Plan

- Spec: [docs/specs/2026-11-30-gate-policy.md](../specs/2026-11-30-gate-policy.md)
- Date: 2026-11-30
- Status: in backlog (#252-#259), amended 2026-12-02 (yarn berry only)

## Overview
The plan has eight tasks: four CLI tasks and four docs tasks.

CLI tasks:
- **T1, catalog and the never-advisory rule.** A new leaf module `cli/lib/catalog.mjs` holds the
  catalog with each gate's "Catches" text, plus `NEVER_ADVISORY` and `applicableGates`.
  `config.mjs` refuses an advisory step on a never-advisory gate. It is the foundation the
  suggestion code reads, so it goes first.
- **T2, yarn flavor.** `detectStacks` tells berry from classic (v1), and `suggestSetup` gives
  classic no install step: baton supports yarn berry only. It touches only `detect.mjs` and a new
  test file, so it starts at once.
- **T3, the suggestion module.** `cli/lib/suggest.mjs` (new) builds steps and notes from the
  catalog, `tools`, `ci`, `git` and `release`. It is pure, tested on its own, and not wired yet.
  It waits for T1 (catalog) and T2 (yarn flavor, since it reads `detect.mjs`).
- **T4, wiring.** `baton init` and `baton doctor` use T3:
  - `coverageFindings` gains the suggestion text and the CI-only finding;
  - `suggestValidate` leaves `detect.mjs`;
  - `cli/baton.mjs` changes in place only.

Docs tasks:
- **T5, brief and adoption.** `templates/decision-brief.md`, `templates/adoption.md` (new),
  `skills/spec/SKILL.md` and the `evals/adoption/` eval.
- **T6, init, plan and verify skills.**
- **T7, TypeScript and Rust Gate tools tables.** It waits for T3, because T3 checks the command
  spellings against the tools' docs and the tables copy them.
- **T8, common and e2e guides.** The audit policy, the coverage rule and the smoke set.

**Zero file sharing (owner's rule).** No file belongs to two tasks that can run at the same
time, not even as an additive touch. Every file two tasks would need is turned into a
dependency:
- `cli/lib/gates.mjs` and `cli/test/gates.test.mjs`: T1, then T4 (T4 depends on T1).
- `cli/lib/detect.mjs`: T2, then T4 (T4 depends on T2).
- T2's tests go in a new `cli/test/detect.test.mjs`, so that `cli/test/features.test.mjs`
  belongs to T4 alone. That file is on the structure allowlist and may only shrink.
- `.baton/config.json` (the allowlist entry for `features.test.mjs`): T4 only.

The spec and the `CONTEXT.md` terms merge with this plan's PR (#251), before any task. The
spec's Implementation status is ticked by the controller in one `docs(spec)` PR after the last
task merges, as #248 did for spec 3a.

**Amendment, 2026-12-02 (yarn berry only).** The owner dropped yarn classic (v1) support. #252
(PR #261) and #255 (PR #262) merged before it and are unaffected. #253, #254 and #256 were built
before it and are reworked to it before they merge. #257, #258 and #259 start from it.

### Runtime coupling (not only file ownership)
- **The docs tasks quote names the CLI tasks produce.** The Contract section lists every one.
  Both sides copy them from there, and the CLI tests pin them as literals. So T5, T6 and T8 can
  merge before T1-T4.
- **T7 copies T3's commands.** T3 checks each command spelling against the tool's current docs,
  and corrects the spec's Commands table in its own PR if one differs. T7 then copies the tables
  from T3's merged code and tests. That is why T7 depends on T3.
- **`cli/baton.mjs` must not grow.** It is allowlisted at exactly 1111 lines. T4 edits the import
  lines, the `validate:` line (219) and the `coverageFindings` line (1047) in place. If the
  formatter wraps one, T4 finds the lines elsewhere in the same function, or splits the file as
  spec 2 requires.

## Contract
No API. These names cross tasks that can run at the same time. Each is listed with its owner,
and every other task spells it exactly as written here (#250).

| Name | Exact text or value | Owner | Quoted by |
|---|---|---|---|
| Never-advisory config error | `validate[<i>] '<name>': gate '<g>' can't be advisory (secrets, install, format, types and unit-tests always block)` | T1 | T6 (verify skill, by meaning) |
| Never-advisory list | `secrets`, `install`, `format`, `types`, `unit-tests` | T1 | T5, T6, T7, T8 |
| Doctor suffix: step | `. Suggested: <step JSON>`; two steps joined by `; ` | T4 | T5 (adoption), T6 (init) |
| Doctor suffix: no command | `. No generic command: add a step that checks <catches>, or skip it in gates.skip with a reason.` | T3 builds, T4 prints | T5, T6 |
| Doctor suffix: yarn classic | `. Yarn classic (v1) isn't supported: move to yarn berry (v2+), or add your own step, or skip it in gates.skip with a reason.` | T3 builds, T4 prints | T7, T8 (by meaning) |
| Init line: yarn classic | `Yarn classic (v1) isn't supported, so no step runs yarn. Move to yarn berry (v2+), or write your own steps.`, exported as `YARN_CLASSIC_NOTE` from `cli/lib/suggest.mjs` | T3 | T4 (prints it), T7, T8 (by meaning) |
| Doctor suffix: package manager | `. Record tools.package-manager first.` | T3 | T6 |
| Doctor suffix: merged pointer | `. Suggested: the step for gate '<first gate>' covers it.`; after steps: `; the step for gate '<first gate>' covers it.` | T3 builds, T4 prints | none |
| CI-only finding | `step '<name>' runs only in stage ci, but ci.enabled is false, so it never runs` | T4 | T6 (init) |
| Step names | `secrets`, `install`, `format`, `lint`, `structure`, `types`, `unused-deps`, `audit`, `tests`, `build`, `e2e`, `pack`, `package`; prefixed `ts-` / `rust-` when both ecosystems are present; `-2`, `-3` when taken | T3 | T6, T7 |
| Recipe call | `make <name>`, `just <name>`, `<bin> run <name>` (`npm`, `pnpm`, `yarn`, `bun`) | T3 | T6, T7 |
| `tools` keys and values | `coverage`: `report` \| `none`; `package-manager`: `npm`, `pnpm`, `yarn` (berry), `bun`, never `yarn-classic` | T7 (in the tables) | T3, T5, T6, T8 |
| `tools` keys suggestions read (existing, spec 3a) | `ts-format` and `ts-lint` (`biome` triggers the merge); `rust-audit` (`cargo-audit` switches the command); `task-runner`: `make`, `just`, `package-scripts` | spec 3a (unchanged) | T3, T5, T6, T7 |
| Yarn install command | `yarn install --immutable` (`yarn`); no install step for `yarn-classic` | T2 (`suggestSetup`) | T3 (install step), T7 |
| Yarn flavor rule | berry when `.yarnrc.yml` exists or `packageManager` is `yarn@2` or later; classic (v1, unsupported) otherwise | T2 | T3, T7 |
| Detected yarn classic | `detectStacks` returns `packageManager: 'yarn-classic'`, a detection result only | T2 | T3, T4 |
| Adoption skip reason | `adoption pending: fails its first run (templates/adoption.md)` | T5 | T6 |
| Split commands (advisory lint) | Biome: `biome format` (format), `biome lint` (lint), `biome ci` (one step for both); Rust: `cargo check --all-targets --all-features --locked` (types) beside clippy covering `lint` only | T3 (Rust `cargo check` in code), T7 (Biome rows) | T5 (adoption table), T6 (init skill) |
| Smoke tag and command | `@smoke`; `playwright test --grep @smoke` | T8 | T5, T6, T7 |
| Template paths | `templates/adoption.md`, `templates/decision-brief.md` | T5 | T6 |
| Guide section names | "Suggested steps" (under each Gate tools table), "Smoke set" (`stacks/e2e.md`) | T7, T8 | T5, T6 |

## Impact (shared modules: config validation, `baton init`, `baton doctor`)
- **Affected call paths and consumers:**
  - `validateConfig` runs on every `loadConfig`. T1's rule refuses a shape that loaded before,
    so a repo with an advisory step on a never-advisory gate breaks on upgrade. That is accepted
    (spec, Data & migrations).
  - `gates.mjs` is imported by `config.mjs`, `verify.mjs`, `context.mjs` and `cli/baton.mjs`.
    T1 keeps every export it has today, re-exported from `catalog.mjs`.
  - `baton init` output changes for new repos only.
  - `baton doctor`'s gap line gains a suffix. Its prefix is unchanged, so anything matching the
    prefix keeps working.
- **Data and migrations:** none. `tools.coverage` fits the existing `tools` rules.
- **Tests and downstream checks that must stay green:**
  - `cli/test/verify-cli.test.mjs` (T1 moves its advisory `format` fixtures to `lint`);
  - `cli/test/features.test.mjs` (T4 moves the `suggestValidate` assertions out);
  - `cli/test/config.test.mjs`, which parses `templates/config.example.json`;
  - `baton structure` for `cli/baton.mjs`;
  - the whole `baton verify`.
- **Rollout and rollback:** ships in 0.8.0 with the other #137 specs. Rollback is a revert per
  task. T1's revert alone restores loading for configs it rejects.

## Dependency graph
```
T1 ──> T3 ──> T4
T2 ──> T3 ──> T7
T1, T2 ──────> T4
T5 (independent)
T6 (independent)
T8 (independent)
```
Can start immediately in parallel: T1, T2, T5, T6, T8.

## Tasks

### T1: Gate catalog module and the never-advisory rule  (#252)
- Priority: 1
- Depends on: none
- Owns:
  - `cli/lib/catalog.mjs` (new)
  - `cli/lib/gates.mjs`
  - `cli/lib/config.mjs`
  - `cli/test/config.test.mjs`
  - `cli/test/gates.test.mjs`
  - `cli/test/verify-cli.test.mjs`
- Touches (read-only): `cli/lib/detect.mjs` (`hasDependencies`)
- Interfaces:
  - Produces, from `cli/lib/catalog.mjs`:
    - `GATES: readonly string[]`
    - `STATIC_GATES: Set<string>`
    - `NEVER_ADVISORY: readonly string[]`, equal to
      `['secrets', 'install', 'format', 'types', 'unit-tests']`
    - `CATCHES: Readonly<Record<string, string>>`: each gate's "Catches" text from spec 1's
      catalog table
    - `applicableGates({ root, config }): { gate: string, why: string }[]`, moved unchanged
  - Produces: `gates.mjs` re-exports `GATES`, `STATIC_GATES`, `NEVER_ADVISORY` and
    `applicableGates`, and keeps `STAGES`, `DEFAULT_STAGES`, `normalizeStep`, `coverageFindings`
    and `orderFindings` unchanged.
- Acceptance:
  - [ ] `validateConfig` returns the Contract's never-advisory message, once per never-advisory
        gate, for a step with `blocking: false`.
  - [ ] A step with `blocking: false`, no reason and gate `format` gets both problems.
  - [ ] `lint`, `audit` and `e2e` advisory with a reason load, and all seventeen gates load in
        `gates.skip`.
  - [ ] The two split shapes load (spec, Testing strategy).
  - [ ] Every import of `gates.mjs` in `cli/` still resolves. `catalog.mjs` imports nothing
        from `gates.mjs` or `suggest.mjs`.
  - [ ] The advisory `format` fixtures in `verify-cli.test.mjs` (lines 113 and 284) use `lint`,
        with the same assertions.
  - [ ] `baton verify` passes.
- Tests first:
  - `config.test.mjs`:
    - `advisory step on each never-advisory gate is refused`
    - `advisory without reason on format gets both problems`
    - `advisory lint, audit and e2e with a reason load`
    - `every gate may be skipped`
    - `biome format blocking with biome lint advisory loads`
    - `cargo check blocking on types with clippy advisory on lint loads`
  - `gates.test.mjs`:
    - `catalog exports are re-exported from gates.mjs`
    - `CATCHES has a text for every gate`
- Notes: the messages are literals in the tests. The catalog keeps its order, which `doctor`'s
  order check relies on.

### T2: Detect yarn classic, and give it no install step  (#253)
- Priority: 1
- Depends on: none
- Owns:
  - `cli/lib/detect.mjs`
  - `cli/test/detect.test.mjs` (new)
- Touches: none
- Interfaces:
  - Produces: `detectStacks(root)` returns `packageManager` `'yarn'` (berry) or
    `'yarn-classic'`, by the Contract's yarn flavor rule. `'yarn-classic'` is a detection result
    only. The other values are unchanged.
  - Produces: `suggestSetup({ packageManager })` returns `yarn install --immutable` for `yarn`
    and `[]` for `yarn-classic`, as for no package manager.
- Acceptance:
  - [ ] `yarn.lock` with `.yarnrc.yml` gives `yarn`.
  - [ ] `yarn.lock` with `packageManager: "yarn@4.x"` gives `yarn`.
  - [ ] `yarn.lock` alone, or with `packageManager: "yarn@1.x"`, gives `yarn-classic`.
  - [ ] `suggestSetup` gives `yarn install --immutable` for `yarn` and no step for
        `yarn-classic`. Nothing in `detect.mjs` spells a v1 command (`--frozen-lockfile` for
        yarn).
  - [ ] `suggestValidate` is left in place for T4 to move, but gives no package-manager step
        for `yarn-classic`: only the steps that don't need it (the Rust steps and `secrets`). So
        `baton init` on a classic repo writes no yarn step between T2's and T4's merges.
  - [ ] `baton verify` passes.
- Tests first (`cli/test/detect.test.mjs`):
  - `yarn with .yarnrc.yml is berry`
  - `yarn with packageManager yarn@4 is berry`
  - `yarn.lock alone is classic`
  - `yarn with packageManager yarn@1 is classic`
  - `suggestSetup gives berry's install and none for yarn-classic`
  - `suggestValidate gives no package-manager step for yarn-classic`
- Notes: the rule matches `skills/deps/SKILL.md:15-16`. Don't edit `features.test.mjs`
  (allowlisted; T4 owns it).

### T3: Suggestion module  (#257)
- Priority: 1
- Depends on: T1, T2
- Owns:
  - `cli/lib/suggest.mjs` (new)
  - `cli/test/suggest.test.mjs` (new)
  - `docs/specs/2026-11-30-gate-policy.md`, Commands table only, when a spelling check corrects
    a command
- Touches (read-only): `cli/lib/catalog.mjs` (T1), `cli/lib/detect.mjs`, `cli/lib/config.mjs`
- Interfaces:
  - Consumes: `GATES`, `STATIC_GATES`, `CATCHES`, `applicableGates({ root, config })` from
    `cli/lib/catalog.mjs` (T1)
  - Produces:
    `suggestFor(gates: string[], { root: string, config: object, packageManager: string | null }): { steps: Step[], notes: { gate: string, text: string }[] }`
    - `Step` is `{ name, gates, run, stages? }`, and `text` is a Contract doctor suffix without
      its leading `. `.
    - The returned value also carries each gate's suggestions in order, for T4's message:
      `byGate: Record<string, { steps: Step[], pointer?: string, note?: string }>`.
  - Produces:
    `suggestValidate({ root: string, config: object, packageManager: string | null }): Step[]`
  - Produces: `YARN_CLASSIC_NOTE: string`, the Contract's init line.
  - Consumes: `packageManager` `'yarn-classic'` (T2) or the same value in
    `tools['package-manager']`: no `ts` step, and the yarn classic note for each gate no
    ecosystem gives a step.
- Acceptance:
  - [ ] Every bullet under the `suggest.test.mjs` heading in the spec's Testing strategy, except
        the `baton init` black-box run (T4), is a passing test. Bullets about finding text are
        tested on `byGate`; T4 tests the printed lines.
  - [ ] Each command in the spec's Commands table has been checked against the tool's current
        docs (help output or the docs page) for its spelling and its exit code: it exits
        non-zero exactly when its gate should fail (the audit commands at high severity and
        above). The PR lists what was checked and how. A wrong command is fixed in the code and
        in the spec's table in this PR.
  - [ ] No suggestion spells a v1 command: no `yarn install --frozen-lockfile`, no
        `yarn audit`.
  - [ ] `suggest.mjs` imports nothing from `gates.mjs`.
  - [ ] `baton verify` passes.
- Tests first (`cli/test/suggest.test.mjs`, expected steps as literal objects):
  - `pnpm TypeScript React repo gives the nutshell list`
  - `biome for format and lint merges into one lint step`
  - `biome format with eslint lint gives two steps`
  - `rust repo without a runner`
  - `rust-audit cargo-audit`
  - `rust and pnpm repo prefixes names, rust first`
  - `git.baseBranch develop scans origin/develop..HEAD`
  - `task-runner just for pnpm and for rust`
  - `e2e stages for ci absent, enabled and disabled`
  - `release.publish npm gives pack`
  - `yarn berry gives the berry install, the berry audit and yarn run`
  - `yarn classic gives no yarn step and the unsupported note for each gate but secrets and structure`
  - `tools package-manager yarn-classic gives the unsupported note`
  - `postgres gives the migrations note`
  - `package.json without a package manager gives the record note`
  - `rust repo with such a package.json gets no note`
  - `biome with lint covered gives format alone`
  - `biome with lint skipped gives format alone`
  - `taken name gets -2`
  - `merged pointer for the later gate, and steps before the pointer` (on `byGate`: the Rust and
    pnpm repo with Biome gives `lint` the clippy step plus pointer `format`, and `types` the
    `ts-types` step plus pointer `lint`)
  - `no suggested step sets blocking`
  - `suggested lists pass validateConfig and orderFindings`
- Notes: the Rust `cargo check` command comes from the spec's Commands table. The Biome split
  commands are guide text (Contract), not suggestions: `R(format)` and `R(lint)` call recipes.

### T4: Wire suggestions into `baton init` and `baton doctor`  (#258)
- Priority: 1
- Depends on: T1, T2, T3
- Owns:
  - `cli/lib/gates.mjs`
  - `cli/lib/detect.mjs` (removes `suggestValidate`)
  - `cli/baton.mjs` (in place)
  - `cli/test/gates.test.mjs`
  - `cli/test/features.test.mjs`
  - `cli/test/init-cli.test.mjs` (new)
  - `.baton/config.json`: only `structure.allowlist["cli/test/features.test.mjs"]`
- Touches (read-only): `cli/lib/suggest.mjs` (T3), `cli/lib/catalog.mjs` (T1)
- Interfaces:
  - Consumes: `suggestFor` and `suggestValidate` from `cli/lib/suggest.mjs` (T3), spelled as
    T3's Produces lines.
  - Produces: `coverageFindings(config, applicable, root): Finding[]`, with the Contract's
    suffixes and the CI-only finding. The old two-argument call no longer exists.
  - Produces: `gates.mjs` re-exports `suggestValidate` and `YARN_CLASSIC_NOTE`, and
    `cli/baton.mjs` imports them from there.
  - Produces: `baton init`'s printed output ends with `YARN_CLASSIC_NOTE` on its own line when
    the detected package manager is `yarn-classic`; `--json` is unchanged.
- Acceptance:
  - [ ] `baton init` in a temporary pnpm TypeScript and React repo writes the nutshell's
        `validate`, `secrets` first. `baton doctor` on that config reports no gate gap.
  - [ ] `baton init` on a repo whose base branch is `develop` writes a secrets step that scans
        `origin/develop..HEAD`.
  - [ ] `doctor`'s gap line ends with each Contract suffix in its case (spec, Testing strategy,
        `gates.test.mjs`).
  - [ ] The CI-only finding appears for `ci.enabled: false` with `["ci"]` only.
  - [ ] `baton init` in a yarn classic repo writes no `setup` or `validate` step that runs yarn,
        and prints the Contract's init line, in place (no line added to `cli/baton.mjs`).
  - [ ] `wc -l cli/baton.mjs` is at most 1111, and `baton structure` passes. The
        `features.test.mjs` allowlist entry is lowered to the count `baton structure` prints.
  - [ ] `detect.mjs` no longer exports `suggestValidate`, and nothing imports it from there.
  - [ ] `baton verify` passes.
- Tests first:
  - `gates.test.mjs`:
    - `gap line carries one suggested step`
    - `gap line carries two steps in a mixed repo`
    - `gap line carries the no-generic-command note`
    - `gap line carries the package-manager note`
    - `gap line carries the yarn classic note`
    - `biome merge: format carries the step, lint points to it`
    - `rust and pnpm with biome: lint and types findings carry steps then pointer` (the exact
      lines as literals)
    - `ci-only step with ci disabled is reported`
    - `ci-only step with ci absent or enabled is not reported`
  - `init-cli.test.mjs`:
    - `init writes every applicable gate in catalog order`
    - `init uses the detected base branch for secrets`
    - `init on a yarn classic repo writes no yarn step and prints the unsupported line`
    - `doctor on a fresh init reports no gate gap`
- Notes: move the two `suggestValidate` assertions from `features.test.mjs` (around lines 48
  and 832) into `init-cli.test.mjs` or drop them where `suggest.test.mjs` covers them. The
  `detectStacks` assertions there stay.

### T5: Decision brief items, adoption template, spec trigger and eval  (#254)
- Priority: 2
- Depends on: none
- Owns:
  - `templates/decision-brief.md`
  - `templates/adoption.md` (new)
  - `skills/spec/SKILL.md`
  - `evals/adoption/` (new: `case.yaml`, `prompt.md`, `scaffold.sh`, `graders/`)
- Touches (read-only): `evals/_fixtures/baton-repo.sh`, `evals/preset-brief/` (pattern)
- Interfaces: none (template and skill text). It quotes the Contract names.
- Acceptance:
  - [ ] The brief has the audit, e2e and coverage items and the commit-hook lean (spec,
        `templates/decision-brief.md`). The audit tool and the commit hook are no longer in the
        `tools` line. "Already settled" lists the tool config and task-runner files.
  - [ ] The audit item's fallback and adoption's audit baseline row name npm only. Neither file
        mentions yarn classic.
  - [ ] `templates/adoption.md` has the six steps and the baseline table from the spec,
        including the merged-step split and "a skip takes the gate out of its step".
  - [ ] `skills/spec/SKILL.md` step 1 reads `templates/adoption.md` when the user asks to adopt
        baton's gates or close `doctor`'s gate gaps.
  - [ ] `evals/adoption/` follows `evals/preset-brief/`, with the graders from the spec's
        Testing strategy. `make plugin-validate` passes.
  - [ ] `baton verify` passes.
- Tests first: `make plugin-validate`; the eval is paid and runs with `make evals`, not in CI.
  Run it once and put the result in the PR.
- Notes: the eval's scaffold uses `evals/_fixtures/baton-repo.sh` with `validate` missing
  `audit` and `structure`. Load `writing-skills` before editing the skill.

### T6: Init, plan and verify skills  (#255)
- Priority: 2
- Depends on: none
- Owns:
  - `skills/init/SKILL.md`
  - `skills/plan/SKILL.md`
  - `skills/verify/SKILL.md`
- Touches: none
- Interfaces: none (skill text). It quotes the Contract names.
- Acceptance:
  - [ ] `skills/init/SKILL.md` lines 30-32 are replaced as the spec says: one step per check,
        `R(name)` recipes, the direct commands, `baton verify` as the only entry point.
  - [ ] Init's "After the brief" list has the spec's six bullets: reconcile tools, e2e stages
        without CI, doctor suggestions, notes, skips out of steps, recipes checked (smoke
        filter).
  - [ ] Init sends an existing repo's failing steps to `templates/adoption.md`.
  - [ ] `skills/plan/SKILL.md` counts `tools.coverage: report` as applied only when the tests
        step uses the runner's coverage form.
  - [ ] `skills/verify/SKILL.md` step 2 has the advisory, skip and stage rule, with the
        init/adoption carve-out.
  - [ ] `make plugin-validate` passes, and `baton verify` passes.
- Tests first: `make plugin-validate`.
- Notes: load `writing-skills` first. `skills/init/SKILL.md` is long; keep the edit to the
  validate topic, the after-brief list and one existing-repo line.

### T7: TypeScript and Rust Gate tools tables  (#259)
- Priority: 3
- Depends on: T3
- Owns:
  - `stacks/typescript.md`
  - `stacks/rust.md`
  - `provenance.json` (facts for the version-sensitive statements it adds, CONTRIBUTING.md:31-33)
- Touches (read-only): `cli/lib/suggest.mjs`, `cli/test/suggest.test.mjs` (T3)
- Interfaces: none (guide text).
- Acceptance:
  - [ ] Every row change the spec lists under Guides for `stacks/typescript.md` and
        `stacks/rust.md` is made. Each example command matches `suggest.mjs` as merged.
  - [ ] The TypeScript install row offers yarn berry (`yarn install --immutable`) only and says
        yarn classic (v1) isn't supported. No row gives a v1 command or caveat.
  - [ ] Each table has the `coverage` key with its runner forms, and a "Suggested steps"
        paragraph: `R(name)` per runner, the direct commands, the merge rule and the split for
        an advisory lint.
  - [ ] The Gate tools sections change only by the rows, the `coverage` key and the "Suggested
        steps" paragraph the spec lists. Each new version-sensitive statement has a
        `provenance.json` fact, and `baton verify` passes.
- Tests first: none beyond `baton verify`. Review checks the text against the spec and
  `suggest.mjs`.
- Notes: any new version-sensitive fact (llvm-cov's doctest support, node:test's experimental
  coverage flag) is checked against current docs before it is written.

### T8: Common and e2e guides  (#256)
- Priority: 3
- Depends on: none
- Owns:
  - `stacks/common.md`
  - `stacks/e2e.md`
  - `README.md` (the Requirements line only)
  - `docs/configuration.md` (the `tools` bullet only)
- Touches: none
- Interfaces: none (guide text).
- Acceptance:
  - [ ] `stacks/common.md` Dependencies has the audit policy and its npm fallback. Tests has the
        coverage rule, with no threshold.
  - [ ] Yarn berry only (spec, Guides and User docs): `stacks/common.md` Dependencies names yarn
        berry and says yarn classic (v1) isn't supported, its frozen-install line has no classic
        form, and its "no list" sentence names npm only. `README.md`'s Requirements line and
        `docs/configuration.md`'s `tools` bullet say the same.
  - [ ] `stacks/e2e.md` has a "Smoke set" section: `@smoke`, one happy path per critical
        journey, `playwright test --grep @smoke`, blocking in `ci` (in `local` without CI), and
        the full suite in #237.
  - [ ] `baton verify` passes.
- Tests first: none beyond `baton verify`.
- Notes: T8 adds no `provenance.json` fact (T7 owns that file). The smoke-set text uses only
  Playwright behavior the existing `playwright` fact already covers. If a new fact is needed,
  stop and say so.

## Coverage check
| Spec requirement | Task(s) |
|---|---|
| Goal 1: never-advisory config error | T1 |
| Goal 2: `init` suggests every applicable gate in catalog order | T3, T4 |
| Goal 3: doctor gap suffixes | T3 (text), T4 (printed) |
| Goal 4: CI-only finding | T4 |
| Goal 5: e2e stages, and init's after-CI rule | T3, T6 |
| Goal 6: yarn berry only, yarn classic detected and refused | T2, T3, T4 (init line, doctor suffix), T5, T7, T8 (docs) |
| Goal 7: `cli/baton.mjs` doesn't grow | T4 |
| Goal 8: decision brief items | T5 |
| Goal 9: adoption template and skill triggers | T5, T6 |
| Goal 10: init skill validate topic and reconcile | T6 |
| Goal 11: guides | T7, T8 |
| Goal 12: verify skill rule | T6 |
| Data & migrations: verify-cli fixtures, features.test allowlist | T1, T4 |
| Failure mode: `catalog.mjs` importing `gates.mjs` (cycle) | T1: `catalog exports are re-exported from gates.mjs` |
| Failure mode: a merged suggestion with one gate already covered | T3: `biome with lint covered gives format alone` |
| Failure mode: a gate skipped and suggested at once | T3: `biome with lint skipped gives format alone` |
| Failure mode: a base branch other than `main` | T4: `init uses the detected base branch for secrets` |
| Failure mode: a suggested name clashing with an existing step | T3: `taken name gets -2` |
