# Common guide

Baseline for all code in any language. Stack guides refine it. Project conventions override this.

## Readability and naming

- Optimize for the next reader. Clear beats clever. A plain loop beats a dense one-liner.
- Names say what a thing holds or does, in the domain's vocabulary. Booleans read as claims
  (`isActive`, `hasAttended`). Functions are verbs. No unexplained abbreviations.
- Match the surrounding code's naming, casing and structure, even if you'd choose otherwise.
- Early returns over nested conditionals. More than three levels of nesting is a signal to
  split the code.

## Scope of a change

These rules follow Andrej Karpathy's observations on LLM coding pitfalls: agents run with
unstated assumptions, overbuild, and change code they don't understand as a side effect.

- Every changed line traces back to the task. If you can't say which requirement a line serves,
  it doesn't belong in this change.
- Don't "improve" nearby code, comments or formatting while you're there, and don't refactor
  what isn't broken. Match the existing style, even where you'd write it differently.
- Clean up only your own leftovers: imports, variables and functions that *your* change made
  unused. Pre-existing dead code or problems you notice get mentioned (or become an issue), not
  silently deleted or fixed.
- If you're unsure what the request means, or a simpler approach than the one asked for exists,
  say so before building. Don't pick one reading silently.
- If the change came out much larger than the problem (hundreds of lines where tens would do),
  stop and simplify before asking for review.

## Simplicity

- **KISS:** the simplest design that meets today's requirements. No speculative options,
  plugin points or config flags (**YAGNI**).
- **DRY applies to knowledge, not text.** One source of truth for a business rule, a
  constant or a schema. Similar-looking code that changes for different reasons is not
  duplication. Wait until the third occurrence, or until the shared concept is clear, before
  extracting. A wrong abstraction costs more than duplication.
- **Avoid shared mutable state.** Don't mutate arguments, globals or data other code holds a
  reference to. Local mutation inside a function (building a list, an accumulator) is fine
  and often clearer than chained copies. Don't apply "never mutate" as a universal rule.
- Configuration and limits are named constants or config, not magic numbers or strings in
  logic. `0`, `1` and obvious literals don't need names.

## Size and structure

- **File size is a rule.** Every counted file stays within `structure.maxLines` (500 by
  default), tests included. Generated code is excluded with `structure.exclude`, never by
  renaming it. Files already over the limit sit in `structure.allowlist`, which only shrinks.
  The `structure` gate enforces it.
- **Split in the same PR.** A change that would push a file past the limit splits it in the
  same PR. The split is the PR's first commit and only moves code. The behavior change comes
  after it. Review checks this.
- **Move or change, never both.** A refactor PR, and a split commit, only moves code or only
  changes it. A move-only diff is reviewable because nothing in it changes behavior:
  `git diff --color-moved` shows it. Review checks this.
- **Organize by feature, not by file type.** Shared code is promoted once a second feature
  needs it. Dependencies point one way. Each stack's Layout section says what enforces that.
- **Structure is added on a trigger, not predicted.** Review checks it:

| Trigger | Change |
|---|---|
| A module has more than one part | It becomes a folder |
| A feature has three or more files of one kind | A subfolder appears (`components/`, `hooks/`, `model/`, `api/`) |
| A second feature needs the code | It moves to a shared module in the PR that needs it |
| A change would push a file past the limit | The same PR splits it first, in a move-only commit |
| A second adapter needs the use cases (CLI, MCP server, another window) | Service logic moves out of the framework crate or package |
| A second deployable or publishable thing appears | It gets its own entry in `deployables` with a kind; the repo becomes a workspace |
| The full gate passes `verify.maxMinutes` | Static checks and tests become separate steps; gates run per deployable (`--repo`, `--deployable`); CI jobs run in parallel |

- Function size, nesting and "one concept per file" stay prompts to look, not limits to
  enforce. Past ~50 lines, or when a function needs section comments, consider splitting. Long
  but linear code (a mapping table, a migration) is fine. Review checks them.

## Monorepos

Each deployable in `deployables` has its own kind and profile (`kinds/<kind>.md`). Four rules
hold at the root:

1. **One lockfile per ecosystem at the root**, with workspace-level versions where the package
   manager has them: pnpm catalogs, Cargo `[workspace.dependencies]`. `baton doctor` finds a
   second lockfile.
2. **Imports go only through a deployable's public entry**, enforced by the stack's lint rule
   (the TypeScript guide's Layout names it for TypeScript and JavaScript; Rust holds it by
   construction, see the Rust guide's Layout).
3. **Direction is declared in `dependsOn`** on the deployable's entry, and `baton structure`
   checks it against the manifests.
4. **One entry point: `baton verify`.** `--deployable <path>` and `--repo` run one slice each.

## Comments

- Comment **why**, not what: constraints, trade-offs, workarounds (with a link to the
  issue), invariants a reader can't see. If code needs a "what" comment, rename or restructure.
- Public APIs get doc comments describing contract, errors and edge cases.
- Keep comments true. Update or delete them with the code they describe.
- Don't add commented-out code or dead code. Version control remembers it. (Existing dead code
  outside your task: see Scope of a change.)
- `TODO` only with an issue reference (`TODO(#123): ...`).

## Errors

- Fail fast on invalid input at the boundary. Inside, trust validated types.
- Propagate errors with the **cause preserved** (wrap and add context, don't replace with a
  new message). Handle an error where you can do something about it, not everywhere.
- Never swallow errors silently. Ignoring one is a deliberate decision with a comment.
- Don't add handling for states that validation or the types already rule out. Defensive
  branches for the impossible are noise that hides the real error paths.
- Users see safe, actionable messages. Logs get the detail. Never leak stack traces,
  SQL or internal IDs in responses.

## Logging

- Structured logs (key-value fields), with a request/correlation ID where one exists.
- Levels mean something: `error` needs attention, `warn` is unexpected but handled, `info`
  is a business event, `debug` is for development.
- Never log secrets, tokens, passwords or full personal data (emails, phone numbers,
  addresses). Redact or omit.
- No leftover debug prints (`console.log`, `println!`, `dbg!`) in committed code.

## Dependencies

- Add one only when it pays for itself. Check maintenance, license compatibility, size and
  transitive dependencies first. Prefer the standard library and what the project already uses.
- Commit lock files. Pin toolchains. Don't upgrade unrelated dependencies in a feature change.
- No secrets in the repo. Config comes from the environment, validated at startup.
- **Adding, upgrading or replacing a dependency goes through `baton:deps`. Never take a version
  from memory**, not even one the user named: it is looked up and vetted the same way.

For the ecosystems the project uses (JS: npm, pnpm, yarn; Rust: cargo). Yarn means berry (v2+);
yarn classic (v1) isn't supported:

- One package manager per project directory, with one committed lockfile. A second manager's
  lockfile (a stray `package-lock.json` in a pnpm project) is removed, not ignored or left for
  later.
- Installs in CI and in the worktree `setup` are frozen, so they never rewrite the lockfile.
  JS: `npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`. Rust: `cargo build --locked`, `cargo test --locked`.
- An audit command is part of `validate`, so `baton verify` and CI run the same check.
- The audit step blocks at high severity at PR time. The level is never lowered.
- An ignored advisory lives only in the ecosystem's committed ignore list (pnpm:
  `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml`, GHSA IDs, the list `pnpm audit --ignore`
  writes; yarn berry: `npmAuditIgnoreAdvisories` in `.yarnrc.yml`; Rust: `deny.toml`, see the
  rust guide), with a comment saying why it isn't reachable and when to drop it. Never
  as a command-line flag (`--ignore <id>`) in CI, the Makefile or a script, where local runs and
  CI end up reading different lists. A repo that passes such flags moves them into the list. npm
  has no list: fix the advisory (upgrade, or `overrides` to a patched version), and never lower
  the audit level to get past it. When no patched version exists that an override can reach, the
  audit step may be marked advisory (`"blocking": false`), with a reason that names the security
  advisory and the removal condition ("drop when <package> ships a fix for GHSA-..."), which
  review sees.
- Tools installed in CI are pinned to a version: `cargo install --locked <tool>@<version>`.
  JS CI tools are devDependencies, so the lockfile and the frozen install also cover their
  transitive dependencies; `npm install -g <tool>@<version>` pins only the top-level package and
  is the fallback for a tool that can't be a devDependency.
- Unused dependencies are detected (JS: knip; Rust: cargo-machete) and removed.

## Tests

- New behavior and bug fixes come with tests. A bug fix starts with a test that fails.
- Test behavior through public interfaces, not implementation details.
- Tests are deterministic: no real clocks, random seeds or network unless the test is about them.
- No coverage gate: no threshold and no ratchet, since a percentage rewards tests without
  assertions. A repo with `tools.coverage: report` runs its tests step in the runner's coverage
  form (see the stack guide's Gate tools), with no threshold.

### Test levels

- **unit**: no I/O; the code under test with its collaborators faked at most at an I/O edge.
  Beside the code. Gate `unit-tests`.
- **integration**: crosses at least one real boundary with real collaborators: the database
  (real Postgres), the HTTP router, IPC, the filesystem, the built binary, or UI components
  rendered with a mocked network. What lies beyond the boundaries under test may be faked. A
  router test against real Postgres crosses two and is one integration test. Gate
  `integration-tests`.
- **e2e**: the real app in a browser or window, critical journeys only. Gate `e2e`.

A test's level is set by the boundary it really crosses, not by its folder. A test named for
the database that mocks the database client claims a boundary it doesn't cross: if it crosses
no other real boundary it is a unit test, and either way it doesn't prove the database
behavior it names.

## Worktrees folder

- Worktrees live in `.worktrees/` inside the repo. Tools that don't read git's ignore files
  exclude it: tsconfig `exclude`, vitest or jest `exclude`, ESLint `ignores`.

## Commits

- Conventional Commits: `type(scope): imperative summary` (`feat`, `fix`, `refactor`,
  `test`, `docs`, `perf`, `build`, `ci`, `chore`). Follow the repo's history for scope use
  and subject length.
- A clear subject is usually enough. Add a body only when the why isn't obvious from the
  subject and the diff, and keep it to one or two short paragraphs. Don't list changed files or
  restate the diff. Trailers (`BREAKING CHANGE:`, `Co-Authored-By:`) don't count as paragraphs.
- Breaking changes use `!` and a `BREAKING CHANGE:` footer describing the migration.
- Small and focused: one logical change per commit. Split unrelated fixes, refactors and
  formatting.
- Reference the task or issue in the footer (`Refs #123`, `Closes #123`).
