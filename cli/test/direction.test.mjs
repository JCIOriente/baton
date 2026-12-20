import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { directionFindings } from '../lib/direction.mjs';

/** A temporary repo holding `files` (repo-relative path to content; objects are written as JSON). */
function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'baton-direction-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}
const config = (...entries) => ({ deployables: entries.map((e) => (typeof e === 'string' ? { path: e, kind: 'library' } : { kind: 'library', ...e })) });
const rows = (found) => found.map((f) => `${f.manifest} ${f.from}>${f.to} ${f.dependency}`);

test('directionFindings finds each npm edge form', () => {
  const root = repo({
    'lib/package.json': { name: '@acme/lib' },
    'web/package.json': {
      dependencies: { '@acme/lib': '^1', a: 'file:../lib' },
      devDependencies: { b: 'link:../lib/src' },
      peerDependencies: { c: 'workspace:../lib' },
      optionalDependencies: { d: '*', '@acme/lib2': '1' },
    },
    'web2/package.json': { devDependencies: { '@acme/lib': '1' } },
    'web3/package.json': { peerDependencies: { '@acme/lib': '1' } },
    'web4/package.json': { optionalDependencies: { '@acme/lib': '1' } },
    'web5/package.json': { dependencies: { x: 'workspace:*', y: 'file:../../outside' } },
  });
  const found = directionFindings({ root, config: config('lib', 'web', 'web2', 'web3', 'web4', 'web5') });
  assert.deepEqual(rows(found), [
    'web/package.json web>lib @acme/lib',
    'web/package.json web>lib a',
    'web/package.json web>lib b',
    'web/package.json web>lib c',
    'web2/package.json web2>lib @acme/lib',
    'web3/package.json web3>lib @acme/lib',
    'web4/package.json web4>lib @acme/lib',
  ]);
});

test('directionFindings finds each Cargo edge form', () => {
  const root = repo({
    'lib/Cargo.toml': '[package]\nname = "lib"\n',
    'Cargo.toml':
      '[workspace]\nmembers = ["app"]\n\n[workspace.dependencies]\nshared = { path = "lib" }\nother = "1"\ndotws.path = "lib"\ntblws2 = "1"\n\n[workspace.dependencies.tblws]\npath = "lib"\n',
    'app/Cargo.toml': [
      '[package]',
      'name = "app"',
      '[dependencies]',
      'inline = { path = "../lib", version = "1" } # note',
      'shared = { workspace = true }',
      'other = { workspace = true }',
      'plain = "1"',
      '[dev-dependencies.tbl]',
      'path = "../lib"',
      '[build-dependencies]',
      'built = { path = "../lib" }',
      "[target.'cfg(unix)'.dependencies]",
      'tgt = { path = "../lib" }',
      'unlisted.path = "../lib"',
      'dotws.workspace = true',
      'tblws.workspace = true',
      '[target.x.dev-dependencies]',
      'tdev = { path = "../lib" }',
      '[target.x.dependencies.ttbl]',
      'path = "../lib"',
      `[target.'cfg(target_os = "linux")'.dependencies.ttbl2]`,
      'path = "../lib"',
      '[package.metadata.dependencies.meta]',
      'path = "../lib"',
      '[features]',
      'nope = { path = "../lib" }',
    ].join('\n'),
    'app2/Cargo.toml': '[dependencies]\nshared.workspace = true\n',
  });
  const found = directionFindings({ root, config: config('lib', 'app', 'app2') });
  assert.deepEqual(rows(found), [
    'app/Cargo.toml app>lib built',
    'app/Cargo.toml app>lib inline',
    'app/Cargo.toml app>lib shared',
    'app/Cargo.toml app>lib tbl',
    'app/Cargo.toml app>lib tgt',
    'app/Cargo.toml app>lib ttbl',
    'app/Cargo.toml app>lib ttbl2',
    'app2/Cargo.toml app2>lib shared',
  ]);
});

test('directionFindings allows declared edges and ignores edges inside one deployable', () => {
  const root = repo({
    'lib/package.json': { name: '@acme/lib' },
    'lib/inner/package.json': { name: 'inner', dependencies: { '@acme/lib': '1' } },
    'web/package.json': { dependencies: { '@acme/lib': '1' } },
    'api/package.json': { dependencies: { '@acme/lib': '1', broken: 'file:../lib' } },
    'bad/package.json': '{ not json',
    'bad/Cargo.toml': '[dependencies\n???',
    'root/package.json': { name: 'rootpkg', dependencies: { '@acme/lib': '1' } },
    'packages/shared/package.json': { name: 'shared' },
    'ui/package.json': { dependencies: { shared: '1' } },
  });
  const cfg = config('lib', { path: 'web', dependsOn: ['lib'] }, 'api', 'bad');
  assert.deepEqual(rows(directionFindings({ root, config: cfg })), ['api/package.json api>lib @acme/lib', 'api/package.json api>lib broken']);
  assert.deepEqual(
    directionFindings({ root, config: config('lib', 'web') }).map((f) => f.manifest),
    ['web/package.json'],
  );
  // With `.` recorded, an unrecorded package belongs to `.`: an edge to `.` that dependsOn allows.
  const withRoot = config('.', 'ui');
  assert.deepEqual(rows(directionFindings({ root, config: withRoot })), ['ui/package.json ui>. shared']);
  withRoot.deployables[1].dependsOn = ['.'];
  assert.deepEqual(directionFindings({ root, config: withRoot }), []);
  // Zero or one deployable: nothing to check.
  assert.deepEqual(directionFindings({ root, config: config('web') }), []);
  assert.deepEqual(directionFindings({ root, config: {} }), []);
});

test('directionFindings finds a parent depending on a nested child', () => {
  const root = repo({
    'package.json': { name: 'rootpkg', dependencies: { '@acme/web': '1' } },
    'web/package.json': { name: '@acme/web' },
  });
  assert.deepEqual(rows(directionFindings({ root, config: config('.', 'web') })), ['package.json .>web @acme/web']);
});
