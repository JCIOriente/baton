import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR, CONFIG_FILE, loadConfig } from '../lib/config.mjs';
import { branchDiff, currentBranch, currentTop, git, hasUncommittedChanges } from '../lib/git.mjs';
import { getProvider } from '../lib/providers/github.mjs';
import { prBody, reviewState } from '../lib/pull-request.mjs';
import { changelogGuard, overrideFindings, releaseEnabledIn } from '../lib/release.mjs';
import { selectReviewers } from '../lib/reviewers.mjs';
import { runStructure } from '../lib/structure.mjs';
import { BatonError } from '../lib/util.mjs';
import { formatSummary, stageJson, timeTriggerLine } from '../lib/verify.mjs';
import { currentTask, opts, PLUGIN_ROOT, print, requireConfig, runValidation } from './shared.mjs';

export function verify(argv) {
  const { values } = opts(argv, { stage: { type: 'string' }, only: { type: 'string' }, deployable: { type: 'string' }, repo: { type: 'boolean' } });
  const { config } = requireConfig();
  const res = runValidation(config, currentTop(), { stage: values.stage, only: values.only, deployable: values.deployable, repo: values.repo });
  print(values.json ? stageJson(res) : [formatSummary(res), timeTriggerLine(res, config.verify?.maxMinutes)].filter(Boolean).join('\n'));
  if (!res.ok) process.exitCode = 1;
}

export function structure(argv) {
  const { values } = opts(argv, { 'suggest-allowlist': { type: 'boolean' } });
  const { top, config } = loadConfig();
  const res = runStructure(top, config, { json: !!values.json, suggestAllowlist: !!values['suggest-allowlist'] });
  process.stderr.write(res.text);
  if (res.json) process.stdout.write(`${JSON.stringify(res.json, null, 2)}\n`);
  if (!res.ok) process.exitCode = 1;
}

export function reviewers(argv) {
  const { values } = opts(argv, { all: { type: 'boolean' } });
  const { config } = requireConfig();
  const { selected, skipped } = selectReviewers(config, branchDiff(config), { all: values.all });
  const rows = selected.map((r) => ({ name: r.name, brief: join(PLUGIN_ROOT, 'reviewers', `${r.name}.md`), focus: r.focus }));
  if (values.json) return print({ reviewers: rows, skipped });
  const lines = rows.map((r) => `${r.name.padEnd(16)} ${r.brief}`);
  if (skipped.length) lines.push(`(skipped, the diff provably doesn't touch their stack: ${skipped.join(', ')}; --all to include)`);
  print(lines.join('\n'));
}

/**
 * The gates of `baton done` that run before validation, in order: changelog (read from the base
 * branch, not the worktree, so the PR that turns releases on can still remove the hand-written
 * `## Unreleased` section), review, and commit overrides on the author's text. `body` is the
 * author's text; the result's `body` adds a skipped review's reason. A throw after a warning
 * carries it as `err.warnings`.
 */
export function donePreflight({ config, top, n, body, draft, skipReview }) {
  const warnings = [];
  try {
    let extra = body;
    const diff = branchDiff(config);
    let releaseEnabled = false;
    if (diff) {
      // Only "not in the base tree" means off; any other git failure is reported, not read as off.
      const path = `${CONFIG_DIR}/${CONFIG_FILE}`;
      const inBase = git(['ls-tree', '--name-only', diff.base, '--', path], { cwd: top }).stdout !== '';
      const baseConfig = inBase ? git(['show', `${diff.base}:${path}`], { cwd: top }).stdout : '';
      releaseEnabled = releaseEnabledIn(baseConfig);
      const guard = changelogGuard({ files: diff.files, releaseEnabled });
      if (!guard.ok) throw new BatonError(guard.reason);
    } else {
      warnings.push('the base branch could not be resolved, so the CHANGELOG and commit override checks were skipped.');
    }

    // Review gate: a draft PR may precede review; a ready PR needs a review of exactly this commit,
    // or an explicit, visible reason for skipping it.
    if (config.workflow.requireReview && !draft) {
      if (skipReview) {
        extra = `${extra.trim()}\n\n**Review skipped:** ${skipReview}\n`;
      } else {
        const state = reviewState(extra, git(['rev-parse', 'HEAD'], { cwd: top }).stdout);
        if (!state.ok) {
          throw new BatonError(`Not reviewed: ${state.reason}`, {
            hint: 'Run baton:review on the current HEAD, put a `Reviewed-at: <sha>` line in --body-file, or pass --draft / --skip-review "<reason>".',
          });
        }
      }
    }

    // Commit override gate: release-please reads the squash-merged PR body, so a stray marker would
    // replace this PR's changelog entry. Checked before validation to fail fast on the author's text.
    checkOverrides(prBody(n, extra, null), releaseEnabled);
    return { body: extra, releaseEnabled, warnings };
  } catch (err) {
    if (warnings.length) err.warnings = warnings;
    throw err;
  }
}

/**
 * The commit override gate. Run on the author's text before validation and again on the final
 * body, whose lines carry config step names and skip or advisory reasons.
 */
export function checkOverrides(body, releaseEnabled) {
  if (!releaseEnabled) return;
  const findings = overrideFindings(body);
  if (findings.length) {
    throw new BatonError(`The PR body would drop changelog entries:\n${findings.map((f) => `  - ${f}`).join('\n')}`, {
      hint: 'In prose, write "commit override block" instead of the marker. Keep a real block well-formed: the BEGIN line, Conventional Commit headers or Release-As / BREAKING CHANGE footers, then the END line.',
    });
  }
}

/** donePreflight, with its warnings written to stderr: also when it throws, before the error line. */
function donePreflightWarning(args) {
  const writeAll = (warnings = []) => {
    for (const w of warnings) process.stderr.write(`warning: ${w}\n`);
  };
  try {
    const res = donePreflight(args);
    writeAll(res.warnings);
    return res;
  } catch (err) {
    writeAll(err.warnings);
    throw err;
  }
}

export function done(argv) {
  const { values } = opts(argv, {
    draft: { type: 'boolean' },
    'body-file': { type: 'string' },
    title: { type: 'string' },
    'skip-review': { type: 'string' },
  });
  const { root, config } = requireConfig();
  const top = currentTop();
  const n = currentTask(config);
  const authorBody = values['body-file'] ? readFileSync(values['body-file'], 'utf8') : '';
  if (hasUncommittedChanges(top)) throw new BatonError('Uncommitted changes in this worktree', { hint: 'Commit your work before `baton done`.' });

  const { body: extra, releaseEnabled } = donePreflightWarning({ config, top, n, body: authorBody, draft: values.draft, skipReview: values['skip-review'] });

  const res = runValidation(config, top);
  process.stderr.write(`\n${formatSummary(res)}\n`);
  if (!res.ok) throw new BatonError('Validation failed; not opening a PR.');
  const body = prBody(n, extra, res);
  checkOverrides(body, releaseEnabled);

  const provider = getProvider(config, root);
  const branch = currentBranch(top);
  // Task branches have a single owner (the claimant), so a lease-protected force push
  // after a rebase is safe; it still refuses if someone else pushed to the branch.
  git(['push', '--force-with-lease', '-u', config.git.remote, branch], { cwd: top });
  const task = provider.get(n);
  let pr = provider.findPullRequest(branch);
  if (!pr) {
    const url = provider.openPullRequest({ branch, title: values.title ?? task.title, body, base: config.git.baseBranch, draft: values.draft });
    pr = { url };
  }
  provider.setStatus(n, 'review');
  if (values.json) return print({ number: n, pr: pr.url });
  print(`#${n} is in review: ${pr.url}`);
}
