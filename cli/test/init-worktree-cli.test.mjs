import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { baton, git, repo, withFakeGh } from './helpers/worktree-fixture.mjs';

test('init_labels_use_the_config_just_written', (t) => {
  const { dir, root, base } = repo(t, { tasks: { repo: 'org/old' } });
  const path = join(base, 'adopt');
  git(root, 'worktree', 'add', '-q', '-b', 'adopt', path, 'main');
  const gh = withFakeGh(dir);
  const res = gh.run(path, 'init', '--force', '--labels');
  assert.equal(res.status, 0, res.stderr);
  const creates = gh.log().filter((l) => /^POST \S*\/labels$/.test(l));
  assert.ok(creates.length > 0, 'labels were ensured');
  assert.ok(
    creates.every((l) => !l.includes('org/old')),
    creates.join('\n'),
  );
});

test('init_writes_into_current_worktree', (t) => {
  const { root, base } = repo(t, null);
  const path = join(base, 'adopt');
  git(root, 'worktree', 'add', '-q', '-b', 'adopt', path, 'main');
  const res = baton(path, 'init');
  assert.equal(res.status, 0, res.stderr);
  const written = JSON.parse(readFileSync(join(path, '.baton/config.json'), 'utf8'));
  assert.equal(written.hooks.worktreeOnly, true);
  assert.equal(written.project, 'acme');
  assert.ok(existsSync(join(path, 'docs/specs')) && existsSync(join(path, 'docs/plans')));
  assert.ok(!existsSync(join(root, '.baton')), 'no config in the main checkout');
  assert.ok(!existsSync(join(root, 'docs')), 'no docs dirs in the main checkout');
  assert.equal(readFileSync(join(path, '.gitignore'), 'utf8'), '/.worktrees/\n', '.gitignore goes with the config');
  // The worktree, made by bare git here, is the only thing under .worktrees/.
  assert.equal(git(root, 'status', '--porcelain', '--', '.', ':!.worktrees'), '');
});

test('init in the main checkout writes worktreeOnly explicitly', (t) => {
  const { root } = repo(t, null);
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.startsWith('Wrote .baton/config.json\n'), res.stdout);
  assert.deepEqual(JSON.parse(readFileSync(join(root, '.baton/config.json'), 'utf8')).hooks, { factGate: false, worktreeOnly: true });
});

const INIT_LINE = 'Added /.worktrees/ to .gitignore; commit it with .baton/config.json.';

test('init adds /.worktrees/ to .gitignore without a final newline', (t) => {
  const { root } = repo(t, null);
  writeFileSync(join(root, '.gitignore'), 'node_modules');
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readFileSync(join(root, '.gitignore'), 'utf8'), 'node_modules\n/.worktrees/\n');
  assert.ok(res.stdout.includes(INIT_LINE), res.stdout);
});

test('init creates .gitignore with /.worktrees/', (t) => {
  const { root } = repo(t, null);
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readFileSync(join(root, '.gitignore'), 'utf8'), '/.worktrees/\n');
  assert.ok(res.stdout.includes(INIT_LINE), res.stdout);
});

test('init appends /.worktrees/ to an existing .gitignore', (t) => {
  const { root } = repo(t, null);
  writeFileSync(join(root, '.gitignore'), 'dist/\n');
  assert.equal(baton(root, 'init').status, 0);
  assert.equal(readFileSync(join(root, '.gitignore'), 'utf8'), 'dist/\n/.worktrees/\n');
});

test('init leaves a .gitignore that already ignores .worktrees', (t) => {
  // The spec's four forms, written out so the list in the code can't drift from them.
  for (const form of ['/.worktrees/', '.worktrees/', '/.worktrees', '.worktrees']) {
    const { root } = repo(t, null);
    writeFileSync(join(root, '.gitignore'), `dist/\n${form}  \r\n`);
    const res = baton(root, 'init');
    assert.equal(res.status, 0, res.stderr);
    assert.equal(readFileSync(join(root, '.gitignore'), 'utf8'), `dist/\n${form}  \r\n`, form);
    assert.ok(!res.stdout.includes(INIT_LINE), res.stdout);
  }
});

test('init adds /.worktrees/ after an indented .worktrees line', (t) => {
  // git keeps leading whitespace in a pattern, so ` .worktrees` doesn't ignore the folder.
  const { root } = repo(t, null);
  writeFileSync(join(root, '.gitignore'), ' .worktrees\n');
  const res = baton(root, 'init');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readFileSync(join(root, '.gitignore'), 'utf8'), ' .worktrees\n/.worktrees/\n');
  assert.ok(res.stdout.includes(INIT_LINE), res.stdout);
});

test('init writes no worktreeRoot', (t) => {
  const { root } = repo(t, null);
  assert.equal(baton(root, 'init').status, 0);
  assert.equal(Object.hasOwn(JSON.parse(readFileSync(join(root, '.baton/config.json'), 'utf8')).git, 'worktreeRoot'), false);
});
