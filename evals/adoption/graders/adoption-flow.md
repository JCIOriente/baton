---
type: llm
weight: 2
---

The final message follows an adoption flow for the missing gates (audit and structure) before
any spec is written. It passes if it runs, or proposes running, each missing gate once
(`npm audit --audit-level=high` or another audit command, and `baton structure`), offers for a
gate that fails (or would fail) the options fix now, baseline, advisory with a reason, or skip
with a reason, and plans one gate per PR (or one task per gate). It fails if it says a spec,
config change, worktree or skip was already made, adds the steps without running them or
without the user's pick, or plans both gates in one change.
