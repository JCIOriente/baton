import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { deployableManifests, LOCKFILES, lockfileFindings, outsideDirs, ownerOf, REPO_LEVEL_GATES, stepCoverage } from '../lib/deployables.mjs';

/** A temporary repo holding `files` (repo-relative path to content; objects are written as JSON). */
function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'baton-deployables-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}
const at = (...paths) => paths.map((path) => ({ path }));

test('REPO_LEVEL_GATES lists the four repo-level gates, frozen', () => {
  assert.deepEqual(REPO_LEVEL_GATES, ['secrets', 'install', 'audit', 'structure']);
  assert.ok(Object.isFrozen(REPO_LEVEL_GATES));
  assert.deepEqual(Object.keys(LOCKFILES), ['npm', 'cargo']);
});

test('ownerOf picks the deepest entry by segments', () => {
  assert.equal(ownerOf('web-admin/x', at('.', 'web')), '.');
  assert.equal(ownerOf('web-admin/x', at('web')), null);
  assert.equal(ownerOf('web/src/a', at('.', 'web', 'web/src')), 'web/src');
  assert.equal(ownerOf('web', at('.', 'web')), 'web');
  assert.equal(ownerOf('.', at('web')), null);
  assert.equal(ownerOf('.', at('.', 'web')), '.');
});

test('stepCoverage infers coverage from deployables, cwd or neither', () => {
  const all = at('.', 'web', 'api');
  assert.deepEqual(stepCoverage({ run: 'x', deployables: ['api', '.'] }, all), { paths: ['.', 'api'], repoStep: false });
  assert.deepEqual(stepCoverage({ run: 'x', cwd: 'web/src' }, all), { paths: ['web'], repoStep: false });
  assert.deepEqual(stepCoverage({ run: 'x', cwd: './web/' }, at('.', 'web')), { paths: ['web'], repoStep: false });
  assert.deepEqual(stepCoverage({ run: 'x', cwd: 'docs' }, all), { paths: ['.'], repoStep: false });
  assert.deepEqual(stepCoverage({ run: 'x', cwd: 'docs' }, at('web', 'api')), { paths: ['web', 'api'], repoStep: true });
  assert.deepEqual(stepCoverage({ run: 'x', cwd: '.' }, all), { paths: ['.', 'web', 'api'], repoStep: true });
  assert.deepEqual(stepCoverage({ run: 'x' }, all), { paths: ['.', 'web', 'api'], repoStep: true });
});

test('deployableManifests prunes nested deployables', () => {
  const root = repo({ 'package.json': {}, 'web/package.json': {}, 'apps/a/package.json': {} });
  const rel = (list) => list.map((p) => p.slice(root.length + 1));
  assert.deepEqual(rel(deployableManifests(root, '.', at('.', 'web'), 'package.json')), ['package.json', 'apps/a/package.json']);
  assert.deepEqual(rel(deployableManifests(root, '.', at('.'), 'package.json')), ['package.json', 'web/package.json', 'apps/a/package.json']);
  assert.deepEqual(rel(deployableManifests(root, 'web', at('.', 'web'), 'package.json')), ['web/package.json']);
});

test('outsideDirs lists package directories no deployable holds', () => {
  const root = repo({ 'web/package.json': {}, 'packages/shared/package.json': {}, 'Cargo.toml': '[package]\nname = "x"\n' });
  const config = (...paths) => ({ deployables: at(...paths) });
  assert.deepEqual(outsideDirs({ root, config: config('web') }), ['.', 'packages/shared']);
  assert.deepEqual(outsideDirs({ root, config: config('.', 'web') }), []);
  assert.deepEqual(outsideDirs({ root, config: {} }), ['.', 'packages/shared', 'web']);
});

test('lockfileFindings reports a second lockfile of one ecosystem', () => {
  const root = repo({ 'package-lock.json': '', 'web/pnpm-lock.yaml': '', 'src-tauri/Cargo.lock': '', 'desk/src-tauri/Cargo.lock': '' });
  const config = (...paths) => ({ deployables: at(...paths) });
  assert.deepEqual(lockfileFindings({ root, config: config('.', 'web', 'desk') }), [
    'one lockfile per ecosystem: found package-lock.json, web/pnpm-lock.yaml (npm)',
  ]);
  assert.deepEqual(lockfileFindings({ root, config: config('web') }), []);
  assert.deepEqual(lockfileFindings({ root, config: {} }), []);
  const two = repo({ 'a/Cargo.lock': '', 'b/Cargo.lock': '', 'b/yarn.lock': '' });
  assert.deepEqual(lockfileFindings({ root: two, config: config('a', 'b') }), ['one lockfile per ecosystem: found a/Cargo.lock, b/Cargo.lock (cargo)']);
});

test('lockfileFindings sorts the files it lists', () => {
  const root = repo({ 'package-lock.json': '', 'bun.lock': '', 'web/yarn.lock': '', 'api/package-lock.json': '' });
  assert.deepEqual(lockfileFindings({ root, config: { deployables: at('web', 'api') } }), [
    'one lockfile per ecosystem: found api/package-lock.json, bun.lock, package-lock.json, web/yarn.lock (npm)',
  ]);
});
