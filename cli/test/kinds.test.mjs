import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  deployablePathFindings,
  detectKind,
  isPublishable,
  KINDS,
  kindContextLines,
  libraryManifests,
  packageDirs,
  validateDeployables,
} from '../lib/kinds.mjs';

/** A temporary repo holding `files` (repo-relative path to content; objects are written as JSON). */
function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'baton-kinds-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

const PATH_PROBLEM = "deployables[0].path: must be '.' or a repo-relative directory: segments joined by '/', none empty, '.' or '..', and no backslash";

test('KINDS lists the six kinds in order', () => {
  assert.deepEqual(KINDS, ['web-app', 'node-service', 'rust-service', 'desktop-app', 'library', 'cli']);
});

test('validateDeployables accepts absent, [] and one valid entry', () => {
  assert.deepEqual(validateDeployables({}), []);
  assert.deepEqual(validateDeployables({ deployables: [] }), []);
  assert.deepEqual(validateDeployables({ deployables: [{ path: '.', kind: 'cli' }] }), []);
  assert.deepEqual(validateDeployables({ deployables: [{ path: 'crates/lib-a', kind: 'library' }] }), []);
});

test('validateDeployables reports each problem by its exact text', () => {
  const one = (entry) => validateDeployables({ deployables: [entry] });
  assert.deepEqual(validateDeployables({ deployables: { path: '.', kind: 'cli' } }), ['deployables must be an array']);
  assert.deepEqual(one('cli'), ['deployables[0] must be an object']);
  assert.deepEqual(one(null), ['deployables[0] must be an object']);
  assert.deepEqual(one({ path: '.', kind: 'cli', bogus: [] }), ['deployables[0].bogus: unknown key (known: path, kind, stacks, skip, dependsOn)']);
  assert.deepEqual(one({ kind: 'cli' }), ['deployables[0].path: required']);
  assert.deepEqual(one({ path: '.' }), ['deployables[0].kind: required']);
  assert.deepEqual(one({ path: '.', kind: 'website' }), [
    "deployables[0].kind: unknown kind 'website' (known: web-app, node-service, rust-service, desktop-app, library, cli)",
  ]);
  assert.deepEqual(one({ path: '.', kind: 'cli', 'Bad\nKey': 1 }), ['deployables[0]."Bad\\nKey": unknown key (known: path, kind, stacks, skip, dependsOn)']);
  const known = '(known: web-app, node-service, rust-service, desktop-app, library, cli)';
  assert.deepEqual(one({ path: '.', kind: { toString: 1 } }), [`deployables[0].kind: unknown kind {"toString":1} ${known}`]);
  assert.deepEqual(one({ path: '.', kind: 'cli\nforged' }), [`deployables[0].kind: unknown kind "cli\\nforged" ${known}`]);
  assert.deepEqual(one({ path: '.', kind: ['cli'] }), [`deployables[0].kind: unknown kind ["cli"] ${known}`]);
  for (const path of ['..', '/abs', './x', 'x/', 'a//b', 'a/./b', 'a\\b', '', 'a/..', 7, 'a\nb', 'tab\there', 'del\x7f']) {
    assert.deepEqual(one({ path, kind: 'cli' }), [PATH_PROBLEM], `path ${JSON.stringify(path)}`);
  }
});

test('kindContextLines prints the recorded kind, the detected trigger, or nothing', () => {
  const detected = { kind: 'web-app', evidence: 'react found' };
  assert.deepEqual(kindContextLines({ config: { deployables: [{ path: 'apps/web', kind: 'web-app' }] }, pluginRoot: '/p', detected }), [
    'Kind: web-app (path: apps/web). Read its profile with the stack guides: /p/kinds/web-app.md',
  ]);
  assert.deepEqual(kindContextLines({ config: {}, pluginRoot: '/p', detected }), [
    'No recorded kind (detected web-app: react found): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).',
  ]);
  assert.deepEqual(kindContextLines({ config: { deployables: [] }, pluginRoot: '/p', detected }), []);
  assert.deepEqual(kindContextLines({ config: {}, pluginRoot: '/p', detected: null }), []);
});

test('kindContextLines prints one Kind line per entry and the outside line', () => {
  const pluginRoot = '/p';
  const config = {
    deployables: [
      { path: 'apps/web', kind: 'web-app' },
      { path: 'svc', kind: 'rust-service' },
    ],
  };
  const tail = 'baton:spec records them with the decision brief (templates/decision-brief.md).';
  assert.deepEqual(kindContextLines({ config, pluginRoot, detected: null, outside: ['packages/x'] }), [
    'Kind: web-app (path: apps/web). Read its profile with the stack guides: /p/kinds/web-app.md',
    'Kind: rust-service (path: svc). Read its profile with the stack guides: /p/kinds/rust-service.md',
    `Package directories outside every recorded deployable: packages/x. ${tail}`,
  ]);
  const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.equal(
    kindContextLines({ config, pluginRoot, detected: null, outside: seven }).at(-1),
    `Package directories outside every recorded deployable: a, b, c, d, e and 2 more. ${tail}`,
  );
  assert.equal(
    kindContextLines({ config, pluginRoot, detected: null, outside: ['my dir', 'ok/dir-1.x_y', 'q"uote'] }).at(-1),
    `Package directories outside every recorded deployable: "my dir", ok/dir-1.x_y, "q\\"uote". ${tail}`,
  );
  assert.equal(kindContextLines({ config, pluginRoot, detected: null, outside: [] }).length, 2);
  assert.deepEqual(kindContextLines({ config: { deployables: [] }, pluginRoot, detected: null, outside: ['a'] }), []);
  assert.deepEqual(kindContextLines({ config: {}, pluginRoot, detected: null, outside: ['a'] }), []);
});

test('detectKind picks the first matching rule', () => {
  const cases = [
    [{ 'Cargo.toml': '[package]\nname = "a"\n\n[dependencies]\ntauri = "2"\n' }, 'desktop-app', 'tauri found'],
    [{ 'package.json': { dependencies: { '@tauri-apps/api': '2' } } }, 'desktop-app', 'tauri found'],
    [
      {
        'package.json': { dependencies: { react: '19' } },
        'src-tauri/Cargo.toml': '[package]\nname = "app"\n[dependencies]\ntauri = "2"\n',
      },
      'desktop-app',
      'tauri found',
    ],
    [{ 'apps/web/package.json': { devDependencies: { react: '19' } } }, 'web-app', 'react found'],
    [{ 'Cargo.toml': '[package]\nname = "s"\n[dependencies]\npoem = "3"\n' }, 'rust-service', 'poem found'],
    [{ 'Cargo.toml': '[package]\nname = "s"\n[dependencies]\nrocket = "0.5"\naxum = "0.8"\n' }, 'rust-service', 'axum found'],
    [{ 'package.json': { dependencies: { hono: '4', fastify: '5' } } }, 'node-service', 'fastify found'],
    [{ 'Cargo.toml': '[package]\nname = "s"\n[dependencies]\nactix-web = "4"\n' }, 'rust-service', 'actix-web found'],
    [{ 'package.json': { dependencies: { express: '5' } } }, 'node-service', 'express found'],
    [{ 'package.json': { dependencies: { '@nestjs/core': '11' } } }, 'node-service', '@nestjs/core found'],
    [{ 'package.json': { dependencies: { react: '19' } }, 'Cargo.toml': '[package]\nname = "s"\n[dependencies]\naxum = "0.8"\n' }, 'web-app', 'react found'],
    [
      { 'package.json': { dependencies: { express: '5' } }, 'Cargo.toml': '[package]\nname = "s"\n[dependencies]\naxum = "0.8"\n' },
      'rust-service',
      'axum found',
    ],
    [{ 'package.json': { bin: { s: 'server.mjs' }, dependencies: { express: '5' } } }, 'node-service', 'express found'],
    [{ 'package.json': { name: 'tool', bin: { tool: 'cli.mjs' } } }, 'cli', 'binary target found'],
    [{ 'Cargo.toml': '[package]\nname = "t"\n\n[[bin]]\nname = "t"\npath = "src/bin.rs"\n' }, 'cli', 'binary target found'],
    [
      {
        'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
        'crates/tool/Cargo.toml': '[package]\nname = "tool"\n',
        'crates/tool/src/main.rs': 'fn main() {}\n',
      },
      'cli',
      'binary target found',
    ],
    [{ 'package.json': { name: 'lib', dependencies: { zod: '4' } } }, 'library', 'manifest without an app framework or binary'],
    [{ 'Cargo.toml': '[package]\nname = "l"\n' }, 'library', 'manifest without an app framework or binary'],
  ];
  for (const [files, kind, evidence] of cases) {
    assert.deepEqual(detectKind(repo(files)), { kind, evidence }, JSON.stringify(files));
  }
  assert.equal(detectKind(repo({ 'README.md': '# x\n' })), null);
});

test('libraryManifests and isPublishable classify private, publishable and workspace roots', () => {
  const check = (files, path, npm, cargo, publishable) => {
    const root = repo(files);
    assert.deepEqual(libraryManifests(root, path), { npm, cargo }, JSON.stringify(files));
    assert.equal(isPublishable(root, path), publishable, JSON.stringify(files));
  };
  check({ 'package.json': { name: 'a', private: true } }, '.', 'private', 'none', false);
  check({ 'package.json': { name: 'a' } }, '.', 'publishable', 'none', true);
  check({ 'Cargo.toml': '[package]\nname = "a"\npublish = false\n' }, '.', 'none', 'private', false);
  check({ 'Cargo.toml': '[package]\nname = "a"\n\n[features]\npublish = false\n' }, '.', 'none', 'publishable', true);
  check({ 'package.json': { name: 'a', private: true }, 'Cargo.toml': '[package]\nname = "a"\n' }, '.', 'private', 'publishable', true);
  check({}, '.', 'none', 'none', true);
  check({ 'package.json': { private: true, workspaces: ['packages/*'] } }, '.', 'none', 'none', true);
  check({ 'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n' }, '.', 'none', 'none', true);
  check({ 'Cargo.toml': '[workspace]\nmembers = ["x"]\n\n[package]\nname = "a"\npublish = false\n' }, '.', 'none', 'private', false);
  check({ 'packages/lib/package.json': { name: 'lib', private: true } }, 'packages/lib', 'private', 'none', false);
});

test('packageDirs lists package manifest directories sorted, without workspace roots', () => {
  const root = repo({
    'package.json': { private: true, workspaces: ['packages/*'] },
    'packages/b/package.json': { name: 'b' },
    'packages/a/package.json': { name: 'a' },
    'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
    'crates/core/Cargo.toml': '[package]\nname = "core"\n',
    'packages/a/Cargo.toml': '[package]\nname = "a"\n',
  });
  assert.deepEqual(packageDirs(root), ['crates/core', 'packages/a', 'packages/b']);
  assert.deepEqual(packageDirs(repo({ 'package.json': { name: 'x' } })), ['.']);
  assert.deepEqual(packageDirs(repo()), []);
});

test('deployablePathFindings reports each missing path by its index', () => {
  const outside = mkdtempSync(join(tmpdir(), 'baton-outside-'));
  const root = repo({ 'apps/web/index.ts': '', 'file.txt': '' });
  symlinkSync(outside, join(root, 'escape'));
  symlinkSync(join(root, 'apps'), join(root, 'inner'));
  const finding = (path) => deployablePathFindings({ root, config: { deployables: [{ path, kind: 'web-app' }] } });
  const missing = (i, path) => `deployables[${i}].path '${path}' is not a directory in this repo`;
  assert.deepEqual(finding('.'), []);
  assert.deepEqual(finding('apps/web'), []);
  assert.deepEqual(finding('inner/web'), []);
  assert.deepEqual(finding('apps/api'), [missing(0, 'apps/api')]);
  assert.deepEqual(finding('file.txt'), [missing(0, 'file.txt')]);
  assert.deepEqual(finding('escape'), [missing(0, 'escape')]);
  symlinkSync(`${root}-x`, join(root, 'sibling'));
  mkdirSync(`${root}-x`);
  assert.deepEqual(finding('sibling'), [missing(0, 'sibling')]);
  symlinkSync(join(root, 'loop'), join(root, 'loop'));
  assert.deepEqual(finding('loop'), [missing(0, 'loop')]);
  assert.deepEqual(finding('file.txt/x'), [missing(0, 'file.txt/x')]);
  const two = { deployables: [{ path: 'gone', kind: 'cli' }, { path: 'apps/web', kind: 'web-app' }, { path: 'nope', kind: 'cli' }, { kind: 'cli' }, 'x'] };
  assert.deepEqual(deployablePathFindings({ root, config: two }), [missing(0, 'gone'), missing(2, 'nope')]);
  assert.deepEqual(deployablePathFindings({ root, config: {} }), []);
  assert.deepEqual(deployablePathFindings({ root, config: { deployables: [] } }), []);
});

test('deployablePathFindings rethrows an error other than a missing path', { skip: process.getuid?.() === 0 }, () => {
  const root = repo({ 'locked/web/index.ts': '' });
  chmodSync(join(root, 'locked'), 0o000);
  try {
    assert.throws(() => deployablePathFindings({ root, config: { deployables: [{ path: 'locked/web', kind: 'web-app' }] } }), {
      code: 'EACCES',
    });
  } finally {
    chmodSync(join(root, 'locked'), 0o755);
  }
});

test('validateDeployables accepts two valid entries', () => {
  const deployables = [
    { path: '.', kind: 'cli', stacks: ['node'], skip: { e2e: 'none' }, dependsOn: ['web'] },
    { path: 'web', kind: 'web-app' },
  ];
  assert.deepEqual(validateDeployables({ stacks: ['node'], deployables }), []);
});

test('validateDeployables reports each several-entry problem by its exact text', () => {
  const run = (deployables, stacks = ['node', 'react']) => validateDeployables({ stacks, deployables });
  const e = (path, extra = {}) => ({ path, kind: 'cli', ...extra });
  assert.deepEqual(run([e('a'), e('b'), e('a')]), ['deployables[2].path: duplicate of deployables[0].path']);
  assert.deepEqual(run([e('a', { stacks: [] })]), ['deployables[0].stacks must be a non-empty array of stack names']);
  assert.deepEqual(run([e('a', { stacks: 'node' })]), ['deployables[0].stacks must be a non-empty array of stack names']);
  assert.deepEqual(run([e('a', { stacks: ['node', 'rust', 'node'] })]), [
    "deployables[0].stacks: 'rust' isn't in the top-level stacks (node, react)",
    "deployables[0].stacks: duplicate stack 'node'",
  ]);
  assert.deepEqual(run([e('a', { stacks: ['node'] })], []), ["deployables[0].stacks: 'node' isn't in the top-level stacks (none)"]);
  assert.deepEqual(run([e('a', { stacks: ['bad\nname'] })]), ['deployables[0].stacks: "bad\\nname" isn\'t in the top-level stacks (node, react)']);
  assert.deepEqual(run([e('a', { dependsOn: 'b' })]), ['deployables[0].dependsOn must be an array of deployable paths']);
  assert.deepEqual(run([e('a', { dependsOn: ['../x'] })]), ['deployables[0].dependsOn: "../x" isn\'t a recorded deployable path']);
  assert.deepEqual(run([e('a', { dependsOn: ['x', 'a', 'b', 'b'] }), e('b')]), [
    "deployables[0].dependsOn: 'x' isn't a recorded deployable path",
    "deployables[0].dependsOn: 'a' is the entry itself",
    "deployables[0].dependsOn: duplicate path 'b'",
  ]);
  assert.deepEqual(run([e('a', { dependsOn: ['b'] }), e('b', { dependsOn: ['a'] })]), ['deployables: dependsOn has a cycle: a -> b -> a']);
});

test('validateDeployables walks a cycle of three and one problem per component with two cycles', () => {
  const e = (path, dependsOn) => ({ path, kind: 'cli', dependsOn });
  assert.deepEqual(validateDeployables({ deployables: [e('a', ['b']), e('b', ['c']), e('c', ['a'])] }), [
    'deployables: dependsOn has a cycle: a -> b -> c -> a',
  ]);
  // a -> b -> a and a -> c -> a share a, so one component: the walk follows b first.
  assert.deepEqual(validateDeployables({ deployables: [e('a', ['b', 'c']), e('b', ['a']), e('c', ['a'])] }), [
    'deployables: dependsOn has a cycle: a -> b -> a',
  ]);
  // two separate components give two problems; a tail outside any cycle is not reported
  assert.deepEqual(validateDeployables({ deployables: [e('a', ['b']), e('b', ['a']), e('c', ['d']), e('d', ['c', 'a']), e('t', ['a'])] }), [
    'deployables: dependsOn has a cycle: a -> b -> a',
    'deployables: dependsOn has a cycle: c -> d -> c',
  ]);
});

test('validateDeployables lists cycle components in config order of their first path', () => {
  const e = (path, dependsOn) => ({ path, kind: 'cli', dependsOn });
  assert.deepEqual(validateDeployables({ deployables: [e('a', ['b']), e('b', ['a']), e('c', ['d']), e('d', ['c'])] }), [
    'deployables: dependsOn has a cycle: a -> b -> a',
    'deployables: dependsOn has a cycle: c -> d -> c',
  ]);
  assert.deepEqual(validateDeployables({ deployables: [e('c', ['d']), e('d', ['c']), e('a', ['b']), e('b', ['a'])] }), [
    'deployables: dependsOn has a cycle: c -> d -> c',
    'deployables: dependsOn has a cycle: a -> b -> a',
  ]);
});

test('validateDeployables orders components by config order even when Tarjan emits a later one first', () => {
  const e = (path, dependsOn) => ({ path, kind: 'cli', dependsOn });
  assert.deepEqual(validateDeployables({ deployables: [e('a', ['c', 'b']), e('b', ['a']), e('c', ['d']), e('d', ['c'])] }), [
    'deployables: dependsOn has a cycle: a -> b -> a',
    'deployables: dependsOn has a cycle: c -> d -> c',
  ]);
});
