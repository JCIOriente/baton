#!/usr/bin/env bash
# The baton fixture with gate gaps: validate covers the other applicable gates but not audit and
# structure, so baton doctor reports those two. src/members.js is over the 500-line default, so
# baton structure fails its first run.
set -euo pipefail
bash "$(dirname "$0")/../_fixtures/baton-repo.sh"
cat > package.json <<'JSON'
{ "name": "members", "type": "module",
  "scripts": { "test": "node --test", "format": "true", "lint": "true", "unused-deps": "true" },
  "dependencies": { "csv-stringify": "^6.5.0" } }
JSON
cat > package-lock.json <<'JSON'
{ "name": "members", "lockfileVersion": 3, "requires": true,
  "packages": { "": { "name": "members", "dependencies": { "csv-stringify": "^6.5.0" } } } }
JSON
for i in $(seq 1 520); do
  echo "export const field$i = 'field$i';"
done > src/members.js
node - <<'JS'
const fs = require('node:fs');
const config = JSON.parse(fs.readFileSync('.baton/config.json', 'utf8'));
config.validate = [
  { name: 'secrets', gates: ['secrets'], run: 'gitleaks git --no-banner --redact --log-opts="origin/main..HEAD"' },
  { name: 'install', gates: ['install'], run: 'npm ci' },
  { name: 'format', gates: ['format'], run: 'npm run format' },
  { name: 'lint', gates: ['lint'], run: 'npm run lint' },
  { name: 'unused-deps', gates: ['unused-deps'], run: 'npm run unused-deps' },
  { name: 'tests', gates: ['unit-tests'], run: 'npm test' },
];
config.tools = { 'package-manager': 'npm' };
fs.writeFileSync('.baton/config.json', JSON.stringify(config, null, 2) + '\n');
JS
git add -A
git commit -q -m "Cover all gates but audit and structure"
