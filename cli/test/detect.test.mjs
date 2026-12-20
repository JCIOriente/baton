import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { detectStacks, suggestSetup } from '../lib/detect.mjs';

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

test('detectStacks: monorepo with React app, Rust API on tokio-postgres, Playwright and i18n', () => {
  const root = mkdtempSync(join(tmpdir(), 'baton-detect-'));
  mkdirSync(join(root, 'apps/web'), { recursive: true });
  mkdirSync(join(root, 'crates/api'), { recursive: true });
  writeFileSync(
    join(root, 'apps/web/package.json'),
    JSON.stringify({ dependencies: { react: '19', 'react-intl': '7' }, devDependencies: { typescript: '5', '@playwright/test': '1' } }),
  );
  writeFileSync(join(root, 'crates/api/Cargo.toml'), '[dependencies]\naxum = "0.8"\ntokio-postgres = "0.7"\n');
  writeFileSync(join(root, 'pnpm-lock.yaml'), '');
  const d = detectStacks(root);
  for (const s of ['typescript', 'react', 'e2e', 'i18n', 'rust', 'rust-tokio-postgres', 'postgres', 'api']) assert.ok(d.stacks.includes(s), s);
  assert.ok(!d.stacks.includes('javascript'));
  assert.equal(d.packageManager, 'pnpm');
  assert.deepEqual(suggestSetup(d), [{ name: 'install', run: 'pnpm install --frozen-lockfile' }]);
});
