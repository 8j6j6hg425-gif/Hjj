// Per-device viewing preferences (which services you have, antenna channels).
// Stored only in this browser. No passwords: you sign in inside each provider's own app.
const KEY = 'gtbot.watch.v1';
const DEFAULTS = {
  services: { directv: true, peacock: true, prime: true, netflix: true, espn: false, leaguepass: false, antenna: false },
  channels: { ABC: '', NBC: '', CBS: '', FOX: '' },
  hdhr: '',
};

export function getPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (p) return { ...DEFAULTS, ...p, services: { ...DEFAULTS.services, ...p.services }, channels: { ...DEFAULTS.channels, ...p.channels } };
  } catch { /* storage unavailable */ }
  return structuredClone(DEFAULTS);
}

export function setPrefs(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

export const SERVICE_NAMES = {
  directv: 'DIRECTV', peacock: 'Peacock', prime: 'Prime Video', netflix: 'Netflix', espn: 'ESPN app', leaguepass: 'NBA League Pass', antenna: 'Antenna (over the air)',
};

// Antenna playback through an HDHomeRun tuner on the same Wi-Fi, handed to VLC.
export function antennaLinks(prefs, network) {
  const ch = String(prefs.channels[String(network).toUpperCase()] || '').trim();
  if (!ch) return { channel: null, play: null, raw: null };
  const ip = String(prefs.hdhr || '').trim();
  if (!/^[\w.-]+(:\d+)?$/.test(ip)) return { channel: ch, play: null, raw: null };
  const raw = `http://${ip}:5004/auto/v${encodeURIComponent(ch)}`;
  return { channel: ch, raw, play: `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(raw)}` };
}
