import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installFakeGh, restPr } from './fake-gh.mjs';

export const cli = new URL('../../baton.mjs', import.meta.url).pathname;
// Isolated from the user's git config (signing, hooks), with a fixed identity.
export const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
  GH_TOKEN: '',
};

export function git(cwd, ...args) {
  const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
}

export function baton(cwd, ...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' });
}

/**
 * The shared REST fake `gh` first on PATH (helpers/fake-gh.mjs): `me` already holds the claim on any
 * issue asked for (titled `title`, state from `issueStates[N]`, a 404 for `missingIssues`). PRs by
 * branch come from `setPrs`, read on every call so it can change after the commits exist.
 * With `loggedOut`, every call fails the way gh does without a login.
 */
export function withFakeGh(dir, { title = 'Task', issueStates = {}, missingIssues = [], loggedOut = false } = {}) {
  const gh = installFakeGh(dir, {
    loggedOut,
    fallback: { title, states: Object.fromEntries(Object.entries(issueStates).map(([n, v]) => [n, v.toLowerCase()])), missing: missingIssues },
  });
  return {
    log: gh.log,
    setPrs: (prs) =>
      gh.setState({
        prs: Object.fromEntries(
          Object.entries(prs).map(([branch, list]) => [branch, list.map((p) => restPr(p.number, branch, { state: p.state, sha: p.headRefOid }))]),
        ),
      }),
    run: (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd, env: { ...env, PATH: `${gh.bin}:${env.PATH}` }, encoding: 'utf8' }),
  };
}

/** A clone of a bare "origin" whose main holds `config` as .baton/config.json (none if null). */
export function repo(t, config = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'baton-wt-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, 'origin.git');
  const root = join(dir, 'acme');
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(dir, 'clone', '-q', origin, root);
  git(root, 'checkout', '-qb', 'main');
  writeFileSync(join(root, 'README.md'), 'acme\n');
  if (config) {
    mkdirSync(join(root, '.baton'));
    writeFileSync(join(root, '.baton/config.json'), JSON.stringify(config));
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  git(root, 'push', '-q', 'origin', 'main');
  return { dir, root, base: join(root, '.worktrees') };
}

/** A worktree on branch `name` with one commit pushed to origin. */
export function pushedWorktree(root, base, name) {
  assert.equal(baton(root, 'worktree', 'add', name).status, 0);
  const path = join(base, name);
  git(path, 'commit', '-q', '--allow-empty', '-m', name);
  git(path, 'push', '-q', '-u', 'origin', name);
  return { path, head: git(path, 'rev-parse', 'HEAD') };
}

export function pr(number, state, headRefOid) {
  return { number, state, url: `https://github.com/acme/acme/pull/${number}`, headRefOid };
}

export function cleanRows(res) {
  assert.equal(res.status, 0, res.stderr);
  return Object.fromEntries(JSON.parse(res.stdout).map((r) => [r.branch, r]));
}

/** A repo with a linked worktree `feat`. Resolving `.worktrees` against `feat` would nest new worktrees in it. */
export function repoWithLinked(t) {
  const made = repo(t);
  const from = join(made.base, 'feat');
  git(made.root, 'worktree', 'add', '-q', '-b', 'feat', from, 'main');
  return { ...made, from };
}

/** A worktree on new branch `name` at `path`, made by hand with git, with one commit pushed to origin. */
export function handMadeWorktree(root, path, name) {
  git(root, 'worktree', 'add', '-q', '-b', name, path, 'main');
  git(path, 'commit', '-q', '--allow-empty', '-m', name);
  git(path, 'push', '-q', '-u', 'origin', name);
  return { path, head: git(path, 'rev-parse', 'HEAD') };
}
