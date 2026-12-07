import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const cli = new URL('../baton.mjs', import.meta.url).pathname;
const pluginRoot = resolve(dirname(cli), '..');
// Isolated from the user's git config (signing, hooks), with a fixed identity and no CI.
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
  GH_TOKEN: '',
};
delete env.CI;
delete env.CLAUDE_CODE_REMOTE;

const REACT = JSON.stringify({ dependencies: { react: '19' } });
const PRESET_LINE = 'No recorded preset for stack react: baton:spec and baton:init run the decision brief (templates/decision-brief.md) first.';

/** A git repo holding `files` and a .baton/config.json with `config`. */
function repo(t, config, files = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'baton-context-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: root, env }).status, 0);
  mkdirSync(join(root, '.baton'));
  writeFileSync(join(root, '.baton/config.json'), JSON.stringify(config));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const baton = (root, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, env, encoding: 'utf8' });

function contextLines(root) {
  const res = baton(root, 'context');
  assert.equal(res.status, 0, res.stderr);
  return res.stdout.split('\n');
}

test('context prints the recorded kind line', (t) => {
  const root = repo(t, { stacks: ['react'], deployables: [{ path: '.', kind: 'web-app' }] }, { 'package.json': REACT });
  const lines = contextLines(root);
  const kind = `Kind: web-app (path: .). Read its profile with the stack guides: ${pluginRoot}/kinds/web-app.md`;
  assert.equal(lines[lines.indexOf(PRESET_LINE) + 1], kind, lines.join('\n'));
  assert.ok(!lines.some((l) => l.startsWith('No recorded kind')), lines.join('\n'));
});

test('context opens a block for the kind line without preset lines', (t) => {
  const root = repo(t, { stacks: [], deployables: [{ path: '.', kind: 'web-app' }] }, { 'package.json': REACT });
  const lines = contextLines(root);
  const at = lines.findIndex((l) => l.startsWith('Kind: web-app'));
  assert.ok(at > 0, lines.join('\n'));
  assert.equal(lines[at - 1], '', lines.join('\n'));
});

test('context prints the trigger line when deployables is absent', (t) => {
  const root = repo(t, { stacks: ['react'] }, { 'package.json': REACT });
  const lines = contextLines(root);
  const trigger =
    'No recorded kind (detected web-app: react found): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).';
  assert.equal(lines[lines.indexOf(PRESET_LINE) + 1], trigger, lines.join('\n'));
});

test('context prints nothing for an empty deployables', (t) => {
  const root = repo(t, { stacks: ['react'], deployables: [] }, { 'package.json': REACT });
  const text = contextLines(root).join('\n');
  assert.ok(text.includes(PRESET_LINE), text);
  assert.ok(!text.includes('Kind:'), text);
  assert.ok(!text.includes('No recorded kind'), text);
});

test("doctor flags a deployables path that isn't a directory", (t) => {
  const root = repo(t, { stacks: ['react'], deployables: [{ path: 'missing', kind: 'web-app' }] }, { 'package.json': REACT });
  const res = baton(root, 'doctor', '--json');
  assert.ok(res.stdout.trim(), res.stderr);
  assert.deepEqual(
    JSON.parse(res.stdout).filter((f) => f.kind === 'deployables'),
    [{ kind: 'deployables', message: "deployables[0].path 'missing' is not a directory in this repo" }],
  );
});

const OUTSIDE = 'Package directories outside every recorded deployable:';
const TWO = [
  { path: 'apps/web', kind: 'web-app' },
  { path: 'apps/api', kind: 'node-service' },
];
const PKG = '{"name":"x"}';

test('baton context prints the kind and outside lines for two deployables', (t) => {
  const root = repo(t, { stacks: [], deployables: TWO }, { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG, 'packages/x/package.json': PKG });
  const lines = contextLines(root);
  const at = lines.findIndex((l) => l.startsWith('Kind: web-app'));
  assert.equal(lines[at], `Kind: web-app (path: apps/web). Read its profile with the stack guides: ${pluginRoot}/kinds/web-app.md`);
  assert.equal(lines[at + 1], `Kind: node-service (path: apps/api). Read its profile with the stack guides: ${pluginRoot}/kinds/node-service.md`);
  assert.equal(lines[at + 2], `${OUTSIDE} packages/x. baton:spec records them with the decision brief (templates/decision-brief.md).`);
});

test('context lists five outside directories and counts the rest', (t) => {
  const files = { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG };
  for (const d of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) files[`${d}/package.json`] = PKG;
  const text = contextLines(repo(t, { stacks: [], deployables: TWO }, files)).join('\n');
  assert.ok(text.includes(`${OUTSIDE} a, b, c, d, e and 2 more. baton:spec records`), text);
});

test('context JSON-quotes an outside directory with a space, and prints no outside line for []', (t) => {
  const files = { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG, 'my dir/package.json': PKG };
  const text = contextLines(repo(t, { stacks: [], deployables: TWO }, files)).join('\n');
  assert.ok(text.includes(`${OUTSIDE} "my dir". baton:spec`), text);
  const none = contextLines(repo(t, { stacks: [], deployables: [] }, files)).join('\n');
  assert.ok(!none.includes('Kind:') && !none.includes(OUTSIDE), none);
});

test('context still prints when a package directory root cannot be read', (t) => {
  const files = { 'apps/web/package.json': PKG, 'apps/api/package.json': PKG, services: 'a file, not a directory' };
  const lines = contextLines(repo(t, { stacks: [], deployables: TWO }, files));
  assert.ok(
    lines.some((l) => l.startsWith('Kind: web-app')),
    lines.join('\n'),
  );
  assert.ok(!lines.some((l) => l.startsWith(OUTSIDE)), lines.join('\n'));
});
