// Consent, likeness and sharing rules — the app's trust core:
//  - Only approved faces render, ever (checked when an episode is read AND on every photo fetch).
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

// All approved photos for a cast member (the invite photo + their own 3–5 extras).
export function approvedPhotos(cast) {
  if (!consentValid(cast)) return [];
  return receiptFor(cast).photos || [];
}

export function castForProject(projectId) {
  return db.filter('cast', (c) => c.projectId === projectId && c.status !== 'removed');
}

export function isMember(project, userId) {
  if (!project || !userId) return false;
  if (project.ownerId === userId) return true;
  return castForProject(project.id).some((c) => c.userId === userId && c.status === 'approved');
}

// Cast members whose face is in a rendered episode right now (live: consent can
// arrive after the render, and revocation removes a face immediately).
export function likenessIn(episode) {
  const ids = episode?.manifest?.appearances || [];
  return ids.filter((id) => consentValid(db.get('cast', id)));
}

export function shareState(episode) {
  const ids = likenessIn(episode);
  const people = ids.map((castId) => {
    const c = db.get('cast', castId);
    let state = episode.shareApprovals?.[castId] || 'pending';
    if (c.shareDefault === false && state !== 'approved') state = 'not_shareable';
    return { castId, name: c.friendName, character: c.characterName || '', state, userLinked: Boolean(c.userId) };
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
  const eps = db.filter('episodes', (e) => e.projectId === cast.projectId && (e.manifest?.appearances || []).includes(cast.id));
  for (const e of eps) db.patch('episodes', e.id, { flagged: { reason: 'consent_revoked', castId: cast.id, at }, shareToken: null });
  db.audit(cast.projectId, actor, 'consent_revoked', { castId: cast.id, friend: cast.friendName, flaggedEpisodes: eps.map((e) => e.id) });
  const project = db.get('projects', cast.projectId);
  db.notify(project?.ownerId, 'consent', `${cast.friendName} revoked consent. Their face is blocked from all renders and ${eps.length} episode(s) were flagged.`, `/p/${cast.projectId}`);
  return eps.length;
}
