// Pull request body and the gates of `baton done` that run before validation.

import { CONFIG_DIR, CONFIG_FILE } from './config.mjs';
import { branchDiff, git } from './git.mjs';
import { changelogGuard, overrideFindings, releaseEnabledIn } from './release.mjs';
import { BatonError } from './util.mjs';

/**
 * PR body: the closing reference, the author's paragraphs, then up to four lines from the stage run
 * (`res`, a runStage result, or null): steps that passed, advisory failures, CI-only steps and
 * skipped gates. Empty lines are left out.
 */
export function prBody(number, extra, res) {
  const step = (s) => `${s.name} (\`${s.run}\`)`;
  const lines = [];
  if (res) {
    const passed = res.results.filter((r) => r.status === 'passed');
    const advisory = res.results.filter((r) => r.status === 'failed' && !r.blocking);
    const ciOnly = res.notInStage.filter((s) => s.stages.includes('ci') && !s.stages.includes('local'));
    if (passed.length) lines.push(`Validated (${res.stage}): ${passed.map(step).join(', ')}`);
    if (advisory.length) lines.push(`Advisory failed: ${advisory.map((r) => `${step(r)}: ${r.reason}`).join('; ')}`);
    if (ciOnly.length) lines.push(`CI only: ${ciOnly.map(step).join(', ')}`);
    if (res.skipped.length) lines.push(`Skipped gates: ${res.skipped.map((s) => `${s.gate}: ${s.reason}`).join('; ')}`);
  }
  if (!lines.length) {
    const configured = res && (res.results.length || res.notInStage.length);
    lines.push(configured ? `Validated (${res.stage}): (no steps in this stage)` : 'Validated: (no validation configured)');
  }
  const middle = extra?.trim() ? `${extra.trim()}\n\n` : '';
  return `Closes #${number}\n\n${middle}${lines.join('\n')}\n`;
}

/**
 * Review gate for `baton done`: the PR body must record a review of exactly `head`
 * (`Reviewed-at: <sha>`, 7+ hex chars). Any commit after the review makes it stale.
 */
export function reviewState(body, head) {
  const m = (body ?? '').match(/^Reviewed-at:\s*([0-9a-f]{7,40})\s*$/im);
  if (!m) return { ok: false, reason: 'no `Reviewed-at: <sha>` line in the PR body' };
  if (!head.startsWith(m[1].toLowerCase()))
    return { ok: false, reason: `review recorded at ${m[1]}, but HEAD is ${head.slice(0, 12)}: commits were added after the review` };
  return { ok: true };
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
