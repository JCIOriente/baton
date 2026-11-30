import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG, validateConfig } from '../lib/config.mjs';
import { buildContext } from '../lib/context.mjs';
import { deepMerge } from '../lib/util.mjs';

const cfg = (over) => deepMerge(DEFAULT_CONFIG, over);
const problems = (over) => validateConfig(cfg(over));
const web = (over = {}) => ({ choices: { ui: 'react' }, platforms: ['safari >= 16.4'], adr: 'docs/adr/0005-web.md', ...over });
const custom = (over = {}) => ({ stacks: ['node'], choices: { runtime: 'node' }, adr: 'docs/adr/0006-cli.md', ...over });

function only(over, pattern) {
  const p = problems(over);
  assert.equal(p.length, 1, `${JSON.stringify(over)}: ${p.join(' | ')}`);
  assert.match(p[0], pattern);
}

function context(t, over, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'baton-presets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body);
  return buildContext({ root, found: true, config: cfg(over) }, { pluginRoot: '/p', cwd: root }).split('\n');
}

const HEADER = 'Recorded choices (a change is a new brief and ADR):';
const trigger = (stack) => `No recorded preset for stack ${stack}: baton:spec and baton:init run the decision brief (templates/decision-brief.md) first.`;

test('presets entry without adr is rejected', () => {
  only({ presets: { 'web-frontend': web({ adr: undefined }) } }, /^presets\.web-frontend\.adr: /);
  only({ presets: { 'web-frontend': web({ adr: '' }) } }, /^presets\.web-frontend\.adr: /);
  only({ presets: { 'web-frontend': web({ adr: 7 }) } }, /^presets\.web-frontend\.adr: /);
  assert.deepEqual(problems({ presets: { 'web-frontend': web() } }), []);
});

test('web-frontend without platforms is rejected', () => {
  only({ presets: { 'web-frontend': web({ platforms: undefined }) } }, /^presets\.web-frontend\.platforms: /);
  only({ presets: { 'web-frontend': web({ platforms: 'safari' }) } }, /^presets\.web-frontend\.platforms: /);
  only({ presets: { 'web-frontend': web({ platforms: [''] }) } }, /^presets\.web-frontend\.platforms: /);
  assert.deepEqual(problems({ presets: { 'node-service': web({ platforms: undefined }) } }), []);
});

test('custom preset without stacks is rejected', () => {
  only({ presets: { cli: custom({ stacks: undefined }) } }, /^presets\.cli\.stacks: /);
  only({ presets: { cli: custom({ stacks: [] }) } }, /^presets\.cli\.stacks: /);
  assert.deepEqual(problems({ presets: { cli: custom() } }), []);
});

test('custom preset with an unknown stack is rejected', () => {
  only({ presets: { cli: custom({ stacks: ['node', 'cobol'] }) } }, /^presets\.cli\.stacks: .*'cobol'/);
  only({ presets: { 'rust-service': web({ stacks: ['nope'] }) } }, /^presets\.rust-service\.stacks: .*'nope'/);
});

test('empty choices is rejected', () => {
  only({ presets: { cli: custom({ choices: {} }) } }, /^presets\.cli\.choices: /);
  only({ presets: { cli: custom({ choices: undefined }) } }, /^presets\.cli\.choices: /);
  only({ presets: { cli: custom({ choices: ['node'] }) } }, /^presets\.cli\.choices: /);
  only({ presets: { cli: custom({ choices: { runtime: '' } }) } }, /^presets\.cli\.choices\.runtime: /);
  only({ presets: { cli: custom({ choices: { runtime: 3 } }) } }, /^presets\.cli\.choices\.runtime: /);
});

test('non-kebab preset name and concern key are rejected', () => {
  only({ presets: { Web_Frontend: custom() } }, /^presets\."Web_Frontend": .*kebab-case/);
  only({ presets: { cli: custom({ choices: { serverState: 'x' } }) } }, /^presets\.cli\.choices\."serverState": .*kebab-case/);
  only({ tools: { 'ts-': 'x' } }, /^tools\."ts-": .*kebab-case/);
  assert.deepEqual(problems({ presets: { 'my-cli-2': custom({ choices: { 'server-state': 'x' } }) } }), []);
});

test('control character in any string is rejected (name, key, value, platform, adr, tools, ci reason)', () => {
  only({ presets: { 'cli\n': custom() } }, /^presets\."cli\\n": /);
  only({ presets: { cli: custom({ choices: { 'run\ttime': 'node' } }) } }, /^presets\.cli\.choices\."run\\ttime": /);
  only({ presets: { cli: custom({ choices: { runtime: 'node\n- CI: none' } }) } }, /^presets\.cli\.choices\.runtime: .*control/);
  only({ presets: { 'web-frontend': web({ platforms: ['safari\u0000'] }) } }, /^presets\.web-frontend\.platforms: .*control/);
  only({ presets: { cli: custom({ adr: 'docs/a\u007f.md' }) } }, /^presets\.cli\.adr: .*control/);
  only({ tools: { 'ts-lint': 'eslint\r' } }, /^tools\.ts-lint: .*control/);
  only({ ci: { enabled: false, reason: 'no\u001b[31m runner' } }, /^ci\.reason: .*control/);
});

test('unknown field in a preset entry or ci is rejected', () => {
  only({ presets: { cli: custom({ version: '19' }) } }, /^presets\.cli\.version: unknown field/);
  only({ ci: { enabled: true, provider: 'github' } }, /^ci\.provider: unknown field/);
});

test('ci.enabled false without reason is rejected', () => {
  only({ ci: { enabled: false } }, /^ci\.reason: /);
  only({ ci: { enabled: false, reason: '  ' } }, /^ci\.reason: /);
  assert.deepEqual(problems({ ci: { enabled: false, reason: 'no runner yet' } }), []);
  assert.deepEqual(problems({ ci: { enabled: true } }), []);
});

test('ci without enabled is rejected', () => {
  only({ ci: {} }, /^ci\.enabled: /);
  only({ ci: { enabled: 'yes' } }, /^ci\.enabled: /);
  only({ ci: true }, /^ci: must be an object/);
});

test('tools with a non-string value is rejected', () => {
  only({ tools: { 'ts-lint': 1 } }, /^tools\.ts-lint: /);
  only({ tools: { 'ts-lint': '' } }, /^tools\.ts-lint: /);
  only({ tools: ['eslint'] }, /^tools: must be an object/);
  assert.deepEqual(problems({ tools: { 'ts-lint': 'eslint', 'package-manager': 'pnpm' } }), []);
});

test('presets that is not an object is rejected', () => {
  for (const bad of [[], 'web-frontend', null, 3]) only({ presets: bad }, /^presets: must be an object/);
  only({ presets: { cli: 'node' } }, /^presets\.cli: must be an object/);
});

test('config without the keys is unchanged', (t) => {
  assert.deepEqual(problems({ stacks: ['typescript', 'javascript'] }), []);
  const lines = context(t, { stacks: ['typescript', 'javascript'] });
  assert.deepEqual(
    lines.filter((l) => l.startsWith('Recorded choices') || l.startsWith('No recorded preset')),
    [],
  );
  // No preset line means no blank separator either: the text is the same as before the keys existed.
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i] !== '' || lines[i - 1] !== '', `double blank at ${i}: ${lines.join('\n')}`);
  assert.notEqual(lines.at(-2), '', lines.join('\n'));
});

test('empty presets or tools map prints nothing', (t) => {
  assert.deepEqual(problems({ presets: {}, tools: {} }), []);
  const empty = context(t, { stacks: ['typescript'], presets: {}, tools: {} });
  assert.ok(!empty.includes(HEADER), empty.join('\n'));
  assert.ok(!empty.some((l) => l.startsWith('- tools:')), empty.join('\n'));
  const unrooted = (lines) => lines.filter((l) => !l.startsWith('Project: '));
  assert.deepEqual(unrooted(empty), unrooted(context(t, { stacks: ['typescript'] })));
  const withCi = context(t, { tools: {}, ci: { enabled: true } });
  const at = withCi.indexOf(HEADER);
  assert.deepEqual(withCi.slice(at, at + 3), [HEADER, '- CI: enabled', '</baton>']);
});

test('templates/config.example.json records the three keys and still validates', () => {
  const example = JSON.parse(readFileSync(new URL('../../templates/config.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateConfig(cfg(example)), []);
  assert.ok(Object.hasOwn(example.presets, 'web-frontend'));
  assert.ok(Object.hasOwn(example, 'tools'));
  assert.ok(Object.hasOwn(example, 'ci'));
});

test('context prints a known preset line with guide, platforms and ADR', (t) => {
  const lines = context(t, {
    stacks: ['react'],
    presets: { 'web-frontend': { choices: { ui: 'react', bundler: 'vite' }, platforms: ['safari >= 16.4', 'chrome >= 111'], adr: 'docs/adr/0005-web.md' } },
    ci: { enabled: true },
  });
  const at = lines.indexOf(HEADER);
  assert.ok(at > 0, lines.join('\n'));
  assert.equal(lines[at - 1], '');
  assert.deepEqual(lines.slice(at + 1, at + 3), [
    '- preset web-frontend (stacks/react.md, Preset): ui react, bundler vite; platforms safari >= 16.4, chrome >= 111; ADR docs/adr/0005-web.md',
    '- CI: enabled',
  ]);
  assert.ok(!lines.includes(trigger('react')));
});

test('context prints a custom preset with covers', (t) => {
  const lines = context(t, {
    presets: {
      cli: { stacks: ['javascript', 'node'], choices: { runtime: 'node', 'cli-args': 'parseargs' }, adr: 'docs/specs/gates.md' },
      'rust-service': { choices: { runtime: 'tokio' }, adr: 'docs/adr/0007-rust.md' },
    },
  });
  const at = lines.indexOf(HEADER);
  assert.deepEqual(lines.slice(at + 1, at + 3), [
    '- preset cli (custom, covers javascript, node): runtime node, cli-args parseargs; ADR docs/specs/gates.md',
    '- preset rust-service (stacks/rust.md, Preset): runtime tokio; ADR docs/adr/0007-rust.md',
  ]);
});

test('context prints tools alone and CI none with reason', (t) => {
  const tools = context(t, { tools: { 'ts-format': 'prettier', 'ts-lint': 'eslint' } });
  const at = tools.indexOf(HEADER);
  assert.deepEqual(tools.slice(at, at + 3), [HEADER, '- tools: ts-format prettier, ts-lint eslint', '</baton>']);
  const none = context(t, { ci: { enabled: false, reason: 'no runner yet' } });
  const ci = none.indexOf(HEADER);
  assert.deepEqual(none.slice(ci, ci + 3), [HEADER, '- CI: none (no runner yet)', '</baton>']);
});

test('unrecorded react prints the trigger line; a covering custom preset removes it', (t) => {
  const bare = context(t, { stacks: ['typescript', 'react'] });
  assert.equal(bare.filter((l) => l === trigger('react')).length, 1, bare.join('\n'));
  assert.ok(!bare.includes(HEADER));
  const covered = context(t, { stacks: ['typescript', 'react'], presets: { 'desk-ui': custom({ stacks: ['react'] }) } });
  assert.ok(!covered.includes(trigger('react')), covered.join('\n'));
});

test('javascript alone prints no trigger line', (t) => {
  const lines = context(t, { stacks: ['javascript', 'typescript', 'rust-tokio-postgres'] });
  assert.deepEqual(
    lines.filter((l) => l.startsWith('No recorded preset')),
    [],
  );
});

// The trigger is for enabled stacks only (Goal 4: a config without a preset stack prints as
// before), so a detected stack that isn't enabled sits beside an enabled one's trigger line.
test("enabled react's trigger line prints after the Detected line of a detected-only node", (t) => {
  const lines = context(t, { stacks: ['typescript', 'react'] }, { 'package.json': JSON.stringify({ dependencies: { react: '19', express: '5' } }) });
  const detected = lines.findIndex((l) => /^Detected but not enabled: .*\bnode\b/.test(l));
  const at = lines.indexOf(trigger('react'));
  assert.ok(detected > 0 && at > detected, lines.join('\n'));
  assert.equal(lines.includes(trigger('node')), false, lines.join('\n'));
});

test('a detected-only react that is not enabled prints no trigger line', (t) => {
  const lines = context(t, { stacks: ['typescript'] }, { 'package.json': JSON.stringify({ dependencies: { react: '19' } }) });
  assert.ok(
    lines.some((l) => /^Detected but not enabled: .*\breact\b/.test(l)),
    lines.join('\n'),
  );
  assert.equal(lines.includes(trigger('react')), false, lines.join('\n'));
});

test("one covered stack leaves the other's trigger line", (t) => {
  const lines = context(t, { stacks: ['rust', 'node', 'react'], presets: { 'web-frontend': web() } });
  assert.deepEqual(
    lines.filter((l) => l.startsWith('No recorded preset')),
    [trigger('rust'), trigger('node')],
  );
  const at = lines.indexOf(HEADER);
  assert.ok(at > 0 && lines.indexOf(trigger('rust')) > at, lines.join('\n'));
});
