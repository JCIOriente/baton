import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import { GithubProvider } from '../lib/providers/github.mjs';
import { BatonError } from '../lib/util.mjs';
import { httpFail, ok, provider, R, rest } from './helpers/provider-fixture.mjs';

test('provider_create_without_priority_sends_labels_as_given', () => {
  const { p, bodies } = provider({ answer: () => ok(rest(2)) });
  p.create({ title: 'T', body: 'B' });
  assert.deepEqual(bodies[0], { title: 'T', body: 'B', labels: [] });
});

const edit = (change) => {
  const run = provider({ answer: () => ok({}) });
  run.p.edit(7, change);
  return run;
};

test('provider_edit_each_operation_alone', () => {
  const add = edit({ addLabels: ['a', 'b'] });
  assert.deepEqual(add.calls, [`POST ${R}/issues/7/labels`]);
  assert.deepEqual(add.bodies[0], { labels: ['a', 'b'] });

  const remove = edit({ removeLabels: ['a b', 'c'] });
  assert.deepEqual(remove.calls, [`DELETE ${R}/issues/7/labels/a%20b`, `DELETE ${R}/issues/7/labels/c`]);
  assert.deepEqual(remove.bodies, [undefined, undefined], 'a label DELETE has no body');

  const assign = edit({ addAssignees: ['me'] });
  assert.deepEqual(assign.calls, [`POST ${R}/issues/7/assignees`]);
  assert.deepEqual(assign.bodies[0], { assignees: ['me'] });

  const unassign = edit({ removeAssignees: ['me', 'you'] });
  assert.deepEqual(unassign.calls, [`DELETE ${R}/issues/7/assignees`]);
  assert.deepEqual(unassign.bodies[0], { assignees: ['me', 'you'] });
});

test('provider_edit_with_nothing_to_change_makes_no_call', () => {
  assert.deepEqual(edit({}).calls, []);
  assert.deepEqual(edit({ addLabels: [], removeLabels: [] }).calls, []);
});

test('provider_set_status_removes_only_the_other_status_labels_present', () => {
  const labels = (...names) => names.map((name) => ({ name }));
  const { p, calls, bodies } = provider({
    answer: (_m, path) => (path.endsWith('/issues/7') ? ok(rest(7, { labels: labels('status:ready', 'bug', 'priority:p1') })) : ok({})),
  });
  p.setStatus(7, 'in-progress');
  assert.deepEqual(calls, [`GET ${R}/issues/7`, `POST ${R}/issues/7/labels`, `DELETE ${R}/issues/7/labels/status%3Aready`]);
  assert.deepEqual(bodies[1], { labels: ['status:in-progress'] });
  assert.throws(() => p.setStatus(7, 'nope'), /Unknown status 'nope'/);
});

test('provider_ensure_labels_posts_every_label_definition', () => {
  const { p, calls, bodies } = provider({ answer: () => ok({}) });
  assert.deepEqual(p.ensureLabels(), [
    'status:ready',
    'status:in-progress',
    'status:review',
    'status:blocked',
    'priority:p0',
    'priority:p1',
    'priority:p2',
    'priority:p3',
  ]);
  assert.ok(calls.every((c) => c === `POST ${R}/labels`));
  assert.deepEqual(bodies[3], { name: 'status:blocked', color: 'b60205', description: 'Waiting on a dependency or decision' });
});

test('provider_errors_carry_ghs_message', () => {
  const forbidden = provider({ answer: () => httpFail(403, 'Forbidden') });
  assert.throws(
    () => forbidden.p.list(),
    (err) => err instanceof BatonError && /gh api .*issues.* failed \(exit 1\)/.test(err.message) && err.message.includes('gh: Forbidden (HTTP 403)'),
  );
  const broken = provider({ answer: () => httpFail(500, 'Server Error') });
  assert.throws(
    () => broken.p.create({ title: 'T' }),
    (err) => err instanceof BatonError && err.message.includes('HTTP 500'),
  );
});

test('provider_404_is_absorbed_only_on_label_removal', () => {
  const missing = provider({ answer: () => httpFail(404) });
  missing.p.edit(7, { removeLabels: ['x'] });
  assert.throws(() => missing.p.get(7), /HTTP 404/);
  assert.throws(() => missing.p.comment(7, 'hi'), /HTTP 404/);
  assert.throws(() => missing.p.edit(7, { addLabels: ['x'] }), /HTTP 404/);
  assert.throws(() => missing.p.edit(7, { removeAssignees: ['x'] }), /HTTP 404/);
});

test('provider_422_other_than_already_exists_throws', () => {
  const invalid = provider({ answer: () => ({ code: 1, stdout: '{"errors":[{"code":"invalid"}]}', stderr: 'gh: Validation Failed (HTTP 422)' }) });
  assert.throws(() => invalid.p.create({ title: 'T' }), /HTTP 422/);
  assert.throws(() => invalid.p.ensureLabels(), /HTTP 422/);
});

test('provider_every_call_has_a_timeout', () => {
  const { p, optsSeen } = provider({ answer: () => ok([]) });
  p.list();
  p.comment(1, 'x');
  assert.equal(optsSeen.length, 2);
  assert.ok(optsSeen.every((o) => o.timeout === 60_000));
  const short = provider({ answer: () => ok([]), options: { timeout: 5 } });
  short.p.list();
  assert.equal(short.optsSeen[0].timeout, 5);
});

test('provider_timed_out_gh_surfaces_as_a_baton_error_naming_gh', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'baton-slow-gh-'));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  });
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}\nsetTimeout(() => {}, 10000);\n`);
  chmodSync(join(dir, 'gh'), 0o755);
  process.env.PATH = `${dir}:${path}`;
  const p = new GithubProvider(structuredClone(DEFAULT_CONFIG), dir, { timeout: 200 });
  assert.throws(
    () => p.currentUser(),
    (err) => err instanceof BatonError && err.message === 'gh timed out after 200ms',
  );
});
