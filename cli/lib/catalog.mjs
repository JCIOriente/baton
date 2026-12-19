import { deployableManifests, REPO_LEVEL_GATES } from './deployables.mjs';
import { hasDependencies, readJson } from './detect.mjs';
import { isPublishable } from './kinds.mjs';

// Catalog order: static gates come first; verify runs steps in config order, doctor checks this order.
// Each row: gate, static, what it catches (spec 1's catalog table, docs/specs/2026-11-16-gates-core.md).
const CATALOG = [
  ['secrets', true, 'committed credentials'],
  ['install', true, 'lockfile drift, a second package manager'],
  ['format', true, 'any formatting diff'],
  ['lint', true, 'lint errors, unused imports and variables, restricted imports'],
  ['structure', true, 'file over the size limit, wrong import direction, crate or package boundary'],
  ['types', true, 'type or compile errors'],
  ['generated', true, 'a committed generated file differs from a fresh run'],
  ['migrations', false, 'migrations fail on an empty database; schema and query cache disagree'],
  ['dead-code', true, 'unused files and exports'],
  ['unused-deps', true, 'declared but unused dependencies'],
  ['audit', true, 'known advisories, disallowed licences or sources'],
  ['unit-tests', false, 'behavior without I/O'],
  ['integration-tests', false, 'behavior through a real boundary (database, HTTP, IPC, the binary)'],
  ['build', false, 'production build or package'],
  ['budget', false, 'bundle size, translation count and similar numbers'],
  ['e2e', false, 'critical journeys in the real app'],
  ['publish', false, 'package dry-run, public-API break'],
];

export const GATES = Object.freeze(CATALOG.map(([g]) => g));
export const STATIC_GATES = new Set(CATALOG.filter(([, s]) => s).map(([g]) => g));
export const CATCHES = Object.freeze(Object.fromEntries(CATALOG.map(([g, , catches]) => [g, catches])));
// Gates a step can't mark advisory: they always block (docs/specs/2026-11-30-gate-policy.md).
export const NEVER_ADVISORY = Object.freeze(['secrets', 'install', 'format', 'types', 'unit-tests']);

// Kinds whose rule makes a gate apply (spec 4a's Applicability table); `build` for a library or a
// cli also needs a compiled stack, and `publish` a library that isn't private.
const KIND_GATES = {
  'dead-code': ['web-app', 'node-service', 'rust-service', 'desktop-app', 'library', 'cli'],
  'integration-tests': ['web-app', 'node-service', 'rust-service', 'desktop-app', 'cli'],
  build: ['web-app', 'desktop-app'],
  e2e: ['web-app', 'desktop-app'],
};
const COMPILED = ['typescript', 'rust', 'rust-tokio-postgres'];

const DEPS_WHY = 'a package.json with dependencies or a Cargo.toml exists';
const PUBLISHING_KINDS = ['library', 'cli'];

/** Whether a deployable's own manifests declare dependencies (the 4a rule over its pruned search). */
function hasOwnDependencies(root, path, deployables) {
  if (deployableManifests(root, path, deployables, 'Cargo.toml').length) return true;
  return deployableManifests(root, path, deployables, 'package.json').some((file) => {
    const pkg = readJson(file);
    return pkg === null || Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
  });
}

/** The why of each gate for one context, or a falsy value when it doesn't apply: today's 4a rules. */
function ruleFor(gate, { stacks, kind, deps, publish }) {
  const has = (...names) => names.find((s) => stacks.includes(s));
  const byKind = (name) => KIND_GATES[name]?.includes(kind) && `kind ${kind}`;
  const rules = {
    secrets: () => 'always',
    format: () => 'always',
    lint: () => 'always',
    structure: () => 'always',
    'unit-tests': () => 'always',
    install: () => deps && DEPS_WHY,
    audit: () => deps && DEPS_WHY,
    'unused-deps': () => deps && DEPS_WHY,
    types: () => has(...COMPILED) && `stack ${has(...COMPILED)} enabled`,
    migrations: () => has('postgres') && 'stack postgres enabled',
    generated: () => has('openapi') && 'stack openapi enabled',
    'dead-code': () => byKind('dead-code'),
    'integration-tests': () => byKind('integration-tests'),
    e2e: () => (has('e2e') && 'stack e2e enabled') || byKind('e2e'),
    build: () => (has('react') && 'stack react enabled') || byKind('build') || (['library', 'cli'].includes(kind) && has(...COMPILED) && `kind ${kind}`),
    publish: () => publish(),
  };
  return rules[gate]?.();
}

/**
 * Gates that apply to this repo, in catalog order. With two or more deployables the repo-level
 * gates come first, once, then each deployable's rows with `deployable` set (spec 4b).
 */
export function applicableGates({ root, config }) {
  const topStacks = config.stacks ?? [];
  const deployables = config.deployables ?? [];
  const publishSet = config.release?.publish?.length > 0;
  const rowsFor = (context, publish) =>
    GATES.flatMap((gate) => {
      const why = ruleFor(gate, { ...context, publish });
      return why ? [{ gate, why }] : [];
    });
  const withDeployable = (rows, path) => rows.map((row) => ({ ...row, deployable: path }));

  if (deployables.length < 2) {
    const [only] = deployables;
    const publish = () => (publishSet && 'release.publish is set') || (only?.kind === 'library' && isPublishable(root, only.path) && 'kind library');
    return rowsFor(
      {
        stacks: only?.stacks ?? topStacks,
        kind: only?.kind,
        deps: hasDependencies(root) || deployables.some((d) => hasOwnDependencies(root, d.path, deployables)),
      },
      publish,
    );
  }

  const repoLevel = rowsFor(
    { stacks: topStacks, deps: hasDependencies(root) || deployables.some((d) => hasOwnDependencies(root, d.path, deployables)) },
    () => false,
  ).filter(({ gate }) => REPO_LEVEL_GATES.includes(gate));
  const perDeployable = deployables.map((d) => {
    const publish = () =>
      PUBLISHING_KINDS.includes(d.kind) &&
      isPublishable(root, d.path) &&
      ((publishSet && 'release.publish is set') || (d.kind === 'library' && 'kind library'));
    const context = { stacks: d.stacks ?? topStacks, kind: d.kind, deps: hasOwnDependencies(root, d.path, deployables) };
    return withDeployable(
      rowsFor(context, publish).filter(({ gate }) => !REPO_LEVEL_GATES.includes(gate)),
      d.path,
    );
  });
  const publishFallback =
    publishSet && !perDeployable.some((rows) => rows.some((r) => r.gate === 'publish')) ? [{ gate: 'publish', why: 'release.publish is set' }] : [];
  const repoRows = GATES.flatMap((gate) => [...repoLevel, ...publishFallback].filter((r) => r.gate === gate));
  const deployableRows = GATES.flatMap((gate) => perDeployable.flatMap((rows) => rows.filter((r) => r.gate === gate)));
  return [...repoRows, ...deployableRows];
}
