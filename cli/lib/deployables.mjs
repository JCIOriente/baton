// Several deployables (#137 spec 4b): ownership of a path, step coverage, pruned manifest search,
// the outside-directories list and the lockfile rule. Reads files only where a function says so.
import { existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { manifests } from './detect.mjs';
import { packageDirs } from './kinds.mjs';

/** Gates checked once for the repo, not per deployable. */
export const REPO_LEVEL_GATES = Object.freeze(['secrets', 'install', 'audit', 'structure']);

export const LOCKFILES = {
  npm: ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'],
  cargo: ['Cargo.lock'],
};

const segments = (path) => (path === '.' ? 0 : path.split('/').length);

/** The deepest recorded path that is `.`, equal to `path` or a parent of it segment by segment; else null. */
export function ownerOf(path, deployables) {
  let best = null;
  for (const { path: p } of deployables) {
    const holds = p === '.' || path === p || path.startsWith(`${p}/`);
    if (holds && (best === null || segments(p) > segments(best))) best = p;
  }
  return best;
}

/** The deployable paths a step covers (config order) and whether it is a repo step. */
export function stepCoverage(step, deployables) {
  const all = deployables.map((d) => d.path);
  if (Array.isArray(step.deployables)) return { paths: all.filter((p) => step.deployables.includes(p)), repoStep: false };
  const cwd = typeof step.cwd === 'string' ? step.cwd.replace(/^(\.\/)+/, '').replace(/\/+$/, '') : '';
  if (cwd !== '' && cwd !== '.') {
    const owner = ownerOf(cwd, deployables);
    if (owner !== null) return { paths: [owner], repoStep: false };
  }
  return { paths: all, repoStep: true };
}

const relDir = (root, file) => relative(root, dirname(file)).split(sep).join('/') || '.';

/** Absolute paths of the `name` manifests the 4a search finds from `path`, less those another deployable owns. */
export function deployableManifests(root, path, deployables, name) {
  return manifests(join(root, path), name).filter((file) => ownerOf(relDir(root, file), deployables) === path);
}

/** Package directories no deployable holds, sorted. */
export function outsideDirs({ root, config }) {
  const deployables = config.deployables ?? [];
  return packageDirs(root).filter((dir) => ownerOf(dir, deployables) === null);
}

/** Findings for an ecosystem with two lockfiles among the root and each deployable's path (directly). */
export function lockfileFindings({ root, config }) {
  const deployables = config.deployables ?? [];
  if (deployables.length < 2) return [];
  const places = [...new Set(['.', ...deployables.map((d) => d.path)])];
  const findings = [];
  for (const [ecosystem, names] of Object.entries(LOCKFILES)) {
    const found = places.flatMap((place) => names.filter((n) => existsSync(join(root, place, n))).map((n) => (place === '.' ? n : `${place}/${n}`)));
    if (found.length > 1) findings.push(`one lockfile per ecosystem: found ${found.sort().join(', ')} (${ecosystem})`);
  }
  return findings;
}
