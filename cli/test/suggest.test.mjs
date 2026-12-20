import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applicableGates } from '../lib/catalog.mjs';
import { DEFAULT_CONFIG, validateConfig } from '../lib/config.mjs';
import { detectStacks } from '../lib/detect.mjs';
import { normalizeStep, orderFindings } from '../lib/gates.mjs';
import { suggestFor, suggestValidate, YARN_CLASSIC_NOTE } from '../lib/suggest.mjs';
import { deepMerge } from '../lib/util.mjs';

const repo = (files = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'suggest-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
};
const pkg = (deps = {}, extra = {}) => JSON.stringify({ name: 'app', dependencies: deps, ...extra });
const CARGO = '[package]\nname = "app"\nversion = "0.1.0"\n';
const gatesOf = (root, config) => applicableGates({ root, config }).map((g) => g.gate);
const all = (root, config, packageManager = null) => suggestFor(gatesOf(root, config), { root, config, packageManager });

const SECRETS = { name: 'secrets', gates: ['secrets'], run: 'gitleaks git --no-banner --redact --log-opts="origin/main..HEAD"' };
const STRUCTURE = { name: 'structure', gates: ['structure'], run: 'baton structure' };
const CLIPPY = 'cargo clippy --all-targets --all-features -- -D warnings';
const YARN_TEXT = "Yarn classic (v1) isn't supported: move to yarn berry (v2+), or add your own step, or skip it in gates.skip with a reason.";
const PM_TEXT = 'Record tools.package-manager first.';

const pnpmReact = () => repo({ 'package.json': pkg({ react: '19.0.0', typescript: '5.0.0' }), 'pnpm-lock.yaml': '' });
const rustRepo = (files = {}) => repo({ 'Cargo.toml': CARGO, ...files });
const mixedRepo = () => repo({ 'Cargo.toml': CARGO, 'web/package.json': pkg({ typescript: '5.0.0' }), 'pnpm-lock.yaml': '' });

const NUTSHELL = [
  SECRETS,
  { name: 'install', gates: ['install'], run: 'pnpm install --frozen-lockfile' },
  { name: 'format', gates: ['format'], run: 'pnpm run format' },
  { name: 'lint', gates: ['lint'], run: 'pnpm run lint' },
  STRUCTURE,
  { name: 'types', gates: ['types'], run: 'pnpm run types' },
  { name: 'unused-deps', gates: ['unused-deps'], run: 'pnpm run unused-deps' },
  { name: 'audit', gates: ['audit'], run: 'pnpm audit --audit-level high' },
  { name: 'tests', gates: ['unit-tests'], run: 'pnpm run tests' },
  { name: 'build', gates: ['build'], run: 'pnpm run build' },
];

const RUST_STEPS = [
  SECRETS,
  { name: 'install', gates: ['install'], run: 'cargo fetch --locked' },
  { name: 'format', gates: ['format'], run: 'cargo fmt --all -- --check' },
  { name: 'lint', gates: ['lint', 'types'], run: CLIPPY },
  STRUCTURE,
  { name: 'unused-deps', gates: ['unused-deps'], run: 'cargo machete' },
  { name: 'audit', gates: ['audit'], run: 'cargo deny check advisories' },
  { name: 'tests', gates: ['unit-tests'], run: 'cargo test --workspace' },
];

test('pnpm TypeScript React repo gives the nutshell list', () => {
  const steps = suggestValidate({ root: pnpmReact(), config: { stacks: ['typescript', 'react'] }, packageManager: 'pnpm' });
  assert.deepEqual(steps, NUTSHELL);
  // The printed JSON keeps the spec's key order.
  assert.equal(JSON.stringify(steps[0]), '{"name":"secrets","gates":["secrets"],"run":"gitleaks git --no-banner --redact --log-opts=\\"origin/main..HEAD\\""}');
});

test('biome for format and lint merges into one lint step', () => {
  const config = { stacks: ['typescript', 'react'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome' } };
  assert.deepEqual(suggestValidate({ root: pnpmReact(), config, packageManager: 'pnpm' }), [
    SECRETS,
    { name: 'install', gates: ['install'], run: 'pnpm install --frozen-lockfile' },
    { name: 'lint', gates: ['format', 'lint'], run: 'pnpm run lint' },
    STRUCTURE,
    { name: 'types', gates: ['types'], run: 'pnpm run types' },
    { name: 'unused-deps', gates: ['unused-deps'], run: 'pnpm run unused-deps' },
    { name: 'audit', gates: ['audit'], run: 'pnpm audit --audit-level high' },
    { name: 'tests', gates: ['unit-tests'], run: 'pnpm run tests' },
    { name: 'build', gates: ['build'], run: 'pnpm run build' },
  ]);
});

test('biome format with eslint lint gives two steps', () => {
  const config = { stacks: ['typescript', 'react'], tools: { 'ts-format': 'biome', 'ts-lint': 'eslint' } };
  assert.deepEqual(suggestValidate({ root: pnpmReact(), config, packageManager: 'pnpm' }), NUTSHELL);
});

test('rust repo without a runner', () => {
  assert.deepEqual(suggestValidate({ root: rustRepo(), config: { stacks: ['rust'] }, packageManager: null }), RUST_STEPS);
});

test('rust-audit cargo-audit', () => {
  const config = { stacks: ['rust'], tools: { 'rust-audit': 'cargo-audit' } };
  assert.deepEqual(suggestFor(['audit'], { root: rustRepo(), config, packageManager: null }).steps, [{ name: 'audit', gates: ['audit'], run: 'cargo audit' }]);
});

test('rust and pnpm repo prefixes names, rust first', () => {
  assert.deepEqual(suggestValidate({ root: mixedRepo(), config: { stacks: ['rust', 'typescript'] }, packageManager: 'pnpm' }), [
    SECRETS,
    { name: 'rust-install', gates: ['install'], run: 'cargo fetch --locked' },
    { name: 'ts-install', gates: ['install'], run: 'pnpm install --frozen-lockfile' },
    { name: 'rust-format', gates: ['format'], run: 'cargo fmt --all -- --check' },
    { name: 'ts-format', gates: ['format'], run: 'pnpm run format' },
    { name: 'rust-lint', gates: ['lint', 'types'], run: CLIPPY },
    { name: 'ts-lint', gates: ['lint'], run: 'pnpm run lint' },
    STRUCTURE,
    { name: 'ts-types', gates: ['types'], run: 'pnpm run types' },
    { name: 'rust-unused-deps', gates: ['unused-deps'], run: 'cargo machete' },
    { name: 'ts-unused-deps', gates: ['unused-deps'], run: 'pnpm run unused-deps' },
    { name: 'rust-audit', gates: ['audit'], run: 'cargo deny check advisories' },
    { name: 'ts-audit', gates: ['audit'], run: 'pnpm audit --audit-level high' },
    { name: 'rust-tests', gates: ['unit-tests'], run: 'cargo test --workspace' },
    { name: 'ts-tests', gates: ['unit-tests'], run: 'pnpm run tests' },
  ]);
});

test('git.baseBranch develop scans origin/develop..HEAD', () => {
  const { steps } = suggestFor(['secrets'], { root: repo(), config: { git: { baseBranch: 'develop' } }, packageManager: null });
  assert.deepEqual(steps, [{ name: 'secrets', gates: ['secrets'], run: 'gitleaks git --no-banner --redact --log-opts="origin/develop..HEAD"' }]);
  const upstream = suggestFor(['secrets'], { root: repo(), config: { git: { remote: 'upstream' } }, packageManager: null });
  assert.equal(upstream.steps[0].run, 'gitleaks git --no-banner --redact --log-opts="upstream/main..HEAD"');
});

test('task-runner just for pnpm and for rust', () => {
  const tools = { 'task-runner': 'just' };
  const ts = suggestFor(['install', 'format', 'lint', 'audit', 'unit-tests'], {
    root: pnpmReact(),
    config: { stacks: ['typescript'], tools },
    packageManager: 'pnpm',
  });
  assert.deepEqual(ts.steps, [
    { name: 'install', gates: ['install'], run: 'pnpm install --frozen-lockfile' },
    { name: 'format', gates: ['format'], run: 'just format' },
    { name: 'lint', gates: ['lint'], run: 'just lint' },
    { name: 'audit', gates: ['audit'], run: 'pnpm audit --audit-level high' },
    { name: 'tests', gates: ['unit-tests'], run: 'just tests' },
  ]);
  const rust = suggestFor(['install', 'format', 'lint', 'types', 'audit', 'unit-tests'], {
    root: rustRepo(),
    config: { stacks: ['rust'], tools },
    packageManager: null,
  });
  assert.deepEqual(rust.steps, [
    { name: 'install', gates: ['install'], run: 'cargo fetch --locked' },
    { name: 'format', gates: ['format'], run: 'just format' },
    { name: 'lint', gates: ['lint', 'types'], run: 'just lint' },
    { name: 'audit', gates: ['audit'], run: 'cargo deny check advisories' },
    { name: 'tests', gates: ['unit-tests'], run: 'just tests' },
  ]);
  // With both ecosystems, each calls its own prefixed recipe.
  const mixed = suggestFor(['format'], { root: mixedRepo(), config: { stacks: ['rust', 'typescript'], tools }, packageManager: 'pnpm' });
  assert.deepEqual(mixed.steps, [
    { name: 'rust-format', gates: ['format'], run: 'just rust-format' },
    { name: 'ts-format', gates: ['format'], run: 'just ts-format' },
  ]);
  const make = suggestFor(['types'], { root: rustRepo(), config: { stacks: ['rust'], tools: { 'task-runner': 'make' } }, packageManager: null });
  assert.deepEqual(make.steps, [{ name: 'types', gates: ['types'], run: 'make types' }]);
  const scripts = suggestFor(['types'], { root: rustRepo(), config: { stacks: ['rust'], tools: { 'task-runner': 'package-scripts' } }, packageManager: null });
  assert.deepEqual(scripts.steps, [{ name: 'types', gates: ['types'], run: 'cargo check --all-targets --all-features --locked' }]);
});

test('e2e stages for ci absent, enabled and disabled', () => {
  const root = pnpmReact();
  const e2e = (ci) => suggestFor(['e2e'], { root, config: { stacks: ['typescript', 'e2e'], ...(ci && { ci }) }, packageManager: 'pnpm' }).steps;
  const inCi = [{ name: 'e2e', gates: ['e2e'], stages: ['ci'], run: 'pnpm run e2e' }];
  assert.deepEqual(e2e(undefined), inCi);
  assert.deepEqual(e2e({ enabled: true }), inCi);
  assert.deepEqual(e2e({ enabled: false, reason: 'no CI yet' }), [{ name: 'e2e', gates: ['e2e'], stages: ['local'], run: 'pnpm run e2e' }]);
  assert.equal(JSON.stringify(e2e(undefined)[0]), '{"name":"e2e","gates":["e2e"],"stages":["ci"],"run":"pnpm run e2e"}');
});

test('release.publish npm gives pack', () => {
  const npm = suggestFor(['publish'], { root: pnpmReact(), config: { release: { enabled: true, publish: ['npm'] } }, packageManager: 'npm' });
  assert.deepEqual(npm.steps, [{ name: 'pack', gates: ['publish'], run: 'npm pack --dry-run' }]);
  const crates = suggestFor(['publish'], {
    root: rustRepo(),
    config: { stacks: ['rust'], release: { enabled: true, publish: ['crates'] } },
    packageManager: null,
  });
  assert.deepEqual(crates.steps, [{ name: 'package', gates: ['publish'], run: 'cargo publish --dry-run' }]);
});

test('yarn berry gives the berry install, the berry audit and yarn run', () => {
  const root = repo({ 'package.json': pkg({ typescript: '5.0.0' }), 'yarn.lock': '', '.yarnrc.yml': 'nodeLinker: node-modules\n' });
  const { packageManager } = detectStacks(root);
  assert.equal(packageManager, 'yarn');
  assert.deepEqual(suggestFor(['install', 'format', 'audit'], { root, config: { stacks: ['typescript'] }, packageManager }).steps, [
    { name: 'install', gates: ['install'], run: 'yarn install --immutable' },
    { name: 'format', gates: ['format'], run: 'yarn run format' },
    { name: 'audit', gates: ['audit'], run: 'yarn npm audit --all --recursive --severity high' },
  ]);
});

const YARN_NOTES = ['install', 'format', 'lint', 'types', 'unused-deps', 'audit', 'unit-tests', 'build'].map((gate) => ({ gate, text: YARN_TEXT }));

test('yarn classic gives no yarn step and the unsupported note for each gate but secrets and structure', () => {
  const root = repo({ 'package.json': pkg({ react: '19.0.0', typescript: '5.0.0' }), 'yarn.lock': '' });
  const { packageManager } = detectStacks(root);
  assert.equal(packageManager, 'yarn-classic');
  const config = { stacks: ['typescript', 'react'] };
  const out = all(root, config, packageManager);
  assert.deepEqual(out.steps, [SECRETS, STRUCTURE]);
  assert.deepEqual(out.notes, YARN_NOTES);
  assert.deepEqual(out.byGate.install, { steps: [], note: YARN_TEXT });
  assert.deepEqual(suggestValidate({ root, config, packageManager }), [SECRETS, STRUCTURE]);
  assert.equal(YARN_CLASSIC_NOTE, "Yarn classic (v1) isn't supported, so no step runs yarn. Move to yarn berry (v2+), or write your own steps.");
});

test('tools package-manager yarn-classic gives the unsupported note', () => {
  const root = pnpmReact();
  const out = all(root, { stacks: ['typescript', 'react'], tools: { 'package-manager': 'yarn-classic' } }, 'pnpm');
  assert.deepEqual(out.steps, [SECRETS, STRUCTURE]);
  assert.deepEqual(out.notes, YARN_NOTES);
});

test('postgres gives the migrations note', () => {
  const out = suggestFor(['migrations'], { root: rustRepo(), config: { stacks: ['rust', 'postgres'] }, packageManager: null });
  assert.deepEqual(out.steps, []);
  assert.deepEqual(out.notes, [
    {
      gate: 'migrations',
      text: 'No generic command: add a step that checks migrations fail on an empty database; schema and query cache disagree, or skip it in gates.skip with a reason.',
    },
  ]);
  assert.deepEqual(out.byGate, {
    migrations: {
      steps: [],
      note: 'No generic command: add a step that checks migrations fail on an empty database; schema and query cache disagree, or skip it in gates.skip with a reason.',
    },
  });
});

test('package.json without a package manager gives the record note', () => {
  const root = repo({ 'package.json': pkg({ typescript: '5.0.0' }) });
  const out = all(root, { stacks: ['typescript'] }, null);
  assert.deepEqual(out.steps, [SECRETS, STRUCTURE]);
  assert.deepEqual(
    out.notes,
    ['install', 'format', 'lint', 'types', 'unused-deps', 'audit', 'unit-tests'].map((gate) => ({ gate, text: PM_TEXT })),
  );
  const nested = repo({ 'web/package.json': pkg({ typescript: '5.0.0' }) });
  assert.deepEqual(suggestFor(['format'], { root: nested, config: { stacks: ['typescript'] }, packageManager: null }).notes, [
    { gate: 'format', text: PM_TEXT },
  ]);
  const none = suggestFor(['format'], { root: repo(), config: { stacks: [] }, packageManager: null });
  assert.deepEqual(none.notes, [
    { gate: 'format', text: 'No generic command: add a step that checks any formatting diff, or skip it in gates.skip with a reason.' },
  ]);
});

test('rust repo with such a package.json gets no note', () => {
  const root = rustRepo({ 'package.json': pkg({ typescript: '5.0.0' }) });
  const out = all(root, { stacks: ['rust', 'typescript'] }, null);
  assert.deepEqual(out.notes, []);
  assert.deepEqual(out.steps, RUST_STEPS);
});

test('biome with lint covered gives format alone', () => {
  const config = {
    stacks: ['typescript'],
    tools: { 'ts-format': 'biome', 'ts-lint': 'biome' },
    validate: [{ name: 'eslint', gates: ['lint'], run: 'pnpm run eslint' }],
  };
  const out = suggestFor(['format', 'lint'], { root: pnpmReact(), config, packageManager: 'pnpm' });
  assert.deepEqual(out.steps, [{ name: 'format', gates: ['format'], run: 'pnpm run format' }]);
  assert.deepEqual(Object.keys(out.byGate), ['format']);
});

test('biome with lint skipped gives format alone', () => {
  const config = { stacks: ['typescript'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome' }, gates: { skip: { lint: 'adopting later' } } };
  const out = suggestFor(['format', 'lint'], { root: pnpmReact(), config, packageManager: 'pnpm' });
  assert.deepEqual(out.steps, [{ name: 'format', gates: ['format'], run: 'pnpm run format' }]);
  assert.deepEqual(out.notes, []);
  assert.deepEqual(Object.keys(out.byGate), ['format']);
});

test('taken name gets -2', () => {
  const root = pnpmReact();
  const taken = (validate) => suggestFor(['format'], { root, config: { stacks: ['typescript'], validate }, packageManager: 'pnpm' }).steps;
  assert.deepEqual(taken([{ name: 'format', gates: ['lint'], run: 'x' }]), [{ name: 'format-2', gates: ['format'], run: 'pnpm run format' }]);
  assert.deepEqual(
    taken([
      { name: 'format', run: 'x' },
      { name: 'format-2', run: 'y' },
    ]),
    [{ name: 'format-3', gates: ['format'], run: 'pnpm run format' }],
  );
  // An unnamed step's name is its run.
  assert.deepEqual(taken([{ run: 'format' }]), [{ name: 'format-2', gates: ['format'], run: 'pnpm run format' }]);
});

test('merged pointer for the later gate, and steps before the pointer', () => {
  const config = { stacks: ['rust', 'typescript'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome' } };
  const out = all(mixedRepo(), config, 'pnpm');
  assert.deepEqual(out.byGate.format, {
    steps: [
      { name: 'rust-format', gates: ['format'], run: 'cargo fmt --all -- --check' },
      { name: 'ts-lint', gates: ['format', 'lint'], run: 'pnpm run lint' },
    ],
  });
  assert.deepEqual(out.byGate.lint, { steps: [{ name: 'rust-lint', gates: ['lint', 'types'], run: CLIPPY }], pointer: 'format' });
  assert.deepEqual(out.byGate.types, { steps: [{ name: 'ts-types', gates: ['types'], run: 'pnpm run types' }], pointer: 'lint' });
  assert.deepEqual(out.notes, []);
  const biomeOnly = suggestFor(['format', 'lint'], { root: pnpmReact(), config: { stacks: ['typescript'], tools: config.tools }, packageManager: 'pnpm' });
  assert.deepEqual(biomeOnly.byGate.lint, { steps: [], pointer: 'format' });
});

const SAMPLES = () => [
  { root: pnpmReact(), config: { stacks: ['typescript', 'react', 'e2e'], release: { enabled: true, publish: ['npm'] } }, packageManager: 'pnpm' },
  { root: pnpmReact(), config: { stacks: ['typescript', 'react'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome' } }, packageManager: 'pnpm' },
  { root: rustRepo(), config: { stacks: ['rust'], release: { enabled: true, publish: ['crates'] } }, packageManager: null },
  { root: mixedRepo(), config: { stacks: ['rust', 'typescript', 'e2e'], ci: { enabled: false, reason: 'none' } }, packageManager: 'pnpm' },
  {
    root: mixedRepo(),
    config: { stacks: ['rust', 'typescript'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome', 'task-runner': 'just' } },
    packageManager: 'pnpm',
  },
];

test('no suggested step sets blocking', () => {
  for (const input of SAMPLES()) {
    const steps = suggestValidate(input);
    assert.ok(steps.length > 2);
    for (const s of steps) assert.equal(Object.hasOwn(s, 'blocking'), false, s.name);
  }
});

test('suggested lists pass validateConfig and orderFindings', () => {
  for (const input of SAMPLES()) {
    const steps = suggestValidate(input);
    assert.ok(steps.length > 2);
    const config = deepMerge(DEFAULT_CONFIG, { ...input.config, validate: steps });
    assert.deepEqual(validateConfig(config), []);
    assert.deepEqual(orderFindings(steps.map(normalizeStep)), []);
  }
});

test('no suggestion spells a v1 command, and suggest.mjs imports nothing from gates.mjs', () => {
  const source = readFileSync(new URL('../lib/suggest.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from '\.\/gates\.mjs'/);
  assert.doesNotMatch(source, /yarn install --frozen-lockfile|yarn audit/);
  const berry = repo({ 'package.json': pkg({ typescript: '5.0.0' }), 'yarn.lock': '', '.yarnrc.yml': '' });
  const yarnInputs = [{ root: berry, config: { stacks: ['typescript'] }, packageManager: 'yarn' }];
  for (const input of [...SAMPLES(), ...yarnInputs]) {
    const steps = suggestValidate(input);
    assert.ok(steps.length > 2);
    for (const s of steps) assert.doesNotMatch(s.run, /yarn install --frozen-lockfile|yarn audit/);
  }
});

test('clippy lists types only when types is wanted', () => {
  const skipped = { stacks: ['rust'], gates: { skip: { types: 'checked elsewhere' } } };
  assert.deepEqual(suggestFor(['lint', 'types'], { root: rustRepo(), config: skipped, packageManager: null }).steps, [
    { name: 'lint', gates: ['lint'], run: CLIPPY },
  ]);
  const covered = { stacks: ['rust'], validate: [{ name: 'check', gates: ['types'], run: 'cargo check' }] };
  assert.deepEqual(suggestFor(['lint', 'types'], { root: rustRepo(), config: covered, packageManager: null }).steps, [
    { name: 'lint', gates: ['lint'], run: CLIPPY },
  ]);
});

test('each ecosystem publishes only to its own registry', () => {
  const config = (publish) => ({ stacks: ['rust', 'typescript'], release: { enabled: true, publish } });
  const steps = (publish) => suggestFor(['publish'], { root: mixedRepo(), config: config(publish), packageManager: 'pnpm' }).steps;
  assert.deepEqual(steps(['crates']), [{ name: 'rust-package', gates: ['publish'], run: 'cargo publish --dry-run' }]);
  assert.deepEqual(steps(['npm']), [{ name: 'ts-pack', gates: ['publish'], run: 'npm pack --dry-run' }]);
});

test('the ts types step needs stack typescript', () => {
  const out = suggestFor(['types'], { root: mixedRepo(), config: { stacks: ['rust', 'javascript'] }, packageManager: 'pnpm' });
  assert.deepEqual(out.byGate.types, { steps: [{ name: 'rust-types', gates: ['types'], run: 'cargo check --all-targets --all-features --locked' }] });
});

test('npm and bun install and audit commands', () => {
  const steps = (packageManager) => suggestFor(['install', 'audit'], { root: pnpmReact(), config: { stacks: ['typescript'] }, packageManager }).steps;
  assert.deepEqual(steps('npm'), [
    { name: 'install', gates: ['install'], run: 'npm ci' },
    { name: 'audit', gates: ['audit'], run: 'npm audit --audit-level=high' },
  ]);
  assert.deepEqual(steps('bun'), [
    { name: 'install', gates: ['install'], run: 'bun install --frozen-lockfile' },
    { name: 'audit', gates: ['audit'], run: 'bun audit --audit-level=high' },
  ]);
});

test('stack rust-tokio-postgres gives the Rust steps', () => {
  const out = suggestFor(['format'], { root: rustRepo(), config: { stacks: ['rust-tokio-postgres', 'postgres'] }, packageManager: null });
  assert.deepEqual(out.steps, [{ name: 'format', gates: ['format'], run: 'cargo fmt --all -- --check' }]);
});

test('suggestValidate ignores existing validate steps', () => {
  const config = { stacks: ['typescript', 'react'], validate: [{ name: 'lint', gates: ['format', 'lint'], run: 'make lint' }] };
  assert.deepEqual(suggestValidate({ root: pnpmReact(), config, packageManager: 'pnpm' }), NUTSHELL);
});

test('an unknown recorded package manager gives the record note', () => {
  const config = { stacks: ['typescript'], tools: { 'package-manager': 'pnmp' } };
  const out = suggestFor(['secrets', 'install', 'format'], { root: pnpmReact(), config, packageManager: 'pnpm' });
  assert.deepEqual(out.steps, [SECRETS]);
  assert.deepEqual(out.notes, [
    { gate: 'install', text: PM_TEXT },
    { gate: 'format', text: PM_TEXT },
  ]);
});
