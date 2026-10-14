// API client. Base URL is configurable for Capacitor builds via <meta name="pp-api-base">.
const BASE = document.querySelector('meta[name="pp-api-base"]')?.content || '';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export const auth = {
  get token() { return store.get('pp_token'); },
  set token(v) { store.set('pp_token', v); },
};

export class ApiError extends Error {
  constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}

export async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const h = { ...headers };
  if (auth.token) h.Authorization = `Bearer ${auth.token}`;
  let payload = body;
  if (body !== undefined && !raw) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(BASE + path, { method, headers: h, body: payload });
  } catch {
    throw new ApiError(0, 'You look offline. Check your connection and try again.');
  }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data);
  return data;
}

// Image/photo URLs need the token in the query string (no headers on <img>).
export const withAuth = (url) => (url && auth.token && url.startsWith('/api/') && !url.includes('t=') && !url.includes('s=')
  ? `${BASE}${url}${url.includes('?') ? '&' : '?'}t=${encodeURIComponent(auth.token)}` : url && url.startsWith('/') ? BASE + url : url);

export async function deviceFingerprint() {
  let idv = store.get('pp_device');
  if (!idv) { idv = crypto.getRandomValues(new Uint32Array(4)).join('-'); store.set('pp_device', idv); }
  const raw = [idv, navigator.userAgent, screen.width, screen.height, devicePixelRatio, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language].join('|');
  if (crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Non-HTTPS dev fallback (crypto.subtle needs a secure context); the server re-hashes anyway.
  let out = '';
  for (let k = 0; k < 4; k++) {
    let h = 2166136261 ^ k;
    for (const ch of raw) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out;
}

export { store };
