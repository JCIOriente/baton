import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applicableGates } from '../lib/catalog.mjs';

const repo = (files = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-dep-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
};
const NUTSHELL = {
  stacks: ['rust', 'postgres', 'typescript', 'react'],
  release: { publish: [] },
  deployables: [
    { path: '.', kind: 'rust-service', stacks: ['rust', 'postgres'] },
    { path: 'web', kind: 'web-app', stacks: ['typescript', 'react'] },
  ],
};
const FILES = { 'Cargo.toml': '[package]\nname = "api"\n', 'web/package.json': '{"private":true,"dependencies":{"react":"18"}}' };
const find = (rows, gate, deployable) => rows.filter((r) => r.gate === gate && r.deployable === deployable);

test('applicableGates gives repo-level rows once and deployable rows per entry', () => {
  const rows = applicableGates({ root: repo(FILES), config: NUTSHELL });
  for (const gate of ['secrets', 'install', 'audit', 'structure']) assert.deepEqual(find(rows, gate, undefined).length, 1, gate);
  assert.equal(rows.filter((r) => ['secrets', 'install', 'audit', 'structure'].includes(r.gate) && r.deployable).length, 0);
  assert.deepEqual(find(rows, 'build', 'web'), [{ gate: 'build', why: 'stack react enabled', deployable: 'web' }]);
  assert.equal(find(rows, 'build', '.').length, 0);
  assert.equal(find(rows, 'integration-tests', '.').length, 1);
  assert.equal(find(rows, 'integration-tests', 'web').length, 1);
  const firstDeployable = rows.findIndex((r) => r.deployable);
  assert.ok(
    rows.slice(0, firstDeployable).every((r) => !r.deployable),
    'repo-level rows come first',
  );
  assert.deepEqual(
    rows.filter((r) => r.deployable && r.gate === 'unit-tests').map((r) => r.deployable),
    ['.', 'web'],
  );
});

test("applicableGates uses a deployable's own stacks and manifests", () => {
  const files = { 'Cargo.toml': '[package]\nname = "api"\n', 'web/package.json': '{"private":true}' };
  const rows = applicableGates({ root: repo(files), config: NUTSHELL });
  assert.equal(find(rows, 'unused-deps', '.').length, 1, 'the root deployable has a Cargo.toml');
  assert.equal(find(rows, 'unused-deps', 'web').length, 0, "web's package.json has no dependencies");
  assert.equal(find(rows, 'migrations', '.').length, 1);
  assert.equal(find(rows, 'migrations', 'web').length, 0);
  assert.equal(find(rows, 'types', 'web')[0].why, 'stack typescript enabled');
});

test('applicableGates falls back to a repo-level publish row', () => {
  const files = { 'package.json': '{"private":true,"dependencies":{"a":"1"}}', 'lib/package.json': '{"private":true}' };
  const config = {
    stacks: [],
    release: { publish: ['npm'] },
    deployables: [
      { path: 'lib', kind: 'library' },
      { path: 'web', kind: 'web-app' },
    ],
  };
  const rows = applicableGates({ root: repo(files), config });
  assert.deepEqual(
    rows.filter((r) => r.gate === 'publish'),
    [{ gate: 'publish', why: 'release.publish is set' }],
  );
});

test('a single entry with its own stacks narrows only the deployable gates', () => {
  const root = repo({ 'package.json': '{"dependencies":{"a":"1"}}' });
  const config = { stacks: ['rust', 'react'], release: { publish: [] }, deployables: [{ path: '.', kind: 'rust-service', stacks: ['rust'] }] };
  const rows = applicableGates({ root, config });
  assert.equal(
    rows.some((r) => r.gate === 'build'),
    false,
  );
  assert.equal(
    rows.some((r) => 'deployable' in r),
    false,
  );
  assert.ok(rows.some((r) => r.gate === 'install'));
  assert.ok(rows.some((r) => r.gate === 'types' && r.why === 'stack rust enabled'));
});

test('install and audit follow manifests deeper than the manifest search of the root', () => {
  const files = { 'tools/web/package.json': '{"dependencies":{"react":"18"}}', 'tools/api/package.json': '{"dependencies":{"express":"4"}}' };
  const config = {
    stacks: [],
    release: { publish: [] },
    deployables: [
      { path: 'tools/web', kind: 'web-app' },
      { path: 'tools/api', kind: 'node-service' },
    ],
  };
  const rows = applicableGates({ root: repo(files), config });
  assert.equal(find(rows, 'install', undefined).length, 1);
  assert.equal(find(rows, 'audit', undefined).length, 1);
});

test('install and audit follow a single deployable at a deep path', () => {
  const config = { stacks: [], release: { publish: [] }, deployables: [{ path: 'tools/web', kind: 'web-app' }] };
  const rows = applicableGates({ root: repo({ 'tools/web/package.json': '{"dependencies":{"react":"18"}}' }), config });
  assert.equal(find(rows, 'install', undefined).length, 1);
  assert.equal(find(rows, 'audit', undefined).length, 1);
});

test('a public library and a public cli get their own publish rows', () => {
  const files = { 'lib/package.json': '{"name":"l"}', 'tool/package.json': '{"name":"t"}' };
  const deployables = [
    { path: 'lib', kind: 'library' },
    { path: 'tool', kind: 'cli' },
  ];
  const withPublish = applicableGates({ root: repo(files), config: { stacks: [], release: { publish: ['npm'] }, deployables } });
  assert.deepEqual(
    withPublish.filter((r) => r.gate === 'publish'),
    [
      { gate: 'publish', why: 'release.publish is set', deployable: 'lib' },
      { gate: 'publish', why: 'release.publish is set', deployable: 'tool' },
    ],
  );
  const without = applicableGates({ root: repo(files), config: { stacks: [], release: { publish: [] }, deployables } });
  assert.deepEqual(
    without.filter((r) => r.gate === 'publish'),
    [{ gate: 'publish', why: 'kind library', deployable: 'lib' }],
  );
});

test("a nested deployable's manifests don't count for its parent", () => {
  const files = { 'package.json': '{"name":"root"}', 'web/package.json': '{"dependencies":{"react":"18"}}' };
  const config = {
    stacks: [],
    release: { publish: [] },
    deployables: [
      { path: '.', kind: 'rust-service' },
      { path: 'web', kind: 'web-app' },
    ],
  };
  const rows = applicableGates({ root: repo(files), config });
  assert.equal(find(rows, 'unused-deps', '.').length, 0);
  assert.equal(find(rows, 'unused-deps', 'web').length, 1);
});

test('an entry without stacks uses the top-level stacks', () => {
  const config = {
    stacks: ['react'],
    release: { publish: [] },
    deployables: [
      { path: 'web', kind: 'web-app' },
      { path: 'api', kind: 'node-service', stacks: [] },
    ],
  };
  const rows = applicableGates({ root: repo(), config });
  assert.deepEqual(find(rows, 'build', 'web'), [{ gate: 'build', why: 'stack react enabled', deployable: 'web' }]);
  assert.equal(find(rows, 'build', 'api').length, 0);
});

test('rows without a deployable are the repo-level gates only, and deployable rows follow catalog then config order', () => {
  const rows = applicableGates({ root: repo(FILES), config: NUTSHELL });
  assert.deepEqual(
    rows.filter((r) => !r.deployable).map((r) => r.gate),
    ['secrets', 'install', 'structure', 'audit'],
  );
  const sequence = rows.filter((r) => r.deployable).map((r) => `${r.gate}@${r.deployable}`);
  const order = (gate) => sequence.map((s) => s.split('@')[0]).indexOf(gate);
  assert.ok(order('lint') < order('types'));
  assert.deepEqual(sequence.slice(0, 4), ['format@.', 'format@web', 'lint@.', 'lint@web']);
});
