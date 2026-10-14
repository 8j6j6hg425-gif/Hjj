// Consent, likeness and sharing rules. These are the app's trust core:
//  - Only approved faces render, ever (checked at render time AND every photo fetch).
//  - Revocation is immediate: future renders blocked, published episodes flagged.
//  - An episode leaves the group only when EVERY person whose likeness is in it approves.
import * as db from './db.js';

export function receiptFor(cast) {
  return cast?.receiptId ? db.get('receipts', cast.receiptId) : null;
}

export function consentValid(cast) {
  if (!cast || cast.status !== 'approved') return false;
  const r = receiptFor(cast);
  return Boolean(r && !r.revokedAt && r.photoHash === cast.photoHash && r.ageConfirmed);
}

export function castForProject(projectId) {
  return db.filter('cast', (c) => c.projectId === projectId);
}

export function isMember(project, userId) {
  if (!project || !userId) return false;
  if (project.ownerId === userId) return true;
  return castForProject(project.id).some((c) => c.userId === userId && c.status === 'approved');
}

// Cast members whose face is in a rendered episode.
export function likenessIn(episode) {
  return episode?.manifest?.likeness || [];
}

export function shareState(episode) {
  const ids = likenessIn(episode);
  const people = ids.map((castId) => {
    const c = db.get('cast', castId);
    const valid = consentValid(c);
    let state = episode.shareApprovals?.[castId] || 'pending';
    if (!valid) state = 'revoked';
    else if (c.shareDefault === false && state !== 'approved') state = 'not_shareable';
    return { castId, name: c?.friendName || 'Removed', character: c?.characterName, state, userLinked: Boolean(c?.userId) };
  });
  const approved = people.filter((p) => p.state === 'approved').length;
  const unanimous = !episode.flagged && people.every((p) => p.state === 'approved');
  return { total: people.length, approved, unanimous, people, flagged: episode.flagged || null };
}

export function revokeCast(cast, actor) {
  const r = receiptFor(cast);
  const at = db.now();
  if (r && !r.revokedAt) db.patch('receipts', r.id, { revokedAt: at });
  db.patch('cast', cast.id, { status: 'revoked' });
  // Flag every published episode their face appears in.
  const eps = db.filter('episodes', (e) => e.projectId === cast.projectId && likenessIn(e).includes(cast.id));
  for (const e of eps) {
    db.patch('episodes', e.id, { flagged: { reason: 'consent_revoked', castId: cast.id, at }, shareToken: null });
  }
  db.audit(cast.projectId, actor, 'consent_revoked', { castId: cast.id, friend: cast.friendName, flaggedEpisodes: eps.map((e) => e.id) });
  const project = db.get('projects', cast.projectId);
  db.notify(project?.ownerId, 'consent', `${cast.friendName} revoked consent. Their face is blocked from all renders and ${eps.length} episode${eps.length === 1 ? ' was' : 's were'} flagged.`, `/p/${cast.projectId}`);
  return eps.length;
}
