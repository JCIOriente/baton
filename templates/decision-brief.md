# Decision brief

The brief that records a repo's stack and tool choices (`presets`, `tools` and `ci` in
`.baton/config.json`). `baton:init` runs it after the stacks topic. `baton:spec` runs it before
its own approaches when the session context prints
`No recorded preset for stack <stack>: ...` for a stack the work needs, when the work needs a
preset stack (`react`, `node` as a service, `rust`) that isn't enabled, or when the user asks to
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

## 2. Target platforms
Ask for the OS versions, browsers and WebView engines it must run on, alone in its message,
when the request doesn't say them. Which engine floors matter follows from the answer.

## 3. One message
Every open decision for the presets in play, in this order:
- the Preset rows that offer an alternative;
- the `tools` decisions: format and lint, test runner, package manager, task runner, audit
  tool, commit hook;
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
N. CI: GitHub Actions running `baton verify --stage ci` | none (give the reason). Lean: {{...}}
N. File-size limit: 500 lines (default) | another number. Lean: {{...}}

Which way on each, and any recommended row to change? Nothing is recorded until you pick.
```

## 4. Already settled
A concern the repo already settles (in a manifest, lockfile or `validate` step) is stated as
kept, not offered. Never propose replacing a tool the repo already uses, unless the user asked
to change it.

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
- the stack added to `stacks` when it wasn't enabled;
- `structure.maxLines` when it isn't 500;
- each deviation from the preset in the project conventions file, with its reason.

With "your call", you pick: state each pick in one line, and mark each one `(author's call)` in
the ADR.
