# Rust guide

Project conventions override this. For database code also read `rust-tokio-postgres.md` and
`postgres.md`; for HTTP APIs, `api.md`.

## Preset

`rust-service` is the Rust service preset. It uses the Gate tools table below. The decision
brief (`templates/decision-brief.md`) asks what the stack is for and its target platforms
before any row is accepted. Exact versions come from `baton:deps`, never from this guide. A
gate tool is recorded only in `tools`, under its Gate tools key; the preset's `choices` hold
libraries only.

| Concern | Recommended | Also offered | Engine floor or note |
|---|---|---|---|
| toolchain | stable Rust, pinned with the edition in `rust-toolchain.toml` | none | the pinned toolchain is the floor for every crate |
| web | Axum | none | Web |
| runtime | Tokio | none | Async (tokio) |
| logging | tracing | none | spans per request (Web) |
| database | tokio-postgres on PostgreSQL | none | `rust-tokio-postgres.md` and `postgres.md` |
| errors | thiserror in libraries, anyhow at the edges | none | Errors |
| audit | cargo-deny | none | gate tool, recorded in `tools` as `rust-audit` |
| unused-deps | cargo-machete | none | gate tool, recorded in `tools` as `rust-unused-deps` |

SQLx is not offered: baton has no SQLx guide yet, and the tokio-postgres guide doesn't fit it.
A repo that uses SQLx records it as a deviation, with its reason, in the project conventions
file until a SQLx stack exists.

## Baseline

- `cargo fmt` and `cargo clippy --all-targets --all-features -- -D warnings` are clean.
  `#[allow(clippy::...)]` only with a comment explaining why, on the narrowest item.
- Pin the edition and the toolchain (`rust-toolchain.toml`). Use workspace dependencies in
  multi-crate repos.
- No `unsafe` in application code. Where it is unavoidable (FFI), every block has a
  `// SAFETY:` comment stating the invariants it relies on.

## Errors

- **Libraries / domain crates:** typed errors with `thiserror`. Each variant means something
  a caller can act on.
- **Binaries / top-level glue:** `anyhow` is fine for propagation with `.context("...")`.
- **No `unwrap()` / `expect()` on fallible paths** in non-test code. `expect("reason")` is
  allowed for true invariants (e.g. a compile-time-valid regex) and the message states the
  invariant.
- Propagate with `?`. Don't turn errors into strings early. Keep the source chain: wrap with
  `#[from]`/`#[source]`, not `Parse(String)` built from `e.to_string()`.
- Never discard a `Result` with `let _ =` unless ignoring it is correct, with a comment saying why.
- HTTP handlers map domain errors to responses in **one** `IntoResponse` impl. Internal
  details are logged, not returned.

## Types and design

- Make invalid states unrepresentable: newtypes for IDs (`struct OrgId(Uuid)`) and validated
  values (`Email`), enums for state machines, `Option` instead of sentinel values.
- Constructors validate (`TryFrom`/`fn new(..) -> Result`). After that, the type is trusted.
- Borrow in parameters (`&str`, `&[T]`), own in struct fields. Clone deliberately, not to
  silence the borrow checker. If you're cloning a lot, rethink ownership.
- Match domain enums exhaustively, without a `_` arm, so a new variant fails to compile where
  it must be handled.
- Prefer iterators and combinators where they read clearly. A plain `for` loop is fine.
- Keep modules small with a clear public surface. `pub(crate)` by default.
- Derive `Debug` everywhere, but **redact secrets** (custom `Debug`, or `secrecy::SecretString`).

## Layout

A workspace grows on the triggers in the common guide's Size and structure into four kinds of
crate:

- `core`: the domain, with no I/O.
- `store`: the only crate with the database. Its public API exposes no driver types.
- `service`: the use cases, with no UI-framework or web-framework types.
- Thin adapters (Tauri, Axum, CLI, MCP) that hold no rules.

cargo-deny enforces the dependency direction between crates. Review checks that `store`'s
public API exposes no driver types, that `core` does no I/O and that adapters hold no rules.

In a monorepo, crates depend on each other only through `Cargo.toml`, so the common guide's
root rule 2 (imports only through a public entry) holds by construction.

A module with parts is `foo.rs` plus a `foo/` folder, never `foo/mod.rs`. Clippy's
`mod_module_files` lint enforces it. It is off by default and `-D warnings` doesn't enable it,
so turn it on: `[workspace.lints.clippy] mod_module_files = "deny"`, with `[lints] workspace = true`
in each member crate's Cargo.toml (a single crate uses `[lints.clippy]` instead). Tests go in
`foo/tests.rs` or `tests/`. Review checks it.

cargo-deny enforces the crate boundary with `[bans]`. It fails on a positive match, so a typo
in a crate name doesn't pass by accident, as an inverted `cargo tree` check would:

```toml
[bans]
deny = [{ name = "tauri", wrappers = ["app"] }]
```

Use the web framework and its adapter crate where the project has no UI framework. The
`validate` step that runs `cargo deny check` lists both `structure` and `audit` in its `gates`.
File size is enforced by the `structure` gate.

Each enforcing rule here has a fixture too: a module or crate that breaks it, linted by its own
`validate` step covering `structure` that fails if the check passes, with its folder in
`structure.exclude`. The recipe is in the TypeScript guide's Layout.

## Async (tokio)

- Never block the runtime: no `std::thread::sleep`, blocking I/O or heavy CPU work in async
  code. Use `tokio::task::spawn_blocking` for CPU-bound or blocking work (PDF rendering,
  image processing, bcrypt/argon2).
- **Don't hold a `std::sync::Mutex` guard across `.await`.** Restructure, or use
  `tokio::sync::Mutex` when the lock really must be held across awaits.
- Spawned tasks: keep the `JoinHandle` or use a `JoinSet`/`TaskTracker`, and handle their
  errors. No fire-and-forget without logging.
- Graceful shutdown via a cancellation token / shutdown signal passed to long-running tasks.
- Timeouts on outbound I/O (`tokio::time::timeout`, client timeouts).

## Web (axum or the project's framework)

- Handlers are thin: extract, validate, call a service, map the result.
- Shared state is `Arc<AppState>` holding pools and config, with no global statics.
- Authentication in an extractor or middleware that yields a typed `Principal`.
  **Authorization in the service layer**, checked against the principal for every operation.
- Validate request DTOs (`validator` or `TryFrom` into domain types) and deny unknown fields
  on writes (`#[serde(deny_unknown_fields)]`).
- Set a request body limit and a request timeout (tower-http layers or the framework's).
- `tracing` with spans per request. Fields go in structured form, not formatted into messages.

## Security

- Arithmetic on untrusted numbers uses `checked_*`/`saturating_*`; release builds wrap on
  overflow silently. Convert between integer types with `try_from`, not `as`, which truncates.
- Compare secrets and tokens in constant time (`subtle::ConstantTimeEq`), not with `==`.
- Tokens, nonces and IDs that must be unguessable come from a CSPRNG (`rand::rngs::OsRng`,
  `getrandom`), never from a seeded or thread-local RNG.
- Never build file paths from user input; if unavoidable, reject `..` and absolute paths and
  verify the canonical path stays inside the intended directory.

## Testing

- Unit tests next to the code (`#[cfg(test)] mod tests`). Integration tests in `tests/`
  through the public API or HTTP router (`tower::ServiceExt::oneshot`).
- `#[tokio::test]` for async tests. Real Postgres for DB tests (see the tokio-postgres guide).
- Test names describe the behavior: `create_org_requires_national_admin`.
- Property tests (`proptest`) for parsers and validation logic. `rstest` for table-driven cases.
- Assert the specific error, not just failure: `assert!(matches!(err, OrgError::Conflict { .. }))`.
  Tests may return `Result` and use `?` instead of `unwrap()` chains.
- Mock only at trait boundaries to external services (`mockall` or a hand-written fake). Don't
  mock the database; use the real one.
- No `sleep` in tests. Use `tokio::time::pause()`/`advance()` for timers and channels or
  barriers for coordination.

## Dependencies

cargo-deny is the main gate: it checks advisories, licenses and sources from one config, with a
reason on each ignored advisory. `cargo deny check` runs in `validate`. Prefer it over
`cargo audit`, which reads its own `.cargo/audit.toml`: running both means two ignore lists
that drift apart. `deny.toml` allows only the crates.io registry and an explicit license list:

```toml
[advisories]
version = 2
ignore = [
  # Why it isn't reachable here. Drop when <the fix or upgrade that removes it>.
  # { id = "RUSTSEC-YYYY-NNNN", reason = "..." },
]

[licenses]
version = 2
allow = ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC", "Unicode-3.0"]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
allow-registry = ["https://github.com/rust-lang/crates.io-index"]
```

Keep features minimal (`default-features = false` when it matters). Prefer well-maintained
crates. Each new dependency needs a reason.

## Gate tools

The tool that runs each catalog gate in a Rust repo. The decision brief records each pick in
`tools` under the key in the second column. Example commands carry no versions.

| Gate | `tools` key | Default | Also offered | Example command |
|---|---|---|---|---|
| install | `rust-build` | cargo fetch with the lockfile | none | `cargo fetch --locked` |
| build | `rust-build` | cargo with the lockfile | none | `cargo build --locked` |
| format | `rust-format` | rustfmt | none | `cargo fmt --all -- --check` |
| lint, types | `rust-lint` | clippy with `-D warnings` | none | `cargo clippy --all-targets --all-features -- -D warnings`; types alone, when clippy doesn't cover it: `cargo check --all-targets --all-features --locked` |
| structure | `rust-structure` | `baton structure` plus cargo-deny `[bans]` (Layout) | none | `baton structure`, `cargo deny check` |
| dead-code | `rust-dead-code` | compiler warnings, through the lint step | none | the lint step's command |
| unused-deps | `rust-unused-deps` | cargo-machete | none | `cargo machete` |
| audit | `rust-audit` | cargo-deny (Dependencies) | cargo-audit, never both | `cargo deny check advisories`, cargo-audit `cargo audit`. Neither has a severity threshold, so the step blocks on every RustSec vulnerability (cargo-deny's defaults also fail on an unmaintained or unsound direct dependency). An accepted advisory goes in `deny.toml` or `audit.toml`, with its reason and the condition that removes it |
| unit-tests, integration-tests | `rust-tests` | `cargo test` | none | `cargo test --workspace` |
| secrets | `secrets` | gitleaks | none | `gitleaks git --no-banner --redact --log-opts="<remote>/<baseBranch>..HEAD"` |

Compiler warnings don't catch an unused public item of a library crate: review checks those.
The `secrets` key has no prefix because it is repo-wide: one gitleaks scan covers the whole
repo, whatever its stacks.

The repo-wide `coverage` key is `report` or `none`. With `report`, the tests step runs
`cargo llvm-cov --workspace --all-features` in place of `cargo test`, with no threshold.
cargo-llvm-cov is added through `baton:deps`, with the `llvm-tools-preview` rustup component.
Doctests keep a `cargo test --doc` step, since llvm-cov's doctest support is unstable (nightly
only).

### Suggested steps

`baton init` and `baton doctor` suggest one `validate` step per check, named for it (`format`,
`lint`, `tests`) and prefixed `rust-` when TypeScript or JavaScript steps are suggested too (a
supported package manager is recorded or detected). With `task-runner` `just` or `make`, the
format, lint, types, unused-deps, tests and build steps call a recipe, `R(name)`: `just <name>` or
`make <name>`, prefixed when both ecosystems get steps (`just rust-format`). The recipe body is the
row's command. With no runner or `package-scripts`, those steps run the row's cargo command
directly. The secrets, install, audit, structure and publish (`cargo publish --dry-run`) steps
always run directly, never through a recipe: install and audit must work before the runner's own
dependencies are installed. Clippy runs the compiler, so one `lint` step covers `lint` and `types`
(and `dead-code` once that gate applies) instead of a separate `cargo check` step, but only when
every gate it would cover is being suggested (uncovered and not in `gates.skip`). Types always
blocks, so a repo whose clippy step must be advisory splits it: a blocking `types` step running
`cargo check --all-targets --all-features --locked`, and an advisory `lint` step running clippy
that covers `lint` only. When `dead-code` has no suggested step and an existing step covers
`lint`, the note is:
Add 'dead-code' to the gates of the step that runs clippy with -D warnings, which fails on dead code.
