import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ensureExcluded, GITIGNORE_FORMS, isInWorktrees } from '../lib/git.mjs';
import { baton, env, git, repo, repoWithLinked, withFakeGh } from './helpers/worktree-fixture.mjs';

test('worktree_add_creates_untracked_branch_from_remote_base', (t) => {
  const { root, base } = repo(t);
  // Origin moves ahead of the local main: the new branch must start from origin/main.
  git(root, 'commit', '-q', '--allow-empty', '-m', 'local only');
  git(root, 'reset', '-q', '--hard', 'origin/main');
  const other = join(root, '..', 'other');
  git(join(root, '..'), 'clone', '-q', join(root, '..', 'origin.git'), other);
  git(other, 'commit', '-q', '--allow-empty', '-m', 'ahead');
  git(other, 'push', '-q', 'origin', 'main');

  const res = baton(root, 'worktree', 'add', 'Orgs Spec');
  assert.equal(res.status, 0, res.stderr);
  const path = join(base, 'orgs-spec');
  assert.ok(res.stdout.includes(path), res.stdout);
  assert.equal(git(path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'orgs-spec');
  assert.equal(git(path, 'rev-parse', 'HEAD'), git(other, 'rev-parse', 'HEAD'));
  const upstream = spawnSync('git', ['rev-parse', '--abbrev-ref', 'orgs-spec@{u}'], { cwd: root, env, encoding: 'utf8' });
  assert.notEqual(upstream.status, 0, 'the branch has no upstream');
  assert.equal(git(root, 'status', '--porcelain'), '', 'the main checkout is untouched');
});

test('worktree_add_is_idempotent', (t) => {
  const { root, base } = repo(t);
  const first = baton(root, 'worktree', 'add', 'orgs-spec', '--json');
  assert.equal(first.status, 0, first.stderr);
  const path = join(base, 'orgs-spec');
  assert.deepEqual(JSON.parse(first.stdout), { path, branch: 'orgs-spec', created: true });
  const second = baton(join(base, 'orgs-spec'), 'worktree', 'add', 'orgs-spec', '--json');
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout), { path, branch: 'orgs-spec', created: false });
  const plain = baton(root, 'worktree', 'add', 'orgs-spec');
  assert.equal(plain.status, 0, plain.stderr);
  assert.ok(plain.stdout.includes(path), plain.stdout);
});

test('worktree_add_checks_out_existing_branch', (t) => {
  const { root, base } = repo(t);
  // The existing branch carries its own commit, so a branch recreated from origin/main would differ.
  git(root, 'checkout', '-qb', 'orgs-spec');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'wip');
  git(root, 'checkout', '-q', 'main');
  const tip = git(root, 'rev-parse', 'orgs-spec');
  assert.notEqual(tip, git(root, 'rev-parse', 'origin/main'));
  const res = baton(root, 'worktree', 'add', 'orgs-spec', '--json');
  assert.equal(res.status, 0, res.stderr);
  const path = join(base, 'orgs-spec');
  assert.deepEqual(JSON.parse(res.stdout), { path, branch: 'orgs-spec', created: true });
  assert.equal(git(path, 'rev-parse', 'HEAD'), tip, 'the existing branch is checked out, not recreated');
});

test('worktree_add_setup_failure_keeps_worktree', (t) => {
  const { root, base } = repo(t, { setup: [{ name: 'boom', run: 'exit 1' }] });
  const res = baton(root, 'worktree', 'add', 'x', '--setup');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /Setup failed/);
  assert.ok(existsSync(join(base, 'x')), 'the worktree is kept');
});

test('worktree_add_refuses_the_base_branch_and_the_main_checkout_branch', (t) => {
  const { root, base } = repo(t);
  const onBase = baton(root, 'worktree', 'add', 'main');
  assert.notEqual(onBase.status, 0);
  assert.match(onBase.stderr, /base branch/);
  git(root, 'checkout', '-qb', 'spec-release-phase');
  const onMain = baton(root, 'worktree', 'add', 'spec-release-phase');
  assert.notEqual(onMain.status, 0);
  assert.match(onMain.stderr, /main checkout/);
  assert.ok(!existsSync(base), 'no worktree was made');
});

test('worktree_add_refuses_a_path_another_worktree_holds', (t) => {
  const { root, base } = repo(t);
  git(root, 'worktree', 'add', '-q', '-b', 'task/12-x', join(base, 'task-12-x'), 'main');
  const res = baton(root, 'worktree', 'add', 'task-12-x');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /task\/12-x/);
  assert.equal(git(root, 'branch', '--list', 'task-12-x'), '', 'no branch was created');
});

test('worktree_add_warns_when_the_remote_base_is_missing', (t) => {
  const { root, base } = repo(t, { git: { remote: 'nope' } });
  const res = baton(root, 'worktree', 'add', 'offline');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /local main/);
  assert.ok(existsSync(join(base, 'offline')));
});

test('worktree_add_setup_only_with_flag', (t) => {
  const { root, base } = repo(t, { setup: [{ name: 'mark', run: 'touch setup-ran' }] });
  assert.equal(baton(root, 'worktree', 'add', 'plain').status, 0);
  assert.ok(!existsSync(join(base, 'plain', 'setup-ran')), 'no setup without --setup');
  const res = baton(root, 'worktree', 'add', 'with-setup', '--setup');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(existsSync(join(base, 'with-setup', 'setup-ran')), 'setup ran in the new worktree');
  assert.ok(!existsSync(join(root, 'setup-ran')));
});

test('worktree_add_rejects_a_name_without_letters_or_digits', (t) => {
  const { root } = repo(t);
  const res = baton(root, 'worktree', 'add', '!!!');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /name/i);
  assert.notEqual(baton(root, 'worktree', 'add').status, 0, 'a missing name is an error too');
});

test('worktree_add_recreates_a_worktree_whose_directory_is_gone', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'orgs-spec').status, 0);
  const path = join(base, 'orgs-spec');
  rmSync(path, { recursive: true, force: true });
  const res = baton(root, 'worktree', 'add', 'orgs-spec', '--json');
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout), { path, branch: 'orgs-spec', created: true });
  assert.ok(existsSync(path), 'the worktree is back on disk');
  assert.equal(git(path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'orgs-spec');
});

test('worktree_add_warns_when_the_fetch_fails', (t) => {
  const { root, base } = repo(t);
  const old = git(root, 'rev-parse', 'origin/main');
  git(root, 'remote', 'set-url', 'origin', join(root, 'nonexistent.git'));
  const res = baton(root, 'worktree', 'add', 'offline2');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /could not fetch/);
  assert.equal(git(join(base, 'offline2'), 'rev-parse', 'HEAD'), old);
});

test('worktree_add_refuses_an_existing_directory', (t) => {
  const { root, base } = repo(t);
  mkdirSync(join(base, 'orgs-spec'), { recursive: true });
  writeFileSync(join(base, 'orgs-spec', 'note.txt'), 'mine\n');
  const res = baton(root, 'worktree', 'add', 'orgs-spec');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /already taken/);
  assert.equal(git(root, 'branch', '--list', 'orgs-spec'), '', 'no branch was created');
});

test('worktree_add_refuses_the_task_branch_prefix', (t) => {
  const { root } = repo(t);
  const res = baton(root, 'worktree', 'add', 'task');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /prefix/);
  assert.equal(git(root, 'branch', '--list', 'task'), '', 'no branch was created');
});

test('worktree_add_reports_a_locked_worktree_whose_directory_is_gone', (t) => {
  const { root, base } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'orgs-spec').status, 0);
  const path = join(base, 'orgs-spec');
  git(root, 'worktree', 'lock', path);
  rmSync(path, { recursive: true, force: true });
  const res = baton(root, 'worktree', 'add', 'orgs-spec');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /locked/);
  assert.match(res.stderr, /git worktree unlock/);
});

test('worktree_add_from_a_linked_worktree_creates_under_the_main_checkout', (t) => {
  const { base, from } = repoWithLinked(t);
  const res = baton(from, 'worktree', 'add', 'docs', '--json');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).path, join(base, 'docs'));
});

test('worktree add creates under .worktrees even with worktreeRoot set', (t) => {
  const { dir, root } = repo(t, { git: { worktreeRoot: '../{repo}-worktrees' } });
  const add = baton(root, 'worktree', 'add', 'x', '--json');
  assert.equal(add.status, 0, add.stderr);
  assert.equal(JSON.parse(add.stdout).path, join(root, '.worktrees', 'x'));
  const start = withFakeGh(dir, { title: 'Task' }).run(root, 'start', '12', '--no-baseline', '--json');
  assert.equal(start.status, 0, start.stderr);
  assert.equal(JSON.parse(start.stdout).path, join(root, '.worktrees', 'task-12-task'));
  assert.ok(!existsSync(join(dir, 'acme-worktrees')), 'nothing under the configured root');
});

const excludeOf = (root) => join(root, '.git', 'info', 'exclude');

const worktreesLines = (text) => text.split('\n').filter((l) => GITIGNORE_FORMS.includes(l.trim()));

test('ensureExcluded adds the line once', (t) => {
  const { root } = repo(t);
  writeFileSync(excludeOf(root), '# mine');
  assert.deepEqual(ensureExcluded(root), { added: true });
  assert.deepEqual(ensureExcluded(root), { added: false });
  assert.equal(readFileSync(excludeOf(root), 'utf8'), '# mine\n/.worktrees/\n');
  // Any accepted form already there counts.
  writeFileSync(excludeOf(root), '.worktrees\n');
  assert.deepEqual(ensureExcluded(root), { added: false });
  assert.equal(readFileSync(excludeOf(root), 'utf8'), '.worktrees\n');
});

test('worktree add twice leaves one exclude line and a clean main checkout', (t) => {
  const { root } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'a').status, 0);
  assert.equal(baton(root, 'worktree', 'add', 'b').status, 0);
  assert.deepEqual(worktreesLines(readFileSync(excludeOf(root), 'utf8')), ['/.worktrees/']);
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=all'), '');
});

test('ensureExcluded creates the info folder', (t) => {
  const { root } = repo(t);
  rmSync(join(root, '.git', 'info'), { recursive: true, force: true });
  assert.deepEqual(ensureExcluded(root), { added: true });
  assert.equal(readFileSync(excludeOf(root), 'utf8'), '/.worktrees/\n');
});

test('worktree add warns when info/exclude is not writable', (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores file modes');
  const { root, base } = repo(t);
  writeFileSync(excludeOf(root), '');
  chmodSync(excludeOf(root), 0o444);
  const res = baton(root, 'worktree', 'add', 'x');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /^warning: .*info\/exclude.*add the line \/\.worktrees\/ to it by hand/m);
  assert.ok(existsSync(join(base, 'x')), 'the worktree is still made');
});

test('worktree add refuses a tracked .worktrees', (t) => {
  const { root } = repo(t);
  mkdirSync(join(root, '.worktrees'));
  writeFileSync(join(root, '.worktrees', 'keep'), 'x\n');
  git(root, 'add', '.worktrees/keep');
  git(root, 'commit', '-qm', 'track it');
  const res = baton(root, 'worktree', 'add', 'x');
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /\.worktrees is tracked in this repo; baton keeps worktrees there/);
  assert.equal(git(root, 'branch', '--list', 'x'), '', 'no branch was created');
  assert.ok(!existsSync(join(root, '.worktrees', 'x')));
});

test('worktree add restores the exclude line when it reuses a worktree', (t) => {
  const { root } = repo(t);
  assert.equal(baton(root, 'worktree', 'add', 'x').status, 0);
  writeFileSync(excludeOf(root), '');
  const again = baton(root, 'worktree', 'add', 'x', '--json');
  assert.equal(again.status, 0, again.stderr);
  assert.equal(JSON.parse(again.stdout).created, false);
  assert.equal(readFileSync(excludeOf(root), 'utf8'), '/.worktrees/\n');
});

/** A real folder `acme` and a symlink `link` to it, under an unresolved temp path (/var vs /private/var on macOS). */
function linkedFolder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'baton-in-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const real = join(dir, 'acme');
  mkdirSync(real);
  const link = join(dir, 'link');
  symlinkSync(real, link);
  return { dir, real, link };
}

test('isInWorktrees compares real paths', (t) => {
  const { dir, real, link } = linkedFolder(t);
  assert.equal(isInWorktrees(link, join(real, '.worktrees', 'x')), true, 'missing path, root through a symlink');
  assert.equal(isInWorktrees(real, join(link, '.worktrees', 'x')), true, 'missing path through a symlink');
  mkdirSync(join(real, '.worktrees', 'x'), { recursive: true });
  assert.equal(isInWorktrees(link, join(realpathSync(real), '.worktrees', 'x')), true, 'existing path');
  assert.equal(isInWorktrees(realpathSync(real), join(link, '.worktrees', 'x')), true, 'existing path through a symlink');
  assert.equal(isInWorktrees(real, join(dir, 'acme-worktrees', 'x')), false, 'a sibling folder');
  assert.equal(isInWorktrees(real, join(real, '.worktrees-old', 'x')), false, 'a name sharing the prefix');
  assert.equal(isInWorktrees(real, real), false, 'the main checkout');
  assert.equal(isInWorktrees(real, join(real, '.worktrees')), false, 'the folder itself');
});

test('isInWorktrees accepts a nested path', (t) => {
  const { real } = linkedFolder(t);
  assert.equal(isInWorktrees(real, join(real, '.worktrees', 'a', 'b')), true);
  mkdirSync(join(real, '.worktrees', 'a', 'b'), { recursive: true });
  assert.equal(isInWorktrees(real, join(real, '.worktrees', 'a', 'b')), true);
});
