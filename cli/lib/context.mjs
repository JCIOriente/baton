import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BASELINE_GUIDE, configPath } from './config.mjs';
import { outsideDirs } from './deployables.mjs';
import { detectStacks } from './detect.mjs';
import { DEFAULT_STAGES, normalizeStep } from './gates.mjs';
import { currentBranch, currentTop, issueFromBranch } from './git.mjs';
import { guardStatus, isDisposableClone, isMainCheckout } from './git-guard.mjs';
import { detectKind, kindContextLines } from './kinds.mjs';
import { presetContextLines } from './presets.mjs';

// Agents skip optional skills often, so the rules that must never be skipped are always in context.
export const ALWAYS_RULES = [
  'Never work on a task you have not claimed (`baton start <n>`), and edit only inside its worktree.',
  'GitHub: call `gh api` with REST paths (`repos/{owner}/{repo}/...`), never `gh issue`, `gh pr`, `gh repo` or other gh subcommands: they use GraphQL, which Claude Code cloud sessions refuse. See docs/github.md.',
  'Every changed line traces back to the task: no drive-by refactors or reformatting; mention unrelated problems instead of fixing them.',
  'If a requirement is ambiguous or a simpler approach exists, say so and ask before building.',
  "A technology, dependency or architecture new to the repo, or user-visible behavior, is the user's call even when the request only describes outcomes: present 2-3 options with your lean and wait. Never pick one and write it down as decided.",
  'Never say done, fixed or passing without fresh `baton verify` output from after your last change.',
  'Before adding, upgrading or replacing a dependency, load baton:deps. Never take a version from memory.',
];

// Replaces the task-only first rule while hooks.worktreeOnly is on.
const TASK_WORKTREE_RULE = 'Never work on a task you have not claimed (`baton start <n>`), and edit only inside its worktree.';
export const WORKTREE_RULE =
  'Never edit or commit in the main checkout. Task work happens in the worktree from `baton start <n>`; anything else (specs, plans, docs, config) in one from `baton worktree add <name>`. Never use `git commit --no-verify`. Every worktree lives in .worktrees/ at the repo root, made by baton start or baton worktree add; never git worktree add elsewhere.';

/**
 * Build the text injected at session start. Only the stacks and rules the project
 * enabled are referenced, so unrelated guidance never enters the context.
 */
export function buildContext({ root, top = root, found, config }, { pluginRoot, cwd = process.cwd() }) {
  if (!found && top !== root && existsSync(configPath(root))) {
    return [
      '<baton>',
      "This checkout's branch has no .baton/config.json, but the main checkout has one.",
      'The branch predates the config: rebase or merge the base branch into it. Do not run `baton init` here.',
      '</baton>',
    ].join('\n');
  }
  if (!found) {
    return [
      '<baton>',
      'baton is installed but this repo has no .baton/config.json.',
      'If the user wants the baton workflow here, use the baton:init skill. Otherwise ignore baton.',
      '</baton>',
    ].join('\n');
  }

  const lines = ['<baton>', `Project: ${config.project ?? root}. This repo uses the baton workflow.`];
  lines.push('Load the baton:workflow skill before starting any feature, bug fix or task in this repo.');
  lines.push('', 'Always, even without loading a skill:');
  const worktreeOnly = config.hooks.worktreeOnly;
  for (const rule of ALWAYS_RULES) lines.push(`- ${worktreeOnly && rule === TASK_WORKTREE_RULE ? WORKTREE_RULE : rule}`);
  if (worktreeOnly && !isDisposableClone() && safeGuardStatus(root) !== 'installed') {
    lines.push('- The git guard that refuses commits in the main checkout is not installed in this clone; `baton hooks install` installs it.');
  }
  lines.push('');

  const gates = [];
  if (config.workflow.requireSpec) gates.push('spec before plan');
  if (config.workflow.requireTdd) gates.push('tests first');
  if (config.workflow.requireReview) gates.push('review before merge');
  lines.push(`Phases: ${config.workflow.phases.join(' -> ')}${gates.length ? ` (gates: ${gates.join(', ')})` : ''}`);
  const custom = Object.entries(config.workflow.custom ?? {}).filter(([p]) => config.workflow.phases.includes(p));
  for (const [phase, file] of custom) lines.push(`- Custom phase '${phase}': follow ${join(top, file)}`);
  if (config.release.enabled) {
    lines.push('Releases: on demand with baton:release. Never edit CHANGELOG.md or version files in a task PR; the PR title is the changelog entry.');
  }

  if (config.stacks.length) {
    lines.push('', 'Enabled stack guides. Read the relevant ones before writing or reviewing code in that stack:');
    for (const s of [BASELINE_GUIDE, ...config.stacks]) lines.push(`- ${s}: ${join(pluginRoot, 'stacks', `${s}.md`)}`);
  }
  const notEnabled = safeDetect(top).filter((s) => !config.stacks.includes(s));
  if (notEnabled.length) {
    lines.push(`Detected but not enabled: ${notEnabled.join(', ')}. Suggest adding them to "stacks" in .baton/config.json if the project uses them.`);
  }
  const presetLines = presetContextLines(config);
  const recorded = Array.isArray(config.deployables) && config.deployables.length > 0;
  const kindLines = kindContextLines({
    config,
    pluginRoot,
    detected: config.deployables === undefined ? safeDetectKind(top) : null,
    outside: recorded ? safeOutsideDirs(top, config) : [],
  });
  // The kind line joins the preset block, or opens its own when there is none.
  lines.push(...presetLines, ...(kindLines.length && !presetLines.length ? [''] : []), ...kindLines);
  const conventions = config.conventions.map((c) => join(top, c)).filter((p) => existsSync(p));
  if (conventions.length) {
    lines.push('', 'Project conventions (these override the stack guides when they conflict):');
    for (const c of conventions) lines.push(`- ${c}`);
  }
  const issues = config.docs.commonIssues && join(top, config.docs.commonIssues);
  if (issues && existsSync(issues)) {
    lines.push('', `Known recurring bug patterns in this repo. Check before coding: ${issues}`);
  }
  if (config.validate.length) {
    lines.push('', 'Validation (`baton verify` runs the local stage; stages other than the default local, ci are shown):');
    for (const v of config.validate) lines.push(validationLine(normalizeStep(v)));
  }

  try {
    const top = currentTop(cwd);
    const branch = currentBranch(cwd);
    const issue = issueFromBranch(config, branch);
    if (issue) lines.push('', `Current checkout: ${top} on ${branch}, working on task #${issue}.`);
  } catch {
    // Not fatal: the hook may run outside a checkout.
  }

  lines.push('</baton>');
  return lines.join('\n');
}

// A step without gates prints no bracket, so an old config's context is unchanged.
function validationLine(step) {
  const gates = step.gates.length ? ` [${step.gates.join(', ')}]` : '';
  const isDefaultStages = step.stages.length === DEFAULT_STAGES.length && DEFAULT_STAGES.every((s) => step.stages.includes(s));
  const stages = isDefaultStages ? '' : ` (${step.stages.join(', ')})`;
  const cwd = step.cwd ? ` (in ${step.cwd})` : '';
  const advisory = step.blocking ? '' : ` advisory: ${step.reason}`;
  return `- ${step.name}${gates}${stages}: \`${step.run}\`${cwd}${advisory}`;
}

function safeGuardStatus(root) {
  try {
    // Without a main checkout (a bare repo) there is nothing for the guard to protect.
    return isMainCheckout(root) ? guardStatus(root) : 'installed';
  } catch {
    // Not a git repo or git failed: nothing reliable to report.
    return 'installed';
  }
}

function safeDetect(root) {
  try {
    return detectStacks(root).stacks;
  } catch {
    return [];
  }
}

// An unreadable package directory root drops only the outside line, as safeDetect does for detection.
function safeOutsideDirs(root, config) {
  try {
    return outsideDirs({ root, config });
  } catch {
    return [];
  }
}

function safeDetectKind(root) {
  try {
    return detectKind(root);
  } catch {
    return null;
  }
}
