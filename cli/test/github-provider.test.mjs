import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALWAYS_RULES } from '../lib/context.mjs';
import { summarizeChecks } from '../lib/handoff.mjs';
import { claimComment } from '../lib/claims.mjs';
import { httpFail, ok, provider, R, rest, review } from './helpers/provider-fixture.mjs';

const CLI = fileURLToPath(new URL('..', import.meta.url));
test('provider_maps_issue_fields', () => {
  const { p } = provider({
    answer: (_m, path) =>
      path.endsWith('/comments?per_page=100&page=1')
        ? ok([{ user: { login: 'me' }, body: 'hi', created_at: '2026-01-01T00:00:00Z' }])
        : ok(rest(5, { state: 'closed' })),
  });
  assert.deepEqual(p.get(5), {
    number: 5,
    title: 'T5',
    body: '',
    state: 'CLOSED',
    assignees: [{ login: 'a' }],
    labels: [{ name: 'x' }],
    url: 'https://github.com/o/r/issues/5',
  });
  assert.deepEqual(p.get(5, { comments: true }).comments, [{ author: { login: 'me' }, body: 'hi', createdAt: '2026-01-01T00:00:00Z' }]);
});

test('provider_list_pages_until_limit', () => {
  const full = (from) => Array.from({ length: 100 }, (_, i) => rest(from + i));
  const { p, calls } = provider({ answer: (_m, path) => ok(path.endsWith('&page=1') ? full(1) : path.endsWith('&page=2') ? full(101) : [rest(201)]) });
  assert.equal(p.list({ limit: 150 }).length, 150);
  assert.deepEqual(calls, [`GET ${R}/issues?state=open&per_page=100&page=1`, `GET ${R}/issues?state=open&per_page=100&page=2`]);
  calls.length = 0;
  assert.equal(p.list({ limit: 1000 }).length, 201, 'stops on a short page');
  assert.equal(calls.length, 3);
});

test('provider_list_drops_pull_requests', () => {
  const { p } = provider({ answer: () => ok([rest(1), rest(2, { pull_request: {} }), rest(3)]) });
  assert.deepEqual(
    p.list().map((i) => i.number),
    [1, 3],
  );
});

test('provider_list_resolves_me', () => {
  const { p, calls } = provider({ answer: (_m, path) => (path === 'user' ? ok({ login: 'arnold' }) : ok([])) });
  p.list({ assignee: '@me', label: 'status:ready' });
  p.list({ assignee: '@me' });
  assert.deepEqual(calls, [
    'GET user',
    `GET ${R}/issues?state=open&labels=status%3Aready&assignee=arnold&per_page=100&page=1`,
    `GET ${R}/issues?state=open&assignee=arnold&per_page=100&page=1`,
  ]);
});

test('provider_edit_ignores_404_on_label_removal', () => {
  const { p, calls, bodies } = provider({ answer: (m, path) => (m === 'DELETE' && path.includes('/labels/') ? httpFail(404) : ok({})) });
  p.edit(7, { addLabels: ['a b'], removeLabels: ['gone', 'x/y'], addAssignees: ['me'], removeAssignees: ['you'] });
  assert.deepEqual(calls, [
    `POST ${R}/issues/7/labels`,
    `DELETE ${R}/issues/7/labels/gone`,
    `DELETE ${R}/issues/7/labels/x%2Fy`,
    `POST ${R}/issues/7/assignees`,
    `DELETE ${R}/issues/7/assignees`,
  ]);
  assert.deepEqual(bodies[0], { labels: ['a b'] });
  assert.deepEqual(bodies[4], { assignees: ['you'] });
  const other = provider({ answer: () => httpFail(403, 'Forbidden') });
  assert.throws(() => other.p.edit(7, { removeLabels: ['x'] }), /HTTP 403/);
});

test('provider_ensure_labels_patches_on_422', () => {
  const { p, calls, bodies } = provider({
    answer: (m, path) =>
      m === 'POST' && path.endsWith('/labels') ? { ...httpFail(422, 'Validation Failed'), stdout: '{"errors":[{"code":"already_exists"}]}' } : ok({}),
  });
  const names = p.ensureLabels();
  assert.equal(names.length, 8);
  assert.equal(calls[0], `POST ${R}/labels`);
  assert.equal(calls[1], `PATCH ${R}/labels/status%3Aready`);
  assert.deepEqual(bodies[1], { color: '0e8a16', description: 'Ready to be claimed' });
  assert.deepEqual(bodies[0], { name: 'status:ready', color: '0e8a16', description: 'Ready to be claimed' });
  const created = provider({ answer: () => ok({}) });
  created.p.ensureLabels();
  assert.ok(
    created.calls.every((c) => c.startsWith('POST')),
    'no PATCH when the label is new',
  );
});

test('provider_uses_tasks_repo', () => {
  const { p, calls } = provider({ repo: 'acme/widgets', answer: () => ok([]) });
  p.list();
  p.findPullRequest('feature/x');
  assert.deepEqual(calls, ['GET repos/acme/widgets/issues?state=open&per_page=100&page=1', 'GET repos/acme/widgets/pulls?head=acme%3Afeature%2Fx&state=open']);
});

test('provider_encodes_branch_in_head', () => {
  const { p, calls } = provider({ answer: () => ok([]) });
  assert.equal(p.findPullRequest('task/12-a b'), null);
  assert.equal(p.latestPullRequest('feature/x'), null);
  assert.deepEqual(calls, [`GET ${R}/pulls?head={owner}%3Atask%2F12-a%20b&state=open`, `GET ${R}/pulls?head={owner}%3Afeature%2Fx&state=all&per_page=100`]);
});

test('provider_get_rejects_pull_request_number', () => {
  const { p } = provider({ answer: () => ok(rest(9, { pull_request: {} })) });
  assert.throws(() => p.get(9), /^BatonError: #9 is a pull request, not an issue$|#9 is a pull request, not an issue/);
});

test('provider_maps_pull_requests', () => {
  const pr = (n, extra = {}) => ({
    number: n,
    title: `P${n}`,
    state: 'open',
    merged_at: null,
    draft: true,
    html_url: `u${n}`,
    head: { ref: `b${n}`, sha: `s${n}` },
    labels: [{ name: 'l' }],
    requested_reviewers: [],
    requested_teams: [],
    ...extra,
  });
  const { p } = provider({
    answer: () => ok([pr(1, { requested_teams: [{ slug: 't' }] }), pr(2, { state: 'closed', merged_at: 'x' }), pr(3, { state: 'closed' })]),
  });
  assert.deepEqual(p.listPullRequests()[0], {
    number: 1,
    title: 'P1',
    headRefName: 'b1',
    isDraft: true,
    labels: [{ name: 'l' }],
    url: 'u1',
    headRefOid: 's1',
    reviewRequested: true,
  });
  assert.deepEqual(p.findPullRequest('b1'), { number: 1, url: 'u1', title: 'P1' });
  assert.deepEqual(p.latestPullRequest('b'), { number: 3, state: 'CLOSED', url: 'u3', headRefOid: 's3' });
  const merged = provider({ answer: () => ok([pr(2, { state: 'closed', merged_at: 'x' })]) });
  assert.equal(merged.p.latestPullRequest('b').state, 'MERGED');
});

const decision = (reviews, reviewRequested = false) => {
  const { p } = provider({
    answer: (_m, path) => (path.includes('/reviews') ? ok(reviews) : path.includes('check-runs') ? ok({ check_runs: [] }) : ok({ statuses: [] })),
  });
  return p.pullRequestStatus({ number: 4, headRefOid: 'abc', reviewRequested }).reviewDecision;
};

test('review_decision_rules', () => {
  assert.equal(decision([]), null);
  assert.equal(decision([], true), 'REVIEW_REQUIRED');
  assert.equal(decision([review('a', 'COMMENTED'), review('b', 'PENDING')]), null);
  assert.equal(decision([review('a', 'APPROVED')], true), 'APPROVED');
  assert.equal(decision([review('a', 'APPROVED'), review('b', 'CHANGES_REQUESTED')]), 'CHANGES_REQUESTED', 'changes requested beats approved');
  assert.equal(decision([review('a', 'CHANGES_REQUESTED'), review('a', 'APPROVED')]), 'APPROVED', 'a reviewer`s latest review counts');
  assert.equal(decision([review('a', 'CHANGES_REQUESTED'), review('a', 'DISMISSED')]), null, 'dismissed clears');
  assert.equal(decision([review('a', 'CHANGES_REQUESTED'), review('a', 'COMMENTED')]), 'CHANGES_REQUESTED', 'a comment does not clear it');
});

test('status_rollup_shape', () => {
  const { p, calls } = provider({
    answer: (_m, path) =>
      path.includes('/reviews')
        ? ok([])
        : path.includes('check-runs')
          ? ok({
              check_runs: [
                { status: 'completed', conclusion: 'success' },
                { status: 'in_progress', conclusion: null },
              ],
            })
          : ok({ statuses: [{ state: 'failure', context: 'ci' }] }),
  });
  const { statusCheckRollup } = p.pullRequestStatus({ number: 4, headRefOid: 'abc' });
  assert.deepEqual(statusCheckRollup, [{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS', conclusion: null }, { state: 'FAILURE' }]);
  assert.equal(summarizeChecks(statusCheckRollup), 'failing');
  assert.deepEqual(calls, [
    `GET ${R}/pulls/4/reviews?per_page=100&page=1`,
    `GET ${R}/commits/abc/check-runs?per_page=100&page=1`,
    `GET ${R}/commits/abc/status?per_page=100&page=1`,
  ]);
});

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' || name === 'node_modules' ? [] : sources(path);
    return name.endsWith('.mjs') ? [path] : [];
  });
}

// A gh call (`run('gh', [..`, `spawnSync('gh', [..`, `gh([..`, `this.runner([..`) whose first argument is not 'api'.
const PORCELAIN_CALL = /(?:(?:run|spawnSync|execFileSync)\(\s*'gh',|\bgh\(|\brunner\()\s*\[\s*(?!'api')[`'"]/;

test('cli_sources_have_no_gh_porcelain', () => {
  assert.match("run('gh', ['pr', 'list'])", PORCELAIN_CALL);
  assert.match("spawnSync('gh', ['issue', 'view'])", PORCELAIN_CALL);
  assert.match("this.gh(['issue', 'list'])", PORCELAIN_CALL);
  assert.doesNotMatch("run('gh', ['api', 'user'])", PORCELAIN_CALL);
  assert.doesNotMatch("gh(['api', 'user'])", PORCELAIN_CALL);
  const files = sources(CLI);
  assert.ok(files.length > 5);
  const found = files.filter((f) => PORCELAIN_CALL.test(readFileSync(f, 'utf8'))).map((f) => relative(CLI, f));
  assert.deepEqual(found, []);
});

test('session_context_has_the_github_rule', () => {
  assert.ok(
    ALWAYS_RULES.includes(
      'GitHub: call `gh api` with REST paths (`repos/{owner}/{repo}/...`), never `gh issue`, `gh pr`, `gh repo` or other gh subcommands: they use GraphQL, which Claude Code cloud sessions refuse. See docs/github.md.',
    ),
  );
  assert.equal(
    ALWAYS_RULES.findIndex((r) => r.startsWith('GitHub:')),
    1,
    'right after the worktree rule',
  );
});

test('provider_head_filter_survives_gh_placeholders', () => {
  // gh reads a bare `:owner`, `:repo` or `:branch` in an endpoint as a placeholder; `%3A` is not one.
  const { p, calls } = provider({ answer: () => ok([]) });
  for (const branch of ['repo-x', 'branch-x', 'owner-x']) {
    p.findPullRequest(branch);
    p.latestPullRequest(branch);
  }
  assert.equal(calls.length, 6);
  for (const [i, call] of calls.entries()) {
    assert.match(call, new RegExp(`head=\\{owner\\}%3A${['repo', 'branch', 'owner'][Math.floor(i / 2)]}-x&`));
    assert.doesNotMatch(call, /:(repo|owner|branch)/);
  }
});

test('provider_create_posts_issue', () => {
  const { p, calls, bodies } = provider({ answer: () => ok(rest(31)) });
  assert.deepEqual(p.create({ title: 'T', body: undefined, labels: ['bug'], priority: 1 }), { url: 'https://github.com/o/r/issues/31', number: 31 });
  assert.deepEqual(calls, [`POST ${R}/issues`]);
  assert.deepEqual(bodies[0], { title: 'T', body: '', labels: ['bug', 'priority:p1'] });
});

test('provider_comment_posts_body', () => {
  const { p, calls, bodies } = provider({ answer: () => ok({}) });
  p.comment(7, 'hello');
  assert.deepEqual(calls, [`POST ${R}/issues/7/comments`]);
  assert.deepEqual(bodies[0], { body: 'hello' });
});

test('provider_open_pull_request_posts_fields', () => {
  const { p, calls, bodies } = provider({ answer: () => ok({ html_url: 'https://github.com/o/r/pull/3' }) });
  assert.equal(p.openPullRequest({ branch: 'task/7-x', title: 'T', body: 'B', base: 'main', draft: true }), 'https://github.com/o/r/pull/3');
  assert.equal(calls[0], `POST ${R}/pulls`);
  assert.deepEqual(bodies[0], { head: 'task/7-x', base: 'main', title: 'T', body: 'B', draft: true });
  p.openPullRequest({ branch: 'b', title: 'T', body: 'B', base: 'main' });
  assert.equal(bodies[1].draft, false);
});

test('provider_claim_runs_comment_reget_edit', () => {
  const comments = [];
  const { p, calls, bodies } = provider({
    answer: (m, path, body) => {
      if (path === 'user') return ok({ login: 'me' });
      if (m === 'POST' && path.endsWith('/comments')) {
        comments.push({ user: { login: 'me' }, body: body.body, created_at: `2026-01-01T00:00:0${comments.length}Z` });
        return ok({});
      }
      if (path.includes('/comments')) return ok(comments);
      if (path.endsWith('/issues/7')) return ok(rest(7, { assignees: [], labels: [{ name: 'status:ready' }] }));
      return ok({});
    },
  });
  const res = p.claim(7);
  assert.equal(res.claimed, true);
  assert.equal(res.already, false);
  const posted = bodies[calls.indexOf(`POST ${R}/issues/7/comments`)].body;
  const nonce = posted.match(/nonce=(\w+)/)[1];
  assert.equal(posted, claimComment('me', nonce));
  assert.deepEqual(
    calls.filter((c) => !c.startsWith('GET')),
    [`POST ${R}/issues/7/comments`, `POST ${R}/issues/7/labels`, `DELETE ${R}/issues/7/labels/status%3Aready`, `POST ${R}/issues/7/assignees`],
  );
});

test('provider_review_decision_pages_reviews', () => {
  const noise = Array.from({ length: 100 }, (_, i) => review(`u${i}`, 'COMMENTED'));
  const { p, calls } = provider({
    answer: (_m, path) => {
      if (path.includes('/reviews')) return ok(path.endsWith('&page=1') ? noise : [review('z', 'CHANGES_REQUESTED')]);
      return ok(path.includes('check-runs') ? { check_runs: [] } : { statuses: [] });
    },
  });
  assert.equal(p.pullRequestStatus({ number: 4, headRefOid: 'abc' }).reviewDecision, 'CHANGES_REQUESTED');
  assert.ok(calls.includes(`GET ${R}/pulls/4/reviews?per_page=100&page=2`), calls.join('\n'));
});

test('provider_status_pages_check_runs_and_sends_per_page', () => {
  const run = { status: 'completed', conclusion: 'success' };
  const { p, calls } = provider({
    answer: (_m, path) => {
      if (path.includes('/reviews')) return ok([]);
      if (path.includes('check-runs')) return ok({ total_count: 101, check_runs: path.endsWith('&page=1') ? Array(100).fill(run) : [run] });
      return ok({ statuses: [] });
    },
  });
  assert.equal(p.pullRequestStatus({ number: 4, headRefOid: 'abc' }).statusCheckRollup.length, 101);
  assert.ok(calls.includes(`GET ${R}/commits/abc/check-runs?per_page=100&page=2`));
  assert.ok(calls.includes(`GET ${R}/commits/abc/status?per_page=100&page=1`));
});

test('provider_ensure_labels_absorbs_only_already_exists', () => {
  const exists = {
    code: 1,
    stdout: '{"message":"Validation Failed","errors":[{"resource":"Label","code":"already_exists","field":"name"}]}',
    stderr: 'gh: Validation Failed (HTTP 422)',
  };
  const same = provider({ answer: (m) => (m === 'POST' ? exists : ok({})) });
  same.p.ensureLabels();
  assert.equal(same.calls.filter((c) => c.startsWith('PATCH')).length, 8);
  const invalid = {
    code: 1,
    stdout: '{"message":"Validation Failed","errors":[{"code":"invalid","field":"color"}]}',
    stderr: 'gh: Validation Failed (HTTP 422)',
  };
  const other = provider({ answer: () => invalid });
  assert.throws(() => other.p.ensureLabels(), /Validation Failed/);
  assert.ok(
    other.calls.every((c) => c.startsWith('POST')),
    'no PATCH after another 422',
  );
});

test('provider_status_pages_commit_statuses', () => {
  const ctx = (state) => ({ state, context: 'ci' });
  const { p, calls } = provider({
    answer: (_m, path) => {
      if (path.includes('/reviews')) return ok([]);
      if (path.includes('check-runs')) return ok({ total_count: 0, check_runs: [] });
      const first = path.endsWith('&page=1');
      return ok({ total_count: 101, statuses: first ? Array(100).fill(ctx('success')) : [ctx('failure')] });
    },
  });
  const { statusCheckRollup } = p.pullRequestStatus({ number: 4, headRefOid: 'abc' });
  assert.equal(statusCheckRollup.length, 101);
  assert.equal(summarizeChecks(statusCheckRollup), 'failing');
  assert.ok(calls.includes(`GET ${R}/commits/abc/status?per_page=100&page=2`), calls.join('\n'));
  assert.equal(calls.filter((c) => c.includes('/status')).length, 2, 'stops once total_count is reached');
});

test('provider_status_pages_ignore_a_page_sized_total_count', () => {
  const ctx = (state) => ({ state, context: 'ci' });
  const { p, calls } = provider({
    answer: (_m, path) => {
      if (path.includes('/reviews')) return ok([]);
      if (path.includes('check-runs')) return ok({ total_count: 0, check_runs: [] });
      // The combined status may report the size of the current page as its total.
      return ok({ total_count: path.endsWith('&page=1') ? 100 : 1, statuses: path.endsWith('&page=1') ? Array(100).fill(ctx('success')) : [ctx('failure')] });
    },
  });
  const { statusCheckRollup } = p.pullRequestStatus({ number: 4, headRefOid: 'abc' });
  assert.equal(summarizeChecks(statusCheckRollup), 'failing');
  assert.ok(calls.includes(`GET ${R}/commits/abc/status?per_page=100&page=2`), calls.join('\n'));
});
