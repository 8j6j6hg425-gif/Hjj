export const NA = '<span class="muted">not available</span>';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pct = (p, d = 1) => (p === null || p === undefined ? '—' : `${(p * 100).toFixed(d)}%`);
export const signed = (x, d = 1) => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`);
export const ml = (v) => (v === null || v === undefined ? '—' : v > 0 ? `+${v}` : `−${Math.abs(v)}`);
export const line = (v) => (v === null || v === undefined ? '—' : v === 0 ? 'PK' : v > 0 ? `+${v}` : `${v}`);

// Fair American odds for a probability.
export const fairML = (p) => (p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));

export function tipTime(iso) {
  const d = new Date(iso);
  const t = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);
  const az = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Phoenix' }).format(d);
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return local === 'America/Phoenix' ? `${az} MST` : `${t} · ${az} MST`;
}

export const stamp = (iso) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Phoenix' }).format(new Date(iso)) + ' MST';

export function dayLabel(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export const shortDay = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
};
