import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A git repo whose .baton/config.json is `config`, for black-box doctor and hooks runs. Git and
// the CLI are isolated from the user's git config, and CI is unset so the hook checks run.
export async function gatesRepo(t, config, files = {}) {
  const { spawnSync } = await import('node:child_process');
  const { realpathSync, rmSync } = await import('node:fs');
  const cli = new URL('../../baton.mjs', import.meta.url).pathname;
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'baton-gates-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t' };
  Object.assign(env, { GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
  delete env.CI;
  delete env.CLAUDE_CODE_REMOTE;
  const git = (...args) => spawnSync('git', args, { cwd: root, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify(config));
  // A committed .gitignore that ignores .worktrees/, so doctor has nothing to say about it.
  for (const [path, text] of Object.entries({ '.gitignore': '/.worktrees/\n', ...files })) writeFileSync(join(root, path), text);
  git('add', '-A');
  git('commit', '-qm', 'init');
  const baton = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, env, encoding: 'utf8' });
  const doctor = () => {
    const res = baton('doctor', '--json');
    assert.ok(res.stdout.trim(), res.stderr);
    return { status: res.status, findings: JSON.parse(res.stdout) };
  };
  return { root, git, baton, doctor };
}
