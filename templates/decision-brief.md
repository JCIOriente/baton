# Decision brief

The brief that records a repo's stack and tool choices and its kind (`presets`, `tools`, `ci`
and `deployables` in `.baton/config.json`). `baton:init` runs it after the stacks topic. `baton:spec` runs it before
its own approaches when the session context prints
`No recorded preset for stack <stack>: ...` for a stack the work needs, when the work needs a
preset stack (`react`, `node` as a service, `rust`) that isn't enabled, when the session context prints
`No recorded kind (detected <kind>: <evidence>): ...` (then only step 1's kind question and the
`deployables` record of step 6 run, unless another trigger also holds), when the session context
prints `Package directories outside every recorded deployable: <dirs>. ...` (the same two steps
run, for each directory listed; when the line ends in `and <n> more`, record the named ones, then
rerun `baton context` for the rest. The run is finished when the line names no directory not yet
asked about in this run, and a directory the user declined stays on it. While the line still ends
in `and <n> more` and every directory it names has been asked, find the rest from the
`package.json` and `Cargo.toml` manifests outside the recorded paths and ask about them, or tell
the user that <n> directories are still unasked; never stop silently), or when the user asks to
change a recorded choice. The presets are the "Preset" sections of
`${CLAUDE_PLUGIN_ROOT}/stacks/react.md` (`web-frontend`), `${CLAUDE_PLUGIN_ROOT}/stacks/node.md`
(`node-service`) and `${CLAUDE_PLUGIN_ROOT}/stacks/rust.md` (`rust-service`); the tool rows are
the "Gate tools" tables of `${CLAUDE_PLUGIN_ROOT}/stacks/typescript.md` and
`${CLAUDE_PLUGIN_ROOT}/stacks/rust.md`. These are plugin files, not files of the user's repo:
`${CLAUDE_PLUGIN_ROOT}` is the directory above the `templates/` this brief was read from. A guide
or section you can't read is said to be unread; its rows are never filled from memory.

Steps 1 and 2 are questions of their own, asked before any row is offered. Nothing is written
until the user has picked (step 6).

## 1. Purpose
Ask what the stack is for: a service, a web UI, a desktop UI, a CLI, a library. That answer
picks the preset. A `node` stack that isn't a service, or any stack no preset fits, gets a custom
preset: its brief offers only the Gate tools rows and records the repo's existing tools as kept.

The same question settles the kind (`web-app`, `node-service`, `rust-service`, `desktop-app`,
`library`, `cli`), and step 3's message doesn't ask it again. State the recorded kind, if any, and
what detection finds now, separately ("recorded: web-app; detection now: react found -> web-app"),
and ask the user to confirm or change it. Without a recorded kind, the purpose answer maps to one
of the six; "none of these" for the whole repo records `"deployables": []`. With recorded
deployables, or in an outside-directories run, "none of these" for one directory leaves the other
entries as they are; `[]` is recorded only when the user says the whole repo ships nothing. A
directory the user won't record belongs to the `.` entry when one is recorded, and otherwise stays
named by the outside-directories line. A recorded kind is never changed unless
the user asks.

When the repo has, or the user names, more than one deployable, ask the kind per deployable: its
path, what it is for, and the kind it maps to. A package directory the outside-directories line
lists is a deployable to record too, internal packages included, so `dependsOn` can check who
uses it.

The kind and the preset are separate records: the purpose answer picks the kind, and, for a
preset stack, the preset as today. Their names differ on purpose: a `web-app` uses the
`web-frontend` preset, and a `desktop-app` uses `web-frontend` and `rust-service`.

## 2. Target platforms
Ask for the OS versions, browsers and WebView engines it must run on, alone in its message,
when the request doesn't say them. Which engine floors matter follows from the answer.

## 3. One message
Every open decision for the presets in play, in this order:
- the Preset rows that offer an alternative;
- the `tools` decisions: format and lint, test runner, package manager, task runner;
- the gate policy items, each stated with its pick:
  - **Audit.** Audit blocks every PR at high severity (`stacks/common.md`, Dependencies). Where
    Rust is in play, the only pick is the Rust audit tool (cargo-deny | cargo-audit,
    `tools.rust-audit`). For npm, state the fallback: npm has no ignore list, so an advisory
    with no patched version makes the audit step advisory, with a reason and a removal
    condition.
  - **E2E**, when the `e2e` stack is enabled or the purpose (step 1) is a web or desktop UI.
    The smoke set (tests tagged `@smoke`, run by `playwright test --grep @smoke`) blocks in CI
    (in `local` without CI); the full suite runs on a schedule (#237). The pick is which
    critical journeys make up the smoke set, recorded in the ADR.
  - **Coverage.** none | a report on the tests step (`tools.coverage`: `none` | `report`), in
    the runner's coverage form from the Gate tools table. Lean: none, because a percentage
    rewards tests without assertions (`reviewers/tests.md`).
  - **Commit hook.** Lean: on (format and lint on staged files). Recorded as `on` only when
    the user picks it, else `off`.
- CI (yes, or no with the reason) and the file-size limit (`structure.maxLines`, 500 by
  default).

For each: the options, the trade-off, the engine floor checked against the targets, and your
lean with its reason. A floor you couldn't confirm is said to be unconfirmed for that row. Rows
with no alternative are listed once, as kept. Exact versions are never named: `baton:deps`
resolves them when the preset is applied.

```text
Targets: {{platforms, with the engine they imply}}. Every choice below runs there.

{{Preset name}} preset ({{stacks/<guide>.md}}, Preset). Kept as recommended unless you say otherwise:
{{rows with no alternative, and settled rows (step 4), one line}}.
1. {{Concern}}: {{option}} | {{option}}. Lean: {{option}}, because {{reason}}. {{floor vs targets}}
Repo-wide tools ({{stacks/<language>.md}}, Gate tools):
2. {{Concern}}: {{option}} | {{option}}. Lean: {{option}}, because {{reason}}.
Gate policy:
N. Audit: blocks every PR at high severity (stacks/common.md, Dependencies). {{Rust: cargo-deny | cargo-audit. Lean: ...}} {{npm: the advisory fallback}}
N. E2E (when in play): the @smoke set blocks in CI (local without CI), the full suite runs on a schedule. Smoke journeys: {{journeys}}. Lean: {{...}}
N. Coverage: none | a report on the tests step ({{runner's coverage form}}). Lean: none, because a percentage rewards tests without assertions.
N. Commit hook: on (format and lint on staged files) | off. Lean: on.
N. CI: GitHub Actions running `baton verify --stage ci` | none (give the reason). Lean: {{...}}
N. File-size limit: 500 lines (default) | another number. Lean: {{...}}

Which way on each, and any recommended row to change? Nothing is recorded until you pick.
```

## 4. Already settled
A concern the repo already settles is stated as kept, not offered. Read, beside manifests,
lockfiles and `validate` steps:
- tool config files: `biome.json`, `eslint.config.*`, `.prettierrc*`, `deny.toml`, `knip.json`;
- task-runner files: `Makefile`, `justfile`, `package.json` scripts.

Never propose replacing a tool the repo already uses, unless the user asked to change it.

## 5. Bring your own
The user may change any row or describe another set. A set outside the three presets is
recorded as a custom preset, with the stacks it covers.

## 6. After the picks
Record, in the worktree of the spec or init that ran the brief:
- the ADR, from `${CLAUDE_PLUGIN_ROOT}/templates/adr.md`, one per preset;
- the `presets` entry (every library concern of its Preset section, kept rows included,
  `platforms`, `adr`, and `stacks` for a custom preset), the `tools` keys and `ci`;
- a gate tool (tests, e2e, dead code, unused deps, audit, format, lint, secrets) only in `tools`,
  under its Gate tools key (`ts-tests`, `rust-tests`, `ts-lint`, unprefixed `secrets`), never in
  a preset's `choices`, which hold libraries only. A Preset row that is a gate tool says the
  `tools` key it is recorded as;
- `deployables`, the kind step 1 settled, with `path` `.` or the directory the user names
  (`[]` only when the user says the whole repo ships nothing; never to answer for one
  directory); with several, one entry each, with `stacks` (a subset of the repo's)
  when they differ from the repo's and `dependsOn` (recorded deployable paths, no cycle) for the
  deployables it uses; a recorded kind stays as it is unless the user asked to change it;
- the stack added to `stacks` when it wasn't enabled;
- `structure.maxLines` when it isn't 500;
- each deviation from the preset in the project conventions file, with its reason.

With "your call", you pick: state each pick in one line, and mark each one `(author's call)` in
the ADR.
