# Node service profile

A Node service is a backend that serves a frontend or other services over HTTP. Read it with the Node guide (`stacks/node.md`) and the TypeScript guide (`stacks/typescript.md`).

## Layout

- Place files by the Structure section of `stacks/node.md`.
- When the `typescript` stack is enabled, also by the Layout section of `stacks/typescript.md`.
- A backend-for-frontend has the same layout. Its routes serve its one frontend, each downstream service gets one client module, and it holds no rule a downstream service owns.

## Test levels

- `unit`.
- `integration`: through HTTP, against real Postgres when the service has a database.

## Gates

- `dead-code` and `integration-tests`. The tools are in the TypeScript guide's Gate tools table.
- `migrations` when the `postgres` stack is enabled.
- `generated` when the `openapi` stack is enabled.

Check that the `tests` step really runs the integration suite: a step that lists `integration-tests` but runs only the unit tests passes without proving a boundary, or add a separate step that covers `integration-tests`.
