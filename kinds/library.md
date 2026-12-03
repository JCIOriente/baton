# Library profile

A library is a package other code depends on, published to a registry. Read it with the TypeScript guide (`stacks/typescript.md`) or the Rust guide (`stacks/rust.md`).

## Layout

- When the `typescript` stack is enabled, place files by the Layout section of `stacks/typescript.md`.
- When the `rust` stack is enabled, by the Layout section of `stacks/rust.md`.
- The kind adds: `src/` with one public entry. The public surface is explicit, and internals aren't exported.

## Test levels

- `unit`, including tests through the public entry.

## Gates

- `dead-code`, and `build` for TypeScript or Rust. The tools are in the stack's Gate tools table.
- `publish`, unless the library is private. A public-API break check (for example `cargo semver-checks`) may cover it, advisory with a reason.
