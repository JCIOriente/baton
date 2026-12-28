import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import { deepMerge } from '../lib/util.mjs';

test('context: always-on rules, undetected stacks and common issues', async () => {
  const { buildContext, ALWAYS_RULES } = await import('../lib/context.mjs');
  const root = mkdtempSync(join(tmpdir(), 'baton-ctx-'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { react: '19' }, devDependencies: { typescript: '5' } }));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'docs/common-issues.md'), '# issues');
  const config = deepMerge(DEFAULT_CONFIG, { stacks: ['typescript'] });
  const text = buildContext({ root, found: true, config }, { pluginRoot: '/p', cwd: root });
  // The first rule gives way to the worktree rule while hooks.worktreeOnly is on (the default).
  for (const r of ALWAYS_RULES.slice(1)) assert.ok(text.includes(r));
  assert.match(text, /Detected but not enabled: react\./);
  assert.match(text, /common-issues\.md/);
  assert.match(text, /- common: \/p\/stacks\/common\.md/);
});

test('context_always_rules_include_deps', async (t) => {
  const { buildContext, ALWAYS_RULES } = await import('../lib/context.mjs');
  const { rmSync } = await import('node:fs');
  const root = mkdtempSync(join(tmpdir(), 'baton-ctx-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const deps = ALWAYS_RULES.filter((r) => r.includes('baton:deps'));
  assert.deepEqual(deps, ['Before adding, upgrading or replacing a dependency, load baton:deps. Never take a version from memory.']);
  const text = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  const always = text.split('Always, even without loading a skill:\n')[1]?.split('\n\n')[0] ?? '';
  assert.ok(always.split('\n').includes(`- ${deps[0]}`), text);
});

test('context_always_rules_include_users_call', async (t) => {
  const { buildContext, ALWAYS_RULES } = await import('../lib/context.mjs');
  const { rmSync } = await import('node:fs');
  const root = mkdtempSync(join(tmpdir(), 'baton-ctx-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const rule =
    "A technology, dependency or architecture new to the repo, or user-visible behavior, is the user's call even when the request only describes outcomes: present 2-3 options with your lean and wait. Never pick one and write it down as decided.";
  assert.equal(ALWAYS_RULES.filter((r) => r === rule).length, 1);
  const ambiguity = ALWAYS_RULES.findIndex((r) => r.startsWith('If a requirement is ambiguous'));
  assert.equal(ALWAYS_RULES[ambiguity + 1], rule);
  const text = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  const always = text.split('Always, even without loading a skill:\n')[1]?.split('\n\n')[0] ?? '';
  assert.ok(always.split('\n').includes(`- ${rule}`), text);
});

const RELEASE_LINE = 'Releases: on demand with baton:release. Never edit CHANGELOG.md or version files in a task PR; the PR title is the changelog entry.';

test('context: mentions releases only when release.enabled', async (t) => {
  const { buildContext } = await import('../lib/context.mjs');
  const { rmSync } = await import('node:fs');
  const root = mkdtempSync(join(tmpdir(), 'baton-ctx-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const off = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  assert.ok(!off.includes('baton:release') && !off.includes('CHANGELOG'));
  const on = buildContext({ root, found: true, config: deepMerge(DEFAULT_CONFIG, { release: { enabled: true } }) }, { pluginRoot: '/p', cwd: root });
  assert.ok(on.includes(RELEASE_LINE));
});

const WORKTREE_RULE =
  'Never edit or commit in the main checkout. Task work happens in the worktree from `baton start <n>`; anything else (specs, plans, docs, config) in one from `baton worktree add <name>`. Never use `git commit --no-verify`. Every worktree lives in .worktrees/ at the repo root, made by baton start or baton worktree add; never git worktree add elsewhere.';

test('context_uses_worktree_rule_when_on', async (t) => {
  const { buildContext, ALWAYS_RULES } = await import('../lib/context.mjs');
  const { installGuard } = await import('../lib/git-guard.mjs');
  const { rmSync, realpathSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'baton-ctx-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // installGuard and guardStatus run git in this process: isolate it from the user's git config.
  const saved = Object.fromEntries(['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'CI', 'CLAUDE_CODE_REMOTE'].map((k) => [k, process.env[k]]));
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  delete process.env.CI;
  delete process.env.CLAUDE_CODE_REMOTE;
  spawnSync('git', ['init', '-q'], { cwd: root });
  const rules = (text) => text.split('\n').filter((l) => l.startsWith('- '));

  const on = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  assert.equal(rules(on)[0], `- ${WORKTREE_RULE}`);
  assert.ok(!on.includes(ALWAYS_RULES[0]));
  for (const r of ALWAYS_RULES.slice(1)) assert.ok(on.includes(r));
  const missingLine = on.split('\n').filter((l) => l.includes('baton hooks install'));
  assert.equal(missingLine.length, 1, on);
  assert.match(missingLine[0], /git guard .*not installed/);
  process.env.CLAUDE_CODE_REMOTE = 'true';
  const remote = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  assert.ok(!remote.includes('baton hooks install'), 'a cloud session has no guard to install');
  delete process.env.CLAUDE_CODE_REMOTE;

  installGuard(root);
  const installed = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  assert.ok(!installed.includes('baton hooks install'), installed);
  assert.equal(
    installed,
    on
      .split('\n')
      .filter((l) => !l.includes('baton hooks install'))
      .join('\n'),
  );

  const offConfig = deepMerge(DEFAULT_CONFIG, { hooks: { worktreeOnly: false } });
  rmSync(join(root, '.git/baton'), { recursive: true });
  const off = buildContext({ root, found: true, config: offConfig }, { pluginRoot: '/p', cwd: root });
  assert.equal(rules(off)[0], `- ${ALWAYS_RULES[0]}`);
  assert.ok(!off.includes(WORKTREE_RULE) && !off.includes('baton hooks install'));
  // Identical to the context before the switch existed: same lines with the old first rule.
  assert.equal(off, installed.replace(WORKTREE_RULE, ALWAYS_RULES[0]));
});

test('context states that every worktree lives in .worktrees', async () => {
  const { buildContext } = await import('../lib/context.mjs');
  const root = mkdtempSync(join(tmpdir(), 'baton-ctx-'));
  const text = buildContext({ root, found: true, config: DEFAULT_CONFIG }, { pluginRoot: '/p', cwd: root });
  assert.ok(
    text.includes('Every worktree lives in .worktrees/ at the repo root, made by baton start or baton worktree add; never git worktree add elsewhere.'),
    text,
  );
});

test('context prints gates, non-default stages and advisory reasons', async (t) => {
  const { buildContext } = await import('../lib/context.mjs');
  const { rmSync } = await import('node:fs');
  const root = mkdtempSync(join(tmpdir(), 'baton-ctx-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = deepMerge(DEFAULT_CONFIG, { hooks: { worktreeOnly: false } });
  config.validate = [
    { name: 'lint', run: 'make lint', gates: ['format', 'lint'], stages: ['commit', 'local', 'ci'] },
    { name: 'test', run: 'npm test', cwd: 'cli', gates: ['unit-tests'] },
    { name: 'api-break', run: 'just api-check', gates: ['publish'], stages: ['ci'], blocking: false, reason: 'needs a published baseline first' },
    { run: 'make ci' },
  ];
  const text = buildContext({ root, found: true, config }, { pluginRoot: '/p', cwd: root });
  const start = text.indexOf('Validation (`baton verify` runs the local stage; stages other than the default local, ci are shown):');
  assert.ok(start >= 0, text);
  assert.deepEqual(text.slice(start).split('\n').slice(1, 5), [
    '- lint [format, lint] (commit, local, ci): `make lint`',
    '- test [unit-tests]: `npm test` (in cli)',
    '- api-break [publish] (ci): `just api-check` advisory: needs a published baseline first',
    '- make ci: `make ci`',
  ]);
});

// A git repo whose main holds .baton/config.json as `config`, with a linked worktree `feat`, for
// black-box `baton context` runs. Git and the CLI are isolated from the user's git config.
async function contextRepo(t, config) {
  const { spawnSync } = await import('node:child_process');
  const { realpathSync, rmSync } = await import('node:fs');
  const cli = new URL('../baton.mjs', import.meta.url).pathname;
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'baton-ctx-wt-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@t',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@t',
  };
  const git = (cwd, ...args) => assert.equal(spawnSync('git', args, { cwd, env }).status, 0, `git ${args.join(' ')}`);
  const root = join(dir, 'acme');
  mkdirSync(join(root, '.baton'), { recursive: true });
  git(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify(config));
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'init');
  const wt = join(dir, 'acme-worktrees/feat');
  git(root, 'worktree', 'add', '-q', '-b', 'feat', wt);
  const context = (cwd) => spawnSync(process.execPath, [cli, 'context'], { cwd, env, encoding: 'utf8' }).stdout;
  return { root, wt, context };
}

test('context in a linked worktree points at the files of that worktree', async (t) => {
  const { wt, context } = await contextRepo(t, {
    conventions: ['docs/conventions.md'],
    workflow: { phases: ['design', 'implement'], custom: { design: 'docs/design.md' } },
  });
  // Files that exist only on the branch.
  mkdirSync(join(wt, 'docs'));
  writeFileSync(join(wt, 'docs/conventions.md'), '# conventions');
  writeFileSync(join(wt, 'docs/common-issues.md'), '# issues');
  writeFileSync(join(wt, 'package.json'), JSON.stringify({ dependencies: { react: '19' } }));
  const text = context(wt);
  assert.ok(text.includes(`- ${join(wt, 'docs/conventions.md')}`), text);
  assert.ok(text.includes(`Check before coding: ${join(wt, 'docs/common-issues.md')}`), text);
  assert.ok(text.includes(`follow ${join(wt, 'docs/design.md')}`), text);
  assert.match(text, /Detected but not enabled: .*react/);
});

test('context run inside the .git directory still reads the config', async (t) => {
  const { root, context } = await contextRepo(t, { project: 'acme-project' });
  const text = context(join(root, '.git'));
  assert.match(text, /Project: acme-project\./);
});
