# Presets and the decision brief — Implementation Plan

- Spec: [docs/specs/2026-11-30-presets-brief.md](../specs/2026-11-30-presets-brief.md)
- Date: 2026-11-30
- Status: approved 2026-11-30

## Overview
The plan has six tasks.
- **T1, the record.** Config validation for `presets`, `tools` and `ci`, and the session-context
  lines. It is the only CLI task, and its code is in one new module, so it starts at once.
- **T2 and T3, the guides.** Preset sections and Gate tools tables, one task per language pair
  so that no guide is shared.
- **T4 and T5, the skills.** T4 covers the brief template, `baton:spec` and the two evals. T5
  covers `baton:init`, `baton:plan`, `baton:implement` and `baton:review`.
- **T6, dogfood.** baton's own repo records its custom `cli` preset. It is last, after T1.

**Zero file sharing (owner's rule).** No file belongs to two tasks that can run at the same
time, not even as an additive touch. Every file two tasks would need is turned into a
dependency. Each guide and each skill file belongs to exactly one task. The spec, ADR-0004 and
the `CONTEXT.md` terms merge with this plan's PR (#225), before any task.

The spec's Implementation status is not ticked by any task, because every task would share the
file. The controller ticks it in one `docs(spec)` PR after the last task merges, as #222 did for
spec 2.

### Runtime coupling (not only file ownership)
- **T4, T5 and T6 depend on T1's text, not its code.** The skills quote the config keys and the
  unrecorded-stack line exactly as the spec writes them. T1's tests pin the same literals, so T4
  and T5 can merge first.
- **T6 needs T1 merged.** Before T1, `validateConfig` ignores the new keys, so T6's entry can't
  be checked. Between T1 and T6, baton's own sessions print
  `No recorded preset for stack node: ...`. T6 follows T1 straight away to keep that window
  short.
- **The evals in T4 need T5's `baton:init` text only for the init path.** Both evals exercise
  `baton:spec`, so T4 doesn't wait for T5.
- **`cli/baton.mjs` is untouched.** It is on the structure allowlist at 1111 lines. T1 reaches
  validation through `validateConfig` and the context through `context.mjs`, both of which
  `baton.mjs` already calls.

## Contract
`.baton/config.json` gains `presets`, `tools` and `ci` (spec, Interfaces). T1 owns their
validation and printing. Every other task writes guidance against the spec's text.

## Impact (shared modules: config validation and the session context)
- **Affected call paths and consumers:**
  - `validateConfig` (`cli/lib/config.mjs:122`) runs on every `loadConfig`, so a rule that is
    wrong breaks every command in a repo that uses the keys.
  - `buildContext` (`cli/lib/context.mjs`) runs in the SessionStart hook in every baton repo.
  - The new unrecorded-stack line shows in every repo with `react`, `node` or `rust` enabled,
    including baton itself until T6 merges.
- **Data and migrations:** none. All three keys are optional, and a config without them must
  produce byte-identical context, apart from the unrecorded-stack line.
- **Tests and downstream checks that must stay green:**
  - `cli/test/config.test.mjs`, which parses `templates/config.example.json`;
  - `cli/test/features.test.mjs`, which covers the context lines;
  - the whole `baton verify`.
- **Rollout and rollback:** ships in the next release. Rollback is a revert of T1; configs that
  recorded the keys then load again, because unknown top-level keys are not rejected
  (`validateConfig` checks only known keys).

## Dependency graph
```
T1 ──> T6
T2 (independent)
T3 (independent)
T4 (independent)
T5 (independent)
```
Can start immediately in parallel: T1, T2, T3, T4, T5.

## Tasks

### T1: Record presets, tools and ci in the config and the session context  (#issue once created)
- Priority: 1
- Depends on: none
- Owns:
  - `cli/lib/presets.mjs` (new)
  - `cli/test/presets.test.mjs` (new)
  - `cli/lib/config.mjs`
  - `cli/lib/context.mjs`
  - `templates/config.example.json`
- Touches (read-only): `cli/lib/gates.mjs`, `cli/test/config.test.mjs`,
  `cli/test/features.test.mjs`
- Interfaces:
  - Produces: `PRESETS` from `cli/lib/presets.mjs`, a frozen map from preset name to
    `{ stack: string, guide: string }`, with these entries:
    - `web-frontend`: `{ stack: 'react', guide: 'react' }`
    - `node-service`: `{ stack: 'node', guide: 'node' }`
    - `rust-service`: `{ stack: 'rust', guide: 'rust' }`
  - Produces: `validatePresets(config: object): string[]`. It returns problems as
    `presets.<name>.<field>: ...`, `tools.<key>: ...` or `ci.<field>: ...`. `validateConfig`
    appends them.
  - Produces: `recordedChoiceLines(config: object): string[]`. These are the "Recorded choices"
    block lines, or `[]` when none of the keys is present.
  - Produces: `unrecordedStacks(config: object): string[]`. It returns the enabled `react`,
    `node` or `rust` stacks that no entry covers, in `config.stacks` order.
- Acceptance:
  - [ ] Each rule in spec Goal 3 makes `validateConfig` return a problem that names the key.
  - [ ] A config with none of the three keys validates as before, and `buildContext` prints the
        same text for a config without a preset stack.
  - [ ] The context prints the spec's "Recorded choices" lines (preset, custom preset, tools,
        CI enabled, CI none), and one unrecorded-stack line per uncovered stack. The block
        comes after "Detected but not enabled".
  - [ ] `templates/config.example.json` has the three keys, with a `web-frontend` example, and
        still validates (`config.test.mjs`).
  - [ ] `cli/baton.mjs` is unchanged, and `baton structure` passes.
  - [ ] `baton verify` passes.
- Tests first (in `cli/test/presets.test.mjs`; expected strings are literals):
  - `presets entry without adr is rejected`
  - `web-frontend without platforms is rejected`
  - `custom preset without stacks is rejected`
  - `empty choices is rejected`
  - `non-kebab preset name and concern key are rejected`
  - `control character in any string is rejected (name, key, value, platform, adr, tools, ci reason)`
  - `unknown field in a preset entry or ci is rejected`
  - `ci.enabled false without reason is rejected`
  - `tools with a non-string value is rejected`
  - `config without the keys is unchanged`
  - `context prints a known preset line with guide, platforms and ADR`
  - `context prints a custom preset with covers`
  - `context prints tools alone and CI none with reason`
  - `unrecorded react prints the trigger line; a covering custom preset removes it`
  - `javascript alone prints no trigger line`
  - `detected-only react prints both the detected line and the trigger line`
  - `presets that is not an object is rejected`
  - `custom preset with an unknown stack is rejected`
  - `ci without enabled is rejected`
  - `one covered stack leaves the other's trigger line`
- Notes:
  - Follow `validateStructure` (`cli/lib/config.mjs:162`) for the style of key-by-key problems.
  - Keep `config.mjs` and `context.mjs` changes to an import and one call each.
  - The kebab-case pattern is `^[a-z0-9]+(-[a-z0-9]+)*$`.
  - A test must fail with its code removed (`docs/common-issues.md`).

### T2: TypeScript and React guides: Gate tools table and the web-frontend Preset  (#issue once created)
- Priority: 2
- Depends on: none
- Owns: `stacks/typescript.md`, `stacks/react.md`
- Touches (read-only): `stacks/common.md`, `stacks/e2e.md`, the spec
- Interfaces: none
- Acceptance:
  - [ ] `stacks/react.md` has a "Preset" section of under 30 lines:
    - the spec's ten rows, with concern keys as the spec spells them;
    - Base UI offered for primitives;
    - Tailwind v4's floor on the styling row;
    - the purpose and platform questions first;
    - versions from `baton:deps`;
    - a pointer to the TypeScript Gate tools table.
  - [ ] `stacks/typescript.md` has a "Gate tools" section with the spec's rows: install, format,
        lint, structure, types, dead-code and unused-deps, audit, tests, build, e2e and
        secrets.
    - Each row gives the default, the alternatives and an example command without a version.
    - Each row names its `tools` key (`ts-format`, `ts-lint`, `package-manager`, ...).
  - [ ] The lint row lists the rules the TypeScript and React guides require. For each, it says
        whether Biome covers it and names the companion tool when Biome doesn't. It gives the
        date Biome's rule docs were checked.
  - [ ] The existing Lint section points to the table. The Layout section's layer rule names
        `import/no-restricted-paths` as the default.
  - [ ] `make plugin-validate` and `baton verify` pass.
- Tests first: none (guide text); review checks it against the spec.
- Notes:
  - Check Biome's current docs for `noFloatingPromises`, hooks, a11y and restricted imports
    while doing the task; don't rely on the spec's September 2026 data alone.
  - Guides use the tool names, not versions.

### T3: Rust and Node guides: Gate tools table and the rust-service and node-service Presets  (#issue once created)
- Priority: 2
- Depends on: none
- Owns: `stacks/rust.md`, `stacks/node.md`
- Touches (read-only): `stacks/rust-tokio-postgres.md`, `stacks/postgres.md`, the spec
- Interfaces: none
- Acceptance:
  - [ ] `stacks/rust.md` has a "Preset" section (rust-service, under 30 lines) with the spec's
        rows: a pinned toolchain, Axum, Tokio, tracing, tokio-postgres on PostgreSQL, thiserror
        and anyhow, cargo-deny and cargo-machete.
    - SQLx is not offered.
    - The section says that a SQLx repo records a deviation in its conventions file until the
      follow-up stack exists.
  - [ ] `stacks/rust.md` has a "Gate tools" section with the spec's rows: install and build,
        format, lint and types, structure, dead-code, unused-deps, audit, tests and secrets.
        Each row names its `tools` key (`rust-format`, `rust-audit`, ...).
  - [ ] `stacks/node.md` has a "Preset" section (node-service): TypeScript strict, Express, Zod
        at the boundary, Vitest, knip and PostgreSQL through `postgres.md`.
    - It says the preset serves both a frontend's backend and standalone services.
    - It points to the TypeScript Gate tools table.
    - It says that a Node CLI or library goes to a custom preset.
  - [ ] `make plugin-validate` and `baton verify` pass.
- Tests first: none (guide text).
- Notes: the TypeScript Gate tools table is T2's; refer to it by section name only.

### T4: Decision brief template, `baton:spec` trigger and evals  (#issue once created)
- Priority: 1
- Depends on: none
- Owns:
  - `templates/decision-brief.md` (new)
  - `skills/spec/SKILL.md`
  - `evals/preset-brief/**` (new)
  - `evals/preset-brief-new-stack/**` (new)
- Touches (read-only): `evals/_fixtures/baton-repo.sh`, `evals/spec-recommendations/**`, the
  spec
- Interfaces: none
- Acceptance:
  - [ ] `templates/decision-brief.md` has the spec's six steps: purpose, target platforms, one
        message, already settled, bring your own, and after the picks (including "your call").
  - [ ] `skills/spec/SKILL.md` step 1 runs the brief before the approaches when any Goal 5
        trigger holds. It quotes the unrecorded-stack line exactly, and records the picks, the
        ADR and a new `stacks` entry in the spec's worktree.
  - [ ] `evals/preset-brief/` and `evals/preset-brief-new-stack/` exist with the spec's
        scaffolds and graders. They pass in `make evals` (paid; run once and record the scores
        in the PR body).
  - [ ] `spec-new-feature` and `spec-recommendations` still pass.
  - [ ] `make plugin-validate` and `baton verify` pass.
- Tests first: the two evals, written before the skill text and run once to show they fail.
- Notes:
  - Copy `evals/spec-recommendations/` for the case shape and the `tool_used` graders.
  - A scaffold that needs a custom `.baton/config.json` writes it in its own `scaffold.sh`. It
    doesn't edit `_fixtures`.

### T5: `baton:init`, `baton:plan`, `baton:implement` and `baton:review` read the recorded choices  (#issue once created)
- Priority: 2
- Depends on: none
- Owns: `skills/init/SKILL.md`, `skills/plan/SKILL.md`, `skills/implement/SKILL.md`,
  `skills/review/SKILL.md`
- Touches (read-only): `templates/decision-brief.md` (T4, by path only), the spec
- Interfaces: none
- Acceptance:
  - [ ] `skills/init/SKILL.md` step 3 runs the brief after the stacks topic and adds a
        structure topic showing `structure.maxLines`. It states the scaffold exception: the
        skeleton is written first, the recorded choices only after the picks, and nothing is
        committed before step 9.
  - [ ] With `ci.enabled: false`, `baton:init` doesn't offer `templates/ci.yml`. Step 6 requires
        a pull request with no required status check, and says why.
  - [ ] `skills/plan/SKILL.md` lists the unapplied recorded choices, using the spec's Applied
        definition. They become the plan's first tasks (dependencies through `baton:deps`, tool
        configs, `validate` steps, the CI workflow, the commit hook). This covers only the
        presets for the stacks the spec touches.
  - [ ] `skills/implement/SKILL.md` and `skills/review/SKILL.md` each gain one line: follow the
        recorded choices, and treat a contradicting library or tool as a user's call.
  - [ ] `skills/init/SKILL.md:25-27` (one `make ci` script) is left as is: spec 3b fixes it.
  - [ ] `make plugin-validate` and `baton verify` pass. `plan-approved-spec`,
        `implement-issue` and `review-pr` evals are not rerun (trigger wording unchanged).
- Tests first: none (skill text); review checks it against the spec.
- Notes: the brief's content lives in T4's template; these skills point at it and don't repeat
  it.

### T6: baton records its own custom `cli` preset  (#issue once created)
- Priority: 2
- Depends on: T1
- Owns: `.baton/config.json`
- Touches (read-only): `docs/specs/2026-11-16-gates-core.md`
- Interfaces:
  - Consumes: `validatePresets(config: object): string[]` from `cli/lib/presets.mjs` (T1)
  - Consumes: `unrecordedStacks(config: object): string[]` from `cli/lib/presets.mjs` (T1)
- Acceptance:
  - [ ] `.baton/config.json` has the spec's `presets.cli`, `tools` and `ci` entries.
  - [ ] `node cli/baton.mjs context` prints the "Recorded choices" block and no
        `No recorded preset` line.
  - [ ] `baton doctor` reports nothing new, and `baton verify` passes.
- Tests first: none; T1's tests cover the behavior, and `baton config` loading this file is the
  check.
- Notes: take the tool values from the repo as it is when the task runs (`Makefile`, `biome.json`,
  `package-lock.json`).

## Coverage check
| Spec requirement | Task(s) |
|---|---|
| Goal 1 Preset sections (react, node, rust) | T2, T3 |
| Goal 2 Gate tools tables, ESLint default, Biome gaps, layer rule | T2, T3 |
| Goal 3 config validation | T1 |
| Goal 4 context block and unrecorded-stack line | T1 |
| Goal 5 triggers (init, spec, new stack, change) | T4 (spec), T5 (init) |
| Goal 6 brief template | T4 |
| Goal 7 existing tools kept | T4 (template step 4) |
| Goal 8 versions through `baton:deps`, major versions only in guides | T2, T3, T4 |
| Goal 9 plan applies unapplied choices | T5 |
| Goal 10 init skips CI with `ci.enabled: false` | T5 |
| Goal 11 #135 edited | backlog phase (issue edit, no file) |
| Five follow-up issues | backlog phase |
| baton dogfood | T6 |
| Spec Implementation status | controller, after the last merge |
| Failure mode: a control character in the ADR path | T1: `control character in any string is rejected (name, key, value, platform, adr, tools, ci reason)` |
| Failure mode: `presets` present but not an object | T1: `presets that is not an object is rejected` |
| Failure mode: a custom preset listing an unknown stack | T1: `custom preset with an unknown stack is rejected` |
| Failure mode: `ci` without `enabled` | T1: `ci without enabled is rejected` |
| Failure mode: `node` covered by a custom preset while `react` stays uncovered | T1: `one covered stack leaves the other's trigger line` |
