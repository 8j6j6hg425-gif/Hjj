// Flat JSON files under NBA_DATA_DIR. Writes are atomic (tmp + rename).
import fs from 'node:fs';
import path from 'node:path';

// Resolved per call so tests (and tools) can point at another directory.
export const dataDir = () => path.resolve(process.env.NBA_DATA_DIR || 'data');

const file = (rel) => path.join(dataDir(), rel);

export function read(rel, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file(rel), 'utf8')); } catch { return fallback; }
}

export function write(rel, value) {
  const f = file(rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, f);
}

export function exists(rel) { return fs.existsSync(file(rel)); }

export function list(dir) {
  try { return fs.readdirSync(file(dir)).filter((f) => f.endsWith('.json')); } catch { return []; }
}
