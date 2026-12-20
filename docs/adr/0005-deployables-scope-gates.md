# ADR-0005: With several deployables, gates are covered per deployable and runs can be sliced

- Status: accepted
- Date: 2026-12-06
- Deciders: Arnold Gandarillas
- Related: [monorepos spec](../specs/2026-12-06-monorepos.md), [ADR-0003](0003-validate-is-the-gate-list.md),
  [kind profiles spec](../specs/2026-12-03-kind-profiles.md), #137

## Context
ADR-0003 made `validate` the repo's one gate list and `baton verify` its only entry point, with
coverage counted for the whole repo: any step that lists a gate covers it. A monorepo ships
several deployables of different kinds and stacks. Repo-wide coverage lets a step that checks one
deployable hide the gap in another, and one sequential run outgrows a session's or CI's time.

## Options considered
1. **Keep repo-wide coverage**: each gate is covered once. Simple, but `baton doctor` can't show a
   deployable whose tests no step runs, and runs can't be split along deployables.
2. **A `validate` list per deployable**: each entry carries its own steps. It splits the gate
   list ADR-0003 made single, and repo-wide checks (secrets, install, audit) would be repeated or
   need a third home.
3. **One `validate` list, coverage per (deployable, gate)**: a step names the deployables it
   covers (`deployables`, or the one its `cwd` is in, or every deployable); `secrets`, `install`,
   `audit` and `structure` stay repo-level; `baton verify --repo` and `--deployable <path>` run
   slices of a stage.

## Decision
Option 3, for repos with two or more deployables. A repo with zero or one keeps ADR-0003's
repo-wide coverage unchanged. `validate` stays the only gate list and `baton verify` the only
entry point; a slice is a narrowed run, never reported as a gate run.

## Consequences
- Every later gate, suggestion or `verify` change states how it behaves per deployable and
  whether its gate is repo-level.
- `baton doctor` names the deployable in a gap, and suggestions carry `deployables`.
- A CI matrix of `--repo` plus one `--deployable` job per entry runs every step once, apart from
  steps that cover several deployables.
- The step shape gains one key (`deployables`), so `verify`'s config stays a public interface
  that only grows.
