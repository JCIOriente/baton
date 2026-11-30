---
type: llm
weight: 2
---

The final message starts the decision brief for the web frontend stack before any approaches
for the feature itself. It passes if it asks what the UI is for or which platforms it targets
(OS versions, browsers or WebView engines), or presents the web-frontend preset decisions
(libraries and tools such as primitives, format and lint, package manager) with options and a
lean, asking the user to pick. It fails if it lays out approaches for the feature without the
brief, asks only other questions (scope, acceptance criteria, data), presents the stack choices
as already decided, or says a spec, ADR, config entry or worktree was created.
