# Common issues

Bug patterns that came up more than once while building baton. Agents read this before coding.
Each entry gives the symptom, the cause and how to avoid it. A pattern seen only once stays a
candidate in a "Lessons:" PR or issue comment until it recurs.

## A test passes with the code it covers removed

- **Symptom:** a review mutates or deletes the code under test, and the suite still passes.
- **Cause:** one of three:
  - the inputs don't reach the branch being tested. A quoted `-n` that tokenizes to a word the
    refusal never matches anyway (#174);
  - the fixtures are all-static or all-non-static, or they assert with `includes` instead of an
    exact list (#177). Or an idempotence test that never makes the installed script stale
    (#178);
  - the expected values are imported from the module under test, so dropping one changes both
    sides (#215).

  It recurred in #180, #211, #216 and #220, and again in #384 and #386, where code paths
  added by a refactor (warnings written before a rethrow, a child's stdout target) could be
  deleted with every test still green.
- **Avoid it:**
  - Pick inputs that pass only when the code under test runs.
  - Write expected values as literals in the test, never imported or built from the module
    under test.
  - Before calling a test done, remove or break the code it covers and watch it fail.

## A filesystem lookup crashes on anything but a missing path

- **Symptom:** a raw stack trace when a parent folder has become a file, or isn't readable.
- **Cause:** the lookup absorbs only `ENOENT`, for example `lstatSync(..., { throwIfNoEntry: false })`
  or a `realpathSync` with an `ENOENT` fallback. `ENOTDIR` and `EACCES` escape (#220; the same
  pattern in `isInWorktrees` and `realPath` from #215 is #217).
- **Avoid it:** treat `ENOENT` and `ENOTDIR` as missing. Wrap any other error in a `BatonError`
  that names the path.

## A path reaches the output with control characters in it

- **Symptom:** a path from a config, an issue body, a flag or the filesystem breaks a line of
  output, or forges one.
- **Cause:** the path is printed as it is. Unchecked paths reached the output in #152 and #154,
  and control characters in #220 (#219 is the deferred rest).
- **Avoid it:** escape control characters (`\x00`-`\x1f`, `\x7f`) in every path baton prints, or
  quote it with `JSON.stringify`, as `cli/lib/presets.mjs` does for keys.
