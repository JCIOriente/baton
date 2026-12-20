# Rust service profile

A Rust service is a backend written in Rust. Read it with the Rust guide (`stacks/rust.md`).

## Layout

- Place files by the Layout section of `stacks/rust.md`.
- The kind adds the starting point: one crate with `modules/<name>/{routes,handlers,model,repository,errors}`. It grows into the guide's crate kinds on the triggers the guide gives.

## Test levels

- `unit`: `#[cfg(test)]`.
- `integration`: through the router (`tower::ServiceExt::oneshot`), against real Postgres when the service has a database.

## Gates

- `dead-code`: clippy covers it, through the lint step.
- `integration-tests`: `cargo test`, see the Rust guide's Gate tools table.
- `migrations` when the `postgres` stack is enabled.

Check that the `tests` step really runs the integration suite: a step that lists `integration-tests` but runs only the unit tests passes without proving a boundary, or add a separate step that covers `integration-tests`.
