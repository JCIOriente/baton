import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { env, git, repo, repoWithLinked, withFakeGh } from './helpers/worktree-fixture.mjs';

test('start_reuses_the_task_worktree_after_a_title_change', (t) => {
  const { dir, root, base } = repo(t);
  const path = join(base, 'task-12-old');
  git(root, 'worktree', 'add', '-q', '-b', 'task/12-old', path, 'main');
  const gh = withFakeGh(dir, { title: 'New title' });
  const res = gh.run(root, 'start', '12', '--no-baseline', '--json');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).path, path);
  assert.equal(git(root, 'branch', '--list', 'task/12-*'), '+ task/12-old', 'no new task branch');
});

test('start_creates_the_task_worktree_from_the_remote_base', (t) => {
  const { dir, root, base } = repo(t);
  const gh = withFakeGh(dir, { title: 'Task' });
  const res = gh.run(root, 'start', '12', '--no-baseline', '--json');
  assert.equal(res.status, 0, res.stderr);
  const path = join(base, 'task-12-task');
  assert.equal(JSON.parse(res.stdout).path, path);
  assert.equal(git(path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'task/12-task');
  assert.equal(git(path, 'rev-parse', 'HEAD'), git(root, 'rev-parse', 'origin/main'));
  const upstream = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'task/12-task@{u}'], { cwd: root, env, encoding: 'utf8' });
  assert.notEqual(upstream.status, 0, 'the task branch has no upstream');
});

test('start_recreates_a_task_worktree_whose_directory_is_gone', (t) => {
  const { dir, root, base } = repo(t);
  const path = join(base, 'task-12-old');
  git(root, 'worktree', 'add', '-q', '-b', 'task/12-old', path, 'main');
  rmSync(path, { recursive: true, force: true });
  const gh = withFakeGh(dir, { title: 'New title' });
  const res = gh.run(root, 'start', '12', '--no-baseline', '--json');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).path, path);
  assert.ok(existsSync(path), 'the worktree is back on disk');
  assert.equal(git(path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'task/12-old');
});

test('start_from_a_linked_worktree_creates_under_the_main_checkout', (t) => {
  const { dir, base, from } = repoWithLinked(t);
  const res = withFakeGh(dir, { title: 'Task' }).run(from, 'start', '12', '--no-baseline', '--json');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).path, join(base, 'task-12-task'));
});
