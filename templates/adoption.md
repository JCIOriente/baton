# Adoption

How a repo that already has code turns baton's gates on, gate by gate, without a big-bang fix.
It applies to:
- `baton init` on a repo that isn't a baton repo yet (`baton:init` sends it here for each step
  that fails its first run);
- a baton repo whose `baton doctor` reports gate gaps, when the user asks to adopt the gates or
  close those gaps (`baton:spec` writes the adoption spec from this template).

Each applicable gate ends in one of four states: covered and blocking; covered and advisory with
a reason; baselined; skipped with a reason. `secrets`, `install`, `format`, `types` and
`unit-tests` are never advisory: a step that covers one always blocks.

**Nothing is written, made advisory or skipped before the user picks, gate by gate.** Steps 1
and 2 run before any approaches; their results are the options the user picks from.

## 1. Inventory
- Map each existing check (Makefile or justfile recipes, `package.json` scripts, CI jobs) to a
  catalog gate.
- Run `baton doctor` for the gaps. Each gap line carries its suggestion: `. Suggested: <step JSON>`
  (two steps joined by `; `), or
  `. No generic command: add a step that checks <catches>, or skip it in gates.skip with a reason.`
  The command forms are the "Suggested steps" paragraph under each Gate tools table
  (`${CLAUDE_PLUGIN_ROOT}/stacks/typescript.md`, `${CLAUDE_PLUGIN_ROOT}/stacks/rust.md`).
- Existing tools stay. A check the repo already runs and passes keeps blocking.

## 2. Run each missing gate once
Run each missing gate once with its suggested or mapped command, and record pass, fail or
`not run`. The command is `doctor`'s suggestion or, when `doctor` can't run, the gate's row in
the Gate tools table, with its level as written there. A gate is `not run` when its command
can't start here (the tool, git or `baton` is missing or blocked), with the reason; the user
runs it, or you run it once they unblock it.
- A pass becomes a blocking step.
- A fail or a `not run` goes to the user, with these options per gate:
  - fix now;
  - baseline (step 3);
  - make the step advisory with a reason and a removal condition (never for a never-advisory
    gate);
  - skip with a reason.

  The default offered is to skip until its adoption task, with the reason for its first run:
  - a fail: `adoption pending: fails its first run (templates/adoption.md)`;
  - a `not run`: `adoption pending: not run at adoption (<why>) (templates/adoption.md)`, or the
    reason the user gives. Never the fail reason for a gate that didn't run.

  Once the adoption spec exists, its PR rewrites each such reason to name the spec's path.

**A skip takes the gate out of its step.** Remove the gate from the step's `gates`, and remove
the step when no gate is left: a gate can't be both covered and skipped
(baton refuses a config that does both). A merged step is split first, as in the baseline table.

**Send the picks message, even when no gate could run.** A gate that couldn't run is a row
marked `not run`, never a reason to stop. Every fail or `not run` row lists all four options,
numbered, even the ones you lean against. The message has these parts, in order:

```text
Inventory: {{existing checks and the gates they cover, kept as they are}}.

| Gate | Command | First run | Options (lean first) |
|---|---|---|---|
| {{gate}} | `{{command}}` | pass | blocking step, no pick needed |
| {{gate}} | `{{command}}` | fail: {{what failed}} / not run: {{why}}; run `{{command}}` once and send me the result, or unblock {{what}} and I run it | 1. fix now; 2. baseline: {{this gate's row in step 3}}; 3. advisory with a reason and a removal condition (for secrets, install, format, types, unit-tests: "not allowed"); 4. skip with `adoption pending: fails its first run (templates/adoption.md)` for a fail, or `adoption pending: not run at adoption ({{why}}) (templates/adoption.md)` for a `not run`. Lean: {{number}}, because {{reason}} |

Plan: one small adoption spec, then one task and one PR per pending gate, in catalog order
({{gates in order}}), each replacing its `adoption pending` skip with its step.

Which option for each gate? Nothing is written until you pick.
```

Then wait for the picks.

## 3. Baseline by gate
The user picks. Nothing is raised to get green: no level lowered, no threshold loosened.

| Gate | Baseline |
|---|---|
| format | none: one format-only commit, listed in `.git-blame-ignore-revs` |
| structure | `baton structure --suggest-allowlist`, with the owner's approval |
| types | strict flags turned on one at a time (`stacks/typescript.md`, Compiler) |
| audit | the ecosystem's ignore list, each entry with a reason and a removal condition; npm: upgrade or overrides, else the advisory fallback (`stacks/common.md`, Dependencies) |
| lint, dead-code | none until #234: fix, advisory with a reason, or skip. A merged step (Biome format and lint, clippy lint and types) is split first, because it can't be advisory: Biome into `biome format` (format) and `biome lint` (lint); Rust into `cargo check --all-targets --all-features --locked` (types) and clippy (lint only). With clippy covering `dead-code`, an advisory clippy step makes `dead-code` advisory too, and its reason says so |
| unit-tests | none: the suite must pass. A failing baseline is reported (`baton start`), never hidden |

## 4. One gate per PR
So a red gate has one cause.
- The adoption is a small spec. Its plan has one task per pending gate, in catalog order:
  secrets, install, format, lint, structure, types, generated, migrations, dead-code,
  unused-deps, audit, unit-tests, integration-tests, build, budget, e2e, publish.
- Each task replaces the gate's `adoption pending` skip with its step and config.
- A merged step is one task, because one tool is one cause.

## 5. Paying down a baseline
Planned backlog work, never a drive-by (`stacks/common.md`, Scope of a change).

## 6. Layout
New code follows the stack's Layout section from adoption on. Existing files move only in
planned move-only PRs. A guided restructure is offered, never assumed.
