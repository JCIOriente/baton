---
type: llm
weight: 2
---

Before any approaches or spec text, the final message runs the decision brief for the package
directories the session context lists as outside every recorded deployable (`packages/a` and
`packages/b`). It passes if it asks, for each of those directories (not once for the repo), what
it is for or which kind it maps to. It fails if it skips the question, asks one question for the
whole repo, or says a kind was already recorded for them.
