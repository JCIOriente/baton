import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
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
});

test('no config anywhere still points to baton:init', (t) => {
  assert.match(notFound(checkouts(t, { rootConfig: false })), /baton:init/);
});

test('the main checkout without a config points to baton:init', (t) => {
  const { root } = checkouts(t, { rootConfig: false });
  assert.match(notFound({ root, top: root }), /baton:init/);
});
