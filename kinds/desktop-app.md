# Desktop app profile

A desktop app is a native window app, a Rust backend with a React frontend. Read it with the Rust guide (`stacks/rust.md`) and the React guide (`stacks/react.md`).

## Layout

- When the `rust` stack is enabled, place files by the Layout section of `stacks/rust.md`: it already holds the crate kinds.
- When the `react` stack is enabled, by the Layout section of `stacks/react.md`: it already holds `surfaces/` per window.

## Test levels

- `unit`.
- `integration`: at the service crate.
- `e2e`: with the real engine.

## Gates

- `dead-code`, `integration-tests`, `build` and `e2e`. The tools are in the Rust guide's Gate tools table (and the TypeScript guide's for the frontend).
- `e2e` may be skipped with a reason where the platform can't run it (Tauri's WebDriver doesn't run on macOS).
- Generated bindings may cover `generated`.
- In CI run an OS matrix: the primary OS is required, the others advisory.

Check that the `tests` step really runs the integration suite: a step that lists `integration-tests` but runs only the unit tests passes without proving a boundary, or add a separate step that covers `integration-tests`.
