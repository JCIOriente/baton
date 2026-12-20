// Deployables and their kinds (#137 spec 4a): the `deployables` key of .baton/config.json, kind
// detection, the library manifest checks and the session-context lines.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { manifests } from './detect.mjs';
import { read, readJson } from './files.mjs';

export const KINDS = Object.freeze(['web-app', 'node-service', 'rust-service', 'desktop-app', 'library', 'cli']);

const ENTRY_KEYS = ['path', 'kind', 'stacks', 'skip', 'dependsOn'];
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PATH_PROBLEM = "must be '.' or a repo-relative directory: segments joined by '/', none empty, '.' or '..', and no backslash";

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// A key that isn't kebab-case is shown quoted, so a control character in it can't break the line.
const show = (key) => (KEBAB.test(key) ? key : JSON.stringify(key));

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it rejects.
const CONTROL = /[\x00-\x1f\x7f]/;

export const validPath = (path) =>
  typeof path === 'string' &&
  !CONTROL.test(path) &&
  (path === '.' || (!path.includes('\\') && path.split('/').every((s) => s !== '' && s !== '.' && s !== '..')));

// A value shown as 'x' when plain, as JSON otherwise, so a newline or control character can't break the line.
const quote = (v, plain) => (typeof v === 'string' && plain.test(v) && !CONTROL.test(v) ? `'${v}'` : JSON.stringify(v));
const PLAIN_PATH = /^[\w@./-]+$/;

/** One problem per strongly connected component of `edges` (path to paths), by the spec's depth-first walk. */
function cycleProblems(order, edges) {
  // Tarjan's algorithm; components come out in any order, so each is keyed by its first path in `order`.
  const index = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];
  const visit = (v) => {
    index.set(v, index.size);
    low.set(v, index.get(v));
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v)) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) !== index.get(v)) return;
    const members = [];
    let w;
    do {
      w = stack.pop();
      onStack.delete(w);
      members.push(w);
    } while (w !== v);
    if (members.length > 1) components.push(new Set(members));
  };
  for (const p of order) if (!index.has(p)) visit(p);
  const problems = [];
  for (const members of components.sort((x, y) => Math.min(...[...x].map((p) => order.indexOf(p))) - Math.min(...[...y].map((p) => order.indexOf(p))))) {
    const walk = [];
    const done = new Set();
    const find = (v) => {
      const at = walk.indexOf(v);
      if (at !== -1) return [...walk.slice(at), v];
      if (done.has(v)) return null;
      walk.push(v);
      for (const w of edges.get(v)) {
        if (!members.has(w)) continue;
        const cycle = find(w);
        if (cycle) return cycle;
      }
      walk.pop();
      done.add(v);
      return null;
    };
    const cycle = find(order.find((p) => members.has(p)));
    problems.push(`deployables: dependsOn has a cycle: ${cycle.map((p) => (PLAIN_PATH.test(p) ? p : JSON.stringify(p))).join(' -> ')}`);
  }
  return problems;
}

/** Problems in `deployables`, each as `deployables...`. Absent or `[]` is not a problem. `skip` is config.mjs's. */
export function validateDeployables(config) {
  const { deployables } = config;
  if (deployables === undefined) return [];
  if (!Array.isArray(deployables)) return ['deployables must be an array'];
  const topStacks = Array.isArray(config.stacks) ? config.stacks : [];
  const recorded = deployables.filter((d) => isPlainObject(d) && validPath(d.path)).map((d) => d.path);
  const problems = [];
  const firstAt = new Map();
  const edges = new Map();
  deployables.forEach((entry, i) => {
    const at = `deployables[${i}]`;
    if (!isPlainObject(entry)) {
      problems.push(`${at} must be an object`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!ENTRY_KEYS.includes(key)) problems.push(`${at}.${show(key)}: unknown key (known: ${ENTRY_KEYS.join(', ')})`);
    }
    for (const key of ['path', 'kind']) if (!Object.hasOwn(entry, key)) problems.push(`${at}.${key}: required`);
    if (Object.hasOwn(entry, 'kind') && !KINDS.includes(entry.kind)) {
      // Anything but a kebab-case string is shown as JSON: a newline or an object can't break or crash the line.
      const kind = typeof entry.kind === 'string' && KEBAB.test(entry.kind) ? `'${entry.kind}'` : JSON.stringify(entry.kind);
      problems.push(`${at}.kind: unknown kind ${kind} (known: ${KINDS.join(', ')})`);
    }
    if (Object.hasOwn(entry, 'path')) {
      if (!validPath(entry.path)) problems.push(`${at}.path: ${PATH_PROBLEM}`);
      else if (firstAt.has(entry.path)) problems.push(`${at}.path: duplicate of deployables[${firstAt.get(entry.path)}].path`);
      else firstAt.set(entry.path, i);
    }
    if (Object.hasOwn(entry, 'stacks')) problems.push(...stackProblems(at, entry.stacks, topStacks));
    if (Object.hasOwn(entry, 'dependsOn')) problems.push(...dependsOnProblems(at, entry, recorded, edges));
  });
  const order = [...firstAt.keys()];
  for (const p of order) if (!edges.has(p)) edges.set(p, []);
  return [...problems, ...cycleProblems(order, edges)];
}

function stackProblems(at, stacks, topStacks) {
  if (!Array.isArray(stacks) || stacks.length === 0) return [`${at}.stacks must be a non-empty array of stack names`];
  const problems = [];
  const seen = new Set();
  for (const s of stacks) {
    if (!topStacks.includes(s)) problems.push(`${at}.stacks: ${quote(s, KEBAB)} isn't in the top-level stacks (${topStacks.join(', ') || 'none'})`);
    else if (seen.has(s)) problems.push(`${at}.stacks: duplicate stack ${quote(s, KEBAB)}`);
    seen.add(s);
  }
  return problems;
}

/** The `dependsOn` problems of one entry; its valid edges go into `edges`, keyed by its path. */
function dependsOnProblems(at, entry, recorded, edges) {
  const { dependsOn } = entry;
  if (!Array.isArray(dependsOn)) return [`${at}.dependsOn must be an array of deployable paths`];
  const problems = [];
  const seen = new Set();
  const out = [];
  for (const p of dependsOn) {
    const shown = validPath(p) ? quote(p, PLAIN_PATH) : JSON.stringify(p);
    if (!recorded.includes(p)) problems.push(`${at}.dependsOn: ${shown} isn't a recorded deployable path`);
    else if (p === entry.path) problems.push(`${at}.dependsOn: ${shown} is the entry itself`);
    else if (seen.has(p)) problems.push(`${at}.dependsOn: duplicate path ${shown}`);
    else out.push(p);
    seen.add(p);
  }
  if (validPath(entry.path) && !edges.has(entry.path)) edges.set(entry.path, out);
  return problems;
}

const npmDeps = (pkg) => ({ ...pkg?.dependencies, ...pkg?.devDependencies });
const cargoDepends = (cargo, crate) => new RegExp(`^\\s*${crate}\\s*=`, 'm').test(cargo);
const PACKAGE_TABLE = /^\s*\[package\]\s*(#.*)?$/m;
const WORKSPACE_TABLE = /^\s*\[workspace(\.[^\]]*)?\]\s*(#.*)?$/m;

const isNpmWorkspaceRoot = (pkg) => pkg?.workspaces !== undefined;
const isCargoVirtualRoot = (cargo) => WORKSPACE_TABLE.test(cargo) && !PACKAGE_TABLE.test(cargo);

/** The `[package]` table's body, or '' when there is none. */
function packageTable(cargo) {
  const lines = cargo.split('\n');
  const start = lines.findIndex((l) => PACKAGE_TABLE.test(l));
  if (start === -1) return '';
  const end = lines.findIndex((l, i) => i > start && /^\s*\[/.test(l));
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n');
}

const SERVICE_CRATES = ['axum', 'actix-web', 'poem', 'rocket'];
const SERVICE_PACKAGES = ['express', 'fastify', 'hono', '@nestjs/core'];

/** The kind the manifests suggest, by the spec's Detection order, or null with no manifest. */
export function detectKind(root) {
  // An unparseable package.json counts as one with no dependencies, as detectStacks reads it.
  const pkgs = manifests(root, 'package.json').map((p) => readJson(p) ?? {});
  const cargos = manifests(root, 'Cargo.toml').map((p) => ({ path: p, text: read(p) }));
  if (pkgs.length === 0 && cargos.length === 0) return null;
  const found = (kind, evidence) => ({ kind, evidence });

  if (cargos.some((c) => cargoDepends(c.text, 'tauri')) || pkgs.some((p) => npmDeps(p)['@tauri-apps/api'])) {
    return found('desktop-app', 'tauri found');
  }
  if (pkgs.some((p) => npmDeps(p).react)) return found('web-app', 'react found');
  const crate = SERVICE_CRATES.find((name) => cargos.some((c) => cargoDepends(c.text, name)));
  if (crate) return found('rust-service', `${crate} found`);
  const pkg = SERVICE_PACKAGES.find((name) => pkgs.some((p) => npmDeps(p)[name]));
  if (pkg) return found('node-service', `${pkg} found`);
  const binary =
    pkgs.some((p) => p.bin !== undefined) || cargos.some((c) => /^\s*\[\[bin\]\]/m.test(c.text) || existsSync(join(dirname(c.path), 'src', 'main.rs')));
  if (binary) return found('cli', 'binary target found');
  return found('library', 'manifest without an app framework or binary');
}

/** The npm and Cargo package manifests directly in `path`, each 'publishable', 'private' or 'none'. */
export function libraryManifests(root, path) {
  const dir = join(root, path);
  let npm = 'none';
  if (existsSync(join(dir, 'package.json'))) {
    const pkg = readJson(join(dir, 'package.json'));
    // An unparseable package.json counts as publishable, which keeps the publish gate applicable.
    if (!isNpmWorkspaceRoot(pkg)) npm = pkg?.private === true ? 'private' : 'publishable';
  }
  let cargo = 'none';
  if (existsSync(join(dir, 'Cargo.toml'))) {
    const text = read(join(dir, 'Cargo.toml'));
    if (!isCargoVirtualRoot(text)) cargo = /^\s*publish\s*=\s*false\b/m.test(packageTable(text)) ? 'private' : 'publishable';
  }
  return { npm, cargo };
}

/** True when either ecosystem's package manifest in `path` is publishable, or there is none. */
export function isPublishable(root, path) {
  const { npm, cargo } = libraryManifests(root, path);
  return npm === 'publishable' || cargo === 'publishable' || (npm === 'none' && cargo === 'none');
}

/** The repo-relative POSIX directories of the package manifests the manifest search finds, sorted. */
export function packageDirs(root) {
  const dirs = new Set();
  const add = (p) => dirs.add(relative(root, dirname(p)).split(sep).join('/') || '.');
  for (const p of manifests(root, 'package.json')) if (!isNpmWorkspaceRoot(readJson(p))) add(p);
  for (const p of manifests(root, 'Cargo.toml')) if (!isCargoVirtualRoot(read(p))) add(p);
  return [...dirs].sort();
}

const OUTSIDE_SHOWN = 5;
const PLAIN_DIR = /^[A-Za-z0-9._/-]+$/;

/** The session-context lines: a kind line per entry, the outside-directories line, or the detected trigger. Reads no files. */
export function kindContextLines({ config, pluginRoot, detected, outside = [] }) {
  const { deployables } = config;
  if (Array.isArray(deployables) && deployables.length > 0) {
    const lines = deployables.map(({ kind, path }) => `Kind: ${kind} (path: ${path}). Read its profile with the stack guides: ${pluginRoot}/kinds/${kind}.md`);
    if (outside.length > 0) {
      const dirs = outside.slice(0, OUTSIDE_SHOWN).map((dir) => (PLAIN_DIR.test(dir) ? dir : JSON.stringify(dir)));
      const more = outside.length > OUTSIDE_SHOWN ? ` and ${outside.length - OUTSIDE_SHOWN} more` : '';
      lines.push(
        `Package directories outside every recorded deployable: ${dirs.join(', ')}${more}. baton:spec records them with the decision brief (templates/decision-brief.md).`,
      );
    }
    return lines;
  }
  if (deployables === undefined && detected) {
    return [
      `No recorded kind (detected ${detected.kind}: ${detected.evidence}): baton:spec and baton:init record it with the decision brief (templates/decision-brief.md).`,
    ];
  }
  return [];
}

/** One doctor finding per entry whose path isn't a directory inside the repo (symlinks resolved). */
export function deployablePathFindings({ root, config }) {
  const deployables = Array.isArray(config.deployables) ? config.deployables : [];
  const top = realpathSync(root);
  const findings = [];
  deployables.forEach((entry, i) => {
    const path = entry?.path;
    if (typeof path !== 'string') return;
    const finding = `deployables[${i}].path '${path}' is not a directory in this repo`;
    try {
      const real = realpathSync(join(root, path));
      if ((real !== top && !real.startsWith(top + sep)) || !statSync(real).isDirectory()) findings.push(finding);
    } catch (err) {
      if (!['ENOENT', 'ENOTDIR', 'ELOOP'].includes(err.code)) throw err;
      findings.push(finding);
    }
  });
  return findings;
}
