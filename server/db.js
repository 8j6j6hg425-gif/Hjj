// Tiny JSON-file datastore. Every collection is a map of id -> record.
// Writes are debounced and atomic (write temp file, then rename).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.PP_DATA_DIR || path.resolve('data');
export const FILES_DIR = path.join(DATA_DIR, 'files');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const COLLECTIONS = [
  'users', 'projects', 'cast', 'receipts', 'episodes', 'jobs',
  'comments', 'reactions', 'proposals', 'notifications', 'audit', 'exports',
];

fs.mkdirSync(FILES_DIR, { recursive: true });

let state = {};
try {
  state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch {
  state = {};
}
for (const c of COLLECTIONS) state[c] ||= {};

let timer = null;
function flush() {
  timer = null;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, DB_FILE);
}
export function save() {
  if (!timer) timer = setTimeout(flush, 50);
}
export function flushNow() {
  if (timer) clearTimeout(timer);
  flush();
}
process.on('exit', () => { if (timer) flush(); });

export const id = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
export const token = () => crypto.randomBytes(24).toString('base64url');
export const now = () => new Date().toISOString();
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function all(col) { return Object.values(state[col]); }
export function get(col, key) { return state[col][key] || null; }
export function find(col, pred) { return all(col).find(pred) || null; }
export function filter(col, pred) { return all(col).filter(pred); }
export function put(col, rec) { state[col][rec.id] = rec; save(); return rec; }
export function patch(col, key, changes) {
  const rec = state[col][key];
  if (!rec) return null;
  Object.assign(rec, changes);
  save();
  return rec;
}
export function remove(col, key) { delete state[col][key]; save(); }

export function writeFile(name, buf) {
  const p = path.join(FILES_DIR, name);
  fs.writeFileSync(p, buf);
  return name;
}
export function filePath(name) {
  const p = path.join(FILES_DIR, path.basename(name));
  return fs.existsSync(p) ? p : null;
}

export function audit(projectId, actor, action, detail = {}) {
  return put('audit', { id: id('aud'), projectId, actor, action, detail, at: now() });
}

export function notify(userId, kind, text, link, extra = {}) {
  if (!userId) return;
  put('notifications', { id: id('ntf'), userId, kind, text, link, read: false, at: now(), ...extra });
}
