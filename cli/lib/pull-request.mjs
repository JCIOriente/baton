// Pull request body and review gate. Pure functions.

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
