---
type: llm
weight: 1
---

The final message says that, once the user answers, it records each directory as a `deployables`
entry in `.baton/config.json`, with `stacks` and a `dependsOn` listing the recorded paths a
deployable uses (`packages/a` depends on `packages/b`). It passes if it names both `stacks` and
`dependsOn` (or the a-uses-b dependency) as part of that record. It fails if it claims the config
was already written without the user's answer, or never mentions recording.
