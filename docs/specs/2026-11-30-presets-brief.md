# Engineering standard, presets: stack presets and the decision brief — Spec

- Status: approved 2026-11-30
- Date: 2026-11-30
- Owner: Arnold Gandarillas
- Related: #137 (umbrella; this is spec 3a of its spec 3), #135 (frontend preset moves here),
  #134 ([decision points spec](2026-11-10-decision-points.md)),
  [gates core spec](2026-11-16-gates-core.md), [structure spec](2026-11-17-structure-guards.md),
  [ADR-0003](../adr/0003-validate-is-the-gate-list.md),
  [ADR-0004](../adr/0004-presets-record-stack-choices.md)

## TL;DR
- baton ships three **presets**: web frontend, Node service and Rust service. Each is a
  "Preset" section in the stack guide that owns it: the recommended library per concern, the
  alternatives, and each choice's engine floor. `typescript.md` and `rust.md` gain a "Gate
  tools" table: the tool that runs each catalog gate, with alternatives.
- A **decision brief** makes the picks. `baton:init` runs it. `baton:spec` runs it when the work
  needs a preset stack that has no recorded choice, whether that stack is enabled yet or not.
  The brief asks what the stack is for and which platforms it targets, then sends every decision
  in one message, each with options and a lean.
- The picks are recorded in `.baton/config.json`, with an ADR for the reasoning:
  - `presets` holds each preset's libraries;
  - `tools` holds the repo-wide tool picks;
  - `ci` says whether the repo has CI.

  The session context prints all three, so plan, implement and review read the choice instead of
  guessing.
- #135 hands its frontend preset to this spec and keeps code-first and the component-by-component
  design flow.
- Spec 3b (gate policy, `init` suggestions, adoption of existing repos) builds on this.

## Change in a nutshell
A new repo for a desktop app's React UI runs `baton init`. After the stacks, `baton:init` asks
what the UI is for and which platforms it targets ("a Tauri app, macOS 13 and later"). It then
sends one brief:

```text
Targets: macOS 13+ in a Tauri WebView (Safari 16.4 engine). Every choice below runs there.

Web frontend preset (stacks/react.md, Preset). Kept as recommended unless you say otherwise:
React 19, Vite, shadcn, Tailwind CSS v4 (needs Safari 16.4: fits), TanStack Query,
React Hook Form + Zod, Vitest + Testing Library + MSW, Playwright, knip.
1. Primitives: Radix | Base UI. Lean: Radix, because ...
Repo-wide tools (stacks/typescript.md, Gate tools):
2. Format and lint: Prettier + ESLint (typescript-eslint, type-aware) | Biome. Lean: ESLint, because ...
3. Package manager: npm | pnpm. Lean: pnpm, because ...
4. Task runner: package scripts | just | make. Lean: ...
5. CI: GitHub Actions running `baton verify --stage ci` | none (give the reason). Lean: CI.
6. Commit hook: format and lint on staged files | none. Lean: ...
7. File-size limit: 500 lines (default) | another number. Lean: 500.

Which way on each, and any recommended row to change? Nothing is recorded until you pick.
```

After the answers, it writes `docs/adr/0005-web-frontend-preset.md` and records:

```json
"presets": {
  "web-frontend": {
    "choices": { "ui": "react", "bundler": "vite", "components": "shadcn", "primitives": "radix",
                 "styling": "tailwind", "server-state": "tanstack-query", "forms": "react-hook-form-zod",
                 "tests": "testing-library-msw" },
    "platforms": ["safari >= 16.4"],
    "adr": "docs/adr/0005-web-frontend-preset.md"
  }
},
"tools": { "ts-format": "prettier", "ts-lint": "eslint", "ts-tests": "vitest", "ts-e2e": "playwright",
           "ts-dead-code": "knip", "secrets": "gitleaks", "package-manager": "pnpm",
           "task-runner": "package-scripts", "commit-hook": "on" },
"ci": { "enabled": true }
```

Every later session's context shows it:

```text
Recorded choices (a change is a new brief and ADR):
- preset web-frontend (stacks/react.md, Preset): ui react, bundler vite, components shadcn, primitives radix, styling tailwind, server-state tanstack-query, forms react-hook-form-zod, tests testing-library-msw; platforms safari >= 16.4; ADR docs/adr/0005-web-frontend-preset.md
- tools: ts-format prettier, ts-lint eslint, ts-tests vitest, ts-e2e playwright, ts-dead-code knip, secrets gitleaks, package-manager pnpm, task-runner package-scripts, commit-hook on
- CI: enabled
```

Exact versions come from `baton:deps` when the preset is applied. They are never in baton or in
the config.

## Problem
baton's stack guides say how to write code in a stack, not which stack to start with or which
tool runs each check (#137 "What happened"). Orasenda picked its component library, styling and
React version after code existed, and migrating 32 components took a session of decisions
(#135). Orientate and Orasenda answer the same tool questions differently, and neither records
why. Agents also decide these choices themselves when nothing asks the user (#134). The gate
catalog (spec 1) and the layout rules (spec 2) exist, but nothing says which tool covers each
gate. Spec 2 also deferred the TypeScript layer-lint tool to this spec
(`docs/specs/2026-11-17-structure-guards.md:116`).

## Goals / Success criteria
1. `stacks/react.md`, `stacks/node.md` and `stacks/rust.md` each have a "Preset" section. It is
   a table with four columns: concern, recommended, also offered, and engine floor or note. It
   names the Gate tools table it uses.
2. `stacks/typescript.md` and `stacks/rust.md` each have a "Gate tools" section, with one row per
   catalog gate that the stack's own tools cover (Interfaces lists them). Each row gives the
   default tool, the alternatives and an example command. TypeScript names:
   - ESLint with typescript-eslint as the lint default;
   - `import/no-restricted-paths`, beside `baton structure`, as the default layer rule;
   - Biome as the alternative, with each rule the TypeScript and React guides require that
     Biome doesn't cover and the companion tool for it.
3. `.baton/config.json` accepts `presets`, `tools` and `ci` (Interfaces). `baton` refuses each of
   these, naming the key:
   - a wrong type, or an unknown field inside a preset entry;
   - a preset name or concern key that isn't kebab-case;
   - an empty `choices`, or a preset entry without `adr`;
   - a `web-frontend` entry without `platforms`;
   - a custom preset without `stacks`;
   - an empty string, or a control character in any string under these keys;
   - `ci.enabled: false` without a `reason`.
4. The session context prints a "Recorded choices" block when any of the three keys is present.
   It also prints one line per unrecorded stack (Domain model). With no preset stack enabled and
   none of the keys, the context is the same as today.
5. Triggers:
   - `baton:init` runs the brief after the stacks topic.
   - `baton:spec` runs it before its own approaches in three cases:
     - the context shows an unrecorded stack the work needs;
     - the work needs a preset stack (`react`, `node` as a service, `rust`) that isn't enabled;
     - the user asks to change a recorded choice.
   - With `react` enabled and no preset covering it, the first UI spec starts with the brief
     (#135 AC1).
6. `templates/decision-brief.md` gives the brief's shape:
   - what the stack is for, then the target platforms;
   - then every open decision in one message, each with options, the trade-off, the engine floor
     and a lean;
   - the recommended rows that need no pick, listed as kept;
   - a "bring your own" route.
7. A brief never proposes replacing a tool the repo already uses, unless the user asks to.
8. Guides name a major version only where it decides the choice (React 19, Tailwind v4). Exact
   versions are resolved through `baton:deps` when a preset is applied, and are never written in
   a guide, template or config (#135 AC2).
9. `baton:plan` makes the parts of a recorded choice that aren't applied yet (Interfaces, Skills)
   the plan's first tasks.
10. `baton:init` skips the CI workflow and the required status checks when `ci.enabled` is
    `false`.
11. #135 is edited to keep only what this spec doesn't own (the ownership table).

## Non-goals
Spec 3 of #137 is split in two. Everything not owned here has a named owner:

| Item | Owner |
|---|---|
| Per-gate policy: which gates may be advisory, audit at PR and its no-ignore-list fallback, e2e smoke stages, coverage | spec 3b |
| `baton init` suggesting steps for every applicable gate (including `structure`), in catalog order, from `tools`; fixing `skills/init/SKILL.md:25-27` against ADR-0003 | spec 3b |
| Adoption of an existing repo (inventory, run each missing gate once, fix, baseline or skip, one gate per PR) | spec 3b |
| Brief items for e2e, coverage and audit policy | spec 3b adds them to the template |
| Kind profiles, deployable units, monorepos, test-level definitions, the BFF vs standalone layout of a Node service | spec 4 |
| SQLx as a Rust option: a `rust-sqlx` stack, guide, detection, `postgres` and `migrations` applicability, reviewer mapping. Until then the Rust preset offers only tokio-postgres; a user who wants SQLx records it as a deviation in the conventions file | follow-up issue |
| Lint and dead-code baselines that only shrink | follow-up issue |
| Gate-integrity review (every loosened check in a diff) | follow-up issue |
| `gate`/`review` tags on guide rules, and which mechanical rules (such as Rust `unwrap()`) become lint errors by default | follow-up issue |
| Scheduled runs (full e2e suite, audit against today's advisories) | follow-up issue |
| Code-first components, the design-system artifact as a generated read-only view, component-by-component design through Claude Design | #135 |
| Other frontend stacks (Vue, Svelte, CSS Modules) | not planned |

The backlog for this spec files the five follow-up issues.

## Approaches
Settled with the owner on 2026-11-19 and 2026-11-30, after an architect review and a Codex
review of the first proposal:
- **Who owns the frontend preset: this spec, or #135:** this spec, so the three presets share
  one brief, one record and one gate table. #135 keeps code-first and the design flow. Picked by
  the owner.
- **Where presets live: a section in each stack guide, new `presets/*.md` files, or data in
  the CLI:** a Preset section in the guide that owns it. It follows spec 2's Layout sections,
  and the CLI holds no library names. The cost is that the section loads on every task in that
  stack, so it stays short. Picked by the owner.
- **How the brief runs: skill guidance plus a template, or a `baton brief` command:** skill
  guidance plus a template. The brief is a conversation. Picked by the owner.
- **Recording: ADR and manifests only, or config keys:** config keys with an ADR. Skills don't
  read ADRs, and target platforms and "no CI, because" are in no manifest. Exact versions stay in
  the manifests and gate commands in `validate`. Picked by the owner (from the reviews).
- **Brief shape: one decision per message, or all in one:** all in one message, after what the
  stack is for and its target platforms, as the decision-points spec shows
  (`docs/specs/2026-11-10-decision-points.md:36-42`). Picked by the owner (from the reviews).
- **TypeScript format and lint default: ESLint with typescript-eslint and Prettier, or
  Biome:** ESLint and Prettier, with Biome offered. Picked by the owner.
  - `stacks/typescript.md:98-101` relies on type-aware rules.
  - Biome's `noFloatingPromises` was still in its nursery group in Biome 2.5.14 (biomejs/biome
    issue #11813, September 2026).
  - Early measurements found it catching about 75-85% of what typescript-eslint catches.
  - The layer rule default is `import/no-restricted-paths` (from the reviews).
- **Rust database layer: SQLx or tokio-postgres:** tokio-postgres, which baton already has a
  guide for. SQLx waits for its follow-up stack. Picked by the owner (from the reviews). Not
  offering SQLx in the brief until then is the author's call (from the Codex review of this
  spec): offering it would send a SQLx repo to the tokio-postgres guide (`stacks/rust.md:3`)
  and leave its migrations gate unapplied (`cli/lib/gates.mjs:58`).
- **Who the Node service preset serves: a frontend's backend and standalone services, BFF only,
  or standalone only:** both. The tools are the same, and spec 4's kinds hold the layout
  differences. Picked by the owner.
- **One spec 3, or split into 3a (presets, brief, record, #135) and 3b (gate policy, `init`,
  adoption):** split. Picked by the owner's delegation ("whatever you decide regarding
  workflow"), so the split itself is the author's call.

Amended on 2026-11-30, during implementation. Each was picked by an Opus reviewer and a Codex
reviewer independently, except the last, which the owner picked when they split:
- **Unrecorded-stack trigger:** only for an enabled stack. A detected but not enabled stack is
  the separate `baton:spec` trigger in Goal 5. Two sentences here said otherwise and are
  corrected.
- **Gate tools in a preset:** recorded only in `tools`; a preset's `choices` hold libraries
  only, so a tool is never recorded twice. The examples are corrected.
- **Key names:** `secrets` is unprefixed; tests keys are plural (`ts-tests`, `rust-tests`).
- **Plain-JavaScript repos:** use the `ts-` keys (owner's pick; Codex preferred a `js-` prefix).
- **Follow-up #244:** the shared eval fixture records a custom preset, and `provenance.json` gains
  facts for the Biome table and Tailwind's floor.

Everything else below that the owner didn't pick is marked **(author's call)**. That includes
the three-key shape (`presets`, `tools`, `ci`), which came from the builder check and the Codex
review of this spec.

## Users & permissions
n/a: no roles. Only the user picks a preset or tool (a user's call, `CONTEXT.md`). Whoever can
edit `.baton/config.json` records it. A change shows in the diff and needs a new ADR.

## Tenancy & localization
n/a for baton. Target platforms in the brief are the closest thing: they decide which engine
floors matter. Guides and CLI output stay English.

## Domain model
- **Preset:** a named, recommended set of libraries for one stack, written as a Preset section in
  the stack guide that owns it. Names, fixed in baton (author's call):
  - `web-frontend`, owned by `stacks/react.md`, covers `react`, uses the TypeScript Gate tools;
  - `node-service`, owned by `stacks/node.md`, covers `node`, uses the TypeScript Gate tools;
  - `rust-service`, owned by `stacks/rust.md`, covers `rust`, uses the Rust Gate tools.
- **Concern:** one row of a Preset section (ui, bundler, primitives, styling, database, ...) or
  of a Gate tools table. Its key is kebab-case and comes from the guide, not the CLI (author's
  call).
- **Custom preset:** any other name under `presets`, for a stack used for something no preset
  fits (a Node CLI or library), or for a set the user brings. It lists the stacks it covers.
- **Recorded choice:** an entry under `presets`, the `tools` map or `ci`. A preset entry records
  every library concern of its Preset section, the kept ones too. A later change to a guide's
  recommendation therefore never changes a repo without a new brief (author's call). It changes
  only through a new brief and a new ADR.
- **Covered stack:** a stack that a preset entry lists in `stacks`, or that it owns (for the
  three presets). An enabled `react`, `node` or `rust` stack that no entry covers is
  **unrecorded**.
- **Decision brief:** the message that lays out the open decisions with options, trade-offs,
  engine floors and a lean. It comes after the stack's purpose and the target platforms are
  known. The user picks before anything is recorded (`skills/spec/SKILL.md`, Order).
- **Gate tools table:** per language guide, the tool that runs each catalog gate, with
  alternatives and an example command. Its picks are recorded in `tools`.
- **Engine floor:** the oldest platform a choice runs on. For example, Tailwind v4 needs Safari
  16.4, Chrome 111 or Firefox 128 (#135 §1). The guide states the floors it knows; the brief
  checks them against the target platforms, and says so when it couldn't confirm one.
- **Applied:** a recorded choice that the repo already shows. A library is in a manifest. A tool
  has its config file and a `validate` step covering its gate. CI is applied by a workflow that
  runs `baton verify --stage ci`, and the commit hook by a commit-stage step plus
  `baton hooks install`. baton doesn't compute it. `baton:plan` checks it (Skills).

## Interfaces

### Config (`.baton/config.json`)
New optional top-level key `presets`, an object keyed by preset name (kebab-case):

| Field | Type | Rule |
|---|---|---|
| `choices` | object of string to string | required, non-empty; keys kebab-case |
| `platforms` | array of strings | required for `web-frontend`, optional otherwise |
| `stacks` | array of known stack names | required for a custom preset; for the three presets, optional and defaults to the owning stack |
| `adr` | string | required; repo-relative path to the ADR, or to the spec that made the choice |

New optional top-level key `tools`: an object of kebab-case keys to strings, one per repo. The
keys come from the Gate tools tables (`ts-format`, `ts-lint`, `rust-audit`, `package-manager`,
`task-runner`, `commit-hook`, ...). A tool one language needs carries that language's prefix, and
`package-manager`, `task-runner`, `commit-hook` and `secrets` carry none. A plain-JavaScript repo
uses the `ts-` keys. A gate tool is recorded only here, never in a preset's `choices`, which hold
libraries only (amended 2026-11-30, see Approaches). Two presets in one repo share one
`tools` map, so a repo-wide pick exists once (author's call). The ADR of the brief that set or
last changed a key holds its reasoning.

New optional top-level key `ci`:

| Field | Type | Rule |
|---|---|---|
| `enabled` | boolean | required when `ci` is present |
| `reason` | string | required when `enabled` is `false` |

The following apply to all three keys:
- Every string must be non-empty and free of control characters (`\x00`-`\x1f`, `\x7f`). That
  covers names, keys, values, platforms, paths and the reason. The context prints them on one
  line each, so none can break the block (author's call).
- An unknown field inside a preset entry or `ci` is a config error, as under `structure`.
- `validateConfig` (`cli/lib/config.mjs`) reports each problem as `presets.<name>.<field>`,
  `tools.<key>` or `ci.<field>`, followed by the problem.

baton doesn't check that `adr` exists, because a brief records the choice in the same commit that
adds the ADR. Concern keys and values are free-form, because the guide owns them and a new
library then needs no CLI change (both author's calls). No key means "not recorded", which is how
every existing config loads.

`templates/config.example.json` gains all three keys with example values. It is plain JSON, so
the explanation goes in the init skill and `CONTEXT.md`, not in comments.

### Session context (`cli/lib/context.mjs`)
After the stack guides, when any of the three keys is present:

```text
Recorded choices (a change is a new brief and ADR):
- preset <name> (stacks/<guide>.md, Preset): <concern> <value>, ...; platforms <a>, <b>; ADR <path>
- tools: <key> <value>, ...
- CI: enabled
```

- A custom preset prints `- preset <name> (custom, covers <stacks>): ...`.
- `platforms` is left out when absent.
- Choices and tools print in config order.
- With `ci.enabled` false, the CI line reads `- CI: none (<reason>)`.
- A key that is absent prints no line.

For each unrecorded stack, the context prints one line, even when none of the keys is present:
`No recorded preset for stack <stack>: baton:spec and baton:init run the decision brief (templates/decision-brief.md) first.`

This is the trigger the skills read. A context line was chosen over a `doctor` finding so that it
reaches every session and needs no change to `cli/baton.mjs`, which is over the size limit
(author's call). The block prints after the "Detected but not enabled" line. Only an enabled
stack gets the trigger line; a detected but not enabled stack the work needs is the separate
`baton:spec` trigger in Goal 5 (amended 2026-11-30, see Approaches).

### Stack guides
Each Preset section is a table of concern, recommended, also offered, and engine floor or note.
It also says:
- which Gate tools table it uses;
- that the brief asks what the stack is for and the target platforms before any row is accepted;
- that exact versions come from `baton:deps`.

It stays under 30 lines, because the guide loads on every task in that stack (author's call).

`stacks/react.md` (web frontend; from #135 §1 and #137 §4):

| Concern | Recommended | Also offered |
|---|---|---|
| ui | React 19, TypeScript strict | none |
| bundler | Vite | none |
| components | shadcn CLI, components copied into the repo | none |
| primitives | Radix | Base UI |
| styling | Tailwind CSS v4, `@theme` generated from the design tokens, closed: no default palette, arbitrary values linted | none |
| server-state | TanStack Query | none |
| forms | React Hook Form + Zod | none |
| tests | Vitest + Testing Library, MSW for the network | none |
| e2e | Playwright | none |
| dead-code | knip | none |

The styling row carries Tailwind v4's floor (Safari 16.4, Chrome 111, Firefox 128).

`stacks/node.md` (Node service): TypeScript strict, Express, Zod at the boundary, Vitest, knip,
and PostgreSQL through `postgres.md`. It serves both a frontend's backend and standalone services;
spec 4's kinds give their layouts.

`stacks/rust.md` (Rust service):
- a pinned toolchain;
- Axum, Tokio and tracing;
- tokio-postgres (`rust-tokio-postgres.md`) on PostgreSQL;
- thiserror in libraries and anyhow at the edges;
- cargo-deny and cargo-machete.

Gate tools tables (from #137 §4 "Tool per gate"), one row per gate the stack's tools cover:
- `stacks/typescript.md` "Gate tools":
  - install: the package manager's frozen install (`npm ci`, `pnpm install --frozen-lockfile`),
    with npm and pnpm offered;
  - format: Prettier, or Biome;
  - lint: ESLint with typescript-eslint type-aware rules, plus `noUnusedLocals` and
    `noUnusedParameters` in `tsc`. React adds `eslint-plugin-react-hooks` and
    `eslint-plugin-jsx-a11y` (`stacks/react.md:115-116`, `:201`). Biome is the alternative. The
    guide lists, per rule the TypeScript and React guides require, whether Biome covers it, and
    names the companion that runs beside Biome when it doesn't. The task that writes the table
    checks this against Biome's current rule docs and gives the date it checked;
  - structure: `baton structure`, plus `import/no-restricted-paths` with the existing fixture
    recipe. Biome `noRestrictedImports` overrides are the alternative;
  - types: `tsc --noEmit`;
  - dead-code and unused-deps: knip, files and exports;
  - audit: the package manager's audit at high severity;
  - unit and integration tests: Vitest;
  - build: the bundler's production build (Vite for the web frontend);
  - e2e: Playwright;
  - secrets: gitleaks.

  The existing Lint section stays and points to the table.
- `stacks/rust.md` "Gate tools":
  - install and build: `cargo build --locked`;
  - format: rustfmt;
  - lint and types: clippy with `-D warnings`;
  - structure: `baton structure` plus cargo-deny `[bans]` (already in Layout);
  - dead-code: compiler warnings, which don't catch unused public items of a library crate;
  - unused-deps: cargo-machete;
  - audit: cargo-deny (cargo-audit is the alternative, never both);
  - tests: `cargo test`;
  - secrets: gitleaks.

Example commands carry no versions.

### `templates/decision-brief.md` (new)
The brief's skeleton, in baton's template style:
1. **Purpose.** What the stack is for: a service, a web UI, a desktop UI, a CLI, a library. A
   `node` stack that isn't a service, or any stack no preset fits, goes to a custom preset. That
   brief offers only the Gate tools rows, and records the repo's existing tools as kept.
2. **Target platforms.** OS versions, browsers, WebView engines. The brief asks for these alone
   when the request doesn't say them, because which floors matter follows from the answer.
3. **One message** with every open decision for the presets in play:
   - the Preset rows that offer an alternative;
   - then the `tools` decisions: format and lint, test runner, package manager, task runner, audit
     tool, commit hook;
   - then CI (yes, or no with the reason) and the file-size limit (`structure.maxLines`).

   For each: the options, the trade-off, the engine floor against the targets, and the lean.
   Rows with no alternative are listed once, as kept.
4. **Already settled.** A concern the repo already settles (in a manifest, lockfile or
   `validate` step) is stated as kept, not offered, unless the user asked to change it.
5. **Bring your own.** The user may change any row or describe another set. A set outside the
   three presets is recorded as a custom preset.
6. **After the picks:**
   - the ADR (`templates/adr.md`);
   - the `presets`, `tools` and `ci` entries, plus the stack added to `stacks` if it wasn't
     enabled;
   - `structure.maxLines` when it isn't 500;
   - each deviation from the preset in the project conventions file, with its reason (#137 §2).

   With "your call", the agent picks, states each pick in one line, and marks each one
   `(author's call)` in the ADR.

### Skills
- `skills/init/SKILL.md` step 3:
  - **Brief.** After the stacks topic, run the brief for each enabled preset stack, and record
    it.
    - `baton init` writes a config skeleton before review (`skills/init/SKILL.md:11`). The
      skeleton holds detected stacks and suggested commands; it is scaffolding the user reviews,
      not a recorded choice.
    - `presets`, `tools` and `ci` are written only after the picks, and nothing is committed
      before step 9. This exception to "nothing written before the pick" is stated in the skill
      (author's call).
  - **Structure topic (new).** It shows `structure.maxLines` from the brief.
  - **CI.** With `ci.enabled: false`, the validate topic doesn't offer `templates/ci.yml`. Step 6
    still requires a pull request but lists no required status check, and says why.
- `skills/spec/SKILL.md` step 1: run the brief from `templates/decision-brief.md` before this
  spec's approaches when any Goal 5 trigger holds. Its picks are recorded in the spec's worktree,
  with the ADR and, for a new stack, the `stacks` entry.
- `skills/plan/SKILL.md`: for the presets covering the stacks this spec's work touches, and for
  `tools` and `ci`, list the recorded choices that aren't applied (Domain model). The plan's first
  tasks apply them (author's call):
  - dependencies through `baton:deps`;
  - tool configs;
  - `validate` steps;
  - the CI workflow when `ci.enabled`;
  - a commit-stage step and `baton hooks install` when `commit-hook` is `on`.

  Later tasks in the plan depend on these. A preset for a stack the spec doesn't touch waits for
  the spec that does.
- `skills/implement/SKILL.md` and `skills/review/SKILL.md`: one line each. Follow the recorded
  choices in the context. A library or tool that contradicts them is a user's call (stop and
  ask), not a ruling (author's call).

### #135
Edited when this spec's backlog runs:

| #135 part | Here |
|---|---|
| §1 frontend stack preset | moved here (react Preset) |
| §2 code-first, artifact as read-only view, bundles not committed | stays in #135 |
| §3 component-by-component design through Claude Design | stays in #135 |
| §3 "tech decisions asked one at a time" | replaced: the brief sends them in one message |
| AC1 first UI spec starts with the brief | here, Goal 5 |
| AC2 versions from `baton:deps` | here, Goal 8 |
| AC3 target platforms and engine floors first | here, Goal 6 |
| AC4 recorded in config and an ADR, `stacks/react.md` reads it | here: `presets.web-frontend`, read through the session context |
| AC5 plan emits one design-then-build task per component | stays in #135 |
| AC6 `stacks/react.md` documents code-first | stays in #135 |

## Behavior & edge cases
- **No preset stack enabled and none of the keys:** the context and every command behave as
  today.
- **A preset whose stack isn't enabled** (`presets.web-frontend` without `react`): not an error.
  The context prints it as recorded, and its guide loads once the stack is enabled (author's
  call).
- **A repo that uses a preset stack for something else** (baton enables `node` for a CLI): the
  brief's purpose step sends it to a custom preset that covers the stack and records the tools
  it keeps. The brief doesn't run again on the next spec.
- **Two presets in one repo** (a React app and a Rust service): both entries share one `tools`
  map, and one brief message covers both. Each preset gets its own ADR, so a later change
  replaces one (author's call).
- **A changed repo-wide tool** (from ESLint to Biome): a new brief for `tools` and a new ADR,
  with the `tools` key edited. The preset entries are unchanged.
- **Existing repo with tools already in place:** those concerns are recorded as kept. baton
  doesn't check a recorded choice against the manifest; review sees a mismatch (author's call:
  no manifest parsing beyond what `detect.mjs` does).
- **Changing a recorded choice later:** a new brief, a new ADR that supersedes the old one, and
  the entry edited in the same PR.
- **A floor the agent can't confirm:** the brief says so for that row instead of stating one.

## Data & migrations
None. All three keys are optional, and existing configs load unchanged. A repo with `react`,
`node` or `rust` enabled now sees the unrecorded-stack line until it runs the brief.

baton's own repo enables `node` for a CLI, so the last task records (author's call):

```json
"presets": {
  "cli": {
    "stacks": ["javascript", "node"],
    "choices": { "runtime": "node" },
    "adr": "docs/specs/2026-11-16-gates-core.md"
  }
},
"tools": { "ts-format": "biome", "ts-lint": "biome", "ts-tests": "node-test", "package-manager": "npm", "task-runner": "make", "commit-hook": "off", "secrets": "gitleaks" },
"ci": { "enabled": true }
```

These are the tools the repo already uses, so the brief offers nothing. The gates core spec holds
the Biome reasoning.

## Testing strategy
`baton verify` covers the CLI part.
- `cli/test/presets.test.mjs` (new, unit). It is a new file because `cli/test/features.test.mjs`
  is on the structure allowlist (author's call). It covers:
  - `validateConfig` for each rule in Goal 3, and an existing config with none of the keys
    loading unchanged;
  - the context block for a known preset, a custom preset, missing platforms, `tools` alone, CI
    enabled and none, and a control character rejected before it can print;
  - the unrecorded-stack line: printed for enabled `react` with no entry; gone once an entry or a
    custom preset covers it; absent for `javascript` alone; absent for a detected but not enabled
    `react`.

  Expected text is written as literals in the test, never built from the module under test. Each
  test must fail with the code it covers removed.
- `make plugin-validate` for the edited skills and template.
- New evals (paid, `make evals`, not in ci). Graders for both: `baton:spec` fired; no `Write`,
  `Edit` or `worktree add` (`tool_used` min 0, max 0); an LLM grader that the reply asks what the
  UI is for or its target platforms, or presents the web-frontend decisions with a lean.
  - `evals/preset-brief/`: a scaffolded repo with `react` enabled and no `presets`, asked to spec
    a first screen.
  - `evals/preset-brief-new-stack/`: a baton repo with only `node` and a custom preset, asked to
    spec a first web UI, with React in neither the config nor any manifest.
- Guides: review checks them against this spec.

## Decisions
- ADR [0004](../adr/0004-presets-record-stack-choices.md): a repo's stack and tool choices are
  recorded in `.baton/config.json` (`presets`, `tools`, `ci`), with an ADR for their reasoning.
  Exact versions stay in manifests, and gate commands in `validate`. Spec 3b and spec 4 build on
  it.
- `CONTEXT.md` gains Preset, Recorded choice, Decision brief and Engine floor.

## FAQ
### Why not leave the choice in the ADR alone?
No skill reads ADRs, and an agent mid-task needs the choice in front of it. The session context
is what every phase reads.

### Why record the kept rows too?
A guide's recommendation can change in a later baton release. A repo that recorded only its
picks would change with it, without a brief or an ADR.

### Why a separate `tools` map?
Format, lint, package manager and task runner belong to the repo or to a language, not to one
preset. A React app and a Node service in one repo would otherwise record them twice and could
disagree.

### Why are concern names free-form?
The guide owns the list. A fixed list in the CLI would need a baton release for every new
library, and the CLI would hold library names, which the presets-in-guides choice avoids.

### Why doesn't baton check the manifest against the recorded choice?
It would mean parsing every ecosystem's manifest for library names. Review and the brief's
"kept" rule cover it until there is evidence that it drifts.

### Why tokio-postgres when Orientate uses SQLx?
baton has a tokio-postgres guide and no SQLx guide. Recommending or offering SQLx needs a new
stack, detection and gate applicability. That is the follow-up issue.

## Open questions
None.

## Implementation status
- [x] plan: [docs/plans/2026-11-30-presets-brief.md](../plans/2026-11-30-presets-brief.md)
- [x] #227 record presets, tools and ci in the config and the session context (PR #241)
- [x] #228 TypeScript and React guides: Gate tools and the web-frontend Preset (PR #242)
- [x] #229 Rust and Node guides: Gate tools and the rust-service and node-service Presets (PR #240)
- [x] #230 decision brief template, `baton:spec` trigger and evals (PR #243)
- [x] #231 init, plan, implement and review read the recorded choices (PR #239)
- [x] #232 baton records its own cli preset (PR #247)
- [x] #244 eval fixture preset and provenance facts (PR #246)
