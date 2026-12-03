import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function read(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

/** Find manifests at the root and one level down (covers simple monorepos: apps/*, crates/*). */
export function manifests(root, name) {
  const found = [];
  if (existsSync(join(root, name))) found.push(join(root, name));
  for (const dir of ['.', 'apps', 'packages', 'crates', 'services']) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'target') continue;
      const p = join(base, entry.name, name);
      if (existsSync(p) && !found.includes(p)) found.push(p);
    }
  }
  return found;
}

/** True when a package.json (with dependencies or devDependencies) or a Cargo.toml exists at the root or one level down. */
export function hasDependencies(root) {
  if (manifests(root, 'Cargo.toml').length) return true;
  return manifests(root, 'package.json').some((p) => {
    const pkg = readJson(p);
    if (pkg === null) return true; // unparseable: keep the dependency gates applicable
    return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
  });
}

/** Berry when `.yarnrc.yml` exists or package.json `packageManager` is yarn@2 or later; classic otherwise. */
function isYarnBerry(root) {
  if (existsSync(join(root, '.yarnrc.yml'))) return true;
  const declared = readJson(join(root, 'package.json'))?.packageManager;
  const major = typeof declared === 'string' ? /^yarn@(\d+)/.exec(declared)?.[1] : undefined;
  return major !== undefined && Number(major) >= 2;
}

/** Guess stacks and a package manager from manifests. Used only to seed `baton init`. */
export function detectStacks(root) {
  const stacks = new Set();
  let packageManager = null;

  for (const p of manifests(root, 'package.json')) {
    const pkg = readJson(p) ?? {};
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    stacks.add('javascript');
    if (deps.typescript || existsSync(join(p, '..', 'tsconfig.json'))) stacks.add('typescript');
    if (deps.react) stacks.add('react');
    if (!deps.react || deps.express || deps.fastify || deps.hono || deps['@nestjs/core']) stacks.add('node');
    if (deps['@playwright/test']) stacks.add('e2e');
    if (deps['react-intl'] || deps.i18next || deps['@formatjs/intl'] || deps['@lingui/core']) stacks.add('i18n');
  }
  if (stacks.has('typescript')) stacks.delete('javascript');

  if (existsSync(join(root, 'pnpm-lock.yaml'))) packageManager = 'pnpm';
  else if (existsSync(join(root, 'bun.lockb')) || existsSync(join(root, 'bun.lock'))) packageManager = 'bun';
  else if (existsSync(join(root, 'yarn.lock'))) packageManager = isYarnBerry(root) ? 'yarn' : 'yarn-classic';
  else if (existsSync(join(root, 'package-lock.json'))) packageManager = 'npm';

  for (const p of manifests(root, 'Cargo.toml')) {
    stacks.add('rust');
    const cargo = read(p);
    if (/^\s*tokio-postgres\s*=/m.test(cargo)) stacks.add('rust-tokio-postgres').add('postgres');
    if (/^\s*(fluent|fluent-bundle|icu|icu_\w+)\s*=/m.test(cargo)) stacks.add('i18n');
    if (/^\s*(axum|actix-web|poem|rocket)\s*=/m.test(cargo)) stacks.add('api');
  }
  if (['openapi.yaml', 'openapi.yml', 'openapi.json'].some((f) => existsSync(join(root, f)) || existsSync(join(root, 'api', f)))) {
    stacks.add('openapi').add('api');
  }

  return { stacks: [...stacks], packageManager };
}

/** Suggest per-worktree setup commands (worktrees don't share installed dependencies). */
export function suggestSetup({ packageManager }) {
  if (!packageManager) return [];
  const install = {
    npm: 'npm ci',
    pnpm: 'pnpm install --frozen-lockfile',
    yarn: 'yarn install --immutable',

    bun: 'bun install --frozen-lockfile',
  }[packageManager];
  return install ? [{ name: 'install', run: install }] : [];
}
