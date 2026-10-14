// Tiny DOM helpers, Instagram-style line icons, sheets, toasts.
import { withAuth } from './api.js';
import { t } from './i18n.js';

// replaceChildren that skips null/false like h() does.
export const setKids = (el, ...c) => el.replaceChildren(...c.flat().filter((x) => x != null && x !== false));

export function h(tag, props, ...children) {
  const el = tag === 'frag' ? document.createDocumentFragment() : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6.5v-6h-5v6H3z"/>',
  homeFill: '<path fill="currentColor" d="M3 10.5 12 3l9 7.5V21h-6.5v-6h-5v6H3z"/>',
  studio: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="m3 7 3-4 3 4m0 0 3-4 3 4m0 0 3-4 3 4"/>',
  plus: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>',
  reels: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8.5h18M8 3l3 5.5M14 3l3 5.5"/><path fill="currentColor" stroke="none" d="m10 12.2 5 3-5 3z"/>',
  heart: '<path d="M12 20.5s-8-4.7-8-11A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8 2.6c0 6.3-8 11-8 11z"/>',
  heartFill: '<path fill="currentColor" d="M12 20.5s-8-4.7-8-11A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8 2.6c0 6.3-8 11-8 11z"/>',
  comment: '<path d="M20.6 16.3A9 9 0 1 0 17 20l4 1z"/>',
  send: '<path d="M22 3 9.2 10.2M22 3l-7 18-3.8-8.8L2 9z"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V3h14z"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  back: '<path d="M15 4 7 12l8 8"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  play: '<path fill="currentColor" stroke="none" d="M7 4.5v15l13-7.5z"/>',
  pause: '<path fill="currentColor" stroke="none" d="M6 4h4v16H6zM14 4h4v16h-4z"/>',
  stitch: '<path d="M4 6h10a4 4 0 0 1 0 8H8"/><path d="m11 11-3 3 3 3"/><path d="M18 18h2M4 18h2"/>',
  dm: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1 1 21 12z"/><path d="m8 13 3-3 2 2 3-3"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 21h16"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m17 9 5 6m0-6-5 6"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
};

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  return span.firstChild;
}

const GRADS = ['#e5383b,#b5179e', '#f5c542,#ff8a1f', '#4cc9f0,#4361ee', '#80ed99,#38a3a5', '#ff8fab,#c9184a', '#9d4edd,#5a189a'];
export function avatar(user, { size, cls = '', photo } = {}) {
  const name = user?.name || '?';
  const src = photo || user?.avatar;
  const el = h('span', { class: `avatar ${cls}`, style: size ? { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px` } : null, 'aria-label': name });
  if (src) el.append(h('img', { src: withAuth(src), alt: '', loading: 'lazy', onerror: (e) => { e.target.remove(); el.textContent = name[0]?.toUpperCase(); } }));
  else {
    let n = 0; for (const c of name) n += c.charCodeAt(0);
    el.style.background = `linear-gradient(135deg, ${GRADS[n % GRADS.length]})`;
    el.textContent = name === 'The Director' ? '🎬' : name[0]?.toUpperCase();
  }
  return el;
}
export const ringed = (child, state = '') => h('span', { class: `ring ${state}` }, child);

export function toast(msg, isErr = false) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: `toast${isErr ? ' err' : ''}`, role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), isErr ? 4200 : 2600);
}
export const toastErr = (e) => toast(t(e?.message || String(e)), true);

export function sheet(title, body, { foot, onClose } = {}) {
  const backdrop = h('div', { class: 'sheet-backdrop' });
  const close = () => { backdrop.remove(); el.remove(); onClose?.(); };
  const el = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'grab' }),
    h('div', { class: 'sheet-title' }, title, h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: close }, icon('close'))),
    h('div', { class: 'sheet-body' }, body),
    foot ? h('div', { class: 'sheet-foot' }, foot) : null);
  backdrop.addEventListener('click', close);
  // Swipe down on the grab handle / title to dismiss.
  let y0 = null;
  el.addEventListener('touchstart', (e) => { if (e.target.closest('.grab,.sheet-title')) y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (y0 != null) { const dy = Math.max(0, e.touches[0].clientY - y0); el.style.transform = `translateY(${dy}px)`; } }, { passive: true });
  el.addEventListener('touchend', (e) => { if (y0 != null) { const dy = e.changedTouches[0].clientY - y0; y0 = null; if (dy > 90) close(); else el.style.transform = ''; } });
  document.body.append(backdrop, el);
  return { el, close, body: el.querySelector('.sheet-body') };
}

export function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// Pick a photo (camera or library) and downscale to a JPEG data URL.
export function pickPhoto({ capture } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    if (capture) input.setAttribute('capture', capture);
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      input.remove();
      resolve(f ? await downscale(f) : null);
    });
    document.body.append(input);
    input.click();
  });
}

export async function downscale(file, max = 720) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
}

export function onDoubleTap(el, onDouble, onSingle, delay = 260) {
  let last = 0, timer = null;
  el.addEventListener('click', (e) => {
    const t = Date.now();
    if (t - last < delay) { clearTimeout(timer); last = 0; onDouble(e); }
    else { last = t; timer = setTimeout(() => { onSingle?.(e); }, delay); }
  });
}

export function heartBurst(container) {
  const burst = icon('heartFill', 'heart-burst');
  container.append(burst);
  setTimeout(() => burst.remove(), 950);
}

export const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : String(n || 0));
