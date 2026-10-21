// One-off refresh from the command line (cron-friendly):
//   node scripts/refresh.js             normal refresh (locked picks stay locked)
//   node scripts/refresh.js --republish re-publish today's picks (overwrites the lock)
import { refreshAll } from '../server/refresh.js';
import { useFixtures } from '../server/fixtures.js';

if (process.env.NBA_FIXTURE_DIR) useFixtures(process.env.NBA_FIXTURE_DIR);
const state = await refreshAll({ republish: process.argv.includes('--republish') });
console.log(`Refreshed ${state.day}: ${state.slate.length} games${state.pick ? `, pick ${state.pick.team} ${(state.pick.trueProbability * 100).toFixed(1)}%` : ''}.`);
