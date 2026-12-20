import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../lib/config.mjs';
import { buildContext } from '../lib/context.mjs';

function checkouts(t, { rootConfig }) {
  const dir = mkdtempSync(join(tmpdir(), 'baton-context-config-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'main');
  const top = join(dir, 'main', '.worktrees', 'task');
  mkdirSync(top, { recursive: true });
  if (rootConfig) {
    mkdirSync(join(root, '.baton'));
    writeFileSync(join(root, '.baton', 'config.json'), '{}');
  }
  return { root, top };
}

const notFound = (paths) => buildContext({ ...paths, found: false }, { pluginRoot: '/p', cwd: paths.top });

test("a branch predating the main checkout's config is told to rebase or merge, not to init", (t) => {
  const text = notFound(checkouts(t, { rootConfig: true }));
  assert.match(text, /rebase or merge the base branch/i);
  assert.doesNotMatch(text, /baton:init/);
  assert.match(text, /do not run `baton init`/i);
});

test('no config anywhere still points to baton:init', (t) => {
  assert.match(notFound(checkouts(t, { rootConfig: false })), /baton:init/);
});

test('the main checkout without a config points to baton:init', (t) => {
  const { root } = checkouts(t, { rootConfig: false });
  assert.match(notFound({ root, top: root }), /baton:init/);
});

test('in a real linked worktree whose branch predates the config, the loaded config yields the rebase advice', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'baton-context-git-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const main = join(dir, 'main');
  const linked = join(dir, 'linked');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' });
  mkdirSync(main);
  git(main, 'init', '-q', '-b', 'main');
  writeFileSync(join(main, 'a.txt'), 'a');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'before the config');
  git(main, 'branch', 'old');
  mkdirSync(join(main, '.baton'));
  writeFileSync(join(main, '.baton', 'config.json'), '{}');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'add the config');
  git(main, 'worktree', 'add', '-q', linked, 'old');

  const loaded = loadConfig(linked);
  assert.equal(loaded.found, false);
  const text = buildContext(loaded, { pluginRoot: '/p', cwd: linked });
  assert.match(text, /rebase or merge the base branch/i);
  assert.doesNotMatch(text, /baton:init/);
  assert.match(text, /do not run `baton init`/i);
});
