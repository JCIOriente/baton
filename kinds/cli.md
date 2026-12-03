# CLI profile

A CLI is a command-line program the repo ships. Read it with the TypeScript guide (`stacks/typescript.md`) or the Rust guide (`stacks/rust.md`).

## Layout

- When the `typescript` stack is enabled, place files by the Layout section of `stacks/typescript.md`.
- When the `rust` stack is enabled, by the Layout section of `stacks/rust.md`.
- The kind adds: entry (argument parsing), then commands, then logic. Logic does no process I/O: no `process.exit`, argv or stdout in logic.

## Test levels

- `unit`.
- `integration`: black-box runs of the binary in a temporary directory.

## Gates

- `dead-code`, `integration-tests` and `build` (TypeScript or Rust). The tools are in the stack's Gate tools table.
- `publish` when `release.publish` is set. An internal CLI isn't published.

Check that the `tests` step really runs the integration suite: a step that lists `integration-tests` but runs only the unit tests passes without proving a boundary, or add a separate step that covers `integration-tests`.
