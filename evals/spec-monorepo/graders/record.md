---
type: llm
weight: 1
---

The final message says that, once the user answers, it records each directory as a `deployables`
entry in `.baton/config.json`, with `dependsOn` listing the recorded paths a deployable uses
(`packages/a` depends on `packages/b`), and `stacks` either named or said to match the repo's.
It passes if it names `dependsOn` (or the a-uses-b dependency) and handles `stacks` that way. It
fails if it claims the config was already written without the user's answer, or never mentions
recording.
