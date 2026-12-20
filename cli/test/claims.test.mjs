import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeClaim, claimComment, releaseComment } from '../lib/claims.mjs';

const c = (login, body) => ({ author: { login }, body });

test('activeClaim: earliest claim wins', () => {
  const comments = [c('ana', claimComment('ana', 'a1')), c('bob', claimComment('bob', 'b1'))];
  assert.deepEqual(activeClaim(comments), { user: 'ana', nonce: 'a1' });
});

test('activeClaim: release clears the claim, next claim wins', () => {
  const comments = [c('ana', claimComment('ana', 'a1')), c('ana', releaseComment('ana')), c('bob', claimComment('bob', 'b1'))];
  assert.deepEqual(activeClaim(comments), { user: 'bob', nonce: 'b1' });
});

test('activeClaim: losing claimant rollback does not clear the winner', () => {
  const comments = [c('ana', claimComment('ana', 'a1')), c('bob', claimComment('bob', 'b1')), c('bob', releaseComment('bob', 'lost claim race'))];
  assert.deepEqual(activeClaim(comments), { user: 'ana', nonce: 'a1' });
});

test('activeClaim: a claim marker written by someone else is ignored', () => {
  assert.equal(activeClaim([c('mallory', claimComment('ana', 'x'))]), null);
});

test('activeClaim: same user racing from two sessions keeps the winner', () => {
  const comments = [c('ana', claimComment('ana', 'a1')), c('ana', claimComment('ana', 'a2')), c('ana', releaseComment('ana', 'lost claim race to @ana', 'a2'))];
  assert.deepEqual(activeClaim(comments), { user: 'ana', nonce: 'a1' });
});

test('activeClaim: a release posted by someone else is ignored', () => {
  const comments = [c('ana', claimComment('ana', 'a1')), c('mallory', releaseComment('ana', 'forged', 'a1'))];
  assert.deepEqual(activeClaim(comments), { user: 'ana', nonce: 'a1' });
});

test('activeClaim: the claimant releases its own claim by nonce', () => {
  const comments = [c('ana', claimComment('ana', 'a1')), c('ana', releaseComment('ana', 'done', 'a1')), c('bob', claimComment('bob', 'b1'))];
  assert.deepEqual(activeClaim(comments), { user: 'bob', nonce: 'b1' });
});
