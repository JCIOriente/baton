import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CONFIG_DIR, configPath, DEFAULT_CONFIG, loadConfig } from '../lib/config.mjs';
import { buildContext } from '../lib/context.mjs';
import { detectStacks, suggestSetup } from '../lib/detect.mjs';
import { addWorktreesLine, currentTop, detectBaseBranch, repoRoot } from '../lib/git.mjs';
import { installGuard } from '../lib/git-guard.mjs';
import { detectKind } from '../lib/kinds.mjs';
import { getProvider } from '../lib/providers/github.mjs';
import { suggestValidate, YARN_CLASSIC_NOTE } from '../lib/suggest.mjs';
import { BatonError, deepMerge } from '../lib/util.mjs';
import { opts, PLUGIN_ROOT, print, requireConfig } from './shared.mjs';

export function init(argv) {
  const { values } = opts(argv, { force: { type: 'boolean' }, labels: { type: 'boolean' } });
  const root = repoRoot();
  // Written into the checkout this runs in, so a reconfiguration can happen in a linked worktree.
  const top = currentTop();
  const path = configPath(top);
  if (existsSync(path) && !values.force) {
    throw new BatonError(`${relative(top, path)} already exists`, { hint: 'Use --force to overwrite.' });
  }
  const { stacks, packageManager } = detectStacks(top);
  const baseBranch = detectBaseBranch(root);
  const detected = detectKind(top);
  const base = { stacks, ...(detected && { deployables: [{ path: '.', kind: detected.kind }] }) }; // Detected, and read by suggestValidate.
  const config = {
    project: root.split('/').pop(),
    ...base,
    tasks: { provider: 'github', repo: null },
    git: { baseBranch, branchPrefix: DEFAULT_CONFIG.git.branchPrefix, mergeStrategy: 'squash' },
    setup: suggestSetup({ packageManager }),
    validate: suggestValidate({ root: top, packageManager, config: { ...base, release: DEFAULT_CONFIG.release, git: { ...DEFAULT_CONFIG.git, baseBranch } } }),
    workflow: DEFAULT_CONFIG.workflow,
    hooks: DEFAULT_CONFIG.hooks,
    release: DEFAULT_CONFIG.release,
    docs: DEFAULT_CONFIG.docs,
    conventions: [],
  };
  mkdirSync(join(top, CONFIG_DIR), { recursive: true });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  for (const d of [config.docs.specs, config.docs.plans]) mkdirSync(join(top, d), { recursive: true });
  // Next to the config, so the adoption commit carries both.
  const ignored = addWorktreesLine(join(top, '.gitignore'));
  // The config just written, merged over defaults.
  if (values.labels) getProvider(deepMerge(DEFAULT_CONFIG, config), root).ensureLabels();
  const kind = detected ? `\nKind: ${detected.kind} (${detected.evidence}). The decision brief confirms it.` : '';
  const added = `${kind}${ignored ? '\nAdded /.worktrees/ to .gitignore; commit it with .baton/config.json.' : ''}${packageManager === 'yarn-classic' ? `\n${YARN_CLASSIC_NOTE}` : ''}`;
  print(values.json ? config : `Wrote ${relative(top, path)}\n${JSON.stringify(config, null, 2)}${added}`);
}

export function labels(argv) {
  const { values } = opts(argv);
  const { root, config } = requireConfig();
  const made = getProvider(config, root).ensureLabels();
  print(values.json ? made : `Labels ensured: ${made.join(', ')}`);
}

export function showConfig(argv) {
  const { values } = opts(argv);
  const loaded = loadConfig();
  print(values.json ? loaded : { found: loaded.found, path: loaded.path, config: loaded.config });
}

export function context() {
  let text;
  try {
    text = buildContext(loadConfig(), { pluginRoot: PLUGIN_ROOT });
  } catch (err) {
    // Never break session start. Outside a git repo there is nothing to say;
    // otherwise surface the problem as context so the agent can report it.
    if (err instanceof BatonError && err.message.startsWith('Not inside a git repository')) return;
    text = `<baton>\nbaton could not load this repo's config: ${err.message}\n</baton>`;
  }
  print(text);
}

export function hooks(argv) {
  const [sub, ...rest] = argv;
  if (sub !== 'install') throw new BatonError(`Unknown hooks subcommand '${sub ?? ''}'`, { hint: 'Run `baton hooks install`.' });
  const { values } = opts(rest);
  const res = installGuard(repoRoot());
  if (values.json) return print(res);
  const lines = [`Wrote ${res.script} (the guard script, refreshed on every run).`];
  if (res.stub) {
    lines.push(`Wrote ${res.stub} (the pre-commit hook that runs it).`);
    lines.push(
      res.changed ? 'Commits in the main checkout are now refused while hooks.worktreeOnly is on.' : 'It was already installed; behavior is unchanged.',
    );
    lines.push(`To remove the guard, delete ${res.script}, ${res.gates} and ${res.stub}.`);
  } else {
    lines.push(`Left the hooks unchanged: ${res.reason}. Add these lines to that pre-commit hook or hook manager:`);
    lines.push(res.managerLine);
    lines.push(`To remove the guard, delete ${res.script}, ${res.gates} and those lines.`);
  }
  print(lines.join('\n'));
}
