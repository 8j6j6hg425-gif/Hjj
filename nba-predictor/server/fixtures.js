// Test mode only: NBA_FIXTURE_DIR points the fetcher at recorded/synthetic feed files
// instead of the network. The state carries `fixture: true` and the UI shows a
// banner, so fixture data can never pass as a live slate.
import fs from 'node:fs';
import path from 'node:path';
import { setFetcher } from './sources/http.js';

export function fixtureKey(url) {
  const u = new URL(url);
  const tail = u.pathname.split('/nba/')[1] || u.pathname;
  const q = [...u.searchParams.entries()].filter(([k]) => k !== 'limit').map(([k, v]) => `${k}=${v}`).join('&');
  return `${tail}${q ? `_${q}` : ''}`.replace(/[^a-zA-Z0-9_.=-]+/g, '_') + '.json';
}

export function useFixtures(dir) {
  const root = path.resolve(dir);
  setFetcher(async (url) => {
    const f = path.join(root, fixtureKey(url));
    if (!fs.existsSync(f)) return null;
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  });
}
