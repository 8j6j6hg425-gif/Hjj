// Scene-art provider seam.
// v1 provider: "procedural" — builds layered cinematic SVG matte paintings from
// keywords in each shot's visual prompt + the category palette. No image model
// is called. A v2 provider (an image-generation model) implements the same
// generate({ prompt, genre, seed }) -> { mime, data } signature.
import { styleFor } from './styles.js';

const W = 1080, H = 1920;

function rng(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 33 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return (s % 100000) / 100000;
  };
}

const has = (t, re) => re.test(t);

function detect(prompt, genre) {
  const t = prompt.toLowerCase();
  const interior = has(t, /\binside\b|hall|room|kitchen|study|airlock|bridge|corridor|basement|attic|stairs|staircase|bookcase|table|counter|terminal|screen|whiteboard|mirror|door|guestbook|photograph|letter|envelope|clock|core|hologram|diagram|steps/);
  const close = has(t, /close on|face|eyes|reflection/);
  let motif = null;
  const motifs = [
    ['lighthouse', /lighthouse/], ['castle', /castle/], ['mansion', /mansion|manor|estate/],
    ['cabin', /cabin|lodge|hut/], ['house', /house|home|apartment|dorm|motel|hotel/],
    ['ship', /ship|warp|hull|fighter|cargo/], ['station', /station|base|lab|facility|research/],
    ['planet', /planet|moon\b|galaxy|nebula|star map|beacon|derelict/], ['city', /city|neon|street|town|campus|school|office|mall/],
    ['forest', /forest|woods|trees|camp/], ['sea', /sea|ocean|lake|shore|beach|cliff|harbor|island/],
    ['car', /car\b|van|headlights|road/],
  ];
  for (const [name, re] of motifs) if (re.test(t)) { motif = name; break; }
  if (!motif) motif = ({ Horror: 'house', 'Sci-Fi': 'station', 'Space Adventure': 'planet', Comedy: 'city', Mystery: 'mansion', Drama: 'sea' })[genre] || 'city';
  const day = has(t, /golden hour|dawn|sunrise|sunset|day\b|morning|a\.m\.|noon|9:58/) || (genre === 'Comedy' && !has(t, /night|midnight|dark/));
  const rain = has(t, /rain|storm|wet/);
  const fog = has(t, /fog|mist|dust|smoke/) || genre === 'Horror' || genre === 'Mystery';
  const space = genre === 'Space Adventure' || has(t, /stars|space|orbit|warp/);
  const beam = has(t, /flashlight|beam|light|glow|lit|lamp|window/);
  return { interior: interior && !has(t, /arrives at|looms/), close, motif, day, rain, fog, space, beam };
}

function stars(r, n, maxY, color = '#fff') {
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = (r() * W).toFixed(0), y = (r() * maxY).toFixed(0), rad = (r() * 2.2 + 0.4).toFixed(1);
    out += `<circle cx="${x}" cy="${y}" r="${rad}" fill="${color}" opacity="${(0.3 + r() * 0.7).toFixed(2)}"/>`;
  }
  return out;
}

function windows(r, x, y, w, h, cols, rows, lit, glow) {
  let out = '';
  const cw = w / cols, rh = h / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    if (r() > lit) continue;
    out += `<rect x="${(x + i * cw + cw * 0.25).toFixed(0)}" y="${(y + j * rh + rh * 0.2).toFixed(0)}" width="${(cw * 0.5).toFixed(0)}" height="${(rh * 0.55).toFixed(0)}" fill="${glow}" filter="url(#glow)" opacity="${(0.6 + r() * 0.4).toFixed(2)}"/>`;
  }
  return out;
}

function mountains(r, baseY, color, peaks = 6, amp = 260) {
  let d = `M0 ${baseY}`;
  for (let i = 0; i <= peaks; i++) {
    const x = (i / peaks) * W;
    const y = baseY - amp * (0.4 + r() * 0.6);
    d += ` Q${(x - W / peaks / 2).toFixed(0)} ${(baseY - amp * (0.25 + 0.25 * r())).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)}`;
  }
  d += ` L${W} ${baseY} L${W} ${H} L0 ${H} Z`;
  return `<path d="${d}" fill="${color}"/>`;
}

function skyline(r, baseY, color, glow, lit) {
  let out = '';
  let x = -20;
  while (x < W) {
    const w = 70 + r() * 130, h = 200 + r() * 520;
    out += `<rect x="${x.toFixed(0)}" y="${(baseY - h).toFixed(0)}" width="${w.toFixed(0)}" height="${(h + 800).toFixed(0)}" fill="${color}"/>`;
    out += windows(r, x, baseY - h + 20, w, h - 40, Math.max(2, Math.round(w / 34)), Math.max(3, Math.round(h / 46)), lit, glow);
    x += w + 6 + r() * 20;
  }
  return out;
}

function trees(r, baseY, color, n = 18) {
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = r() * W, h = 280 + r() * 420, w = h * (0.28 + r() * 0.12);
    out += `<path d="M${(x).toFixed(0)} ${(baseY - h).toFixed(0)} L${(x + w / 2).toFixed(0)} ${baseY + 40} L${(x - w / 2).toFixed(0)} ${baseY + 40} Z" fill="${color}"/>`;
  }
  return out;
}

function motifShape(m, r, p, d) {
  const ink = p.ink, glow = p.glow;
  const gy = 1380;
  switch (m) {
    case 'lighthouse': {
      const cx = 600 + r() * 120;
      const beam = `<path d="M${cx} 700 L-200 ${430 + r() * 120} L-200 ${830 + r() * 120} Z" fill="url(#beam)" opacity="0.7"/>`;
      return `${beam}
        <path d="M${cx - 240} ${gy + 40} Q${cx - 60} ${gy - 140} ${cx + 300} ${gy - 60} L${W + 40} ${gy + 30} L${W} ${H} L0 ${H} Z" fill="${ink}"/>
        <path d="M${cx - 70} ${gy - 90} L${cx - 45} 760 L${cx + 45} 760 L${cx + 70} ${gy - 90} Z" fill="${ink}"/>
        <rect x="${cx - 60}" y="700" width="120" height="70" fill="${glow}" filter="url(#glow)"/>
        <path d="M${cx - 80} 700 L${cx} 610 L${cx + 80} 700 Z" fill="${ink}"/>
        <rect x="${cx - 90}" y="765" width="180" height="16" fill="${ink}"/>
        <rect x="${cx - 14}" y="${1000}" width="28" height="44" fill="${glow}" opacity="0.8" filter="url(#glow)"/>`;
    }
    case 'house': case 'mansion': case 'cabin': case 'castle': {
      const big = m === 'mansion' || m === 'castle';
      const w = big ? 760 : m === 'cabin' ? 420 : 520, h = big ? 480 : m === 'cabin' ? 260 : 380;
      const x = (W - w) / 2 + (r() - 0.5) * 120, y = gy - h;
      let roof = `<path d="M${x - 30} ${y} L${x + w / 2} ${y - h * 0.55} L${x + w + 30} ${y} Z" fill="${ink}"/>`;
      if (m === 'castle') roof = [0, 1, 2, 3, 4].map((i) => `<rect x="${x + i * (w / 4.4)}" y="${y - 70}" width="${w / 10}" height="70" fill="${ink}"/>`).join('') + `<rect x="${x + w * 0.4}" y="${y - 330}" width="${w * 0.2}" height="330" fill="${ink}"/><path d="M${x + w * 0.38} ${y - 330} L${x + w / 2} ${y - 470} L${x + w * 0.62} ${y - 330} Z" fill="${ink}"/>`;
      if (m === 'mansion') roof += `<rect x="${x + w * 0.1}" y="${y - h * 0.75}" width="40" height="${h * 0.4}" fill="${ink}"/><rect x="${x + w * 0.8}" y="${y - h * 0.7}" width="40" height="${h * 0.36}" fill="${ink}"/>`;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h + 600}" fill="${ink}"/>${roof}
        ${windows(r, x + 20, y + 30, w - 40, h - 60, big ? 6 : 3, big ? 3 : 2, d.day ? 0.15 : 0.45, glow)}`;
    }
    case 'ship': {
      const cx = 540 + (r() - 0.5) * 200, cy = 900 + (r() - 0.5) * 300;
      return `<g transform="translate(${cx} ${cy}) rotate(${(-12 + r() * 24).toFixed(1)})">
        <path d="M-360 40 L180 -60 L380 0 L180 60 Z" fill="${ink}" stroke="${p.accent}" stroke-opacity="0.5" stroke-width="3"/>
        <path d="M-160 -10 L-40 -170 L40 -170 L0 -20 Z" fill="${ink}"/><path d="M-160 30 L-40 190 L40 190 L0 40 Z" fill="${ink}"/>
        <ellipse cx="-380" cy="0" rx="70" ry="26" fill="${p.accent}" filter="url(#glow)"/>
        <ellipse cx="-470" cy="0" rx="160" ry="14" fill="${p.glow}" opacity="0.5" filter="url(#glow)"/>
        <circle cx="240" cy="-6" r="16" fill="${glow}" filter="url(#glow)"/></g>`;
    }
    case 'station': {
      const x = 140 + r() * 100;
      return `<path d="M${x} ${gy} A400 300 0 0 1 ${x + 800} ${gy} Z" fill="${ink}" stroke="${p.accent}" stroke-opacity="0.6" stroke-width="4"/>
        <rect x="${x + 360}" y="${gy - 560}" width="60" height="300" fill="${ink}"/>
        <circle cx="${x + 390}" cy="${gy - 580}" r="28" fill="${p.accent}" filter="url(#glow)"/>
        ${windows(r, x + 140, gy - 200, 520, 120, 8, 2, 0.7, p.accent)}
        <rect x="0" y="${gy}" width="${W}" height="${H - gy}" fill="${ink}"/>`;
    }
    case 'planet': {
      const cx = 300 + r() * 500, cy = 700 + r() * 300, rad = 260 + r() * 160;
      return `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="url(#planet)"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${rad * 1.7}" ry="${rad * 0.32}" fill="none" stroke="${p.glow}" stroke-opacity="0.55" stroke-width="10" transform="rotate(-14 ${cx} ${cy})"/>
        <path d="M0 ${gy + 120} Q${W / 2} ${gy - 80} ${W} ${gy + 120} L${W} ${H} L0 ${H} Z" fill="${ink}"/>`;
    }
    case 'city':
      return skyline(r, gy, ink, glow, d.day ? 0.12 : 0.5) + `<rect x="0" y="${gy}" width="${W}" height="${H - gy}" fill="${ink}"/>`;
    case 'forest':
      return trees(r, gy, ink, 24) + `<rect x="0" y="${gy + 30}" width="${W}" height="${H - gy}" fill="${ink}"/>`;
    case 'sea':
      return `<rect x="0" y="${gy - 40}" width="${W}" height="${H}" fill="url(#water)"/>
        ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${(r() * W * 0.6).toFixed(0)}" y="${gy + i * 70}" width="${(200 + r() * 300).toFixed(0)}" height="4" fill="${glow}" opacity="${(0.15 + r() * 0.25).toFixed(2)}"/>`).join('')}
        <path d="M${W * 0.62} ${gy - 40} L${W * 0.72} ${gy - 330} L${W * 0.86} ${gy - 220} L${W} ${gy - 380} L${W} ${gy - 40} Z" fill="${ink}"/>`;
    case 'car':
      return `<rect x="0" y="${gy}" width="${W}" height="${H - gy}" fill="${ink}"/>
        <path d="M${W / 2 - 40} ${gy} L${W / 2 + 40} ${gy} L${W} ${H} L0 ${H} Z" fill="#000" opacity="0.4"/>
        <path d="M300 ${gy - 20} L340 ${gy - 110} L740 ${gy - 110} L780 ${gy - 20} Z" fill="${ink}"/>
        <circle cx="360" cy="${gy - 50}" r="34" fill="${glow}" filter="url(#glow)"/><circle cx="720" cy="${gy - 50}" r="34" fill="${glow}" filter="url(#glow)"/>
        <path d="M360 ${gy - 50} L-200 ${H} L600 ${H} Z" fill="url(#beam)" opacity="0.35"/><path d="M720 ${gy - 50} L480 ${H} L1300 ${H} Z" fill="url(#beam)" opacity="0.35"/>`;
    default:
      return '';
  }
}

function interiorScene(r, p, d) {
  const ink = p.ink, glow = p.glow;
  const vx = 540 + (r() - 0.5) * 200, vy = 900 + (r() - 0.5) * 200;
  const door = r() > 0.4;
  return `
    <rect width="${W}" height="${H}" fill="${p.sky[1]}"/>
    <path d="M0 0 L${vx - 260} ${vy - 380} L${vx - 260} ${vy + 380} L0 ${H} Z" fill="${ink}" opacity="0.9"/>
    <path d="M${W} 0 L${vx + 260} ${vy - 380} L${vx + 260} ${vy + 380} L${W} ${H} Z" fill="${ink}" opacity="0.8"/>
    <path d="M0 ${H} L${vx - 260} ${vy + 380} L${vx + 260} ${vy + 380} L${W} ${H} Z" fill="#000" opacity="0.55"/>
    <path d="M0 0 L${vx - 260} ${vy - 380} L${vx + 260} ${vy - 380} L${W} 0 Z" fill="#000" opacity="0.65"/>
    <rect x="${vx - 260}" y="${vy - 380}" width="520" height="760" fill="${p.sky[2]}" opacity="0.6"/>
    ${door ? `<rect x="${vx - 90}" y="${vy - 160}" width="180" height="540" fill="${ink}"/><rect x="${vx - 90}" y="${vy - 160}" width="${(30 + r() * 60).toFixed(0)}" height="540" fill="${glow}" opacity="0.85" filter="url(#glow)"/>`
      : `<rect x="${vx - 150}" y="${vy - 250}" width="300" height="300" fill="${glow}" opacity="0.5" filter="url(#glow)"/><rect x="${vx - 4}" y="${vy - 250}" width="8" height="300" fill="${ink}"/><rect x="${vx - 150}" y="${vy - 104}" width="300" height="8" fill="${ink}"/>`}
    <circle cx="${(180 + r() * 120).toFixed(0)}" cy="${vy + 120}" r="70" fill="${glow}" opacity="0.4" filter="url(#bigglow)"/>
    <rect x="${(150 + r() * 120).toFixed(0)}" y="${vy + 140}" width="80" height="180" fill="${ink}"/>
    ${d.beam ? `<path d="M${W * 0.8} ${H * 0.75} L${vx - 120} ${vy - 60} L${vx + 60} ${vy + 120} Z" fill="url(#beam)" opacity="0.55"/>` : ''}`;
}

function closeUp(r, p) {
  const ink = p.ink, glow = p.glow, side = r() > 0.5 ? 1 : -1;
  const cx = 540 + side * 60;
  return `<rect width="${W}" height="${H}" fill="${p.sky[0]}"/>
    <circle cx="${540 - side * 300}" cy="760" r="420" fill="${p.sky[2]}" opacity="0.55" filter="url(#bigglow)"/>
    <g>
      <ellipse cx="${cx}" cy="820" rx="250" ry="320" fill="${ink}"/>
      <path d="M${cx - 380} ${H} Q${cx - 360} 1220 ${cx} 1180 Q${cx + 360} 1220 ${cx + 380} ${H} Z" fill="${ink}"/>
      <path d="M${cx + side * 230} 600 Q${cx + side * 270} 820 ${cx + side * 220} 1040" stroke="${glow}" stroke-width="10" fill="none" filter="url(#glow)" opacity="0.9"/>
    </g>`;
}

export function proceduralArt({ prompt, genre, seed }) {
  const st = styleFor(genre);
  const p = st.palette;
  const r = rng(`${seed}|${prompt}`);
  const d = detect(prompt, genre);
  const skyTop = d.day && (genre === 'Comedy' || genre === 'Drama') ? p.sky[2] : p.sky[0];
  const skyMid = p.sky[1];
  const skyLow = d.day ? p.glow : p.sky[2];

  let scene = '';
  if (d.close) scene = closeUp(r, p);
  else if (d.interior) scene = interiorScene(r, p, d);
  else {
    scene += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
    if (d.space || !d.day) scene += stars(r, d.space ? 260 : 90, d.space ? H : 1100);
    if (d.space) scene += `<ellipse cx="${(r() * W).toFixed(0)}" cy="${(400 + r() * 600).toFixed(0)}" rx="520" ry="240" fill="${p.accent}" opacity="0.18" filter="url(#bigglow)" transform="rotate(${(-30 + r() * 60).toFixed(0)} 540 800)"/>`;
    if (!d.space && !d.day) scene += `<circle cx="${(200 + r() * 680).toFixed(0)}" cy="${(260 + r() * 260).toFixed(0)}" r="${(70 + r() * 40).toFixed(0)}" fill="${p.glow}" opacity="0.92" filter="url(#glow)"/>`;
    if (d.day) scene += `<circle cx="${(220 + r() * 640).toFixed(0)}" cy="${(980 + r() * 160).toFixed(0)}" r="160" fill="${p.glow}" opacity="0.95" filter="url(#bigglow)"/>`;
    if (!d.space && d.motif !== 'sea') scene += mountains(r, 1300, p.sky[1], 7, 300);
    if (d.motif !== 'city' && d.motif !== 'planet' && d.motif !== 'ship' && r() > 0.4) scene += `<g opacity="0.5">${skyline(r, 1340, p.sky[0], p.glow, 0.15)}</g>`;
    scene += motifShape(d.motif, r, p, d);
  }
  let fx = '';
  if (d.fog) fx += [0, 1, 2].map((i) => `<ellipse cx="${(r() * W).toFixed(0)}" cy="${1300 + i * 140}" rx="${700 + r() * 300}" ry="${90 + r() * 60}" fill="${p.fog}" opacity="${(0.10 + r() * 0.12).toFixed(2)}" filter="url(#bigglow)"/>`).join('');
  if (d.rain) for (let i = 0; i < 140; i++) { const x = r() * W, y = r() * H; fx += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - 18).toFixed(0)}" y2="${(y + 70).toFixed(0)}" stroke="${p.fog}" stroke-opacity="0.25" stroke-width="2"/>`; }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skyTop}"/><stop offset="0.55" stop-color="${skyMid}"/><stop offset="1" stop-color="${skyLow}"/></linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.sky[2]}"/><stop offset="1" stop-color="${p.ink}"/></linearGradient>
    <radialGradient id="planet" cx="0.35" cy="0.35" r="0.75"><stop offset="0" stop-color="${p.glow}"/><stop offset="0.45" stop-color="${p.accent}"/><stop offset="1" stop-color="${p.ink}"/></radialGradient>
    <linearGradient id="beam" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="${p.glow}" stop-opacity="0.9"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></linearGradient>
    <radialGradient id="vig" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.75"/></radialGradient>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="bigglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
  </defs>
  ${scene}${fx}
  <rect width="${W}" height="${H}" fill="${st.grade}"/>
  <rect width="${W}" height="${H}" fill="url(#vig)"/>
</svg>`;
}

// Provider registry — the seam for a real image model in v2.
const providers = {
  procedural: {
    label: 'Procedural matte painting (no image model connected)',
    async generate(input) {
      return { mime: 'image/svg+xml', ext: 'svg', data: Buffer.from(proceduralArt(input)) };
    },
  },
};

export function sceneArtProvider() {
  return { id: 'procedural', ...providers.procedural };
}
