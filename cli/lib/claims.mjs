// Claim protocol: marker comments that record which session holds a task. Pure functions.

// --- Claim protocol -------------------------------------------------------
// GitHub has no atomic compare-and-set on issues, so a claim is a marker comment.
// The earliest claim posted after the most recent release wins; losers roll back.

export const CLAIM_MARK = 'baton:claim';
export const RELEASE_MARK = 'baton:release';

export function claimComment(user, nonce) {
  return `<!-- ${CLAIM_MARK} user=${user} nonce=${nonce} -->\nClaimed by @${user} via baton.`;
}

/** Release marker. `nonce` names the claim being released, so one session can't release another's. */
export function releaseComment(user, reason = 'released', nonce) {
  const id = nonce ? ` nonce=${nonce}` : '';
  return `<!-- ${RELEASE_MARK} user=${user}${id} -->\nReleased by @${user} (${reason}).`;
}

function parseMarker(body, mark) {
  const m = body.match(new RegExp(`<!--\\s*${mark}\\s+([^>]*?)\\s*-->`));
  if (!m) return null;
  return Object.fromEntries([...m[1].matchAll(/(\w+)=(\S+)/g)].map((x) => [x[1], x[2]]));
}

/**
 * Given chronological comments ({ body, author: { login } }), return the active claim
 * ({ user, nonce }) or null. Markers are only trusted when the comment author matches
 * the claimed user, so nobody can claim on someone else's behalf.
 */
export function activeClaim(comments) {
  let winner = null;
  for (const c of comments) {
    const author = c.author?.login;
    const rel = parseMarker(c.body ?? '', RELEASE_MARK);
    // Only the claimant can release, and only the claim it names (two sessions of the same
    // user race with different nonces; the loser's release must not clear the winner).
    if (rel && winner && author === winner.user && (!rel.nonce || rel.nonce === winner.nonce)) {
      winner = null;
      continue;
    }
    const claim = parseMarker(c.body ?? '', CLAIM_MARK);
    if (claim && claim.user === author && !winner) winner = { user: claim.user, nonce: claim.nonce };
  }
  return winner;
}
