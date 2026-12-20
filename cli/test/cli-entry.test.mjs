import assert from 'node:assert/strict';
import { test } from 'node:test';

test('the CLI entry point loads and prints help', async () => {
  const { spawnSync } = await import('node:child_process');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const res = spawnSync(process.execPath, [cli, 'help'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /baton <command>/);
  for (const cmd of ['claim', 'start', 'reviewers', 'done', 'doctor', 'upstream']) assert.match(res.stdout, new RegExp(`\\b${cmd}\\b`));
});

test('a subcommand answers --help with the usage text', async () => {
  const { spawnSync } = await import('node:child_process');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  for (const args of [
    ['create', '--help'],
    ['list', '-h'],
    ['worktree', 'add', '--help'],
  ]) {
    const res = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /baton <command>/);
  }
});

test('an unknown option fails as a BatonError with a hint, not a stack trace', async () => {
  const { spawnSync } = await import('node:child_process');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const res = spawnSync(process.execPath, [cli, 'list', '--bogus'], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /baton: Unknown option '--bogus'/);
  assert.match(res.stderr, /hint: .*baton help/);
  assert.doesNotMatch(res.stderr, /unexpected error|\n\s+at /);
});

test('other option parse errors and a -- terminator are handled', async () => {
  const { spawnSync } = await import('node:child_process');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  for (const [args, option] of [
    [['create', '--title'], '--title'],
    [['list', '--status'], '--status'],
    [['list', '--json=x'], '--json'],
  ]) {
    const res = run(...args);
    assert.equal(res.status, 1, res.stderr);
    assert.match(res.stderr, new RegExp(`^baton: .*${option}`));
    assert.match(res.stderr, /hint: .*baton help/);
    assert.doesNotMatch(res.stderr, /unexpected error|\n\s+at /);
  }
  const res = run('show', '--', '--help');
  assert.doesNotMatch(res.stdout, /baton <command>/);
  assert.match(res.stderr, /Expected a task number/);
});
