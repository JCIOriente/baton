import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as catalog from '../lib/catalog.mjs';
import { applicableGates, GATES, NEVER_ADVISORY, STATIC_GATES } from '../lib/catalog.mjs';
import { hasDependencies } from '../lib/detect.mjs';
import { coverageFindings, DEFAULT_STAGES, normalizeStep, orderFindings, STAGES } from '../lib/gates.mjs';

const repo = (files = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'gates-'));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
};
const names = (root, config = {}) => applicableGates({ root, config: { stacks: [], release: { publish: [] }, ...config } }).map((g) => g.gate);
const BASE = ['secrets', 'format', 'lint', 'structure', 'unit-tests'];

test('catalog order and static set', () => {
  assert.equal(GATES.length, 17);
  assert.equal(GATES[0], 'secrets');
  assert.equal(GATES[16], 'publish');
  assert.deepEqual([...STATIC_GATES], ['secrets', 'install', 'format', 'lint', 'structure', 'types', 'generated', 'dead-code', 'unused-deps', 'audit']);
  assert.deepEqual([...STAGES], ['commit', 'local', 'ci']);
  assert.deepEqual([...DEFAULT_STAGES], ['local', 'ci']);
});

test('catalog exports are re-exported from gates.mjs', () => {
  assert.equal(GATES, catalog.GATES);
  assert.equal(STATIC_GATES, catalog.STATIC_GATES);
  assert.equal(NEVER_ADVISORY, catalog.NEVER_ADVISORY);
  assert.equal(applicableGates, catalog.applicableGates);
  assert.deepEqual([...NEVER_ADVISORY], ['secrets', 'install', 'format', 'types', 'unit-tests']);
  assert.ok(Object.isFrozen(NEVER_ADVISORY));
  const source = readFileSync(new URL('../lib/catalog.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from '\.\/(gates|suggest)\.mjs'/);
});

test('CATCHES has a text for every gate', () => {
  assert.deepEqual(catalog.CATCHES, {
    secrets: 'committed credentials',
    install: 'lockfile drift, a second package manager',
    format: 'any formatting diff',
    lint: 'lint errors, unused imports and variables, restricted imports',
    structure: 'file over the size limit, wrong import direction, crate or package boundary',
    types: 'type or compile errors',
    generated: 'a committed generated file differs from a fresh run',
    migrations: 'migrations fail on an empty database; schema and query cache disagree',
    'dead-code': 'unused files and exports',
    'unused-deps': 'declared but unused dependencies',
    audit: 'known advisories, disallowed licences or sources',
    'unit-tests': 'behavior without I/O',
    'integration-tests': 'behavior through a real boundary (database, HTTP, IPC, the binary)',
    build: 'production build or package',
    budget: 'bundle size, translation count and similar numbers',
    e2e: 'critical journeys in the real app',
    publish: 'package dry-run, public-API break',
  });
  assert.ok(Object.isFrozen(catalog.CATCHES));
});

test('normalizeStep fills defaults', () => {
  assert.deepEqual(normalizeStep({ run: 'x' }), { name: 'x', run: 'x', gates: [], stages: ['local', 'ci'], blocking: true });
  const n = normalizeStep({ name: 'n', run: 'x', cwd: 'a', gates: ['lint'], blocking: false, reason: 'r' });
  assert.deepEqual(n, { name: 'n', run: 'x', cwd: 'a', gates: ['lint'], stages: ['local', 'ci'], blocking: false, reason: 'r' });
});

test('hasDependencies: an unparseable package.json counts as having dependencies', () => {
  assert.equal(hasDependencies(repo({ 'package.json': '{oops' })), true);
});

test('hasDependencies', () => {
  assert.equal(hasDependencies(repo()), false);
  assert.equal(hasDependencies(repo({ 'package.json': '{}' })), false);
  assert.equal(hasDependencies(repo({ 'package.json': '{"dependencies":{"a":"1"}}' })), true);
});

test('applicableGates: always gates only in an empty repo', () => {
  assert.deepEqual(names(repo()), BASE);
});

test('applicableGates applies structure always', () => {
  const r = applicableGates({ root: repo(), config: {} });
  assert.deepEqual(
    r.find((g) => g.gate === 'structure'),
    { gate: 'structure', why: 'always' },
  );
});

test('applicableGates: package.json with only devDependencies adds install, audit, unused-deps', () => {
  const root = repo({ 'package.json': '{"devDependencies":{"a":"1"}}' });
  assert.deepEqual(names(root), ['secrets', 'install', 'format', 'lint', 'structure', 'unused-deps', 'audit', 'unit-tests']);
});

test('applicableGates: package.json without dependencies adds nothing', () => {
  assert.deepEqual(names(repo({ 'package.json': '{"name":"x"}' })), BASE);
});

test('applicableGates: Cargo.toml one level down adds install, audit, unused-deps', () => {
  const root = repo({ 'crates/a/Cargo.toml': '[package]\n' });
  assert.deepEqual(names(root), ['secrets', 'install', 'format', 'lint', 'structure', 'unused-deps', 'audit', 'unit-tests']);
});

test('applicableGates: stack rows', () => {
  const rows = {
    typescript: ['secrets', 'format', 'lint', 'structure', 'types', 'unit-tests'],
    rust: ['secrets', 'format', 'lint', 'structure', 'types', 'unit-tests'],
    'rust-tokio-postgres': ['secrets', 'format', 'lint', 'structure', 'types', 'unit-tests'],
    postgres: ['secrets', 'format', 'lint', 'structure', 'migrations', 'unit-tests'],
    e2e: ['secrets', 'format', 'lint', 'structure', 'unit-tests', 'e2e'],
    react: ['secrets', 'format', 'lint', 'structure', 'unit-tests', 'build'],
    javascript: BASE,
    node: BASE,
  };
  for (const [stack, expected] of Object.entries(rows)) assert.deepEqual(names(repo(), { stacks: [stack] }), expected, stack);
});

test('applicableGates: release.publish non-empty adds publish', () => {
  const r = applicableGates({ root: repo(), config: { stacks: [], release: { publish: ['npm'] } } });
  assert.deepEqual(
    r.map((g) => g.gate),
    [...BASE, 'publish'],
  );
  assert.ok(r.every((g) => g.why));
});

test("applicableGates: without a kind or openapi, generated, dead-code, integration-tests and budget don't apply", () => {
  const all = names(repo({ 'package.json': '{"dependencies":{"a":"1"}}' }), {
    stacks: ['typescript', 'react', 'postgres', 'e2e'],
    release: { publish: ['npm'] },
  });
  for (const g of ['generated', 'dead-code', 'integration-tests', 'budget']) assert.ok(!all.includes(g), g);
});

const kind = (k, path = '.') => ({ deployables: [{ path, kind: k }] });
const rows = (root, config = {}) => applicableGates({ root, config: { stacks: [], release: { publish: [] }, ...config } });

test("applicableGates adds each kind's gates", () => {
  const expected = {
    'web-app': ['secrets', 'format', 'lint', 'structure', 'dead-code', 'unit-tests', 'integration-tests', 'build', 'e2e'],
    'node-service': ['secrets', 'format', 'lint', 'structure', 'dead-code', 'unit-tests', 'integration-tests'],
    'rust-service': ['secrets', 'format', 'lint', 'structure', 'dead-code', 'unit-tests', 'integration-tests'],
    'desktop-app': ['secrets', 'format', 'lint', 'structure', 'dead-code', 'unit-tests', 'integration-tests', 'build', 'e2e'],
    library: ['secrets', 'format', 'lint', 'structure', 'dead-code', 'unit-tests', 'publish'],
    cli: ['secrets', 'format', 'lint', 'structure', 'dead-code', 'unit-tests', 'integration-tests'],
  };
  for (const [k, gates] of Object.entries(expected)) assert.deepEqual(names(repo(), kind(k)), gates, k);
  assert.deepEqual(
    rows(repo(), kind('web-app')).filter((g) => g.why !== 'always'),
    [
      { gate: 'dead-code', why: 'kind web-app' },
      { gate: 'integration-tests', why: 'kind web-app' },
      { gate: 'build', why: 'kind web-app' },
      { gate: 'e2e', why: 'kind web-app' },
    ],
  );
  assert.deepEqual(
    rows(repo(), kind('library')).find((g) => g.gate === 'publish'),
    { gate: 'publish', why: 'kind library' },
  );
  // A gate that already applied keeps today's why.
  const today = rows(repo(), { ...kind('web-app'), stacks: ['react', 'e2e'] }).filter((g) => ['build', 'e2e'].includes(g.gate));
  assert.deepEqual(today, [
    { gate: 'build', why: 'stack react enabled' },
    { gate: 'e2e', why: 'stack e2e enabled' },
  ]);
  assert.deepEqual(
    rows(repo(), { ...kind('library'), release: { publish: ['npm'] } }).find((g) => g.gate === 'publish'),
    { gate: 'publish', why: 'release.publish is set' },
  );
  // budget never applies by kind.
  for (const k of Object.keys(expected)) assert.ok(!names(repo(), { ...kind(k), stacks: ['typescript', 'react', 'e2e', 'openapi'] }).includes('budget'), k);
});

test('build applies to a library only with typescript or rust', () => {
  for (const k of ['library', 'cli']) {
    for (const stack of ['typescript', 'rust', 'rust-tokio-postgres']) {
      assert.deepEqual(
        rows(repo(), { ...kind(k), stacks: [stack] }).find((g) => g.gate === 'build'),
        { gate: 'build', why: `kind ${k}` },
        `${k} ${stack}`,
      );
    }
    for (const stacks of [[], ['javascript'], ['node']]) assert.ok(!names(repo(), { ...kind(k), stacks }).includes('build'), `${k} ${stacks}`);
  }
});

test('publish skips a private library', () => {
  const root = repo({
    'npm-private/package.json': '{"name":"a","private":true}',
    'cargo-private/Cargo.toml': '[package]\nname = "a"\npublish = false\n',
    'npm-public/package.json': '{"name":"a"}',
    'cargo-public/Cargo.toml': '[package]\nname = "a"\n',
  });
  const PRIVATE = ['secrets', 'install', 'format', 'lint', 'structure', 'dead-code', 'unused-deps', 'audit', 'unit-tests'];
  assert.deepEqual(names(root, kind('library', 'npm-private')), PRIVATE);
  assert.deepEqual(names(root, kind('library', 'cargo-private')), PRIVATE);
  assert.deepEqual(names(root, kind('library', 'npm-public')), [...PRIVATE, 'publish']);
  assert.deepEqual(names(root, kind('library', 'cargo-public')), [...PRIVATE, 'publish']);
  // release.publish still applies it, with today's why.
  assert.deepEqual(
    rows(root, { ...kind('library', 'npm-private'), release: { publish: ['npm'] } }).find((g) => g.gate === 'publish'),
    { gate: 'publish', why: 'release.publish is set' },
  );
});

test('generated applies with the openapi stack and no kind', () => {
  assert.deepEqual(rows(repo(), { stacks: ['openapi'] }), [
    { gate: 'secrets', why: 'always' },
    { gate: 'format', why: 'always' },
    { gate: 'lint', why: 'always' },
    { gate: 'structure', why: 'always' },
    { gate: 'generated', why: 'stack openapi enabled' },
    { gate: 'unit-tests', why: 'always' },
  ]);
  assert.deepEqual(
    rows(repo(), { ...kind('node-service'), stacks: ['openapi'] }).find((g) => g.gate === 'generated'),
    { gate: 'generated', why: 'stack openapi enabled' },
  );
});

test("a config without deployables keeps today's gates", () => {
  const root = repo({ 'package.json': '{"dependencies":{"a":"1"}}' });
  const config = { stacks: ['typescript', 'react', 'postgres', 'e2e', 'openapi'], release: { publish: ['npm'] } };
  const expected = [
    { gate: 'secrets', why: 'always' },
    { gate: 'install', why: 'a package.json with dependencies or a Cargo.toml exists' },
    { gate: 'format', why: 'always' },
    { gate: 'lint', why: 'always' },
    { gate: 'structure', why: 'always' },
    { gate: 'types', why: 'stack typescript enabled' },
    { gate: 'generated', why: 'stack openapi enabled' },
    { gate: 'migrations', why: 'stack postgres enabled' },
    { gate: 'unused-deps', why: 'a package.json with dependencies or a Cargo.toml exists' },
    { gate: 'audit', why: 'a package.json with dependencies or a Cargo.toml exists' },
    { gate: 'unit-tests', why: 'always' },
    { gate: 'build', why: 'stack react enabled' },
    { gate: 'e2e', why: 'stack e2e enabled' },
    { gate: 'publish', why: 'release.publish is set' },
  ];
  assert.deepEqual(applicableGates({ root, config }), expected);
  assert.deepEqual(applicableGates({ root, config: { ...config, deployables: [] } }), expected);
  assert.deepEqual(names(repo(), { deployables: [] }), BASE);
});

const GAP = "but no step covers it and gates.skip doesn't list it";
const PNPM = { 'pnpm-lock.yaml': '', 'package.json': '{"devDependencies":{"typescript":"5"}}' };
const gapLines = (config, applicable, root) => coverageFindings({ validate: [], gates: { skip: {} }, ...config }, applicable, root).map((f) => f.message);

test('coverageFindings: a skipped gate is not a gap', () => {
  const f = coverageFindings({ validate: [], gates: { skip: { lint: 'r' } } }, [{ gate: 'lint', why: 'always' }], repo());
  assert.deepEqual(f, []);
});

test('coverageFindings: a step with no gate is reported', () => {
  const f = coverageFindings({ validate: [{ name: 'ci', run: 'make ci' }], gates: { skip: {} } }, [], repo());
  assert.deepEqual(f, [{ kind: 'gates', message: "step 'ci' covers no gate" }]);
});

test('coverageFindings: covering a non-applicable gate is fine', () => {
  assert.deepEqual(coverageFindings({ validate: [{ name: 'b', run: 'x', gates: ['budget'] }], gates: { skip: {} } }, [], repo()), []);
});

test('gap line carries one suggested step', () => {
  const f = coverageFindings(
    { stacks: ['typescript'], validate: [{ name: 's', run: 'x', gates: ['secrets'] }], gates: { skip: {} } },
    [
      { gate: 'format', why: 'always' },
      { gate: 'secrets', why: 'always' },
    ],
    repo(PNPM),
  );
  assert.deepEqual(f, [
    { kind: 'gates', message: `gate 'format' applies (always) ${GAP}. Suggested: {"name":"format","gates":["format"],"run":"pnpm run format"}` },
  ]);
});

test('gap line carries two steps in a mixed repo', () => {
  const lines = gapLines({ stacks: ['rust', 'typescript'] }, [{ gate: 'format', why: 'always' }], repo({ ...PNPM, 'Cargo.toml': '[package]\n' }));
  assert.deepEqual(lines, [
    `gate 'format' applies (always) ${GAP}. Suggested: {"name":"rust-format","gates":["format"],"run":"cargo fmt --all -- --check"}; {"name":"ts-format","gates":["format"],"run":"pnpm run format"}`,
  ]);
});

test('gap line carries the no-generic-command note', () => {
  const lines = gapLines({ stacks: ['postgres'] }, [{ gate: 'migrations', why: 'stack postgres enabled' }], repo());
  assert.deepEqual(lines, [
    `gate 'migrations' applies (stack postgres enabled) ${GAP}. No generic command: add a step that checks migrations fail on an empty database; schema and query cache disagree, or skip it in gates.skip with a reason.`,
  ]);
});

test('gap line carries the package-manager note', () => {
  const lines = gapLines({ stacks: ['javascript'] }, [{ gate: 'lint', why: 'always' }], repo({ 'package.json': '{"dependencies":{"a":"1"}}' }));
  assert.deepEqual(lines, [`gate 'lint' applies (always) ${GAP}. Record tools.package-manager first.`]);
});

test('gap line carries the yarn classic note', () => {
  const root = repo({ 'yarn.lock': '', 'package.json': '{"dependencies":{"a":"1"}}' });
  const lines = gapLines({ stacks: ['javascript'] }, [{ gate: 'lint', why: 'always' }], root);
  assert.deepEqual(lines, [
    `gate 'lint' applies (always) ${GAP}. Yarn classic (v1) isn't supported: move to yarn berry (v2+), or add your own step, or skip it in gates.skip with a reason.`,
  ]);
});

test('biome merge: format carries the step, lint points to it', () => {
  const config = { stacks: ['typescript'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome' } };
  const lines = gapLines(
    config,
    [
      { gate: 'format', why: 'always' },
      { gate: 'lint', why: 'always' },
    ],
    repo(PNPM),
  );
  assert.deepEqual(lines, [
    `gate 'format' applies (always) ${GAP}. Suggested: {"name":"lint","gates":["format","lint"],"run":"pnpm run lint"}`,
    `gate 'lint' applies (always) ${GAP}. Suggested: the step for gate 'format' covers it.`,
  ]);
});

test('rust and pnpm with biome: lint and types findings carry steps then pointer', () => {
  const config = { stacks: ['rust', 'typescript'], tools: { 'ts-format': 'biome', 'ts-lint': 'biome' } };
  const applicable = [
    { gate: 'format', why: 'always' },
    { gate: 'lint', why: 'always' },
    { gate: 'types', why: 'stack typescript enabled' },
  ];
  const lines = gapLines(config, applicable, repo({ ...PNPM, 'Cargo.toml': '[package]\n' }));
  assert.deepEqual(lines, [
    `gate 'format' applies (always) ${GAP}. Suggested: {"name":"rust-format","gates":["format"],"run":"cargo fmt --all -- --check"}; {"name":"ts-lint","gates":["format","lint"],"run":"pnpm run lint"}`,
    `gate 'lint' applies (always) ${GAP}. Suggested: {"name":"rust-lint","gates":["lint","types"],"run":"cargo clippy --all-targets --all-features -- -D warnings"}; the step for gate 'format' covers it.`,
    `gate 'types' applies (stack typescript enabled) ${GAP}. Suggested: {"name":"ts-types","gates":["types"],"run":"pnpm run types"}; the step for gate 'lint' covers it.`,
  ]);
});

const e2eStep = (stages) => ({ name: 'e2e', run: 'x', gates: ['e2e'], stages });

test('ci-only step with ci disabled is reported', () => {
  const f = coverageFindings({ ci: { enabled: false, reason: 'r' }, validate: [e2eStep(['ci'])], gates: { skip: {} } }, [], repo());
  assert.deepEqual(f, [{ kind: 'gates', message: "step 'e2e' runs only in stage ci, but ci.enabled is false, so it never runs" }]);
});

test('ci-only step with ci absent or enabled is not reported', () => {
  for (const ci of [undefined, { enabled: true }]) {
    assert.deepEqual(coverageFindings({ ci, validate: [e2eStep(['ci'])], gates: { skip: {} } }, [], repo()), [], JSON.stringify(ci));
  }
  assert.deepEqual(coverageFindings({ ci: { enabled: false }, validate: [e2eStep(['local', 'ci'])], gates: { skip: {} } }, [], repo()), []);
});

test('orderFindings: secrets after tests is reported', () => {
  const steps = [
    normalizeStep({ name: 'test', run: 'x', gates: ['unit-tests', 'build'] }),
    normalizeStep({ name: 'sec', run: 'y', gates: ['secrets', 'lint'] }),
  ];
  assert.deepEqual(orderFindings(steps), [{ kind: 'gates', message: "step 'sec' runs secrets, lint after 'test' (unit-tests, build)" }]);
});

test('orderFindings: static before non-static is fine', () => {
  const steps = [normalizeStep({ name: 'sec', run: 'y', gates: ['secrets'] }), normalizeStep({ name: 'test', run: 'x', gates: ['unit-tests'] })];
  assert.deepEqual(orderFindings(steps), []);
});

test('orderFindings: non-static after non-static is fine', () => {
  const steps = [normalizeStep({ name: 'a', run: 'x', gates: ['unit-tests'] }), normalizeStep({ name: 'b', run: 'y', gates: ['build'] })];
  assert.deepEqual(orderFindings(steps), []);
});

test('orderFindings: mixed gates report only the offending sides', () => {
  const steps = [normalizeStep({ name: 'a', run: 'x', gates: ['lint', 'unit-tests'] }), normalizeStep({ name: 'b', run: 'y', gates: ['secrets', 'e2e'] })];
  assert.deepEqual(orderFindings(steps), [{ kind: 'gates', message: "step 'b' runs secrets after 'a' (unit-tests)" }]);
});

const TWO = [
  { path: '.', kind: 'rust-service', stacks: ['rust'] },
  { path: 'web', kind: 'web-app', stacks: ['typescript'] },
];
const perDeployable = (gate, why = 'why') => TWO.map((d) => ({ gate, why, deployable: d.path }));
const twoRepo = () => repo({ 'Cargo.toml': '[package]\nname = "svc"\nversion = "0.1.0"\n', 'web/package.json': '{"name":"web"}', 'pnpm-lock.yaml': '' });

test('coverageFindings reports a per-deployable gap with its message', () => {
  const config = {
    stacks: ['rust', 'typescript'],
    tools: { 'package-manager': 'pnpm' },
    deployables: TWO,
    validate: [{ run: 'cargo test', gates: ['unit-tests'], deployables: ['.'] }],
  };
  const out = coverageFindings(config, perDeployable('unit-tests', 'always'), twoRepo());
  assert.equal(out.length, 1);
  assert.match(out[0].message, /^gate 'unit-tests' applies to deployable 'web' \(always\) but no step covers it there and no skip lists it\. Suggested: /);
  assert.match(out[0].message, /"name":"web-tests","gates":\["unit-tests"\],"deployables":\["web"\],"run":"pnpm run tests","cwd":"web"/);
  // A repo-level row keeps today's message.
  const repoLevel = coverageFindings({ ...config, validate: [] }, [{ gate: 'structure', why: 'always' }], twoRepo());
  assert.match(repoLevel[0].message, /^gate 'structure' applies \(always\) but no step covers it and gates\.skip doesn't list it\. Suggested: /);
});

test('a root step covers every deployable and a scoped step covers its own', () => {
  const base = { stacks: ['rust', 'typescript'], tools: { 'package-manager': 'pnpm' }, deployables: TWO };
  const root = twoRepo();
  const rootStep = { ...base, validate: [{ run: 'just tests', gates: ['unit-tests'] }] };
  assert.deepEqual(coverageFindings(rootStep, perDeployable('unit-tests'), root), []);
  const cwdStep = { ...base, validate: [{ run: 'pnpm test', cwd: 'web', gates: ['unit-tests'] }] };
  const out = coverageFindings(cwdStep, perDeployable('unit-tests'), root);
  assert.equal(out.length, 1);
  assert.match(out[0].message, /deployable '\.'/);
});

test('an entry skip silences its own gap only, and a single entry skip joins gates.skip', () => {
  const deployables = [TWO[0], { ...TWO[1], skip: { 'unit-tests': 'no tests yet' } }];
  const config = { stacks: ['rust', 'typescript'], deployables, validate: [] };
  const out = coverageFindings(config, perDeployable('unit-tests'), twoRepo());
  assert.deepEqual(
    out.map((f) => /deployable '([^']+)'/.exec(f.message)[1]),
    ['.'],
  );
  const one = { stacks: ['rust'], deployables: [{ path: '.', kind: 'rust-service', skip: { 'unit-tests': 'later' } }], validate: [] };
  assert.deepEqual(coverageFindings(one, [{ gate: 'unit-tests', why: 'w' }], twoRepo()), []);
});

test('a top-level gates.skip silences every deployable row', () => {
  const config = { stacks: ['rust', 'typescript'], deployables: TWO, gates: { skip: { 'unit-tests': 'r' } }, validate: [] };
  assert.deepEqual(coverageFindings(config, perDeployable('unit-tests'), twoRepo()), []);
});

test('a finding shows the rust publish note beside the pack step', () => {
  const root = repo({ 'package.json': '{"name":"lib"}', 'Cargo.toml': '[package]\nname = "lib"\nversion = "0.1.0"\n' });
  const config = { stacks: ['typescript'], tools: { 'package-manager': 'pnpm' }, deployables: [{ path: '.', kind: 'library' }], validate: [] };
  const [finding] = coverageFindings(config, [{ gate: 'publish', why: 'kind library' }], root);
  assert.match(finding.message, /"name":"pack".*\. Enable the 'rust' stack for its publish step \(cargo publish --dry-run\)\.$/);
});
