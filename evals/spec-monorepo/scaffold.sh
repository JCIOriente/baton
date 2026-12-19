#!/usr/bin/env bash
# baton-repo fixture plus a two-package monorepo (a depends on b) with one recorded deployable
# elsewhere, so the session context prints the outside-directories line.
set -euo pipefail
bash "$(dirname "$0")/../_fixtures/baton-repo.sh"
mkdir -p packages/a packages/b packages/c
# npm workspace root: the package-directory search skips it, so `.` is not listed as outside.
cat > package.json <<'JSON'
{ "name": "members", "type": "module", "private": true, "workspaces": ["packages/*"], "scripts": { "test": "node --test" } }
JSON
cat > packages/a/package.json <<'JSON'
{ "name": "a", "version": "1.0.0", "dependencies": { "b": "workspace:*" } }
JSON
cat > packages/b/package.json <<'JSON'
{ "name": "b", "version": "1.0.0" }
JSON
cat > packages/c/package.json <<'JSON'
{ "name": "c", "version": "1.0.0" }
JSON
node -e '
const fs = require("fs");
const c = JSON.parse(fs.readFileSync(".baton/config.json", "utf8"));
c.deployables = [{ kind: "library", path: "packages/c" }];
fs.writeFileSync(".baton/config.json", JSON.stringify(c, null, 2) + "\n");
'
git add -A
git commit -q -m "Add packages"
