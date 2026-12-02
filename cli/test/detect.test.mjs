import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { detectStacks, suggestSetup, suggestValidate } from '../lib/detect.mjs';

function yarnRepo({ yarnrc = false, packageManager } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'baton-yarn-'));
  writeFileSync(join(root, 'yarn.lock'), '');
  const pkg = { name: 'x', dependencies: {} };
  if (packageManager) pkg.packageManager = packageManager;
  writeFileSync(join(root, 'package.json'), JSON.stringify(pkg));
  if (yarnrc) writeFileSync(join(root, '.yarnrc.yml'), 'nodeLinker: node-modules\n');
  return root;
}

test('yarn with .yarnrc.yml is berry', () => {
  assert.equal(detectStacks(yarnRepo({ yarnrc: true })).packageManager, 'yarn');
});

test('yarn with packageManager yarn@4 is berry', () => {
  assert.equal(detectStacks(yarnRepo({ packageManager: 'yarn@4.5.0' })).packageManager, 'yarn');
});

test('yarn.lock alone is classic', () => {
  assert.equal(detectStacks(yarnRepo()).packageManager, 'yarn-classic');
});

test('yarn with packageManager yarn@1 is classic', () => {
  assert.equal(detectStacks(yarnRepo({ packageManager: 'yarn@1.22.22' })).packageManager, 'yarn-classic');
});

test("suggestSetup gives berry's install and none for yarn-classic", () => {
  assert.deepEqual(suggestSetup({ packageManager: 'yarn' }), [{ name: 'install', run: 'yarn install --immutable' }]);
  assert.deepEqual(suggestSetup({ packageManager: 'yarn-classic' }), []);
});

test('yarn with packageManager yarn@2 is berry', () => {
  assert.equal(detectStacks(yarnRepo({ packageManager: 'yarn@2.4.3' })).packageManager, 'yarn');
});

test('suggestValidate gives no package-manager step for yarn-classic', () => {
  const runs = suggestValidate({ stacks: ['javascript', 'rust'], packageManager: 'yarn-classic' }).map((v) => v.run);
  assert.ok(!runs.some((r) => r.includes('yarn')));
  assert.ok(runs.includes('cargo fmt --all -- --check'));
  assert.ok(runs.some((r) => r.startsWith('gitleaks')));
  const js = suggestValidate({ stacks: ['javascript'], packageManager: 'yarn-classic' }).map((v) => v.name);
  assert.deepEqual(js, ['secrets']);
});
