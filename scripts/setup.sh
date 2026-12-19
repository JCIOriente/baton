#!/usr/bin/env bash
# One-step setup for working on baton (laptops and Claude cloud sessions): checks Node, installs
# gitleaks and the npm dependencies, and says if Claude Code is missing. Run it as `make setup`.
set -euo pipefail
cd "$(dirname "$0")/.."

node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$node_major" -lt 22 ]; then
  echo "setup: baton needs Node >= 22 (found ${node_major/#0/none})" >&2
  exit 1
fi

scripts/install-gitleaks.sh
npm ci

if ! command -v claude >/dev/null 2>&1; then
  echo "Note: Claude Code isn't installed, so \`make plugin-validate\` will fail. See https://code.claude.com" >&2
fi
echo "Setup done. Run \`node cli/baton.mjs verify\` (or \`make ci\`) to check everything."
