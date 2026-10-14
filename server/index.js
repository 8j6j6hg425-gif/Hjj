// Pocket Premiere server: static PWA + JSON API. Zero framework, Node >= 20.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import * as db from './db.js';
import { consentValid, castForProject, isMember, shareState, revokeCast, receiptFor } from './consent.js';
import { engineInfo, startInterview, handleAnswer, generateSeries, reviseExisting, draftContinuation } from './director/index.js';
import { checkPublicFigures, publicFigureRefusal } from './director/originality.js';
import { startRender } from './pipeline/jobs.js';
import { sceneArtProvider } from './pipeline/sceneArt.js';
import { CATEGORIES, STYLES } from './pipeline/styles.js';

const PORT = Number(process.env.PORT || 8787);
const PUBLIC_DIR = path.resolve('public');
const MAX_BODY = 60 * 1024 * 1024;
const HAS_FFMPEG = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
const probeCodecs = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file]);
  return r.status === 0 ? r.stdout.toString().split(/\s+/).filter(Boolean) : [];
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

class HttpError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

// ─── helpers ────────────────────────────────────────────────────────────────
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': isBuf ? 'application/octet-stream' : typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'Upload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function json(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { fail(400, 'Invalid JSON'); }
}

function userFrom(req, url) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('t');
  if (!tok) return null;
  return db.find('users', (u) => u.token === tok);
}
function requireUser(req, url) {
  const u = userFrom(req, url);
  if (!u) fail(401, 'Sign in first');
  return u;
}

function dataUrlToBuffer(dataUrl, allowed = ['image/jpeg', 'image/png', 'image/webp']) {
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!m || !allowed.includes(m[1])) fail(400, 'Photo must be a JPEG, PNG or WebP image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 6 * 1024 * 1024) fail(413, 'Photo is too large');
  return { buf, ext: m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg' };
}

const digits = (s) => String(s || '').replace(/\D+/g, '');
const publicUser = (u) => u && ({ id: u.id, name: u.name, handle: u.handle, avatar: u.avatar ? `/api/avatar/${u.id}` : null });
const baseUrl = (req) => process.env.PP_PUBLIC_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function projectView(p, user) {
  const owner = db.get('users', p.ownerId);
  const cast = castForProject(p.id).map((c) => castView(c, user, p));
  const episodes = db.filter('episodes', (e) => e.projectId === p.id).sort((a, b) => a.number - b.number).map((e) => episodeSummary(e, user));
  const proposals = db.filter('proposals', (x) => x.projectId === p.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((x) => ({ ...x, proposer: publicUser(db.get('users', x.proposerId)) }));
  return {
    id: p.id, title: p.series?.title || p.workingTitle, genre: p.series?.genre || p.answers?.genre || null, status: p.status,
    owner: publicUser(owner), isOwner: user?.id === p.ownerId, interview: p.interview, series: p.series,
    cast, episodes, proposals, createdAt: p.createdAt, updatedAt: p.updatedAt, revision: p.revision || 0,
    directorError: p.directorError || null,
  };
}

function castView(c, user, project) {
  const r = receiptFor(c);
  const isOwner = user && project && user.id === project.ownerId;
  return {
    id: c.id, characterId: c.characterId, characterName: c.characterName, friendName: c.friendName, status: c.status,
    self: c.self, consentValid: consentValid(c), shareDefault: c.shareDefault !== false, userLinked: Boolean(c.userId),
    isMe: Boolean(user && c.userId === user.id),
    phoneMasked: c.phone ? `•••• ${c.phone.slice(-4)}` : null,
    invitePath: isOwner ? `/i/${c.inviteToken}` : undefined,
    receipt: r ? { id: r.id, approvedAt: r.approvedAt, revokedAt: r.revokedAt, scope: r.scope, photoHash: r.photoHash.slice(0, 16), device: r.deviceFingerprint.slice(0, 12) } : null,
  };
}

function episodeSummary(e, user) {
  const p = db.get('projects', e.projectId);
  const likes = e.likes || [];
  const reactions = db.filter('reactions', (r) => r.episodeId === e.id);
  const counts = {};
  for (const r of reactions) counts[r.emoji] = (counts[r.emoji] || 0) + 1;
  return {
    id: e.id, projectId: e.projectId, number: e.number, title: e.script?.title, synopsis: e.script?.synopsis, status: e.status,
    jobId: e.jobId, poster: e.poster ? `/api/poster/${e.id}` : (e.manifest?.keyArt ? e.manifest.art[e.manifest.keyArt] : null),
    seriesTitle: p?.series?.title, genre: p?.series?.genre, owner: publicUser(db.get('users', p?.ownerId)),
    likes: likes.length, liked: Boolean(user && likes.includes(user.id)), reactions: counts,
    myReaction: user ? reactions.find((r) => r.userId === user.id)?.emoji || null : null,
    comments: db.filter('comments', (c) => c.episodeId === e.id).length,
    share: e.manifest ? shareState(e) : null, flagged: e.flagged || null, publishedAt: e.publishedAt,
    renderedAt: e.manifest?.renderedAt || null,
  };
}

function episodeForMember(id, user) {
  const e = db.get('episodes', id);
  if (!e) fail(404, 'Episode not found');
  const p = db.get('projects', e.projectId);
  if (!isMember(p, user.id)) fail(403, 'This premiere is only for its cast & crew');
  return { e, p };
}

// Manifest with photo URLs filtered through live consent (a revoked face never loads).
function liveManifest(e, accessQuery) {
  const m = structuredClone(e.manifest);
  for (const ch of Object.values(m.characters)) {
    const c = ch.castId ? db.get('cast', ch.castId) : null;
    if (!consentValid(c)) { ch.photo = null; ch.actor = null; ch.blocked = Boolean(ch.castId); }
    else ch.photo = `${ch.photo}?${accessQuery}`;
  }
  m.credits.starring = m.credits.starring.filter((s) => consentValid(db.get('cast', s.castId)));
  return m;
}

// ─── routes ─────────────────────────────────────────────────────────────────
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};

route('GET', '/api/config', () => ({
  director: engineInfo(), sceneArt: sceneArtProvider().label, renderer: 'Animatic renderer v1 (client-side canvas)',
  mp4: HAS_FFMPEG ? 'Native MP4 recording where the browser supports it; otherwise recorded WebM is converted to MP4 on the server.' : 'Native MP4 recording where the browser supports it. Server conversion is unavailable (ffmpeg not installed).',
  ffmpeg: HAS_FFMPEG, categories: CATEGORIES, styles: STYLES, episodeSeconds: 90,
}));

route('POST', '/api/users', async (req) => {
  const b = await json(req);
  const name = String(b.name || '').trim().slice(0, 40);
  let handle = String(b.handle || name).toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 24);
  if (!name) fail(400, 'Pick a display name');
  if (!b.adult) fail(400, 'Pocket Premiere v1 is 18+ only.');
  if (!handle) handle = `user${Date.now() % 100000}`;
  let h = handle, n = 1;
  while (db.find('users', (u) => u.handle === h)) h = `${handle}${++n}`;
  const user = db.put('users', { id: db.id('usr'), token: db.token(), name, handle: h, adult: true, adultConfirmedAt: db.now(), avatar: null, createdAt: db.now() });
  if (b.avatar) { const { buf, ext } = dataUrlToBuffer(b.avatar); user.avatar = db.writeFile(`avatar_${user.id}.${ext}`, buf); db.save(); }
  return { user: publicUser(user), token: user.token };
});

route('GET', '/api/me', (req, url) => {
  const u = requireUser(req, url);
  const unread = db.filter('notifications', (n) => n.userId === u.id && !n.read).length;
  return { user: publicUser(u), unread };
});

route('PATCH', '/api/me', async (req, url) => {
  const u = requireUser(req, url);
  const b = await json(req);
  if (b.name) u.name = String(b.name).slice(0, 40);
  if (b.avatar) { const { buf, ext } = dataUrlToBuffer(b.avatar); u.avatar = db.writeFile(`avatar_${u.id}.${ext}`, buf); }
  db.save();
  return { user: publicUser(u) };
});

route('DELETE', '/api/me', (req, url) => {
  const u = requireUser(req, url);
  for (const c of db.filter('cast', (c) => c.userId === u.id && c.status === 'approved')) revokeCast(c, u.id);
  db.patch('users', u.id, { token: db.token(), name: 'Deleted user', handle: `deleted_${u.id.slice(-5)}`, avatar: null, deletedAt: db.now() });
  return { ok: true };
});

route('GET', '/api/avatar/:id', (req, url, { id }) => {
  const u = db.get('users', id);
  const f = u?.avatar && db.filePath(u.avatar);
  if (!f) fail(404, 'No avatar');
  return { file: f };
});

route('POST', '/api/projects', async (req, url) => {
  const u = requireUser(req, url);
  const b = await json(req);
  const pitch = String(b.pitch || '').trim().slice(0, 2000);
  if (!pitch) fail(400, 'Pitch your movie first');
  const { interview } = startInterview(pitch, u.name);
  const p = db.put('projects', {
    id: db.id('prj'), ownerId: u.id, workingTitle: pitch.split(/\s+/).slice(0, 6).join(' '), status: 'interview',
    interview, answers: interview.answers, series: null, createdAt: db.now(), updatedAt: db.now(), revision: 0,
  });
  db.audit(p.id, u.id, 'project_created', {});
  return projectView(p, u);
});

route('GET', '/api/projects', (req, url) => {
  const u = requireUser(req, url);
  return db.all('projects').filter((p) => isMember(p, u.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => projectView(p, u));
});

route('GET', '/api/projects/:id', (req, url, { id }) => {
  const u = requireUser(req, url);
  const p = db.get('projects', id);
  if (!p) fail(404, 'Project not found');
  if (!isMember(p, u.id)) fail(403, 'Only cast & crew can open this project');
  const view = projectView(p, u);
  view.audit = db.filter('audit', (a) => a.projectId === p.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100)
    .map((a) => ({ ...a, actor: publicUser(db.get('users', a.actor))?.name || (a.actor === 'invitee' ? 'Invitee' : 'System') }));
  return view;
});

async function runGeneration(p, mode, instruction) {
  try {
    let out;
    if (mode === 'create') out = await generateSeries(p.answers);
    else out = await reviseExisting(p.series, p.answers, instruction);
    const iv = p.interview;
    const dm = (text, extra = {}) => iv.messages.push({ from: 'director', text, at: db.now(), ...extra });
    if (out.notUnderstood) { dm(out.message); p.status = 'scripted'; }
    else if (out.refusal) { dm(out.refusal, { refusal: 'copyright' }); p.status = mode === 'create' ? 'interview' : 'scripted'; if (mode === 'create') iv.step = 'pitch'; }
    else {
      p.series = out.series;
      if (out.answers) p.answers = out.answers;
      p.revision = (p.revision || 0) + 1;
      p.status = 'scripted';
      const n = out.series.episodes.length;
      dm(mode === 'create'
        ? `Your series is written. Here's the bible and ${n} episode script${n > 1 ? 's' : ''}. Approve it, or tell me what to change — like "make it scarier".`
        : `Done — I ${out.applied.join(', ')}. Take a look.`, { card: 'bible', revision: p.revision });
      // Keep unrendered episode drafts in sync with the latest scripts.
      if (p.approvedAt) syncEpisodes(p);
    }
    p.directorError = null;
  } catch (err) {
    console.error('director failed', err);
    p.status = p.series ? 'scripted' : 'interview';
    p.directorError = 'The Director hit an error writing the scripts. Nothing was generated — try again.';
    p.interview.messages.push({ from: 'director', text: p.directorError, at: db.now(), error: true });
  }
  p.updatedAt = db.now();
  db.save();
}

function syncEpisodes(p) {
  p.series.episodes.forEach((script) => {
    const existing = db.find('episodes', (e) => e.projectId === p.id && e.number === script.number);
    if (!existing) {
      db.put('episodes', { id: db.id('ep'), projectId: p.id, number: script.number, script, status: 'draft', likes: [], shareApprovals: {}, createdAt: db.now() });
    } else if (existing.status === 'draft' || existing.status === 'failed') {
      db.patch('episodes', existing.id, { script });
    }
  });
}

route('POST', '/api/projects/:id/director', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const p = db.get('projects', id);
  if (!p || p.ownerId !== u.id) fail(404, 'Project not found');
  if (p.status === 'writing') fail(409, 'The Director is still writing — hang tight.');
  const b = await json(req);
  const message = String(b.message || '').trim().slice(0, 1500);
  if (!message) fail(400, 'Say something to the Director');
  if (p.status === 'interview') {
    const { ready } = handleAnswer(p.interview, message);
    p.answers = p.interview.answers;
    if (ready) { p.status = 'writing'; runGeneration(p, 'create'); }
  } else {
    p.interview.messages.push({ from: 'user', text: message, at: db.now() });
    p.status = 'writing';
    runGeneration(p, 'revise', message);
  }
  p.updatedAt = db.now();
  db.save();
  return projectView(p, u);
});

route('POST', '/api/projects/:id/approve', (req, url, { id }) => {
  const u = requireUser(req, url);
  const p = db.get('projects', id);
  if (!p || p.ownerId !== u.id) fail(404, 'Project not found');
  if (!p.series) fail(409, 'No scripts to approve yet');
  p.approvedAt = db.now();
  p.status = 'approved';
  syncEpisodes(p);
  p.interview.messages.push({ from: 'director', text: 'Scripts locked. Next: cast your friends — each one approves their own face by text before it can appear anywhere.', at: db.now(), card: 'cast' });
  db.audit(p.id, u.id, 'scripts_approved', { revision: p.revision });
  db.save();
  return projectView(p, u);
});

route('POST', '/api/projects/:id/cast', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const p = db.get('projects', id);
  if (!p || p.ownerId !== u.id) fail(404, 'Project not found');
  if (!p.series) fail(409, 'Write the scripts before casting');
  const b = await json(req);
  const ch = p.series.characters.find((c) => c.id === b.characterId);
  if (!ch) fail(400, 'Pick a character');
  const self = Boolean(b.self);
  const friendName = self ? u.name : String(b.friendName || '').trim().slice(0, 40);
  if (!friendName) fail(400, 'Who are you casting?');
  const pf = checkPublicFigures(friendName);
  if (!pf.ok) fail(422, publicFigureRefusal(pf));
  const phone = digits(b.phone);
  if (phone.length < 7 || phone.length > 15) fail(400, 'Enter the phone number the invite text will go to');
  const { buf, ext } = dataUrlToBuffer(b.photo);
  const existing = castForProject(p.id).find((c) => c.characterId === ch.id && c.status !== 'revoked' && c.status !== 'declined');
  if (existing) fail(409, `${ch.name} is already cast. Remove that invite first to recast.`);
  const cast = {
    id: db.id('cst'), projectId: p.id, characterId: ch.id, characterName: ch.name, friendName, self, phone,
    phoneHash: db.sha256(`pp:${phone}`), inviteToken: db.token(), status: 'invited', receiptId: null,
    userId: null, shareDefault: true, invitedAt: db.now(),
  };
  cast.photo = db.writeFile(`cast_${cast.id}.${ext}`, buf);
  cast.photoHash = db.sha256(buf);
  db.put('cast', cast);
  db.audit(p.id, u.id, 'invite_created', { castId: cast.id, character: ch.name, friend: friendName, phone: `••••${phone.slice(-4)}` });
  const link = `${baseUrl(req)}/i/${cast.inviteToken}`;
  const smsBody = `${u.name} wants to cast you as ${ch.name} in "${p.series.title}" on Pocket Premiere 🎬 Tap to see the exact photo and approve (or decline): ${link}`;
  return { cast: castView(cast, u, p), link, smsBody, phone };
});

route('DELETE', '/api/cast/:id', (req, url, { id }) => {
  const u = requireUser(req, url);
  const c = db.get('cast', id);
  const p = c && db.get('projects', c.projectId);
  if (!p || p.ownerId !== u.id) fail(404, 'Not found');
  if (c.status === 'approved') revokeCast(c, u.id);
  db.patch('cast', c.id, { status: 'revoked', inviteToken: db.token() });
  db.audit(p.id, u.id, 'cast_removed', { castId: c.id, friend: c.friendName });
  return { ok: true };
});

// ── invite / consent (the invitee's side) ──
function castByToken(tok) {
  const c = db.find('cast', (x) => x.inviteToken === tok);
  if (!c) fail(404, 'This invite link is no longer valid');
  return c;
}

route('GET', '/api/invite/:token', (req, url, { token }) => {
  const c = castByToken(token);
  const p = db.get('projects', c.projectId);
  const owner = db.get('users', p.ownerId);
  const r = receiptFor(c);
  const eps = db.filter('episodes', (e) => e.projectId === p.id && (e.manifest?.likeness || []).includes(c.id))
    .sort((a, b) => a.number - b.number)
    .map((e) => ({ id: e.id, number: e.number, title: e.script.title, decision: e.shareApprovals?.[c.id] || 'pending', share: shareState(e) }));
  const ch = p.series.characters.find((x) => x.id === c.characterId);
  return {
    castId: c.id, status: c.status, friendName: c.friendName, characterName: c.characterName, characterRole: ch?.role,
    project: { id: p.id, title: p.series.title, genre: p.series.genre, logline: p.series.logline },
    creator: publicUser(owner), phoneLast4Hint: c.phone.slice(-2), shareDefault: c.shareDefault !== false,
    photo: c.status === 'revoked' ? null : `/api/invite/${token}/photo?v=${c.photoHash.slice(0, 8)}`,
    receipt: r ? { id: r.id, approvedAt: r.approvedAt, revokedAt: r.revokedAt, scope: r.scope, photoHash: r.photoHash, deviceFingerprint: r.deviceFingerprint } : null,
    episodes: eps, linkedToMe: Boolean(userFrom(req, url) && c.userId === userFrom(req, url).id),
  };
});

route('GET', '/api/invite/:token/photo', (req, url, { token }) => {
  const c = castByToken(token);
  if (c.status === 'revoked') fail(410, 'Revoked');
  return { file: db.filePath(c.photo) };
});

route('POST', '/api/invite/:token/photo', async (req, url, { token }) => {
  const c = castByToken(token);
  if (c.status === 'approved') fail(409, 'Revoke first to change an approved photo');
  const b = await json(req);
  const { buf, ext } = dataUrlToBuffer(b.photo);
  c.photo = db.writeFile(`cast_${c.id}_${Date.now()}.${ext}`, buf);
  c.photoHash = db.sha256(buf);
  db.save();
  db.audit(c.projectId, 'invitee', 'photo_replaced_by_invitee', { castId: c.id });
  return { ok: true };
});

route('POST', '/api/invite/:token/approve', async (req, url, { token }) => {
  const c = castByToken(token);
  const b = await json(req);
  if (c.status === 'approved') fail(409, 'Already approved');
  if (c.status === 'revoked') fail(410, 'This invite was revoked. Ask for a new one.');
  if (!b.isMe) fail(400, 'Confirm that this photo is you');
  if (!b.adult) fail(400, 'Likeness features are 18+ only in v1');
  if (digits(b.last4) !== c.phone.slice(-4)) fail(403, 'Those digits don\'t match the number this invite was texted to');
  const fp = String(b.fingerprint || '').slice(0, 128);
  if (fp.length < 16) fail(400, 'Missing device fingerprint');
  let user = userFrom(req, url);
  let newToken = null;
  if (!user) {
    let handle = c.friendName.toLowerCase().replace(/[^a-z0-9._]/g, '') || 'friend';
    let h = handle, n = 1;
    while (db.find('users', (x) => x.handle === h)) h = `${handle}${++n}`;
    user = db.put('users', { id: db.id('usr'), token: db.token(), name: c.friendName, handle: h, adult: true, adultConfirmedAt: db.now(), avatar: null, createdAt: db.now() });
    newToken = user.token;
  }
  const receipt = db.put('receipts', {
    id: db.id('rcpt'), castId: c.id, projectId: c.projectId, friendName: c.friendName, userId: user.id,
    photoHash: c.photoHash, phoneHash: c.phoneHash, boundPhoneLast4Verified: true,
    deviceFingerprint: db.sha256(`fp:${fp}`), userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
    scope: b.scope === 'blanket' ? 'blanket' : 'project', ageConfirmed: true, approvedAt: db.now(), revokedAt: null,
  });
  db.patch('cast', c.id, { status: 'approved', receiptId: receipt.id, userId: user.id, shareDefault: b.shareDefault !== false });
  db.audit(c.projectId, user.id, 'consent_granted', { castId: c.id, receiptId: receipt.id, scope: receipt.scope, photoHash: receipt.photoHash.slice(0, 16) });
  const p = db.get('projects', c.projectId);
  db.notify(p.ownerId, 'consent', `${c.friendName} approved being cast as ${c.characterName} in ${p.series.title} ✅`, `/p/${p.id}`);
  return { receipt, token: newToken, user: publicUser(user) };
});

route('POST', '/api/invite/:token/decline', (req, url, { token }) => {
  const c = castByToken(token);
  if (c.status === 'approved') fail(409, 'Use revoke to withdraw an approval');
  db.patch('cast', c.id, { status: 'declined' });
  const p = db.get('projects', c.projectId);
  db.audit(c.projectId, 'invitee', 'consent_declined', { castId: c.id });
  db.notify(p.ownerId, 'consent', `${c.friendName} declined the role of ${c.characterName}. Recast or let the Director use an original character.`, `/p/${p.id}`);
  return { ok: true };
});

route('POST', '/api/invite/:token/revoke', (req, url, { token }) => {
  const c = castByToken(token);
  if (c.status !== 'approved') fail(409, 'Nothing to revoke');
  const flagged = revokeCast(c, c.userId || 'invitee');
  return { ok: true, flagged };
});

route('POST', '/api/invite/:token/share-default', async (req, url, { token }) => {
  const c = castByToken(token);
  const b = await json(req);
  db.patch('cast', c.id, { shareDefault: Boolean(b.allow) });
  if (!b.allow) {
    for (const e of db.filter('episodes', (e) => (e.manifest?.likeness || []).includes(c.id))) {
      e.shareApprovals = { ...(e.shareApprovals || {}), [c.id]: 'declined' };
      e.shareToken = null;
    }
    db.save();
  }
  db.audit(c.projectId, c.userId || 'invitee', b.allow ? 'marked_shareable' : 'marked_not_shareable', { castId: c.id });
  return { ok: true };
});

route('GET', '/api/me/consents', (req, url) => {
  const u = requireUser(req, url);
  return db.filter('cast', (c) => c.userId === u.id).map((c) => {
    const p = db.get('projects', c.projectId);
    return { castId: c.id, status: c.status, characterName: c.characterName, projectTitle: p?.series?.title, invitePath: `/i/${c.inviteToken}`, receipt: receiptFor(c) };
  });
});

// Photo for rendering: member (?t=) or public share viewer (?s=), and live consent.
route('GET', '/api/cast/:id/photo', (req, url, { id }) => {
  const c = db.get('cast', id);
  if (!c || !consentValid(c)) fail(403, 'No valid consent receipt for this face');
  const p = db.get('projects', c.projectId);
  const u = userFrom(req, url);
  const s = url.searchParams.get('s');
  let ok = Boolean(u && isMember(p, u.id));
  if (!ok && s) {
    const e = db.find('episodes', (x) => x.shareToken === s);
    ok = Boolean(e && (e.manifest?.likeness || []).includes(c.id) && shareState(e).unanimous);
  }
  if (!ok) fail(403, 'Not allowed');
  return { file: db.filePath(c.photo) };
});

route('GET', '/api/art/:file', (req, url, { file }) => {
  const f = db.filePath(file);
  if (!f || !file.startsWith('art_')) fail(404, 'Not found');
  return { file: f, cache: 'public, max-age=31536000, immutable' };
});

// ── episodes ──
route('POST', '/api/episodes/:id/render', (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e, p } = episodeForMember(id, u);
  if (p.ownerId !== u.id) fail(403, 'Only the creator can premiere episodes');
  if (e.status === 'rendering') return db.get('jobs', e.jobId);
  if (e.number > 1) {
    const prev = db.find('episodes', (x) => x.projectId === p.id && x.number === e.number - 1);
    if (!prev || prev.status !== 'ready') fail(409, `Premiere episode ${e.number - 1} first`);
  }
  return startRender(e.id, u.id);
});

route('GET', '/api/jobs/:id', (req, url, { id }) => {
  requireUser(req, url);
  const j = db.get('jobs', id);
  if (!j) fail(404, 'Job not found');
  return j;
});

route('GET', '/api/episodes/:id', (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e } = episodeForMember(id, u);
  return { ...episodeSummary(e, u), script: e.script, manifest: e.manifest ? liveManifest(e, `t=${u.token}`) : null };
});

route('POST', '/api/episodes/:id/poster', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e } = episodeForMember(id, u);
  const buf = await readBody(req);
  if (buf.length < 100 || buf.length > 4e6 || buf.readUInt32BE(0) !== 0x89504e47) fail(400, 'Poster must be a PNG');
  e.poster = db.writeFile(`poster_${e.id}.png`, buf);
  db.save();
  return { ok: true };
});

route('GET', '/api/poster/:id', (req, url, { id }) => {
  const e = db.get('episodes', id);
  const f = e?.poster && db.filePath(e.poster);
  if (!f) fail(404, 'No poster');
  return { file: f };
});

route('POST', '/api/episodes/:id/share-approval', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e, p } = episodeForMember(id, u);
  const b = await json(req);
  const mine = (e.manifest?.likeness || []).map((cid) => db.get('cast', cid)).filter((c) => c && c.userId === u.id);
  if (!mine.length) fail(403, 'Only people whose face is in this episode can approve sharing');
  const decision = b.decision === 'approved' ? 'approved' : 'declined';
  e.shareApprovals = { ...(e.shareApprovals || {}) };
  for (const c of mine) e.shareApprovals[c.id] = decision;
  if (decision === 'declined') e.shareToken = null;
  db.save();
  db.audit(p.id, u.id, decision === 'approved' ? 'share_approved' : 'share_declined', { episodeId: e.id });
  const st = shareState(e);
  db.notify(p.ownerId, 'share', `${u.name} ${decision === 'approved' ? 'approved' : 'declined'} sharing Ep ${e.number} — ${st.approved} of ${st.total} approved.`, `/watch/${e.id}`);
  return episodeSummary(e, u);
});

route('POST', '/api/episodes/:id/share-link', (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e } = episodeForMember(id, u);
  const st = shareState(e);
  if (!st.unanimous) fail(423, `Sharing is locked until everyone in this episode approves (${st.approved} of ${st.total}).`, { share: st });
  if (!e.shareToken) { e.shareToken = db.token(); db.save(); }
  return { url: `${baseUrl(req)}/e/${e.shareToken}` };
});

route('POST', '/api/episodes/:id/like', (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e, p } = episodeForMember(id, u);
  e.likes ||= [];
  const i = e.likes.indexOf(u.id);
  if (i >= 0) e.likes.splice(i, 1); else { e.likes.push(u.id); if (p.ownerId !== u.id) db.notify(p.ownerId, 'like', `${u.name} liked Ep ${e.number} of ${p.series.title}`, `/watch/${e.id}`); }
  db.save();
  return { likes: e.likes.length, liked: i < 0 };
});

route('POST', '/api/episodes/:id/react', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e } = episodeForMember(id, u);
  const b = await json(req);
  const emoji = ['😱', '😂', '🔥', '😭', '👏', '🍿'].includes(b.emoji) ? b.emoji : null;
  const prev = db.find('reactions', (r) => r.episodeId === e.id && r.userId === u.id);
  if (prev) db.remove('reactions', prev.id);
  if (emoji && prev?.emoji !== emoji) db.put('reactions', { id: db.id('rx'), episodeId: e.id, userId: u.id, emoji, at: db.now() });
  return episodeSummary(e, u);
});

route('GET', '/api/episodes/:id/comments', (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e } = episodeForMember(id, u);
  return db.filter('comments', (c) => c.episodeId === e.id).sort((a, b) => a.at.localeCompare(b.at)).map((c) => ({ ...c, user: publicUser(db.get('users', c.userId)) }));
});

route('POST', '/api/episodes/:id/comments', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e, p } = episodeForMember(id, u);
  const b = await json(req);
  const text = String(b.text || '').trim().slice(0, 500);
  if (!text) fail(400, 'Write a comment');
  const c = db.put('comments', { id: db.id('cmt'), episodeId: e.id, userId: u.id, text, at: db.now() });
  if (p.ownerId !== u.id) db.notify(p.ownerId, 'comment', `${u.name} commented on Ep ${e.number}: “${text.slice(0, 60)}”`, `/watch/${e.id}`);
  return { ...c, user: publicUser(u) };
});

route('POST', '/api/episodes/:id/export', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const { e } = episodeForMember(id, u);
  const st = shareState(e);
  if (!st.unanimous) fail(423, `MP4 export leaves the group, so it unlocks when everyone in this episode approves (${st.approved} of ${st.total}).`);
  const buf = await readBody(req);
  if (buf.length < 1000) fail(400, 'Empty recording');
  const type = String(req.headers['content-type'] || '');
  const base = `export_${e.id}_${Date.now()}`;
  const src = db.writeFile(`${base}.${type.includes('mp4') ? 'mp4' : 'webm'}`, buf);
  // Normalize to an iPhone-friendly MP4 (H.264 + AAC). Browsers that record MP4
  // with H.264 already are stored as-is; WebM or VP9-in-MP4 gets converted.
  let file = src;
  let converted = false;
  const codecs = HAS_FFMPEG ? probeCodecs(db.filePath(src)) : null;
  const playable = type.includes('mp4') && (!codecs || (codecs.includes('h264') && codecs.every((c) => c === 'h264' || c === 'aac')));
  if (!playable) {
    if (!HAS_FFMPEG) fail(501, 'This browser recorded a format iPhones can\'t play, and the server has no ffmpeg to convert it to MP4.');
    file = `${base}_h264.mp4`;
    await new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', ['-y', '-i', db.filePath(src), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', path.join(db.FILES_DIR, file)], { stdio: 'ignore' });
      ff.on('exit', (code) => (code === 0 ? resolve() : reject(new HttpError(500, 'MP4 conversion failed'))));
      ff.on('error', reject);
    });
    fs.unlinkSync(db.filePath(src));
    converted = true;
  }
  const ex = db.put('exports', { id: db.id('exp'), episodeId: e.id, userId: u.id, file, bytes: fs.statSync(db.filePath(file)).size, at: db.now(), converted });
  db.audit(e.projectId, u.id, 'mp4_exported', { episodeId: e.id, exportId: ex.id });
  return { id: ex.id, url: `/api/exports/${ex.id}`, bytes: ex.bytes, converted: ex.converted };
});

route('GET', '/api/exports/:id', (req, url, { id }) => {
  const u = requireUser(req, url);
  const ex = db.get('exports', id);
  if (!ex) fail(404, 'Not found');
  const { e } = episodeForMember(ex.episodeId, u);
  if (!shareState(e).unanimous) fail(423, 'Sharing approval was withdrawn');
  const p = db.get('projects', e.projectId);
  const name = `${(p.series.title || 'premiere').replace(/[^\w]+/g, '-')}-ep${e.number}.mp4`;
  return { file: db.filePath(ex.file), headers: { 'Content-Disposition': `attachment; filename="${name}"` } };
});

// ── continue the story ──
route('POST', '/api/projects/:id/proposals', async (req, url, { id }) => {
  const u = requireUser(req, url);
  const p = db.get('projects', id);
  if (!p || !isMember(p, u.id)) fail(404, 'Project not found');
  if (!p.series) fail(409, 'This story has no scripts yet');
  const b = await json(req);
  const idea = String(b.idea || '').trim().slice(0, 600);
  const out = await draftContinuation(p.series, idea, u.name);
  if (out.refusal) fail(422, out.refusal);
  const prop = db.put('proposals', { id: db.id('prop'), projectId: p.id, proposerId: u.id, idea, episode: out.episode, status: 'pending', createdAt: db.now() });
  db.notify(p.ownerId, 'proposal', `${u.name} pitched the next episode of ${p.series.title}: “${idea.slice(0, 60)}”`, `/p/${p.id}`);
  db.audit(p.id, u.id, 'sequel_proposed', { proposalId: prop.id });
  return prop;
});

route('POST', '/api/proposals/:id/:decision', (req, url, { id, decision }) => {
  const u = requireUser(req, url);
  const prop = db.get('proposals', id);
  const p = prop && db.get('projects', prop.projectId);
  if (!p || p.ownerId !== u.id) fail(404, 'Not found');
  if (prop.status !== 'pending') fail(409, 'Already decided');
  if (decision === 'approve') {
    const ep = { ...prop.episode, number: p.series.episodes.length + 1 };
    p.series.episodes.push(ep);
    p.series.arc.push(ep.synopsis);
    db.put('episodes', { id: db.id('ep'), projectId: p.id, number: ep.number, script: ep, status: 'draft', likes: [], shareApprovals: {}, createdAt: db.now(), proposalId: prop.id });
    prop.status = 'approved';
    db.notify(prop.proposerId, 'proposal', `Your sequel idea for ${p.series.title} was approved — it's Ep ${ep.number}!`, `/p/${p.id}`);
  } else if (decision === 'decline') {
    prop.status = 'declined';
  } else fail(400, 'Unknown decision');
  db.audit(p.id, u.id, `sequel_${prop.status}`, { proposalId: prop.id });
  db.save();
  return projectView(p, u);
});

// ── feed & notifications ──
route('GET', '/api/feed', (req, url) => {
  const u = requireUser(req, url);
  const projects = db.all('projects').filter((p) => isMember(p, u.id));
  const ids = new Set(projects.map((p) => p.id));
  const eps = db.filter('episodes', (e) => ids.has(e.projectId) && e.status === 'ready')
    .sort((a, b) => (b.manifest?.renderedAt || '').localeCompare(a.manifest?.renderedAt || ''));
  const people = new Map();
  for (const p of projects) {
    const o = db.get('users', p.ownerId);
    if (o && o.id !== u.id) people.set(o.id, { ...publicUser(o), projectId: p.id });
    for (const c of castForProject(p.id)) {
      if (c.userId && c.userId !== u.id && c.status === 'approved') {
        const cu = db.get('users', c.userId);
        if (cu) people.set(cu.id, { ...publicUser(cu), projectId: p.id, photo: `/api/cast/${c.id}/photo?t=${u.token}` });
      }
    }
  }
  return { episodes: eps.map((e) => episodeSummary(e, u)), people: [...people.values()] };
});

route('GET', '/api/notifications', (req, url) => {
  const u = requireUser(req, url);
  return db.filter('notifications', (n) => n.userId === u.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
});
route('POST', '/api/notifications/read', (req, url) => {
  const u = requireUser(req, url);
  for (const n of db.filter('notifications', (n) => n.userId === u.id && !n.read)) n.read = true;
  db.save();
  return { ok: true };
});

// ── public share viewer ──
route('GET', '/api/share/:token', (req, url, { token }) => {
  const e = db.find('episodes', (x) => x.shareToken === token);
  if (!e || !shareState(e).unanimous) fail(410, 'This premiere is no longer shared.');
  return { ...episodeSummary(e, null), manifest: liveManifest(e, `s=${token}`) };
});

function sharePage(req, token) {
  const e = db.find('episodes', (x) => x.shareToken === token);
  const live = e && shareState(e).unanimous;
  const p = e && db.get('projects', e.projectId);
  const title = live ? `${p.series.title} · Ep ${e.number}: ${e.script.title}` : 'Pocket Premiere';
  const desc = live ? `${p.series.genre} · a 90-second premiere made with friends on Pocket Premiere.` : 'This premiere is no longer shared.';
  const img = live ? `${baseUrl(req)}${e.poster ? `/api/poster/${e.id}` : '/icons/og-default.png'}` : `${baseUrl(req)}/icons/og-default.png`;
  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const meta = `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(img)}"><meta property="og:type" content="video.episode"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:image" content="${esc(img)}">`;
  html = html.replace('<!--OG-->', meta).replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  return html;
}

// ─── server ─────────────────────────────────────────────────────────────────
function serveFile(res, file, extraHeaders = {}) {
  const ext = path.extname(file);
  const stat = fs.statSync(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': stat.size, 'X-Content-Type-Options': 'nosniff', ...extraHeaders });
  fs.createReadStream(file).pipe(res);
}

const SPA_ROUTES = /^\/($|i\/|p\/|watch\/|create|reels|studio|me|activity|director\/|privacy|about|e\/)/;

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const out = await r.handler(req, url, params);
        if (out && Object.hasOwn(out, 'file') && !out.id) {
          if (!out.file) fail(404, 'Missing file');
          return serveFile(res, out.file, { 'Cache-Control': out.cache || 'private, no-store', ...(out.headers || {}) });
        }
        return send(res, 200, out ?? { ok: true });
      }
      fail(404, 'No such endpoint');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Method not allowed');
    const m = url.pathname.match(/^\/e\/([\w-]+)$/);
    if (m) return send(res, 200, sharePage(req, m[1]), { 'Content-Type': 'text/html; charset=utf-8' });
    const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = path.join(PUBLIC_DIR, rel);
    if (file.startsWith(PUBLIC_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      const cache = /\.(woff2|png)$/.test(file) ? 'public, max-age=604800' : 'no-cache';
      return serveFile(res, file, { 'Cache-Control': cache });
    }
    if (SPA_ROUTES.test(url.pathname)) return serveFile(res, path.join(PUBLIC_DIR, 'index.html'), { 'Cache-Control': 'no-cache' });
    fail(404, 'Not found');
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong on our side.' : err.message, ...(err.extra || {}) });
    else res.end();
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('server/index.js')) {
  server.listen(PORT, () => {
    const d = engineInfo();
    console.log(`Pocket Premiere on http://localhost:${PORT} · ${d.label} · ffmpeg ${HAS_FFMPEG ? 'yes' : 'no'}`);
  });
}
