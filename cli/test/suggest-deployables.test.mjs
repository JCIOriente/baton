// Suggestions scoped to a deployable (#137 spec 4b, docs/specs/2026-12-06-monorepos.md, Suggestions).
// The wanted rows are passed in directly, so these cases don't depend on applicableGates.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { suggestFor, suggestValidate, wantedFromRows } from '../lib/suggest.mjs';

const repo = (files = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'suggest-deployables-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
};
const CARGO = '[package]\nname = "svc"\nversion = "0.1.0"\n';
const nutshell = (extra = {}) => ({
  stacks: ['rust', 'postgres', 'typescript', 'react'],
  deployables: [
    { path: '.', kind: 'rust-service', stacks: ['rust', 'postgres'] },
    { path: 'web', kind: 'web-app', stacks: ['typescript', 'react'] },
  ],
  tools: { 'package-manager': 'pnpm' },
  ...extra,
});
const files = { 'Cargo.toml': CARGO, 'web/package.json': '{"name":"web"}', 'pnpm-lock.yaml': '' };
const row = (gate, deployable) => ({ gate, deployable });

test('suggestFor scopes steps to a deployable with its slug, key and cwd', () => {
  const out = suggestFor([row('build', 'web')], { root: repo(files), config: nutshell(), packageManager: 'pnpm' });
  assert.equal(JSON.stringify(out.steps[0]), '{"name":"web-build","gates":["build"],"deployables":["web"],"run":"pnpm run build","cwd":"web"}');
  assert.deepEqual(Object.keys(out.byGate), ['build@web']);
  const both = suggestFor([row('unit-tests', '.'), row('unit-tests', 'web')], { root: repo(files), config: nutshell(), packageManager: 'pnpm' });
  assert.deepEqual(
    both.steps.map(({ name, deployables, run, cwd }) => ({ name, deployables, run, cwd })),
    [
      { name: 'root-tests', deployables: ['.'], run: 'cargo test --workspace', cwd: undefined },
      { name: 'web-tests', deployables: ['web'], run: 'pnpm run tests', cwd: 'web' },
    ],
  );
});

test('suggestFor uses the runner recipe without cwd', () => {
  const config = nutshell({ tools: { 'package-manager': 'pnpm', 'task-runner': 'just' } });
  const out = suggestFor([row('build', 'web')], { root: repo(files), config, packageManager: 'pnpm' });
  assert.equal(JSON.stringify(out.steps[0]), '{"name":"web-build","gates":["build"],"deployables":["web"],"run":"just web-build"}');
});

test('a covered or skipped row is left out, and a deployable skip only its own', () => {
  const config = nutshell({
    validate: [{ name: 'web-tests', gates: ['unit-tests'], cwd: 'web', run: 'pnpm test' }],
    deployables: [
      { path: '.', kind: 'rust-service', stacks: ['rust'], skip: { build: 'later' } },
      { path: 'web', kind: 'web-app', stacks: ['typescript'] },
    ],
  });
  const wanted = [row('unit-tests', 'web'), row('build', '.'), row('build', 'web')];
  const out = suggestFor(wanted, { root: repo(files), config, packageManager: 'pnpm' });
  assert.deepEqual(
    out.steps.map((s) => s.name),
    ['web-build'],
  );
});

test('a repo-level gate and a one-entry skip and stacks keep the unscoped form', () => {
  const config = { stacks: ['typescript'], deployables: [{ path: '.', kind: 'web-app', stacks: ['typescript'], skip: { build: 'later' } }] };
  const out = suggestFor(['install', 'build', 'unit-tests'], { root: repo(files), config, packageManager: 'pnpm' });
  assert.deepEqual(
    out.steps.map((s) => s.name),
    ['install', 'tests'],
  );
  assert.equal(out.steps[1].deployables, undefined);
});

test('suggestFor names the rust stack for an unbuildable crate publish', () => {
  const RUST_PUBLISH_TEXT = "Enable the 'rust' stack for its publish step (cargo publish --dry-run).";
  const crate = repo({ 'Cargo.toml': CARGO });
  const one = { stacks: ['typescript'], deployables: [{ path: '.', kind: 'library' }] };
  assert.deepEqual(suggestFor(['publish'], { root: crate, config: one, packageManager: null }).notes, [{ gate: 'publish', text: RUST_PUBLISH_TEXT }]);
  const two = {
    stacks: ['typescript'],
    deployables: [
      { path: 'crate', kind: 'library' },
      { path: 'web', kind: 'web-app' },
    ],
  };
  const root = repo({ 'crate/Cargo.toml': CARGO, 'web/package.json': '{"name":"web"}' });
  const out = suggestFor([row('publish', 'crate')], { root, config: two, packageManager: null });
  assert.deepEqual(out.notes, [{ gate: 'publish', text: RUST_PUBLISH_TEXT }]);
  assert.equal(out.byGate['publish@crate'].note, RUST_PUBLISH_TEXT);
});

test('suggestValidate maps rows with and without a deployable', () => {
  const root = repo(files);
  const one = suggestValidate({ root, config: { stacks: ['typescript'] }, packageManager: 'pnpm' });
  assert.ok(one.length > 0);
  assert.ok(one.every((s) => s.deployables === undefined));
});

test('wantedFromRows maps a deployable row to a gate and deployable', () => {
  const rows = [
    { gate: 'structure', why: 'w' },
    { gate: 'build', why: 'w', deployable: 'web' },
  ];
  assert.deepEqual(wantedFromRows(rows), ['structure', { gate: 'build', deployable: 'web' }]);
});
