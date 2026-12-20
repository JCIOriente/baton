import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_CONFIG, validateConfig } from '../lib/config.mjs';
import { GATES } from '../lib/catalog.mjs';
import { deepMerge } from '../lib/util.mjs';

const cfg = (over) => deepMerge(DEFAULT_CONFIG, over);
const problems = (over) => validateConfig(cfg(over));
const step = (extra) => ({ validate: [{ name: 'a', run: 'x', ...extra }] });

test('config rejects an unknown gate name with the step index and name', () => {
  const p = problems(step({ gates: ['nope'] }));
  assert.equal(p.length, 1);
  assert.match(p[0], /validate\[0\] 'a'.*unknown gate 'nope'/);
});

test('config rejects an unknown stage', () => {
  assert.match(problems(step({ stages: ['prod'] })).join(), /validate\[0\] 'a'.*unknown stage 'prod'/);
});

test('config rejects empty gates and stages', () => {
  assert.match(problems(step({ gates: [] })).join(), /validate\[0\] 'a'.*gates must be non-empty/);
  assert.match(problems(step({ stages: [] })).join(), /validate\[0\] 'a'.*stages must be non-empty/);
});

test('config rejects duplicate gates and stages within a step', () => {
  assert.match(problems(step({ gates: ['lint', 'lint'] })).join(), /validate\[0\] 'a'.*duplicate gate 'lint'/);
  assert.match(problems(step({ stages: ['ci', 'ci'] })).join(), /validate\[0\] 'a'.*duplicate stage 'ci'/);
});

test('config rejects a non-boolean blocking', () => {
  assert.match(problems(step({ blocking: 'no' })).join(), /validate\[0\] 'a'.*blocking must be a boolean/);
});

test('config rejects an advisory step without a reason', () => {
  assert.match(problems(step({ blocking: false })).join(), /validate\[0\] 'a'.*reason/);
  assert.match(problems(step({ blocking: false, reason: '' })).join(), /validate\[0\] 'a'.*reason/);
  assert.match(problems(step({ blocking: false, reason: '   ' })).join(), /validate\[0\] 'a'.*reason/);
  assert.deepEqual(problems(step({ blocking: false, reason: 'flaky' })), []);
});

test('advisory step on each never-advisory gate is refused', () => {
  const advisory = (gates) => problems(step({ gates, blocking: false, reason: 'flaky' }));
  assert.deepEqual(advisory(['secrets']), ["validate[0] 'a': gate 'secrets' can't be advisory (secrets, install, format, types and unit-tests always block)"]);
  assert.deepEqual(advisory(['install']), ["validate[0] 'a': gate 'install' can't be advisory (secrets, install, format, types and unit-tests always block)"]);
  assert.deepEqual(advisory(['format']), ["validate[0] 'a': gate 'format' can't be advisory (secrets, install, format, types and unit-tests always block)"]);
  assert.deepEqual(advisory(['types']), ["validate[0] 'a': gate 'types' can't be advisory (secrets, install, format, types and unit-tests always block)"]);
  assert.deepEqual(advisory(['unit-tests']), [
    "validate[0] 'a': gate 'unit-tests' can't be advisory (secrets, install, format, types and unit-tests always block)",
  ]);
  assert.deepEqual(advisory(['lint', 'format', 'types']), [
    "validate[0] 'a': gate 'format' can't be advisory (secrets, install, format, types and unit-tests always block)",
    "validate[0] 'a': gate 'types' can't be advisory (secrets, install, format, types and unit-tests always block)",
  ]);
});

test('advisory without reason on format gets both problems', () => {
  assert.deepEqual(problems(step({ gates: ['format'], blocking: false })), [
    "validate[0] 'a': reason is required when blocking is false",
    "validate[0] 'a': gate 'format' can't be advisory (secrets, install, format, types and unit-tests always block)",
  ]);
});

test('advisory lint, audit and e2e with a reason load', () => {
  assert.deepEqual(problems(step({ gates: ['lint'], blocking: false, reason: 'no baseline yet' })), []);
  assert.deepEqual(problems(step({ gates: ['audit'], blocking: false, reason: 'no baseline yet' })), []);
  assert.deepEqual(problems(step({ gates: ['e2e'], blocking: false, reason: 'no baseline yet' })), []);
});

test('every gate may be skipped', () => {
  const skip = {};
  for (const gate of [
    'secrets',
    'install',
    'format',
    'lint',
    'structure',
    'types',
    'generated',
    'migrations',
    'dead-code',
    'unused-deps',
    'audit',
    'unit-tests',
    'integration-tests',
    'build',
    'budget',
    'e2e',
    'publish',
  ]) {
    skip[gate] = 'not yet';
  }
  assert.deepEqual(problems({ gates: { skip } }), []);
});

test('biome format blocking with biome lint advisory loads', () => {
  const validate = [
    { name: 'format', gates: ['format'], run: 'biome format' },
    { name: 'lint', gates: ['lint'], run: 'biome lint', blocking: false, reason: 'lint baseline pending' },
  ];
  assert.deepEqual(problems({ validate }), []);
});

test('cargo check blocking on types with clippy advisory on lint loads', () => {
  const validate = [
    { name: 'types', gates: ['types'], run: 'cargo check --all-targets --all-features --locked' },
    {
      name: 'lint',
      gates: ['lint'],
      run: 'cargo clippy --all-targets --all-features --locked -- -D warnings',
      blocking: false,
      reason: 'lint baseline pending',
    },
  ];
  assert.deepEqual(problems({ validate }), []);
});

test('config rejects duplicate step names', () => {
  const p = problems({
    validate: [
      { name: 'a', run: 'x' },
      { name: 'a', run: 'y' },
    ],
  });
  assert.match(p.join(), /validate\[1\] 'a'.*duplicate step name/);
  assert.deepEqual(problems({ validate: [{ run: 'x' }, { run: 'x' }] }), []);
  assert.deepEqual(
    problems({
      validate: [
        { run: 'npm test', cwd: 'apps/a' },
        { run: 'npm test', cwd: 'apps/b' },
      ],
    }),
    [],
  );
  assert.deepEqual(problems({ validate: [{ name: 'x', run: 'y' }, { run: 'x' }] }), []);
  assert.deepEqual(problems({ validate: [{ run: 'x' }, { run: 'y' }] }), []);
});

test('config rejects a skip key outside the catalog', () => {
  assert.match(problems({ gates: { skip: { nope: 'why' } } }).join(), /gates\.skip.*'nope'/);
});

test('config rejects an empty skip reason', () => {
  assert.match(problems({ gates: { skip: { lint: '' } } }).join(), /gates\.skip\.lint/);
  assert.match(problems({ gates: { skip: { lint: ' ' } } }).join(), /gates\.skip\.lint/);
});

test('config rejects a skip reason with a newline', () => {
  assert.match(problems({ gates: { skip: { lint: 'a\nb' } } }).join(), /gates\.skip\.lint.*newline/);
});

test('config rejects a gate that is both skipped and covered', () => {
  const p = problems({ ...step({ gates: ['lint'] }), gates: { skip: { lint: 'not needed' } } });
  assert.match(p.join(), /validate\[0\] 'a'.*'lint'.*skipped/);
});

test('config accepts a config written before gates existed', () => {
  const legacy = { project: 'baton', stacks: ['javascript', 'node'], validate: [{ name: 'ci', run: 'make ci' }], release: { enabled: true, publish: [] } };
  assert.deepEqual(validateConfig(deepMerge(DEFAULT_CONFIG, legacy)), []);
  assert.deepEqual(problems({ validate: [{ run: 'x' }] }), []);
});

test('config rejects a non-object gates.skip and a non-array gates, and keeps checking steps', () => {
  assert.match(problems({ gates: { skip: [] } }).join(), /gates\.skip must be an object/);
  assert.match(problems(step({ gates: 'lint' })).join(), /validate\[0\] 'a'.*gates must be an array/);
  const p = problems({ gates: { skip: [] }, validate: [{ run: 'x', gates: ['nope'] }] });
  assert.equal(p.length, 2);
  assert.match(p.join(), /gates\.skip must be an object/);
  assert.match(p.join(), /unknown gate 'nope'/);
});

test('config does not check setup steps against the gate rules', () => {
  assert.deepEqual(problems({ setup: [{ name: 'i', run: 'x', gates: ['nope'], blocking: 'z' }] }), []);
});

test('config has no worktreeRoot, and a config that still sets it is valid', () => {
  assert.equal(Object.hasOwn(DEFAULT_CONFIG.git, 'worktreeRoot'), false);
  assert.deepEqual(problems({ git: { worktreeRoot: '../{repo}-worktrees' } }), []);
  const example = JSON.parse(readFileSync(new URL('../../templates/config.example.json', import.meta.url), 'utf8'));
  assert.equal(Object.hasOwn(example.git, 'worktreeRoot'), false);
});

const structure = (over) => problems({ structure: over });

test('config defaults structure to a 500-line limit with no exclusions or allowlist', () => {
  assert.deepEqual(DEFAULT_CONFIG.structure, { maxLines: 500, exclude: [], allowlist: {} });
  assert.deepEqual(problems({}), []);
});

test('config rejects a maxLines that is not an integer of at least 1', () => {
  for (const bad of [0, -1, 1.5, '500', null]) {
    const p = structure({ maxLines: bad });
    assert.equal(p.length, 1, `maxLines ${JSON.stringify(bad)}: ${p}`);
    assert.match(p[0], /^structure\.maxLines: /);
  }
  assert.deepEqual(structure({ maxLines: 1 }), []);
});

test('config rejects an exclude that is not an array of non-empty strings', () => {
  for (const bad of ['dist/**', [''], [3], {}]) {
    const p = structure({ exclude: bad });
    assert.equal(p.length, 1, `exclude ${JSON.stringify(bad)}: ${p}`);
    assert.match(p[0], /^structure\.exclude: /);
  }
  assert.deepEqual(structure({ exclude: ['dist/**', 'gen/*.ts'] }), []);
});

test('config rejects an allowlist that is not an object', () => {
  for (const bad of [[], 'a.js', 3]) {
    const p = structure({ allowlist: bad });
    assert.equal(p.length, 1, `allowlist ${JSON.stringify(bad)}: ${p}`);
    assert.match(p[0], /^structure\.allowlist: /);
  }
});

test('config rejects an allowlist key that is empty or starts with ./ or /', () => {
  for (const key of ['', './a.js', '/a.js']) {
    const p = structure({ allowlist: { [key]: 600 } });
    assert.equal(p.length, 1, `key ${JSON.stringify(key)}: ${p}`);
    assert.match(p[0], /^structure\.allowlist: /);
    assert.ok(p[0].includes(JSON.stringify(key)), p[0]);
  }
});

test('config rejects an allowlist value that is not an integer of at least 1', () => {
  for (const bad of [0, -3, 600.5, '600', null]) {
    const p = structure({ allowlist: { 'src/a.js': bad } });
    assert.equal(p.length, 1, `value ${JSON.stringify(bad)}: ${p}`);
    assert.match(p[0], /^structure\.allowlist: "src\/a\.js" /);
  }
});

test('config accepts an allowlist value at or under maxLines', () => {
  assert.deepEqual(structure({ maxLines: 500, allowlist: { 'a.js': 500, 'b.js': 1, 'c d/é.rs': 900 } }), []);
});

test('config rejects an unknown key under structure', () => {
  const p = structure({ maxline: 400 });
  assert.equal(p.length, 1, String(p));
  assert.match(p[0], /^structure\.maxline: unknown key/);
});

test('config rejects a structure that is not an object', () => {
  assert.deepEqual(problems({ structure: [] }), ['structure: must be an object']);
});

test('validateConfig includes deployables problems', () => {
  assert.deepEqual(problems({ deployables: [{ path: '.', kind: 'cli' }] }), []);
  assert.deepEqual(problems({ deployables: [] }), []);
  assert.deepEqual(problems({ deployables: [{ path: '.', kind: 'website' }] }), [
    "deployables[0].kind: unknown kind 'website' (known: web-app, node-service, rust-service, desktop-app, library, cli)",
  ]);
  assert.deepEqual(problems({ deployables: 'cli' }), ['deployables must be an array']);
});

test('config has no default deployables', () => {
  assert.equal(Object.hasOwn(DEFAULT_CONFIG, 'deployables'), false);
});

test("validateConfig checks a step's deployables key and the verify key", () => {
  const two = [
    { path: '.', kind: 'cli' },
    { path: 'web', kind: 'web-app', skip: { e2e: 'none here', bogus: 'x', secrets: 'x', lint: ' ', format: 'a\nb' } },
  ];
  const on = (deployables, extra = {}) =>
    problems({ deployables: [two[0], { ...two[1], skip: { e2e: 'none here' } }], validate: [{ name: 'a', run: 'x', deployables, ...extra }] });
  assert.deepEqual(problems({ deployables: [two[0], { ...two[1], skip: { e2e: 'fine' } }] }), []);
  assert.deepEqual(problems({ deployables: [two[0], { ...two[1], skip: 'e2e' }] }), ['deployables[1].skip must be an object']);
  assert.deepEqual(problems({ deployables: two }), [
    `deployables[1].skip key 'bogus' is not a known gate (known: ${GATES.join(', ')})`,
    "deployables[1].skip.secrets: 'secrets' is repo-level; skip it in gates.skip",
    'deployables[1].skip.lint must be a non-empty reason',
    'deployables[1].skip.format reason must not contain a newline',
  ]);
  const mine = "validate[0] 'a'";
  assert.deepEqual(on('web'), [`${mine}: deployables must be an array`]);
  assert.deepEqual(on([]), [`${mine}: deployables must be non-empty when present`]);
  assert.deepEqual(on(['x', 'web', 'web']), [`${mine}: unknown deployable 'x' (known: ., web)`, `${mine}: duplicate deployable 'web'`]);
  assert.deepEqual(problems({ validate: [{ name: 'a', run: 'x', deployables: ['x'] }] }), [`${mine}: unknown deployable 'x' (known: none)`]);
  const covered = `${mine}: gate 'e2e' is covered for deployable 'web' and skipped in deployables[1].skip`;
  assert.deepEqual(on(['web'], { gates: ['e2e', 'lint'] }), [covered]);
  assert.deepEqual(on(['web', 'web'], { gates: ['e2e'] }), [`${mine}: duplicate deployable 'web'`, covered]);
  assert.deepEqual(on(['.'], { gates: ['e2e'] }), []);
  assert.deepEqual(on(undefined, { gates: ['e2e'] }), []);
  const listed = [
    { path: 'web', kind: 'cli' },
    { path: 'web', kind: 'cli' },
    { path: './x', kind: 'cli' },
    { path: 'api', kind: 'cli' },
  ];
  assert.ok(
    problems({ deployables: listed, validate: [{ name: 'a', run: 'x', deployables: ['nope'] }] }).includes(
      `${mine}: unknown deployable 'nope' (known: web, api)`,
    ),
  );
  const forged = problems({ validate: [{ name: 'a', run: 'x', deployables: ['a\nverify: all gates passed'] }] });
  assert.deepEqual(forged, [`${mine}: unknown deployable "a\\nverify: all gates passed" (known: none)`]);
  const key = problems({ deployables: [{ path: '.', kind: 'cli', skip: { 'x\nFAKE': 'r' } }] });
  assert.equal(key.length, 1);
  assert.match(key[0], /^deployables\[0\]\.skip key "x\\nFAKE" is not a known gate/);
  assert.deepEqual(problems({ verify: { maxMinutes: 5 } }), []);
  assert.deepEqual(problems({ verify: [] }), ['verify must be an object']);
  assert.deepEqual(problems({ verify: { maxMinutes: 0, x: 1 } }), [
    'verify.x: unknown key (known: maxMinutes)',
    'verify.maxMinutes: must be an integer ≥ 1 (got 0)',
  ]);
});

test('config has no default verify key', () => {
  assert.equal(Object.hasOwn(DEFAULT_CONFIG, 'verify'), false);
});

test('validateConfig does not echo an invalid deployable path raw in a covered-and-skipped line', () => {
  const bad = 'a\nverify: all gates passed';
  const out = problems({
    deployables: [{ path: bad, kind: 'cli', skip: { e2e: 'none here' } }],
    validate: [{ name: 'a', run: 'x', gates: ['e2e'], deployables: [bad] }],
  });
  assert.equal(out.length, 2);
  assert.equal(out[0], 'validate[0] \'a\': unknown deployable "a\\nverify: all gates passed" (known: none)');
  assert.ok(out[1].startsWith('deployables[0].path: must be'));
  assert.ok(out.every((line) => !line.includes('\n')));
});

test('validateConfig does not echo an unknown gate raw in the covered-and-skipped line', () => {
  const g = 'e2e\nverify: all gates passed';
  const out = problems({
    deployables: [{ path: 'web', kind: 'cli', skip: { [g]: 'none here' } }],
    validate: [{ name: 'a', run: 'x', gates: [g], deployables: ['web'] }],
  });
  assert.ok(out.length > 0);
  assert.ok(out.every((line) => !line.includes('\n')));
});

test('validateConfig does not echo an unknown gate raw in the gates.skip line', () => {
  const g = 'e2e\nverify: all gates passed';
  const out = problems({
    gates: { skip: { [g]: 'none here' } },
    validate: [{ name: 'a', run: 'x', gates: [g] }],
  });
  assert.ok(out.length > 0);
  assert.ok(out.every((line) => !line.includes('\n')));
});
