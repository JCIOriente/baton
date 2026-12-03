import { hasDependencies } from './detect.mjs';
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

/** Gates that apply to this repo, in catalog order. */
export function applicableGates({ root, config }) {
  const stacks = config.stacks ?? [];
  const has = (...names) => names.find((s) => stacks.includes(s));
  const deps = hasDependencies(root);
  const deployable = config.deployables?.[0];
  const kind = deployable?.kind;
  const byKind = (gate) => KIND_GATES[gate]?.includes(kind) && `kind ${kind}`;
  const rules = {
    secrets: () => 'always',
    format: () => 'always',
    lint: () => 'always',
    structure: () => 'always',
    'unit-tests': () => 'always',
    install: () => deps && 'a package.json with dependencies or a Cargo.toml exists',
    audit: () => deps && 'a package.json with dependencies or a Cargo.toml exists',
    'unused-deps': () => deps && 'a package.json with dependencies or a Cargo.toml exists',
    types: () => has('typescript', 'rust', 'rust-tokio-postgres') && `stack ${has('typescript', 'rust', 'rust-tokio-postgres')} enabled`,
    migrations: () => has('postgres') && 'stack postgres enabled',
    generated: () => has('openapi') && 'stack openapi enabled',
    'dead-code': () => byKind('dead-code'),
    'integration-tests': () => byKind('integration-tests'),
    e2e: () => (has('e2e') && 'stack e2e enabled') || byKind('e2e'),
    build: () => (has('react') && 'stack react enabled') || byKind('build') || (['library', 'cli'].includes(kind) && has(...COMPILED) && `kind ${kind}`),
    publish: () =>
      (config.release?.publish?.length > 0 && 'release.publish is set') || (kind === 'library' && isPublishable(root, deployable.path) && 'kind library'),
  };
  return GATES.flatMap((gate) => {
    const why = rules[gate]?.();
    return why ? [{ gate, why }] : [];
  });
}
