// Watch box: classify each listed broadcaster as FREE (over-the-air broadcast TV) or
// subscription. Only networks we can classify with certainty get a label; anything
// else is shown as listed by the feed with "check provider".
const FREE_OTA = [/^ABC$/i, /^NBC$/i, /^CBS$/i, /^FOX$/i, /^KTVK/i, /arizona'?s family/i, /^KJZZ/i, /^KFAA/i, /^WGN/i, /^KMYT/i, /^WPXI/i];
const SUBSCRIPTION = [
  [/^ESPN\+?$/i, 'Pay TV / ESPN streaming'], [/^ESPN2$/i, 'Pay TV'], [/^ESPNEWS$/i, 'Pay TV'], [/ESPN Unlimited/i, 'Streaming subscription'],
  [/^NBCSN$|NBC Sports Network/i, 'Pay TV'], [/^TNT$/i, 'Pay TV'], [/^truTV$/i, 'Pay TV'], [/^TBS$/i, 'Pay TV'], [/^NBA ?TV$/i, 'Pay TV'],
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

// Official places a listed broadcast can be watched. The app only links out to the
// provider's own app or site, where the viewer signs in themselves; it never handles
// credentials and never embeds or re-streams video.
export const SERVICES = {
  antenna: { name: 'Antenna (over the air)', free: true },
  peacock: { name: 'Peacock', url: () => 'https://www.peacocktv.com/sports/nba' },
  prime: { name: 'Prime Video', url: (g) => `https://www.amazon.com/s?k=${encodeURIComponent(`NBA ${g.away.name} ${g.home.name}`)}&i=instant-video` },
  directv: { name: 'DIRECTV', url: () => 'https://www.directv.com/guide' },
  espn: { name: 'ESPN app', url: () => 'https://www.espn.com/watch/' },
  leaguepass: { name: 'NBA League Pass', url: () => 'https://www.nba.com/watch/league-pass-stream' },
};

const ROUTES = [
  [/^ABC$/i, ['antenna', 'directv', 'espn'], 'ABC is free over the air; also on DIRECTV and in the ESPN app'],
  [/^ESPN2?$/i, ['directv', 'espn'], 'ESPN on DIRECTV, or the ESPN app signed in with your TV provider'],
  [/^NBC$/i, ['antenna', 'peacock', 'directv'], 'NBC is free over the air; every NBC game also streams on Peacock'],
  [/Peacock|^NBCSN$|NBC Sports Network/i, ['peacock'], 'Streams on Peacock'],
  [/Prime Video|Amazon/i, ['prime'], 'Included with Prime'],
  [/^NBA ?TV$/i, ['directv'], 'NBA TV on DIRECTV (package-dependent)'],
  [/^(CBS|FOX)$/i, ['antenna', 'directv'], 'Free over the air; also on DIRECTV'],
  [/League Pass/i, ['leaguepass'], 'Out-of-market games on League Pass'],
];

export function watchOptions(listing, game) {
  for (const [re, services, why] of ROUTES) {
    if (re.test(listing.name)) {
      return services.map((s) => ({ service: s, name: SERVICES[s].name, url: SERVICES[s].url ? SERVICES[s].url(game) : null, free: !!SERVICES[s].free, network: listing.name, why }));
    }
  }
  if (listing.market !== 'national') {
    // Local TV: DIRECTV may carry it in-market; League Pass carries it out of market.
    return [
      { service: 'directv', name: SERVICES.directv.name, url: SERVICES.directv.url(game), free: false, network: listing.name, why: `${listing.name} in its home region, if your DIRECTV package carries it` },
      { service: 'leaguepass', name: SERVICES.leaguepass.name, url: SERVICES.leaguepass.url(game), free: false, network: listing.name, why: 'Outside the local market (blackouts apply in-market)' },
      ...(listing.access === 'free' ? [{ service: 'antenna', name: SERVICES.antenna.name, url: null, free: true, network: listing.name, why: `${listing.name} is a local over-the-air station` }] : []),
    ];
  }
  return [];
}

export function watchBox(broadcasts = [], game = null) {
  if (!broadcasts.length) return { listings: [], options: [], note: 'Broadcast listing not available at refresh.' };
  const listings = broadcasts.map((b) => ({
    ...b,
    ...classify(b.name),
    marketLabel: b.market === 'national' ? 'National' : b.market === 'home' ? 'Home market' : b.market === 'away' ? 'Away market' : b.market,
  }));
  const options = [];
  const seen = new Set();
  for (const l of listings) {
    for (const o of game ? watchOptions(l, game) : []) {
      const key = `${o.service}|${o.network}`;
      if (!seen.has(key)) { seen.add(key); options.push(o); }
    }
  }
  const local = listings.some((l) => l.market !== 'national');
  return { listings, options, note: local ? 'Local-market broadcasts are subject to blackout rules outside their region.' : null };
}
