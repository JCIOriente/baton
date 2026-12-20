import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { baton, git, repo } from './helpers/worktree-fixture.mjs';

test('worktree_remove_by_name', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'orgs-spec').status, 0);
  const path = join(base, 'orgs-spec');
  writeFileSync(join(path, 'draft.md'), 'wip\n');
  const dirty = baton(root, 'worktree', 'remove', 'orgs-spec');
  assert.notEqual(dirty.status, 0);
  assert.match(dirty.stderr, /uncommitted/);
  assert.ok(existsSync(path));
  const forced = baton(root, 'worktree', 'remove', 'orgs-spec', '--force');
  assert.equal(forced.status, 0, forced.stderr);
  assert.ok(!existsSync(path));
  assert.equal(git(root, 'branch', '--list', 'orgs-spec'), 'orgs-spec', 'the branch is kept');
  assert.notEqual(baton(root, 'worktree', 'remove', 'orgs-spec').status, 0, 'nothing left to remove');
});

test('worktree_remove_by_task_number_still_works', (t) => {
  const { root, base } = repo(t);
  const path = join(base, 'task-12-x');
  git(root, 'worktree', 'add', '-q', '-b', 'task/12-x', path, 'main');
  const res = baton(root, 'worktree', 'remove', '12');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(path));
});

test('worktree_remove_by_numeric_name', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', '2027').status, 0);
  const res = baton(root, 'worktree', 'remove', '2027');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(join(base, '2027')));
});

test('worktree_remove_clears_a_record_whose_directory_is_gone', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'orgs-spec').status, 0);
  rmSync(join(base, 'orgs-spec'), { recursive: true, force: true });
  const res = baton(root, 'worktree', 'remove', 'orgs-spec');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /missing on disk/);
  assert.ok(!git(root, 'worktree', 'list', '--porcelain').includes('orgs-spec'), 'the stale record is gone');
  assert.equal(git(root, 'branch', '--list', 'orgs-spec'), 'orgs-spec', 'the branch is kept');
});

test('worktree_remove_by_zero_name', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', '0').status, 0);
  const res = baton(root, 'worktree', 'remove', '0');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!existsSync(join(base, '0')));
});

test('worktree_remove_reports_a_locked_worktree_whose_directory_is_gone', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'orgs-spec').status, 0);
  const path = join(base, 'orgs-spec');
  git(root, 'worktree', 'lock', path);
  rmSync(path, { recursive: true, force: true });
  const res = baton(root, 'worktree', 'remove', 'orgs-spec');
  assert.notEqual(res.status, 0);
  assert.doesNotMatch(res.stdout, /cleared its record/);
  assert.match(res.stderr, /git worktree unlock/);
});
