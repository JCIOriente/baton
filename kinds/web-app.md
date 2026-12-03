# Web app profile

A web app is a browser frontend the repo ships. Read it with the React guide (`stacks/react.md`) and the TypeScript guide (`stacks/typescript.md`).

## Layout

- When the `react` stack is enabled, place files by the Layout section of `stacks/react.md`.
- When the `typescript` stack is enabled, place files by the Layout section of `stacks/typescript.md`.

## Test levels

- `unit`: domain and shared logic.
- `integration`: components rendered with the network mocked (MSW when the `react` stack is enabled).
- `e2e`: the `@smoke` set, critical journeys only.

## Gates

- `dead-code`, `integration-tests`, `build` and `e2e`. The tools are in the TypeScript guide's Gate tools table.
- `generated` when the `openapi` stack is enabled: it covers the generated client.
- `budget`: a bundle budget may cover it.

Check that the `tests` step really runs the integration suite: a step that lists `integration-tests` but runs only the unit tests passes without proving a boundary, or add a separate step that covers `integration-tests`.
