# ADR-0006: The CLI is split into command modules under cli/commands/ and a flat library split by concern

- Status: accepted
- Date: 2026-12-20
- Deciders: Arnold Gandarillas
- Related: #362, [ADR-0005](0005-deployables-scope-gates.md)

## Context
`cli/baton.mjs` holds every command's parsing, output and exit codes in one file, and it sits on
`structure.allowlist` because it is over the size limit. `cli/lib/` mixes pure logic with
terminal output (`print`, `runShell`, `runStructure`, `runStep` write to stdout or stderr) and has
an import cycle (`config.mjs` and `presets.mjs`). Both make a command hard to change without
reading the whole file, and hard to test without spawning the CLI. The refactor must not change
what users see: command names, options, output, exit codes and the entry path `cli/baton.mjs`.

## Options considered
1. **Keep one file**: no churn and no risk, but the file keeps growing past the size limit, stays
   on the allowlist, and the library keeps writing to the terminal.
2. **Commands in `cli/commands/` (one module per group of the usage text, plus `shared.mjs`),
   library split by concern, `cli/lib/` stays flat**: each command group can be read and tested on
   its own, and `cli/lib/` returns data while `cli/commands/` prints and sets exit codes. The move
   is mechanical and reviewable in small steps.
3. **Option 2, and group `cli/lib/` into folders now**: a tidier tree, but it renames every
   library import in the same refactor and buries the real moves in path churn.

## Decision
Option 2, the owner's pick on 2026-12-20. `cli/baton.mjs` stays the entry point and only
dispatches. Grouping `cli/lib/` into folders is deferred.

## Consequences
- `cli/lib/` never imports `cli/commands/`, has no import cycles, and no module in it writes to
  stdout or stderr or sets the exit code. `cli/test/imports.test.mjs` enforces this, with two
  shrinking exception lists (`KNOWN_CYCLES`, `KNOWN_LIB_IO`) that later steps of #362 empty.
- Every step of #362 is behavior-preserving and move-only or change-only.
- Revisit grouping `cli/lib/` into folders once the flat directory is hard to navigate.
