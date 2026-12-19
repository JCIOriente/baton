import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ok, provider, R, rest } from './helpers/provider-fixture.mjs';

const page = (from, n = 100) => Array.from({ length: n }, (_, i) => rest(from + i));
const pr = (n, extra = {}) => ({
  number: n,
  title: `P${n}`,
  state: 'open',
  merged_at: null,
  draft: false,
  html_url: `u${n}`,
  head: { ref: `b${n}`, sha: `s${n}` },
  labels: [],
  ...extra,
});

test('provider_current_user_is_cached', () => {
  const { p, calls } = provider({ answer: () => ok({ login: 'arnold', id: 1 }) });
  assert.equal(p.currentUser(), 'arnold');
  assert.equal(p.currentUser(), 'arnold');
  assert.deepEqual(calls, ['GET user']);
});

test('provider_list_query_encodes_and_omits_empty_filters', () => {
  const { p, calls } = provider({ answer: () => ok([]) });
  p.list({ state: 'closed', label: 'needs review: ui', assignee: 'bob' });
  p.list({ label: '', assignee: undefined });
  assert.deepEqual(calls, [
    `GET ${R}/issues?state=closed&labels=needs%20review%3A%20ui&assignee=bob&per_page=100&page=1`,
    `GET ${R}/issues?state=open&per_page=100&page=1`,
  ]);
});

test('provider_list_stops_at_limit_mid_page', () => {
  const { p, calls } = provider({ answer: () => ok(page(1)) });
  assert.deepEqual(
    p.list({ limit: 5 }).map((i) => i.number),
    [1, 2, 3, 4, 5],
  );
  assert.equal(calls.length, 1, 'one page was enough');
});

test('provider_open_numbers_is_a_set_of_open_issue_numbers', () => {
  const { p, calls } = provider({ answer: () => ok([rest(3), rest(9, { pull_request: {} }), rest(4)]) });
  assert.deepEqual(p.openNumbers(), new Set([3, 4]));
  assert.deepEqual(calls, [`GET ${R}/issues?state=open&per_page=100&page=1`]);
});

test('provider_get_makes_one_call_without_comments', () => {
  const { p, calls } = provider({ answer: () => ok(rest(5)) });
  const issue = p.get(5);
  assert.equal(issue.comments, undefined);
  assert.deepEqual(calls, [`GET ${R}/issues/5`]);
});

test('provider_get_pages_comments_oldest_first', () => {
  const c = (i) => ({ user: { login: `u${i}` }, body: `b${i}`, created_at: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z` });
  const all = Array.from({ length: 101 }, (_, i) => c(i));
  const { p, calls } = provider({
    answer: (_m, path) => {
      if (!path.includes('/comments')) return ok(rest(5));
      return ok(path.endsWith('&page=1') ? all.slice(0, 100) : all.slice(100));
    },
  });
  const comments = p.get(5, { comments: true }).comments;
  assert.equal(comments.length, 101);
  assert.deepEqual(
    comments.map((x) => x.author.login),
    all.map((x) => x.user.login),
  );
  assert.deepEqual(calls, [`GET ${R}/issues/5`, `GET ${R}/issues/5/comments?per_page=100&page=1`, `GET ${R}/issues/5/comments?per_page=100&page=2`]);
});

test('provider_list_pull_requests_pages_and_limits', () => {
  const prs = (from, n) => Array.from({ length: n }, (_, i) => pr(from + i));
  const { p, calls } = provider({ answer: (_m, path) => ok(path.endsWith('&page=1') ? prs(1, 100) : prs(101, 30)) });
  assert.equal(p.listPullRequests().length, 130);
  assert.deepEqual(calls, [`GET ${R}/pulls?state=open&per_page=100&page=1`, `GET ${R}/pulls?state=open&per_page=100&page=2`]);
  const limited = provider({ answer: () => ok(prs(1, 100)) });
  assert.equal(limited.p.listPullRequests({ limit: 7 }).length, 7);
  assert.equal(limited.calls.length, 1);
  const [first] = p.listPullRequests();
  assert.equal(first.headRefOid, 's1');
  assert.equal(first.reviewRequested, false);
});

test('provider_find_pull_request_filters_open_and_returns_null_when_none', () => {
  const none = provider({ answer: () => ok([]) });
  assert.equal(none.p.findPullRequest('task/1-x'), null);
  assert.deepEqual(none.calls, [`GET ${R}/pulls?head={owner}%3Atask%2F1-x&state=open`]);
  const one = provider({ answer: () => ok([pr(8)]) });
  assert.deepEqual(one.p.findPullRequest('b8'), { number: 8, url: 'u8', title: 'P8' });
});

test('provider_latest_pull_request_maps_state_and_picks_newest_number', () => {
  const state = (list) => provider({ answer: () => ok(list) }).p.latestPullRequest('b');
  assert.equal(state([]), null);
  assert.equal(state([pr(1)]).state, 'OPEN');
  assert.equal(state([pr(1, { state: 'closed' })]).state, 'CLOSED');
  assert.equal(state([pr(1, { state: 'closed', merged_at: '2026-01-01T00:00:00Z' })]).state, 'MERGED');
  assert.deepEqual(state([pr(5, { state: 'closed', merged_at: 'x' }), pr(9), pr(2)]), { number: 9, state: 'OPEN', url: 'u9', headRefOid: 's9' });
});
