import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const cli = new URL('../baton.mjs', import.meta.url).pathname;
// Isolated from the user's git config (signing, hooks), with a fixed identity and no CI.
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
  GH_TOKEN: '',
};
delete env.CI;
delete env.CLAUDE_CODE_REMOTE;

/** A git repo on `branch` whose one commit holds `files`. */
function repo(t, files, branch = 'main') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'baton-init-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root, env }).status, 0, `git ${args.join(' ')}`);
  git('init', '-q', '-b', branch);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  git('add', '-A');
  git('commit', '-qm', 'init');
  return root;
}

const baton = (root, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, env, encoding: 'utf8' });
const written = (root) => JSON.parse(readFileSync(join(root, '.baton/config.json'), 'utf8'));

const PNPM_REACT = {
  'pnpm-lock.yaml': '',
  'package.json': JSON.stringify({ dependencies: { react: '19' }, devDependencies: { typescript: '5' } }),
};

test('init writes every applicable gate in catalog order', (t) => {
  const root = repo(t, PNPM_REACT);
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(written(root).validate, [
    { name: 'secrets', gates: ['secrets'], run: 'gitleaks git --no-banner --redact --log-opts="origin/main..HEAD"' },
    { name: 'install', gates: ['install'], run: 'pnpm install --frozen-lockfile' },
    { name: 'format', gates: ['format'], run: 'pnpm run format' },
    { name: 'lint', gates: ['lint'], run: 'pnpm run lint' },
    { name: 'structure', gates: ['structure'], run: 'baton structure' },
    { name: 'types', gates: ['types'], run: 'pnpm run types' },
    { name: 'dead-code', gates: ['dead-code', 'unused-deps'], run: 'pnpm run dead-code' },
    { name: 'audit', gates: ['audit'], run: 'pnpm audit --audit-level high' },
    { name: 'tests', gates: ['unit-tests', 'integration-tests'], run: 'pnpm run tests' },
    { name: 'build', gates: ['build'], run: 'pnpm run build' },
    { name: 'e2e', gates: ['e2e'], stages: ['ci'], run: 'pnpm run e2e' },
  ]);
});

test('init records the detected kind and doctor reports no gap', (t) => {
  const root = repo(t, PNPM_REACT);
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  const config = written(root);
  assert.deepEqual(config.deployables, [{ path: '.', kind: 'web-app' }]);
  const keys = Object.keys(config);
  assert.equal(keys.indexOf('deployables'), keys.indexOf('stacks') + 1, keys.join(', '));
  assert.ok(
    config.validate.some((s) => s.gates.includes('e2e')),
    JSON.stringify(config.validate),
  );
  assert.ok(res.stdout.includes('\nKind: web-app (react found). The decision brief confirms it.'), res.stdout);
  const doctor = baton(root, 'doctor', '--json');
  assert.ok(doctor.stdout.trim(), doctor.stderr);
  assert.deepEqual(
    JSON.parse(doctor.stdout).filter((f) => ['gates', 'deployables'].includes(f.kind)),
    [],
  );
});

test('init writes no deployables without a manifest', (t) => {
  const root = repo(t, { 'README.md': 'x' });
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!Object.hasOwn(written(root), 'deployables'), res.stdout);
  assert.ok(!res.stdout.includes('Kind:'), res.stdout);
});

test('init uses the detected base branch for secrets', (t) => {
  const root = repo(t, PNPM_REACT, 'develop');
  assert.equal(baton(root, 'init').status, 0);
  const secrets = written(root).validate.find((s) => s.name === 'secrets');
  assert.equal(secrets.run, 'gitleaks git --no-banner --redact --log-opts="origin/develop..HEAD"');
});

test('init on a yarn classic repo writes no yarn step and prints the unsupported line', (t) => {
  const root = repo(t, { 'yarn.lock': '', 'package.json': JSON.stringify({ devDependencies: { typescript: '5' } }) });
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  const config = written(root);
  assert.deepEqual(config.setup, []);
  assert.deepEqual(
    config.validate.filter((s) => /\byarn\b/.test(s.run)),
    [],
  );
  assert.ok(
    res.stdout.trimEnd().endsWith("\nYarn classic (v1) isn't supported, so no step runs yarn. Move to yarn berry (v2+), or write your own steps."),
    res.stdout,
  );
  const json = baton(root, 'init', '--force', '--json');
  assert.equal(json.status, 0, json.stderr);
  assert.ok(!json.stdout.includes('Yarn classic'), json.stdout);
});

test('doctor on a fresh init reports no gate gap', (t) => {
  const root = repo(t, PNPM_REACT);
  assert.equal(baton(root, 'init').status, 0);
  const res = baton(root, 'doctor', '--json');
  assert.ok(res.stdout.trim(), res.stderr);
  assert.deepEqual(
    JSON.parse(res.stdout).filter((f) => f.kind === 'gates'),
    [],
  );
});
