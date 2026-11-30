import { hasDependencies } from './detect.mjs';

// Catalog order: static gates come first; verify runs steps in config order, doctor checks this order.
const CATALOG = [
  ['secrets', true],
  ['install', true],
  ['format', true],
  ['lint', true],
  ['structure', true],
  ['types', true],
  ['generated', true],
  ['migrations', false],
  ['dead-code', true],
  ['unused-deps', true],
  ['audit', true],
  ['unit-tests', false],
  ['integration-tests', false],
  ['build', false],
  ['budget', false],
  ['e2e', false],
  ['publish', false],
];

export const GATES = Object.freeze(CATALOG.map(([g]) => g));
export const STATIC_GATES = new Set(CATALOG.filter(([, s]) => s).map(([g]) => g));

/** Gates that apply to this repo, in catalog order. */
export function applicableGates({ root, config }) {
  const stacks = config.stacks ?? [];
  const has = (...names) => names.find((s) => stacks.includes(s));
  const deps = hasDependencies(root);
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
    e2e: () => has('e2e') && 'stack e2e enabled',
    build: () => has('react') && 'stack react enabled',
    publish: () => config.release?.publish?.length > 0 && 'release.publish is set',
  };
  return GATES.flatMap((gate) => {
    const why = rules[gate]?.();
    return why ? [{ gate, why }] : [];
  });
}
