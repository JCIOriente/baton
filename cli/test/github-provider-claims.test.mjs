import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimComment, releaseComment } from '../lib/claims.mjs';
import { ok, provider, R, rest } from './helpers/provider-fixture.mjs';

const comment = (user, body, i) => ({ user: { login: user }, body, created_at: `2026-01-01T00:00:${String(i).padStart(2, '0')}Z` });

/**
 * An in-memory issue #7 for user `me`: `thread` holds its comments; a POSTed comment is appended
 * after `raceWith` (comments that "arrived first" and show up only once we have posted ours).
 */
function issueThread({ thread = [], raceWith = [], issue = {} } = {}) {
  const comments = [...thread];
  const fake = provider({
    answer: (method, path, body) => {
      if (path === 'user') return ok({ login: 'me' });
      if (method === 'POST' && path.endsWith('/comments')) {
        comments.push(...raceWith, comment('me', body.body, comments.length + raceWith.length));
        return ok({});
      }
      if (path.includes('/comments')) return ok(comments);
      if (path.endsWith('/issues/7')) return ok(rest(7, { assignees: [], labels: [{ name: 'status:ready' }], ...issue }));
      return ok({});
    },
  });
  return { ...fake, comments };
}
const writes = (calls) => calls.filter((c) => !c.startsWith('GET'));
const posted = (run, index = 0) => run.bodies.filter((_, i) => run.calls[i] === `POST ${R}/issues/7/comments`)[index].body;

test('provider_claim_new_claim_wins', () => {
  const run = issueThread();
  const result = run.p.claim(7);
  assert.equal(result.claimed, true);
  assert.equal(result.already, false);
  const nonce = posted(run).match(/nonce=(\w+)/)[1];
  assert.equal(posted(run), claimComment('me', nonce));
  assert.deepEqual(writes(run.calls), [
    `POST ${R}/issues/7/comments`,
    `POST ${R}/issues/7/labels`,
    `DELETE ${R}/issues/7/labels/status%3Aready`,
    `POST ${R}/issues/7/assignees`,
  ]);
  assert.deepEqual(run.bodies[run.calls.indexOf(`POST ${R}/issues/7/assignees`)], { assignees: ['me'] });
  assert.deepEqual(run.bodies[run.calls.indexOf(`POST ${R}/issues/7/labels`)], { labels: ['status:in-progress'] });
});

test('provider_claim_lost_race_posts_release_and_throws', () => {
  const run = issueThread({ raceWith: [comment('other', claimComment('other', 'zzz'), 1)] });
  assert.throws(() => run.p.claim(7), /Lost claim race on #7 to @other/);
  const nonce = posted(run).match(/nonce=(\w+)/)[1];
  assert.equal(posted(run, 1), releaseComment('me', 'lost claim race to @other', nonce));
  assert.deepEqual(writes(run.calls), [`POST ${R}/issues/7/comments`, `POST ${R}/issues/7/comments`], 'no label or assignee change');
});

test('provider_claim_already_mine_posts_nothing', () => {
  const run = issueThread({ thread: [comment('me', claimComment('me', 'abc'), 1)] });
  const result = run.p.claim(7);
  assert.equal(result.claimed, true);
  assert.equal(result.already, true);
  assert.deepEqual(writes(run.calls), []);
});

test('provider_claim_refuses_closed_claimed_and_assigned_issues', () => {
  const closed = issueThread({ issue: { state: 'closed' } });
  assert.throws(() => closed.p.claim(7), /#7 is closed/);
  const claimed = issueThread({ thread: [comment('other', claimComment('other', 'zzz'), 1)] });
  assert.throws(() => claimed.p.claim(7), /#7 is already claimed by @other/);
  const assigned = issueThread({ issue: { assignees: [{ login: 'other' }, { login: 'me' }] } });
  assert.throws(() => assigned.p.claim(7), /#7 is assigned to @other/);
  for (const run of [closed, claimed, assigned]) assert.deepEqual(writes(run.calls), [], 'nothing was written');
});

test('provider_release_posts_release_with_nonce_unassigns_and_sets_status', () => {
  const run = issueThread({
    thread: [comment('me', claimComment('me', 'abc'), 1)],
    issue: { assignees: [{ login: 'me' }], labels: [{ name: 'status:in-progress' }] },
  });
  run.p.release(7, { reason: 'stuck', status: 'blocked' });
  assert.equal(posted(run), releaseComment('me', 'stuck', 'abc'));
  assert.deepEqual(writes(run.calls), [
    `POST ${R}/issues/7/comments`,
    `DELETE ${R}/issues/7/assignees`,
    `POST ${R}/issues/7/labels`,
    `DELETE ${R}/issues/7/labels/status%3Ain-progress`,
  ]);
  assert.deepEqual(run.bodies[run.calls.indexOf(`DELETE ${R}/issues/7/assignees`)], { assignees: ['me'] });
  assert.deepEqual(run.bodies[run.calls.indexOf(`POST ${R}/issues/7/labels`)], { labels: ['status:blocked'] });
});

test('provider_release_refuses_a_claim_held_by_another_user', () => {
  const run = issueThread({ thread: [comment('other', claimComment('other', 'zzz'), 1)] });
  assert.throws(() => run.p.release(7), /#7 is claimed by @other, not you/);
  assert.deepEqual(writes(run.calls), []);
});
