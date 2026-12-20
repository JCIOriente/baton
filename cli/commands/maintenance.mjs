import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applicableGates } from '../lib/catalog.mjs';
import { branchWithoutConfig, loadConfig } from '../lib/config.mjs';
import { lockfileFindings } from '../lib/deployables.mjs';
import { detectStacks } from '../lib/detect.mjs';
import { coverageFindings, normalizeStep, orderFindings } from '../lib/gates.mjs';
import { GITIGNORE_FORMS, git, isInWorktrees, listWorktrees, showFile } from '../lib/git.mjs';
import { commitGatesStatus, guardStatus, isDisposableClone, isMainCheckout } from '../lib/git-guard.mjs';
import { deployablePathFindings } from '../lib/kinds.mjs';
import { factsVsInstalled, installedVersions, loadProvenance, upstreamFindings } from '../lib/provenance.mjs';
import { RELEASE_FILES, releaseFindings } from '../lib/release.mjs';
import { runShell } from '../lib/util.mjs';
import { opts, PLUGIN_ROOT, print } from './shared.mjs';

export function doctor(argv) {
  const { values } = opts(argv);
  const findings = doctorFindings({ loaded: loadConfig(), pluginRoot: PLUGIN_ROOT });
  if (values.json) print(findings);
  else print(findings.length ? findings.map((f) => `- [${f.kind}] ${f.message}`).join('\n') : 'No problems found.');
  if (findings.length) process.exitCode = 1;
}

/** What `baton doctor` reports for a loaded config: `{ kind, message }` findings, in report order. */
export function doctorFindings({ loaded, pluginRoot }) {
  const findings = [];
  if (!loaded.found) {
    const branch = branchWithoutConfig(loaded);
    const message = branch ? `${branch[0]} (${branch[1].hint.replace(/\.$/, '')})` : 'No .baton/config.json (run `baton init`)';
    findings.push({ kind: 'config', message });
  }
  // The checks of the config and its files read the checkout this runs in (`top`); the guard
  // checks read the main checkout (`root`).
  const { root, top, config } = loaded;

  for (const step of [...config.setup, ...config.validate]) {
    const tool = step.run.trim().split(/\s+/)[0];
    if (!/^[\w.-]+$/.test(tool)) continue;
    if (runShell(`command -v ${tool} >/dev/null 2>&1`) !== 0)
      findings.push({ kind: 'tool', message: `'${tool}' (used by '${step.name ?? step.run}') is not on PATH` });
    if (step.cwd && !existsSync(join(top, step.cwd)))
      findings.push({ kind: 'config', message: `cwd '${step.cwd}' of '${step.name ?? step.run}' does not exist` });
  }
  if (Object.hasOwn(config.git, 'worktreeRoot')) {
    findings.push({ kind: 'config', message: 'git.worktreeRoot is no longer used; worktrees always live in .worktrees/ (delete the key)' });
  }
  const notEnabled = detectStacks(top).stacks.filter((s) => !config.stacks.includes(s));
  if (notEnabled.length) findings.push({ kind: 'stacks', message: `Detected but not enabled: ${notEnabled.join(', ')}` });

  for (const f of factsVsInstalled(loadProvenance(pluginRoot), installedVersions(top))) {
    findings.push({
      ...f,
      message: `${f.pkg.replace(/^\w+:/, '')} ${f.installed} installed, but ${f.file} assumes ${f.requires} (${f.fact}). Upgrade, or record the exception in the project conventions.`,
    });
  }

  if (loaded.found) {
    const files = {};
    for (const path of [...RELEASE_FILES, 'package.json', 'Cargo.toml']) {
      if (existsSync(join(top, path))) files[path] = readFileSync(join(top, path), 'utf8');
    }
    findings.push(...releaseFindings({ config, files }));
    findings.push(...coverageFindings(config, applicableGates({ root: top, config }), top));
    findings.push(...orderFindings(config.validate.map(normalizeStep)));
    for (const message of [...lockfileFindings({ root: top, config }), ...deployablePathFindings({ root: top, config })]) {
      findings.push({ kind: 'deployables', message });
    }
  }

  // The guard stands down in CI and cloud sessions; a bare repo has no main checkout to protect.
  if (loaded.found && config.hooks.worktreeOnly && !isDisposableClone() && isMainCheckout(root)) {
    const guard = guardStatus(root);
    if (guard !== 'installed') findings.push({ kind: 'worktree', message: `The git guard is ${guard} (run \`baton hooks install\`)` });
    // symbolic-ref also answers on an unborn branch, where `rev-parse HEAD` fails.
    const head = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root, allowFail: true });
    const branch = head.code === 0 ? head.stdout : 'a detached HEAD';
    if (branch !== config.git.baseBranch) {
      findings.push({
        kind: 'worktree',
        message: `The main checkout ${root} is on ${branch}, not ${config.git.baseBranch}. Switch it back; changes happen in linked worktrees.`,
      });
    }
    for (const w of listWorktrees(root)) {
      if (w.path !== root && !isInWorktrees(root, w.path)) {
        findings.push({ kind: 'worktree', message: `worktree ${w.branch ?? '(detached)'} is outside .worktrees/ (${w.path})` });
      }
    }
    // The committed file, as tools that read only .gitignore see it. git drops trailing whitespace, not leading.
    const gitignore = showFile(root, 'HEAD', '.gitignore') ?? '';
    if (!gitignore.split('\n').some((line) => GITIGNORE_FORMS.includes(line.trimEnd()))) {
      findings.push({ kind: 'worktree', message: ".gitignore doesn't ignore .worktrees/ (add the line /.worktrees/ in a PR)" });
    }
  }
  // Unlike the guard, the commit gates run in linked worktrees, so they matter whatever hooks.worktreeOnly says.
  if (loaded.found && !isDisposableClone() && commitGatesStatus(root, config) === 'missing') {
    findings.push({ kind: 'worktree', message: 'The commit-gates hook is missing, but a validate step runs in the commit stage (run `baton hooks install`)' });
  }

  return findings;
}

export async function upstream(argv) {
  const { values } = opts(argv);
  const findings = await upstreamFindings(loadProvenance(PLUGIN_ROOT));
  if (values.json) print(findings);
  else if (!findings.length) print('Upstream sources and asserted versions are current.');
  else {
    const lines = [];
    for (const f of findings) {
      if (f.kind === 'upstream') {
        lines.push(`UPSTREAM ${f.source} (${f.repo}) is ${f.ahead} commits ahead of the baseline${f.truncated ? ' (file list truncated)' : ''}:`);
        for (const c of f.changed) lines.push(`  ${c.status.padEnd(9)} ${c.filename} (+${c.additions} -${c.deletions}) -> ${c.local}`);
      } else if (f.kind === 'release') lines.push(`RELEASE  ${f.pkg} latest ${f.latest} is outside ${f.requires}: re-check ${f.file} (${f.fact})`);
      else lines.push(`ERROR    ${f.source ?? f.fact}: ${f.message}`);
    }
    print(lines.join('\n'));
  }
  if (findings.length) process.exitCode = 1;
}
