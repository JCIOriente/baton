// @ts-check
// The direction check of `baton structure` (docs/specs/2026-12-06-monorepos.md, Domain model,
// Edge): the dependencies between recorded deployables that `dependsOn` doesn't list. Reads
// package.json and Cargo.toml only; a manifest that doesn't parse has no edges, and Cargo.toml is
// read line by line by section headers, with no TOML parser.
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { deployableManifests, ownerOf } from './deployables.mjs';
import { read, readJson } from './detect.mjs';

const NPM_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const PATH_SPECIFIER = /^(file|link|workspace):(.*)$/;
const CARGO_HEADER = /^\s*\[\s*(.*?)\s*\]\s*(?:#.*)?$/;
const CARGO_DEP_SECTION = /^(?:target\..+\.)?(?:dependencies|dev-dependencies|build-dependencies)$/;
const CARGO_DEP_TABLE = /^(?:target\..+\.)?(?:dependencies|dev-dependencies|build-dependencies)\.([\w-]+)$/;
const WORKSPACE_DEPS = 'workspace.dependencies';

/** @param {string} a @param {string} b */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The repo-relative POSIX path of `abs`, or null when it is outside `root`. @param {string} root @param {string} abs */
function insideRoot(root, abs) {
  const rel = relative(root, abs);
  if (rel === '') return '.';
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

/**
 * The dependencies a Cargo.toml names with a `path` or `workspace = true`, and the `path` of each
 * `[workspace.dependencies]` entry. Sections are told by their headers; a key outside a
 * dependency section is not read.
 * @param {string} text
 * @returns {{ deps: { name: string, path?: string, workspace?: boolean }[], workspaceDeps: Map<string, string> }}
 */
function parseCargo(text) {
  /** @type {{ name: string, path?: string, workspace?: boolean }[]} */
  const deps = [];
  /** @type {Map<string, string>} */
  const workspaceDeps = new Map();
  /** @type {{ kind: 'deps' | 'workspace' | 'table' | 'workspaceTable', name?: string } | null} */
  let section = null;
  /** @type {Map<string, { name: string, path?: string, workspace?: boolean }>} */
  const tables = new Map();
  for (const line of text.split('\n')) {
    const header = CARGO_HEADER.exec(line);
    if (header) {
      const title = header[1];
      const table = CARGO_DEP_TABLE.exec(title);
      if (CARGO_DEP_SECTION.test(title)) section = { kind: 'deps' };
      else if (title === WORKSPACE_DEPS) section = { kind: 'workspace' };
      else if (table) section = { kind: 'table', name: table[1] };
      else if (title.startsWith(`${WORKSPACE_DEPS}.`)) section = { kind: 'workspaceTable', name: title.slice(WORKSPACE_DEPS.length + 1) };
      else section = null;
      continue;
    }
    if (section === null) continue;
    const body = line.replace(/#.*$/, '');
    const path = /(?:^|[\s{,])path\s*=\s*"([^"]*)"/.exec(body)?.[1];
    const workspace = /(?:^|[\s{,])workspace\s*=\s*true\b/.test(body);
    if (section.kind === 'table' || section.kind === 'workspaceTable') {
      const name = /** @type {string} */ (section.name);
      if (section.kind === 'workspaceTable') {
        if (path !== undefined) workspaceDeps.set(name, path);
        continue;
      }
      if (path === undefined && !workspace) continue;
      const dep = tables.get(name) ?? { name };
      if (!tables.has(name)) {
        tables.set(name, dep);
        deps.push(dep);
      }
      if (path !== undefined) dep.path = path;
      if (workspace) dep.workspace = true;
      continue;
    }
    const inline = /^\s*"?([\w-]+)"?\s*=\s*\{(.*)\}/.exec(body);
    const dotted = /^\s*"?([\w-]+)"?\.(path|workspace)\s*=\s*(.+)$/.exec(body);
    if (section.kind === 'workspace') {
      if (inline && path !== undefined) workspaceDeps.set(inline[1], path);
      else if (dotted?.[2] === 'path') workspaceDeps.set(dotted[1], dotted[3].trim().replace(/^"|"$/g, ''));
    } else if (inline) {
      if (path !== undefined || workspace) deps.push({ name: inline[1], ...(path !== undefined && { path }), ...(workspace && { workspace }) });
    } else if (dotted) {
      const value = dotted[3].trim();
      if (dotted[2] === 'path') deps.push({ name: dotted[1], path: value.replace(/^"|"$/g, '') });
      else if (value === 'true') deps.push({ name: dotted[1], workspace: true });
    }
  }
  return { deps, workspaceDeps };
}

/**
 * The edges no `dependsOn` lists, as `{ manifest, from, to, dependency }` sorted by manifest, then
 * target, then dependency. `manifest` is repo-relative; `from` and `to` are deployable paths. With
 * fewer than two deployables there is nothing to check.
 * @param {{ root: string, config: { deployables?: { path: string, dependsOn?: string[] }[] } }} input
 * @returns {{ manifest: string, from: string, to: string, dependency: string }[]}
 */
export function directionFindings({ root, config }) {
  const deployables = config.deployables ?? [];
  if (deployables.length < 2) return [];
  const rel = (/** @type {string} */ abs) => relative(root, abs).split(sep).join('/');

  // The deployable that owns each npm package name, first recorded wins.
  /** @type {Map<string, string>} */
  const nameOwner = new Map();
  for (const { path } of deployables) {
    for (const file of deployableManifests(root, path, deployables, 'package.json')) {
      const name = readJson(file)?.name;
      if (typeof name === 'string' && !nameOwner.has(name)) nameOwner.set(name, path);
    }
  }
  const rootCargo = parseCargo(read(join(root, 'Cargo.toml')));

  /** The deployable owning the path `target` (relative to `base`), or null when it leaves the repo or no one holds it. */
  const ownerAt = (/** @type {string} */ base, /** @type {string} */ target) => {
    const inside = insideRoot(root, resolve(base, target));
    return inside === null ? null : ownerOf(inside, deployables);
  };

  /** @type {{ manifest: string, from: string, to: string, dependency: string }[]} */
  const found = [];
  const seen = new Set();
  for (const entry of deployables) {
    const from = entry.path;
    const allowed = entry.dependsOn ?? [];
    const add = (/** @type {string} */ manifest, /** @type {string | null | undefined} */ to, /** @type {string} */ dependency) => {
      const key = JSON.stringify([manifest, to, dependency]);
      if (to == null || to === from || allowed.includes(to) || seen.has(key)) return;
      seen.add(key);
      found.push({ manifest, from, to, dependency });
    };

    for (const file of deployableManifests(root, from, deployables, 'package.json')) {
      const pkg = readJson(file);
      if (pkg === null || typeof pkg !== 'object') continue;
      for (const section of NPM_SECTIONS) {
        const table = pkg[section];
        if (table === null || typeof table !== 'object' || Array.isArray(table)) continue;
        for (const [dependency, specifier] of Object.entries(table)) {
          add(rel(file), nameOwner.get(dependency), dependency);
          const spec = PATH_SPECIFIER.exec(typeof specifier === 'string' ? specifier : '');
          // `workspace:*` and `workspace:^1` are versions; only a `workspace:` path is resolved.
          if (spec && (spec[1] !== 'workspace' || /^\.{0,2}\//.test(spec[2]) || /^\.\.?$/.test(spec[2])))
            add(rel(file), ownerAt(dirname(file), spec[2]), dependency);
        }
      }
    }

    for (const file of deployableManifests(root, from, deployables, 'Cargo.toml')) {
      for (const dep of parseCargo(read(file)).deps) {
        if (dep.path !== undefined) add(rel(file), ownerAt(dirname(file), dep.path), dep.name);
        if (dep.workspace) {
          const shared = rootCargo.workspaceDeps.get(dep.name);
          if (shared !== undefined) add(rel(file), ownerAt(root, shared), dep.name);
        }
      }
    }
  }
  return found.sort((a, b) => compare(a.manifest, b.manifest) || compare(a.to, b.to) || compare(a.dependency, b.dependency));
}
