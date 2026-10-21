// Watch box: classify each listed broadcaster as FREE (over-the-air broadcast TV) or
// subscription. Only networks we can classify with certainty get a label; anything
// else is shown as listed by the feed with "check provider".
const FREE_OTA = [/^ABC$/i, /^NBC$/i, /^CBS$/i, /^FOX$/i, /^KTVK/i, /arizona'?s family/i, /^KJZZ/i, /^KFAA/i, /^WGN/i, /^KMYT/i, /^WPXI/i];
const SUBSCRIPTION = [
  [/^ESPN\+?$/i, 'Pay TV / ESPN streaming'], [/^ESPN2$/i, 'Pay TV'], [/^ESPNEWS$/i, 'Pay TV'], [/ESPN Unlimited/i, 'Streaming subscription'],
  [/^TNT$/i, 'Pay TV'], [/^truTV$/i, 'Pay TV'], [/^TBS$/i, 'Pay TV'], [/^NBA ?TV$/i, 'Pay TV'],
  [/Peacock/i, 'Streaming subscription'], [/Prime Video|Amazon/i, 'Streaming subscription'], [/League Pass/i, 'Streaming subscription'],
  [/^Max$|HBO Max/i, 'Streaming subscription'], [/Fubo/i, 'Streaming subscription'], [/YouTube TV/i, 'Streaming subscription'],
  [/FanDuel SN|FDSN|Bally/i, 'Regional sports network'], [/NBC Sports (Bay Area|California|Boston|Philadelphia|Chicago)|NBCS/i, 'Regional sports network'],
  [/^MSG|^YES$|Monumental|Spectrum SportsNet|SportsNet|Altitude|Root Sports|KJZZ\+|Space City|Chicago Sports Network|CHSN|Gulf Coast Sports|Rip City|Jazz\+|Suns\+|Mavs\+|Pels\+|Clippers ?Vision|FanDuel Sports Network|Team 1st|TSN|Sportsnet/i, 'Regional sports network / team app'],
];

export function classify(name) {
  const s = String(name || '').trim();
  if (FREE_OTA.some((r) => r.test(s))) return { access: 'free', label: 'FREE', how: 'Over-the-air broadcast (antenna)' };
  for (const [r, how] of SUBSCRIPTION) if (r.test(s)) return { access: 'subscription', label: 'Subscription', how };
  return { access: 'unknown', label: 'Check provider', how: 'Listed by the feed; access type not verified' };
}

export function watchBox(broadcasts = []) {
  if (!broadcasts.length) return { listings: [], note: 'Broadcast listing not available at refresh.' };
  const listings = broadcasts.map((b) => ({
    ...b,
    ...classify(b.name),
    marketLabel: b.market === 'national' ? 'National' : b.market === 'home' ? 'Home market' : b.market === 'away' ? 'Away market' : b.market,
  }));
  const local = listings.some((l) => l.market !== 'national');
  return { listings, note: local ? 'Local-market broadcasts are subject to blackout rules outside their region.' : null };
}
