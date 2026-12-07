// Suggestions for the gates a recorded kind makes apply (#137 spec 4a, docs/specs/2026-12-03-kind-profiles.md).
// The wanted gates are passed in directly, so these cases don't depend on applicableGates.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LIBRARY_PATH_TEXT, RUST_DEAD_CODE_TEXT, RUST_PUBLISH_TEXT, suggestFor } from '../lib/suggest.mjs';

const repo = (files = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'suggest-kinds-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
};
const pkg = (extra = {}) => JSON.stringify({ name: 'lib', dependencies: { typescript: '5.0.0' }, ...extra });
const CARGO = '[package]\nname = "lib"\nversion = "0.1.0"\n';
const CARGO_PRIVATE = '[package]\nname = "lib"\nversion = "0.1.0"\npublish = false\n';
const CLIPPY = 'cargo clippy --all-targets --all-features -- -D warnings';
const DEAD_CODE_NOTE = 'No generic command: add a step that checks unused files and exports, or skip it in gates.skip with a reason.';
const PUBLISH_NOTE = 'No generic command: add a step that checks package dry-run, public-API break, or skip it in gates.skip with a reason.';

const tsRepo = () => repo({ 'package.json': pkg(), 'pnpm-lock.yaml': '' });
const rustRepo = () => repo({ 'Cargo.toml': CARGO });
const mixedRepo = () => repo({ 'Cargo.toml': CARGO, 'web/package.json': pkg(), 'pnpm-lock.yaml': '' });
const suggest = (gates, root, config, packageManager = null) => suggestFor(gates, { root, config, packageManager });
const library = (path) => ({ deployables: [{ path, kind: 'library' }] });

test('knip covers dead-code and unused-deps in one step', () => {
  for (const tools of [{}, { 'ts-dead-code': 'knip' }]) {
    const out = suggest(['dead-code', 'unused-deps'], tsRepo(), { stacks: ['typescript'], tools }, 'pnpm');
    assert.deepEqual(out.steps, [{ name: 'dead-code', gates: ['dead-code', 'unused-deps'], run: 'pnpm run dead-code' }]);
    assert.deepEqual(out.byGate['unused-deps'], { steps: [], pointer: 'dead-code' });
    assert.deepEqual(out.notes, []);
  }
});

test('dead-code alone when unused-deps is covered', () => {
  const validate = [{ name: 'deps', gates: ['unused-deps'], run: 'pnpm run deps' }];
  const covered = suggest(['dead-code', 'unused-deps'], tsRepo(), { stacks: ['typescript'], validate }, 'pnpm');
  assert.deepEqual(covered.steps, [{ name: 'dead-code', gates: ['dead-code'], run: 'pnpm run dead-code' }]);
  const skipped = suggest(['dead-code', 'unused-deps'], tsRepo(), { stacks: ['typescript'], gates: { skip: { 'unused-deps': 'later' } } }, 'pnpm');
  assert.deepEqual(skipped.steps, [{ name: 'dead-code', gates: ['dead-code'], run: 'pnpm run dead-code' }]);
});

test('another ts-dead-code value gets a note, not a knip step', () => {
  const config = { stacks: ['typescript'], tools: { 'ts-dead-code': 'ts-prune' } };
  const out = suggest(['dead-code', 'unused-deps'], tsRepo(), config, 'pnpm');
  assert.deepEqual(out.steps, [{ name: 'unused-deps', gates: ['unused-deps'], run: 'pnpm run unused-deps' }]);
  assert.deepEqual(out.notes, [{ gate: 'dead-code', text: DEAD_CODE_NOTE }]);
  // Without Rust, a step covering lint isn't clippy: the note stays the generic one.
  const linted = { ...config, validate: [{ name: 'eslint', gates: ['lint'], run: 'pnpm run eslint' }] };
  assert.deepEqual(suggest(['lint', 'dead-code'], tsRepo(), linted, 'pnpm').notes, [{ gate: 'dead-code', text: DEAD_CODE_NOTE }]);
});

test('rust dead-code note when lint is covered', () => {
  const text = "Add 'dead-code' to the gates of the step that runs clippy with -D warnings, which fails on dead code.";
  assert.equal(RUST_DEAD_CODE_TEXT, text);
  const config = { stacks: ['rust'], validate: [{ name: 'clippy', gates: ['lint'], run: CLIPPY }] };
  const out = suggest(['lint', 'dead-code'], rustRepo(), config);
  assert.deepEqual(out.steps, []);
  assert.deepEqual(out.notes, [{ gate: 'dead-code', text }]);
  assert.deepEqual(out.byGate['dead-code'], { steps: [], note: text });
  // With lint wanted, the clippy step covers dead-code: no note.
  const merged = suggest(['lint', 'dead-code'], rustRepo(), { stacks: ['rust'] });
  assert.deepEqual(merged.steps, [{ name: 'lint', gates: ['lint', 'dead-code'], run: CLIPPY }]);
  assert.deepEqual(merged.notes, []);
});

test('no rust dead-code note when lint is skipped', () => {
  const config = { stacks: ['rust'], gates: { skip: { lint: 'adopting later' } } };
  const out = suggest(['lint', 'dead-code'], rustRepo(), config);
  assert.deepEqual(out.steps, []);
  assert.deepEqual(out.notes, [{ gate: 'dead-code', text: DEAD_CODE_NOTE }]);
});

test('no rust dead-code note when the knip step covers dead-code', () => {
  const config = { stacks: ['rust', 'typescript'], validate: [{ name: 'clippy', gates: ['lint'], run: CLIPPY }] };
  const out = suggest(['lint', 'dead-code'], mixedRepo(), config, 'pnpm');
  assert.deepEqual(out.steps, [{ name: 'ts-dead-code', gates: ['dead-code'], run: 'pnpm run dead-code' }]);
  assert.deepEqual(out.notes, []);
});

test('rust build step with and without a runner', () => {
  const just = { 'task-runner': 'just' };
  assert.deepEqual(suggest(['build'], rustRepo(), { stacks: ['rust'] }).steps, [{ name: 'build', gates: ['build'], run: 'cargo build --locked' }]);
  assert.deepEqual(suggest(['build'], rustRepo(), { stacks: ['rust'], tools: just }).steps, [{ name: 'build', gates: ['build'], run: 'just build' }]);
  assert.deepEqual(suggest(['unit-tests', 'build'], mixedRepo(), { stacks: ['rust', 'typescript'] }, 'pnpm').steps, [
    { name: 'rust-tests', gates: ['unit-tests'], run: 'cargo test --workspace' },
    { name: 'ts-tests', gates: ['unit-tests'], run: 'pnpm run tests' },
    { name: 'rust-build', gates: ['build'], run: 'cargo build --locked' },
    { name: 'ts-build', gates: ['build'], run: 'pnpm run build' },
  ]);
  assert.deepEqual(suggest(['build'], mixedRepo(), { stacks: ['rust', 'typescript'], tools: just }, 'pnpm').steps, [
    { name: 'rust-build', gates: ['build'], run: 'just rust-build' },
    { name: 'ts-build', gates: ['build'], run: 'just ts-build' },
  ]);
});

test('library pack and package steps carry cwd', () => {
  const root = repo({ 'packages/lib/package.json': pkg(), 'packages/lib/Cargo.toml': CARGO, 'pnpm-lock.yaml': '' });
  const config = { stacks: ['rust', 'typescript'], ...library('packages/lib') };
  assert.deepEqual(suggest(['publish'], root, config, 'pnpm').steps, [
    { name: 'rust-package', gates: ['publish'], run: 'cargo publish --dry-run', cwd: 'packages/lib' },
    { name: 'ts-pack', gates: ['publish'], run: 'npm pack --dry-run', cwd: 'packages/lib' },
  ]);
  // At the root, no cwd; a manifest whose ecosystem gets no step falls to the note rules.
  const atRoot = suggest(['publish'], tsRepo(), { stacks: ['typescript'], ...library('.') }, 'pnpm');
  assert.deepEqual(atRoot.steps, [{ name: 'pack', gates: ['publish'], run: 'npm pack --dry-run' }]);
  const noPm = suggest(['publish'], repo({ 'package.json': pkg() }), { stacks: ['typescript'], ...library('.') });
  assert.deepEqual(noPm.notes, [{ gate: 'publish', text: 'Record tools.package-manager first.' }]);
});

test('no publish step for a private library', () => {
  const half = repo({ 'lib/package.json': pkg({ private: true }), 'lib/Cargo.toml': CARGO, 'pnpm-lock.yaml': '' });
  const config = { stacks: ['rust', 'typescript'], ...library('lib') };
  assert.deepEqual(suggest(['publish'], half, config, 'pnpm').steps, [
    { name: 'rust-package', gates: ['publish'], run: 'cargo publish --dry-run', cwd: 'lib' },
  ]);
  const both = repo({ 'lib/package.json': pkg({ private: true }), 'lib/Cargo.toml': CARGO_PRIVATE, 'pnpm-lock.yaml': '' });
  const out = suggest(['publish'], both, config, 'pnpm');
  assert.deepEqual(out.steps, []);
  assert.deepEqual(out.notes, [{ gate: 'publish', text: PUBLISH_NOTE }]);
});

test('library path note lists candidate directories', () => {
  const text = "The library's own directory isn't recorded: set deployables[0].path to it (candidates: crates/a, packages/b).";
  assert.equal(LIBRARY_PATH_TEXT(['crates/a', 'packages/b']), text);
  const root = repo({
    'Cargo.toml': '[workspace]\nmembers = ["crates/a"]\n',
    'crates/a/Cargo.toml': CARGO,
    'package.json': pkg({ workspaces: ['packages/*'] }),
    'packages/b/package.json': pkg(),
  });
  // Before the other note rules: a package.json with no package manager would ask to record it.
  for (const packageManager of [null, 'yarn-classic']) {
    const out = suggest(['publish'], root, { stacks: ['rust', 'typescript'], ...library('.') }, packageManager);
    assert.deepEqual(out.notes, [{ gate: 'publish', text }]);
  }
  const empty = suggest(['publish'], repo(), library('.'));
  assert.deepEqual(empty.notes, [
    { gate: 'publish', text: "The library's own directory isn't recorded: set deployables[0].path to it (candidates: none found)." },
  ]);
});

test('release.publish keeps the registry steps for a library', () => {
  const npm = { stacks: ['typescript'], release: { enabled: true, publish: ['npm'] }, ...library('.') };
  assert.deepEqual(suggest(['publish'], tsRepo(), npm, 'pnpm').steps, [{ name: 'pack', gates: ['publish'], run: 'npm pack --dry-run' }]);
  const crates = { stacks: ['rust'], release: { enabled: true, publish: ['crates'] }, ...library('.') };
  assert.deepEqual(suggest(['publish'], rustRepo(), crates).steps, [{ name: 'package', gates: ['publish'], run: 'cargo publish --dry-run' }]);
});

test('no library publish step when publish is covered or skipped', () => {
  const root = repo({ 'package.json': pkg(), 'Cargo.toml': CARGO, 'pnpm-lock.yaml': '' });
  const base = { stacks: ['rust', 'typescript'], ...library('.') };
  const covered = { ...base, validate: [{ name: 'dry-run', gates: ['publish'], run: 'make dry-run' }] };
  const skipped = { ...base, gates: { skip: { publish: 'published by hand' } } };
  for (const config of [covered, skipped]) {
    const out = suggest(['publish'], root, config, 'pnpm');
    assert.deepEqual(out.steps, []);
    assert.deepEqual(out.notes, []);
    assert.deepEqual(out.byGate, {});
  }
});

test('a publishable crate with no rust stack gets the rust publish note', () => {
  assert.equal(RUST_PUBLISH_TEXT, "Enable the 'rust' stack for its publish step (cargo publish --dry-run).");
  const out = suggest(['publish'], rustRepo(), { stacks: ['typescript'], ...library('.') });
  assert.deepEqual(out.notes, [{ gate: 'publish', text: RUST_PUBLISH_TEXT }]);
  assert.deepEqual(out.steps, []);
});
