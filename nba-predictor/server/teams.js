// The 30 NBA franchises. Coordinates are city-level arena locations used only for
// travel-distance math; arena *names*, records and everything else shown in the UI
// come from the live feed at refresh time.
export const TEAMS = [
  { abbr: 'ATL', name: 'Atlanta Hawks', lat: 33.757, lon: -84.396, tz: 'America/New_York', conf: 'East' },
  { abbr: 'BOS', name: 'Boston Celtics', lat: 42.366, lon: -71.062, tz: 'America/New_York', conf: 'East' },
  { abbr: 'BKN', name: 'Brooklyn Nets', lat: 40.683, lon: -73.976, tz: 'America/New_York', conf: 'East' },
  { abbr: 'CHA', name: 'Charlotte Hornets', lat: 35.225, lon: -80.839, tz: 'America/New_York', conf: 'East' },
  { abbr: 'CHI', name: 'Chicago Bulls', lat: 41.881, lon: -87.674, tz: 'America/Chicago', conf: 'East' },
  { abbr: 'CLE', name: 'Cleveland Cavaliers', lat: 41.497, lon: -81.688, tz: 'America/New_York', conf: 'East' },
  { abbr: 'DAL', name: 'Dallas Mavericks', lat: 32.79, lon: -96.81, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'DEN', name: 'Denver Nuggets', lat: 39.749, lon: -105.008, tz: 'America/Denver', conf: 'West' },
  { abbr: 'DET', name: 'Detroit Pistons', lat: 42.341, lon: -83.055, tz: 'America/Detroit', conf: 'East' },
  { abbr: 'GSW', name: 'Golden State Warriors', lat: 37.768, lon: -122.388, tz: 'America/Los_Angeles', conf: 'West' },
  { abbr: 'HOU', name: 'Houston Rockets', lat: 29.751, lon: -95.362, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'IND', name: 'Indiana Pacers', lat: 39.764, lon: -86.156, tz: 'America/Indiana/Indianapolis', conf: 'East' },
  { abbr: 'LAC', name: 'LA Clippers', lat: 33.945, lon: -118.343, tz: 'America/Los_Angeles', conf: 'West' },
  { abbr: 'LAL', name: 'Los Angeles Lakers', lat: 34.043, lon: -118.267, tz: 'America/Los_Angeles', conf: 'West' },
  { abbr: 'MEM', name: 'Memphis Grizzlies', lat: 35.138, lon: -90.051, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'MIA', name: 'Miami Heat', lat: 25.781, lon: -80.188, tz: 'America/New_York', conf: 'East' },
  { abbr: 'MIL', name: 'Milwaukee Bucks', lat: 43.045, lon: -87.917, tz: 'America/Chicago', conf: 'East' },
  { abbr: 'MIN', name: 'Minnesota Timberwolves', lat: 44.979, lon: -93.276, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'NOP', name: 'New Orleans Pelicans', lat: 29.949, lon: -90.082, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'NYK', name: 'New York Knicks', lat: 40.751, lon: -73.993, tz: 'America/New_York', conf: 'East' },
  { abbr: 'OKC', name: 'Oklahoma City Thunder', lat: 35.463, lon: -97.515, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'ORL', name: 'Orlando Magic', lat: 28.539, lon: -81.384, tz: 'America/New_York', conf: 'East' },
  { abbr: 'PHI', name: 'Philadelphia 76ers', lat: 39.901, lon: -75.172, tz: 'America/New_York', conf: 'East' },
  { abbr: 'PHX', name: 'Phoenix Suns', lat: 33.446, lon: -112.071, tz: 'America/Phoenix', conf: 'West' },
  { abbr: 'POR', name: 'Portland Trail Blazers', lat: 45.532, lon: -122.667, tz: 'America/Los_Angeles', conf: 'West' },
  { abbr: 'SAC', name: 'Sacramento Kings', lat: 38.58, lon: -121.5, tz: 'America/Los_Angeles', conf: 'West' },
  { abbr: 'SAS', name: 'San Antonio Spurs', lat: 29.427, lon: -98.438, tz: 'America/Chicago', conf: 'West' },
  { abbr: 'TOR', name: 'Toronto Raptors', lat: 43.643, lon: -79.379, tz: 'America/Toronto', conf: 'East' },
  { abbr: 'UTA', name: 'Utah Jazz', lat: 40.768, lon: -111.901, tz: 'America/Denver', conf: 'West' },
  { abbr: 'WAS', name: 'Washington Wizards', lat: 38.898, lon: -77.021, tz: 'America/New_York', conf: 'East' },
];

export const BY_ABBR = Object.fromEntries(TEAMS.map((t) => [t.abbr, t]));

// Feeds disagree on a handful of abbreviations; normalise to the NBA's own.
const ALIASES = { GS: 'GSW', NO: 'NOP', NOR: 'NOP', NY: 'NYK', SA: 'SAS', UTAH: 'UTA', WSH: 'WAS', BRK: 'BKN', BK: 'BKN', PHO: 'PHX', CHO: 'CHA', NJ: 'BKN' };
export function normAbbr(a) {
  const s = String(a || '').toUpperCase().trim();
  const n = ALIASES[s] || s;
  return BY_ABBR[n] ? n : null;
}

// Great-circle distance in miles.
export function milesBetween(a, b) {
  if (!a || !b) return 0;
  const R = 3958.8;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// UTC offset (hours) of a zone at a given instant — used to count time zones crossed.
export function utcOffsetHours(tz, when = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(when);
  const name = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3] || 0) / 60);
}
