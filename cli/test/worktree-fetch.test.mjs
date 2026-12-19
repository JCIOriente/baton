import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanDecision } from '../lib/worktree-clean.mjs';

const cli = new URL('../baton.mjs', import.meta.url).pathname;
const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
};

function git(cwd, ...args) {
  const res = spawnSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
}

/**
 * A repo with a worktree under `.worktrees/` whose remote `origin` runs `script` as its upload-pack,
 * so the test controls what a fetch does. Returns what `cleanDecision` needs.
 */
function setup(script) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'baton-fetch-')));
  const root = join(dir, 'repo');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'init');
  const wtPath = join(root, '.worktrees', 'task');
  git(root, 'worktree', 'add', '-q', '-b', 'task/1-x', wtPath);
  const pack = join(dir, 'upload-pack.sh');
  writeFileSync(pack, `#!/bin/sh\n${script}\n`);
  chmodSync(pack, 0o755);
  git(root, 'remote', 'add', 'origin', join(dir, 'remote.git'));
  git(root, 'config', 'remote.origin.uploadpack', pack);
  const provider = { latestPullRequest: () => ({ number: 7, state: 'MERGED', headRefOid: 'a'.repeat(40) }) };
  const config = { git: { remote: 'origin', baseBranch: 'main' } };
  const w = { path: wtPath, branch: 'task/1-x', locked: false, prunable: false };
  return { dir, root, provider, config, w };
}

test('clean cuts off a fetch that hangs and reports it as a failed fetch', () => {
  const { root, provider, config, w } = setup('exec sleep 30');
  process.env.BATON_FETCH_TIMEOUT_MS = '500';
  try {
    const started = Date.now();
    const d = cleanDecision(provider, config, w, { root, here: root, force: false });
    assert.ok(Date.now() - started < 10_000, 'the hung fetch was not cut off');
    assert.equal(d.state, 'unverified');
    assert.equal(d.action, 'keep');
    assert.match(d.reason, /; fetch failed: .*timed out/);
  } finally {
    delete process.env.BATON_FETCH_TIMEOUT_MS;
  }
});

test('clean runs its fetch with GIT_TERMINAL_PROMPT=0', () => {
  const { dir, root, provider, config, w } = setup(`echo "prompt=$GIT_TERMINAL_PROMPT" > "${'$'}{0%/*}/env.log"\nexit 1`);
  const before = process.env.GIT_TERMINAL_PROMPT;
  delete process.env.GIT_TERMINAL_PROMPT;
  try {
    cleanDecision(provider, config, w, { root, here: root, force: false });
  } finally {
    if (before !== undefined) process.env.GIT_TERMINAL_PROMPT = before;
  }
  assert.ok(existsSync(join(dir, 'env.log')), 'the fetch never ran');
  assert.equal(readFileSync(join(dir, 'env.log'), 'utf8').trim(), 'prompt=0');
});

/** `baton worktree add other` in a `setup()` repo; `extra` adds to the environment, `stdin` is the child's stdin. */
function addOther(script, { extra = {}, stdin = 'pipe' } = {}) {
  const { dir, root } = setup(script);
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), '{}');
  const env = { ...gitEnv, GH_TOKEN: '', ...extra };
  delete env.GIT_TERMINAL_PROMPT;
  const res = spawnSync(process.execPath, [cli, 'worktree', 'add', 'other'], { cwd: root, env, encoding: 'utf8', stdio: [stdin, 'pipe', 'pipe'] });
  return { dir, root, res };
}

test('worktree add runs its fetch with GIT_TERMINAL_PROMPT=0 and warns when it fails', () => {
  const { dir, res } = addOther(`echo "prompt=$GIT_TERMINAL_PROMPT" > "${'$'}{0%/*}/env.log"\nexit 1`);
  assert.equal(readFileSync(join(dir, 'env.log'), 'utf8').trim(), 'prompt=0');
  assert.match(res.stderr, /warning: could not fetch origin\/main/);
});

test('worktree add cuts off a fetch that hangs, warns, and still creates the worktree', () => {
  const started = Date.now();
  const { root, res } = addOther('exec sleep 30 2>/dev/null', { extra: { BATON_FETCH_TIMEOUT_MS: '500' } });
  assert.ok(Date.now() - started < 10_000, 'the hung fetch was not cut off');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /warning: could not fetch origin\/main/);
  assert.ok(existsSync(join(root, '.worktrees', 'other')));
});

test('a timeout that is not a positive whole number falls back to the default', () => {
  for (const bad of ['-1', '1.5', 'abc']) {
    const { res } = addOther('exit 1', { extra: { BATON_FETCH_TIMEOUT_MS: bad } });
    assert.equal(res.status, 0, `${bad}: ${res.stderr}`);
    assert.match(res.stderr, /warning: could not fetch origin\/main/);
  }
});

test('the fetch does not inherit stdin', () => {
  // A git on PATH that notes whether its stdin is a character device (/dev/null), then runs the real one. The child's own
  // stdin is /dev/null, so an inherited stdin would show as one.
  const { dir, root } = setup('exit 1');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/sh\nif [ "$1" = fetch ]; then if [ -c /dev/stdin ]; then echo inherited; else echo piped; fi > "${dir}/stdin.log"; fi\nexec /usr/bin/git "$@"\n`,
  );
  chmodSync(join(bin, 'git'), 0o755);
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), '{}');
  const env = { ...gitEnv, GH_TOKEN: '', PATH: `${bin}:${process.env.PATH}` };
  spawnSync(process.execPath, [cli, 'worktree', 'add', 'other'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(readFileSync(join(dir, 'stdin.log'), 'utf8').trim(), 'piped');
});
