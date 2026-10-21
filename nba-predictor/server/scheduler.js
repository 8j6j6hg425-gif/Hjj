// Daily cadence, in America/Phoenix (no DST):
//   06:00          morning publish: full refresh, predictions + Pick of the Day locked
//   08:00–16:00    every 2 h: odds/injury snapshot (line movement); picks unchanged
//   16:00–01:30    every 20 min: results → grading, Elo and ratings update after finals
import { refreshAll, todayKey, clockNow, TZ } from './refresh.js';
import * as store from './store.js';

const hm = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return Number(p.hour) * 60 + Number(p.minute);
};

let running = null;
export function runRefresh(reason, opts = {}, log = console) {
  if (running) return running;
  log.info?.(`[scheduler] refresh (${reason})`);
  running = refreshAll({ log, ...opts })
    .catch((e) => {
      log.error?.(`[scheduler] refresh failed: ${e.stack || e.message}`);
      store.write('meta.json', { ...(store.read('meta.json') || {}), lastError: { at: new Date().toISOString(), reason, message: e.message } });
      throw e;
    })
    .finally(() => { running = null; });
  return running;
}

export function dueReason(now, state, lastRunAt) {
  const m = hm(now);
  const sinceMin = lastRunAt ? (now - lastRunAt) / 60000 : Infinity;
  if (!state || state.day !== todayKey(now)) return sinceMin >= 10 ? 'morning publish' : null; // retry a failed publish every 10 min
  if (m >= 8 * 60 && m < 16 * 60 && sinceMin >= 120) return 'market snapshot';
  if ((m >= 16 * 60 || m < 90) && sinceMin >= 20) return 'finals';
  return null;
}

export function startScheduler(log = console) {
  let lastRunAt = null;
  const tick = async () => {
    const now = clockNow();
    const reason = dueReason(now, store.read('state.json'), lastRunAt);
    if (!reason) return;
    lastRunAt = now;
    try { await runRefresh(reason, {}, log); } catch { /* logged above */ }
  };
  tick();
  const t = setInterval(tick, 60_000);
  t.unref?.();
  return () => clearInterval(t);
}
