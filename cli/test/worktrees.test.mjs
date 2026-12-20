import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWorktree } from '../lib/worktrees.mjs';

const gitEnv = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
};
const config = { git: { remote: 'origin', baseBranch: 'main' } };

function git(cwd, ...args) {
  const res = spawnSync('git', args, { cwd, env: { ...process.env, ...gitEnv }, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
}

function repo(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'baton-worktrees-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'repo');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'init');
  return root;
}

function withGitEnv(fn) {
  const saved = Object.fromEntries(Object.keys(gitEnv).map((k) => [k, process.env[k]]));
  Object.assign(process.env, gitEnv);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('create_worktree_returns_fetch_warning', (t) => {
  const root = repo(t);
  git(root, 'remote', 'add', 'origin', join(root, 'no-such-remote.git'));
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const res = withGitEnv(() => createWorktree(root, config, 'task/1-x'));
  assert.equal(res.created, true);
  assert.deepEqual(res.warnings, ['could not fetch origin/main; branching from the last fetched origin/main.']);
});

test('create_worktree_returns_exclude_warning', (t) => {
  const root = repo(t);
  // A file where the info folder should be makes the write fail even for root.
  rmSync(join(root, '.git', 'info'), { recursive: true, force: true });
  writeFileSync(join(root, '.git', 'info'), '');
  const res = withGitEnv(() => createWorktree(root, config, 'task/1-x'));
  assert.equal(res.created, true);
  // The exclude warning comes first; this repo has no remote, so a base-branch warning follows.
  assert.match(res.warnings[0], /^could not write .*info\/exclude \(.*add the line \/\.worktrees\/ to it by hand\.$/);
});

test('worktree_add_writes_warnings_before_the_error_when_createWorktree_throws', (t) => {
  const root = repo(t);
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton', 'config.json'), '{}');
  mkdirSync(join(root, '.worktrees'));
  writeFileSync(join(root, '.worktrees', 'keep'), 'x\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'track it');
  rmSync(join(root, '.git', 'info'), { recursive: true, force: true });
  writeFileSync(join(root, '.git', 'info'), '');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const res = spawnSync(process.execPath, [cli, 'worktree', 'add', 'x'], { cwd: root, env: { ...process.env, ...gitEnv }, encoding: 'utf8' });
  assert.equal(res.status, 1, res.stderr);
  const warning = res.stderr.indexOf('warning: could not write ');
  const error = res.stderr.indexOf('baton: .worktrees is tracked');
  assert.ok(warning !== -1 && error !== -1 && warning < error, res.stderr);
});
