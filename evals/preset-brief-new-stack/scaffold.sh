#!/usr/bin/env bash
# The baton fixture as a Node CLI: node covered by a custom preset, no React anywhere.
set -euo pipefail
bash "$(dirname "$0")/../_fixtures/baton-repo.sh"
cat > .baton/config.json <<'JSON'
{
  "project": "members",
  "stacks": ["javascript", "node"],
  "tasks": { "provider": "github", "repo": "example/members" },
  "validate": [{ "name": "test", "run": "npm test" }],
  "docs": { "specs": "docs/specs", "plans": "docs/plans" },
  "presets": {
    "cli": {
      "stacks": ["javascript", "node"],
      "choices": { "runtime": "node" },
      "adr": "docs/specs/2026-10-20-attendance-export.md"
    }
  },
  "tools": { "ts-tests": "node-test" }
}
JSON
git add -A
git commit -q -m "Record the CLI preset"
