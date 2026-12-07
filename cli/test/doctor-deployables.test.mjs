// `baton doctor` and `baton init` with several deployables (#137 spec 4b, docs/specs/2026-12-06-monorepos.md).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { suggestValidate } from '../lib/suggest.mjs';

const cli = new URL('../baton.mjs', import.meta.url).pathname;
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t' };
Object.assign(env, { GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
delete env.CI;
delete env.CLAUDE_CODE_REMOTE;

const PKG = JSON.stringify({ name: 'x', scripts: { test: 'node --test' } });

/** A git repo holding `files` and a .baton/config.json with `config`, its .gitignore ignoring .worktrees/. */
function repo(t, config, files = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'baton-doctor-deployables-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => spawnSync('git', args, { cwd: root, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify(config));
  for (const [path, text] of Object.entries({ '.gitignore': '/.worktrees/\n', ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git('add', '-A');
  git('commit', '-qm', 'init');
  return root;
}

const doctor = (root) => {
  const res = spawnSync(process.execPath, [cli, 'doctor', '--json'], { cwd: root, env, encoding: 'utf8' });
  assert.ok(res.stdout.trim(), res.stderr);
  return JSON.parse(res.stdout);
};
const messages = (findings, kind) => findings.filter((f) => f.kind === kind).map((f) => f.message);

const TWO = [
  { path: 'apps/web', kind: 'web-app' },
  { path: 'apps/api', kind: 'node-service' },
];

test('baton doctor reports lockfile, path and per-deployable gap findings', (t) => {
  const root = repo(
    t,
    {
      stacks: [],
      deployables: [...TWO, { path: 'gone', kind: 'cli' }],
      validate: [{ name: 'tests', run: 'true', gates: ['unit-tests'], deployables: ['apps/api'] }],
    },
    { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG, 'package-lock.json': '{}', 'apps/web/package-lock.json': '{}' },
  );
  const findings = doctor(root);
  assert.deepEqual(messages(findings, 'deployables'), [
    'one lockfile per ecosystem: found apps/web/package-lock.json, package-lock.json (npm)',
    "deployables[2].path 'gone' is not a directory in this repo",
  ]);
  const gaps = messages(findings, 'gates').filter((m) => m.startsWith("gate 'unit-tests' applies to deployable 'apps/web'"));
  assert.equal(gaps.length, 1, JSON.stringify(findings));
});

test('doctor reports no lockfile finding for one deployable', (t) => {
  const root = repo(t, { stacks: [], deployables: [TWO[0]] }, { 'apps/web/package.json': PKG, 'package-lock.json': '{}', 'apps/web/package-lock.json': '{}' });
  assert.deepEqual(messages(doctor(root), 'deployables'), []);
});

test('suggestValidate with two deployables gives the per-deployable steps', (t) => {
  const config = { stacks: ['typescript'], tools: { 'package-manager': 'npm' }, deployables: TWO };
  const root = repo(t, config, { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG, 'package-lock.json': '{}' });
  const steps = suggestValidate({ root, config, packageManager: 'npm' });
  for (const path of ['apps/web', 'apps/api']) {
    const own = steps.filter((s) => s.deployables?.[0] === path);
    assert.ok(own.length > 0, JSON.stringify(steps));
    for (const s of own) assert.equal(s.cwd, path);
  }
});

test('baton init on a two-deployable-shaped repo records one entry or none', (t) => {
  const root = repo(t, {}, { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG });
  const config = join(root, '.baton/config.json');
  rmSync(config);
  const res = spawnSync(process.execPath, [cli, 'init'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const written = JSON.parse(readFileSync(config, 'utf8'));
  assert.ok((written.deployables ?? []).length <= 1, JSON.stringify(written.deployables));
});
