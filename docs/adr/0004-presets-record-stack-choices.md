# ADR-0004: A repo's stack choice is a preset entry in `.baton/config.json`, with an ADR

- Status: accepted
- Date: 2026-11-30
- Deciders: Arnold Gandarillas
- Related: [presets spec](../specs/2026-11-30-presets-brief.md), #137, #135,
  [ADR-0003](0003-validate-is-the-gate-list.md)

## Context
baton recommends a preset per stack (web frontend, Node service, Rust service), and the user
picks or changes it through a decision brief. Later phases (plan, implement, review) need that
choice in front of them, or they guess. No skill reads ADRs, and some choices (target
platforms, "no CI, because") appear in no manifest. Spec 3b (gate policy, adoption) and spec 4
(kinds) build on wherever the choice lives.

## Options considered
1. **ADR and manifests only**: no new config; the libraries are in `package.json` or
   `Cargo.toml` and the gate tools in `validate`. But nothing reads the ADR mid-task, and the
   manifests can't record platforms, deliberate omissions or "kept as is".
2. **Three keys in `.baton/config.json`, printed in the session context**: `presets` (each
   preset's libraries, platforms, covered stacks, ADR path), `tools` (repo-wide tool picks,
   once per repo) and `ci` (on, or off with a reason), with the reasoning in an ADR.
   Duplicates the manifest only at the level of a choice ("radix"), never a version.
3. **Machine-readable presets in the CLI** that also write the config. Puts library names in
   baton's code and needs a release per new library.

## Decision
Option 2. The config holds every recorded choice, kept rows included, and the session context prints them; the ADR
holds why. Library versions stay in manifests, and gate tools stay in `validate` (ADR-0003).

## Consequences
- Every session sees the recorded choice; a contradicting library is a user's call, not a
  ruling.
- Changing a choice is a new brief, a new ADR that supersedes the old one, and a config edit in
  one PR.
- baton doesn't check the manifest against the entry. Revisit if recorded choices drift from
  what repos install.
- An enabled `react`, `node` or `rust` stack with no entry shows an "unrecorded" line in every
  session until the repo runs the brief or records a custom preset.
