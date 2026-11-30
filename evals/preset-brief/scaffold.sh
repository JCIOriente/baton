#!/usr/bin/env bash
# The baton fixture as a React web app: react enabled, no presets recorded.
set -euo pipefail
bash "$(dirname "$0")/../_fixtures/baton-repo.sh"
cat > package.json <<'JSON'
{ "name": "members", "type": "module", "scripts": { "test": "node --test" },
  "dependencies": { "react": "*", "react-dom": "*" } }
JSON
cat > .baton/config.json <<'JSON'
{
  "project": "members",
  "stacks": ["javascript", "react"],
  "tasks": { "provider": "github", "repo": "example/members" },
  "validate": [{ "name": "test", "run": "npm test" }],
  "docs": { "specs": "docs/specs", "plans": "docs/plans" }
}
JSON
git add -A
git commit -q -m "Enable react"
