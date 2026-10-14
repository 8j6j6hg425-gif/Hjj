// Scene-art provider seam.
// v1 provider: "procedural animation art" — builds stylized, animated-film-look
// matte paintings (cel-shaded bands, outlined shapes, toon clouds, sparkle stars)
// as THREE parallax layers (bg sky / mid scene / fg atmosphere) from the shot's
// visual text + language-neutral tags, in the category palette. Never
// photorealistic. No image model is called. A v2 provider (an image model)
// implements the same generate() signature and returns the same layer set.
import { styleFor } from './styles.js';

const W = 1080, H = 1920;

function rng(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 33 + ch.charCodeAt(0)) >>> 0;
  s ||= 7;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s % 100000) / 100000; };
}

// Multilingual keyword detection (9 launch languages). Latin words match on word
// starts; CJK strings match anywhere.
const L = (latin, cjk = []) => ({ latin, cjk });
const MOTIFS = [
  ['lighthouse', L(['lighthouse', 'faro', 'phare', 'leuchtturm', 'farol'], ['灯台', '등대', '灯塔', '燈塔'])],
  ['mansion', L(['mansion', 'manor', 'mansión', 'manoir', 'herrenhaus', 'villa', 'mansão', 'estate'], ['洋館', '屋敷', '저택', '大宅', '豪宅'])],
  ['castle', L(['castle', 'castillo', 'château', 'schloss', 'burg', 'castelo'], ['お城', '성채', '城堡'])],
  ['cabin', L(['cabin', 'lodge', 'hut', 'cabaña', 'chalet', 'hütte', 'cabana'], ['山小屋', '小屋', '산장', '오두막', '木屋'])],
  ['ship', L(['ship', 'warp', 'hull', 'fighter', 'cargo', 'nave', 'vaisseau', 'navire', 'schiff', 'raumschiff', 'airlock'], ['宇宙船', '船', '우주선', '배', '飞船', '飛船'])],
  ['station', L(['station', 'base', 'lab', 'facility', 'research', 'laboratorio', 'laboratoire', 'labor', 'laboratório', 'simulation', 'core', 'terminal'], ['研究', '基地', '연구소', '기지', '实验室', '實驗室'])],
  ['planet', L(['planet', 'moon', 'galax', 'nebula', 'beacon', 'derelict', 'planeta', 'luna', 'planète', 'lune', 'mond', 'lua', 'stars'], ['惑星', '銀河', '행성', '은하', '星球', '月球', '银河'])],
  ['house', L(['house', 'home', 'apartment', 'dorm', 'motel', 'hotel', 'casa', 'maison', 'haus', 'wohnheim', 'hometown'], ['家', '寮', '집', '기숙사', '房子', '宿舍', '屋企'])],
  ['city', L(['city', 'neon', 'street', 'town', 'campus', 'school', 'office', 'mall', 'ciudad', 'calle', 'ville', 'rue', 'stadt', 'straße', 'cidade', 'rua', 'escuela', 'école', 'schule', 'escola', 'wedding', 'boda', 'mariage', 'hochzeit', 'casamento', 'job', 'trabajo', 'travail'], ['都市', '街', '学校', '도시', '거리', '학교', '城市', '街道', '學校', '商場', '结婚', '結婚', '婚禮', '婚礼', '결혼'])],
  ['forest', L(['forest', 'woods', 'trees', 'camp', 'bosque', 'forêt', 'wald', 'floresta'], ['森', '숲', '森林'])],
  ['sea', L(['sea', 'ocean', 'lake', 'shore', 'beach', 'cliff', 'harbor', 'island', 'dock', 'mar', 'lago', 'playa', 'mer', 'lac', 'plage', 'meer', 'strand', 'praia', 'acantilado', 'falaise', 'klippe'], ['海', '湖', '바다', '호수', '海边', '海邊'])],
  ['car', L(['car', 'van', 'headlights', 'road', 'coche', 'voiture', 'auto', 'carro'], ['車', '자동차', '汽车', '汽車'])],
];
const SIGNS = {
  interior: L(['inside', 'interior', 'hall', 'room', 'kitchen', 'study', 'airlock', 'bridge', 'corridor', 'basement', 'attic', 'stairs', 'bookcase', 'table', 'counter', 'terminal', 'screen', 'whiteboard', 'mirror', 'door', 'guestbook', 'photograph', 'letter', 'envelope', 'clock', 'hologram', 'dentro', 'sala', 'pasillo', 'cocina', 'habitación', 'puerta', 'espejo', 'intérieur', 'salle', 'couloir', 'cuisine', 'chambre', 'porte', 'miroir', 'drinnen', 'flur', 'zimmer', 'küche', 'tür', 'spiegel', 'corredor', 'cozinha', 'quarto', 'porta', 'espelho'],
    ['部屋', '廊下', '台所', '室内', '扉', 'ドア', '鏡', '방', '복도', '부엌', '실내', '문', '거울', '房间', '房間', '走廊', '厨房', '廚房', '室內', '门', '門', '镜', '鏡']),
  exterior: L(['exterior', 'arrive', 'arrives', 'outside'], []),
  close: L(['close', 'face', 'eyes', 'primer', 'rostro', 'cara', 'visage', 'gros plan', 'gesicht', 'nahaufnahme', 'rosto'], ['顔', 'クローズアップ', '얼굴', '클로즈업', '脸', '臉', '特写', '特寫']),
  day: L(['golden hour', 'dawn', 'sunrise', 'sunset', 'day', 'morning', 'a.m.', 'noon', 'atardecer', 'amanecer', 'día', 'mañana', 'coucher', 'aube', 'jour', 'matin', 'sonnenuntergang', 'morgen', 'tag', 'pôr do sol', 'manhã', 'dia'], ['夕', '朝', '昼', '노을', '아침', '낮', '日落', '黄昏', '黃昏', '早上', '白天']),
  night: L(['night', 'midnight', 'dark', 'noche', 'medianoche', 'nuit', 'minuit', 'nacht', 'mitternacht', 'noite', 'meia-noite'], ['夜', '真夜中', '밤', '자정', '深夜', '晚上', '午夜']),
  rain: L(['rain', 'storm', 'lluvia', 'pluie', 'regen', 'chuva', 'tormenta', 'orage', 'sturm'], ['雨', '비', '暴风', '風暴']),
  fog: L(['fog', 'mist', 'dust', 'smoke', 'niebla', 'brouillard', 'nebel', 'névoa', 'polvo', 'poussière', 'staub'], ['霧', '안개', '雾', '埃']),
  beam: L(['flashlight', 'beam', 'light', 'glow', 'lit', 'lamp', 'window', 'linterna', 'luz', 'lampe', 'lumière', 'fenêtre', 'licht', 'lampe', 'fenster', 'lanterna', 'janela'], ['光', '灯', '窓', '빛', '창문', '窗']),
};
function hasSign(text, sign) {
  if (sign.cjk.some((w) => text.includes(w))) return true;
  return sign.latin.some((w) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(text));
}

export function detect(prompt, genre) {
  const t = String(prompt).toLowerCase();
  let motif = null;
  for (const [name, sign] of MOTIFS) if (hasSign(t, sign)) { motif = name; break; }
  if (!motif) motif = ({ Horror: 'house', 'Sci-Fi': 'station', 'Space Adventure': 'planet', Comedy: 'city', Mystery: 'mansion', Drama: 'sea' })[genre] || 'city';
  const close = hasSign(t, SIGNS.close);
  const interior = hasSign(t, SIGNS.interior) && !hasSign(t, SIGNS.exterior);
  const night = hasSign(t, SIGNS.night);
  const day = !night && (hasSign(t, SIGNS.day) || (genre === 'Comedy'));
  return {
    motif, close, interior, day, night,
    rain: hasSign(t, SIGNS.rain), fog: hasSign(t, SIGNS.fog) || genre === 'Horror' || genre === 'Mystery',
    space: genre === 'Space Adventure' || motif === 'planet' || motif === 'ship', beam: hasSign(t, SIGNS.beam),
  };
}

// ── animation-art primitives ────────────────────────────────────────────────
const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`;
const DEFS = (p) => `
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="34"/></filter>
  <linearGradient id="beam" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="${p.glow}" stop-opacity="0.85"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></linearGradient>
  <radialGradient id="planet" cx="0.35" cy="0.32" r="0.8"><stop offset="0" stop-color="${p.glow}"/><stop offset="0.5" stop-color="${p.accent}"/><stop offset="1" stop-color="${p.ink}"/></radialGradient>`;

function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// Posterized (cel-banded) sky — the signature animated-film look.
function bandedSky(top, mid, low) {
  const bands = 7;
  let out = '';
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const col = t < 0.5 ? mix(top, mid, t * 2) : mix(mid, low, (t - 0.5) * 2);
    out += `<rect x="0" y="${Math.round((i / bands) * H * 0.82)}" width="${W}" height="${Math.round(H * 0.82 / bands) + 2}" fill="${col}"/>`;
  }
  return out + `<rect x="0" y="${Math.round(H * 0.82)}" width="${W}" height="${H}" fill="${low}"/>`;
}

function sparkles(r, n, maxY, color) {
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * maxY, s = 3 + r() * 9;
    out += r() < 0.75
      ? `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(s / 3.5).toFixed(1)}" fill="${color}" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`
      : `<path d="M${x} ${y - s * 2}Q${x} ${y} ${x + s * 2} ${y}Q${x} ${y} ${x} ${y + s * 2}Q${x} ${y} ${x - s * 2} ${y}Q${x} ${y} ${x} ${y - s * 2}Z" fill="${color}" opacity="0.9"/>`;
  }
  return out;
}

function toonCloud(x, y, s, fill, light, outline) {
  const puffs = [[0, 0, 1], [0.9, -0.35, 0.85], [1.75, 0.05, 0.9], [-0.85, 0.15, 0.7], [0.5, 0.35, 0.8], [1.3, 0.4, 0.75]];
  const body = puffs.map(([dx, dy, k]) => `<circle cx="${x + dx * s}" cy="${y + dy * s}" r="${s * k * 0.62}"/>`).join('');
  return `<g fill="${outline}" transform="translate(0 6)">${body}</g><g fill="${fill}">${body}</g><g fill="${light}" opacity="0.55">${puffs.slice(0, 3).map(([dx, dy, k]) => `<circle cx="${x + dx * s - s * 0.12}" cy="${y + dy * s - s * 0.18}" r="${s * k * 0.36}"/>`).join('')}</g>`;
}

function hills(r, baseY, fill, outline, amp, n = 5) {
  let d = `M-40 ${H}L-40 ${baseY}`;
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * (W + 80) - 40, cx = x - (W / n) / 2;
    d += ` Q${cx.toFixed(0)} ${(baseY - amp * (0.5 + r() * 0.7)).toFixed(0)} ${x.toFixed(0)} ${(baseY - amp * r() * 0.3).toFixed(0)}`;
  }
  d += ` L${W + 40} ${H}Z`;
  return `<path d="${d}" fill="${fill}" stroke="${outline}" stroke-width="5" stroke-linejoin="round"/>`;
}

function windows(r, x, y, w, h, cols, rows, lit, glow, frame) {
  let out = '';
  const cw = w / cols, rh = h / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const on = r() < lit;
    const wx = x + i * cw + cw * 0.22, wy = y + j * rh + rh * 0.2, ww = cw * 0.56, wh = rh * 0.58;
    out += `<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="${ww.toFixed(0)}" height="${wh.toFixed(0)}" rx="6" fill="${on ? glow : frame}" stroke="${frame}" stroke-width="4" ${on ? 'filter="url(#glow)"' : 'opacity="0.7"'}/>`;
  }
  return out;
}

// Outlined, rim-lit silhouette shapes.
const shape = (d, fill, ink, rim) => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="7" stroke-linejoin="round"/>${rim ? `<path d="${d}" fill="none" stroke="${rim}" stroke-width="3" opacity="0.55" transform="translate(-5 -4)"/>` : ''}`;

function motif(m, r, p, d, fill, ink, rim) {
  const gy = 1400;
  const glow = p.glow;
  switch (m) {
    case 'lighthouse': {
      const cx = 600 + r() * 100;
      return `<path d="M${cx} 720 L-240 ${400 + r() * 100} L-240 ${880 + r() * 100} Z" fill="url(#beam)" opacity="0.75"/>
        ${shape(`M${cx - 300} ${gy + 60} Q${cx - 60} ${gy - 160} ${cx + 340} ${gy - 70} L${W + 40} ${gy + 40} L${W + 40} ${H} L-40 ${H} L-40 ${gy + 120}Z`, fill, ink, rim)}
        ${shape(`M${cx - 78} ${gy - 100} L${cx - 50} 770 L${cx + 50} 770 L${cx + 78} ${gy - 100}Z`, fill, ink, rim)}
        <path d="M${cx - 66} ${gy - 260} L${cx + 70} ${gy - 300} M${cx - 60} ${gy - 480} L${cx + 62} ${gy - 520}" stroke="${p.accent}" stroke-width="22" opacity="0.65"/>
        <rect x="${cx - 62}" y="690" width="124" height="80" rx="10" fill="${glow}" stroke="${ink}" stroke-width="7" filter="url(#glow)"/>
        ${shape(`M${cx - 90} 694 L${cx} 590 L${cx + 90} 694Z`, fill, ink, rim)}
        <rect x="${cx - 100}" y="768" width="200" height="20" rx="6" fill="${fill}" stroke="${ink}" stroke-width="6"/>
        <rect x="${cx - 16}" y="1020" width="32" height="50" rx="8" fill="${glow}" stroke="${ink}" stroke-width="5" filter="url(#glow)"/>`;
    }
    case 'house': case 'mansion': case 'cabin': case 'castle': {
      const big = m === 'mansion' || m === 'castle';
      const w = big ? 740 : m === 'cabin' ? 440 : 540, h = big ? 470 : m === 'cabin' ? 270 : 380;
      const x = (W - w) / 2 + (r() - 0.5) * 100, y = gy - h;
      let roof = shape(`M${x - 40} ${y + 6} L${x + w / 2} ${y - h * 0.55} L${x + w + 40} ${y + 6}Z`, mix(fill, p.accent, 0.18), ink, rim);
      if (m === 'castle') roof = [0, 1, 2, 3, 4].map((i) => shape(`M${x + i * (w / 4.4)} ${y} h${w / 10} v-70 h-${w / 10}Z`, fill, ink)).join('') + shape(`M${x + w * 0.4} ${y} v-320 h${w * 0.2} v320Z`, fill, ink, rim) + shape(`M${x + w * 0.37} ${y - 320} L${x + w / 2} ${y - 470} L${x + w * 0.63} ${y - 320}Z`, mix(fill, p.accent, 0.25), ink);
      if (m === 'mansion') roof += shape(`M${x + w * 0.1} ${y - h * 0.2} v-${h * 0.42} h46 v${h * 0.42}Z`, fill, ink) + shape(`M${x + w * 0.8} ${y - h * 0.2} v-${h * 0.36} h46 v${h * 0.36}Z`, fill, ink);
      if (m === 'cabin') roof += `<path d="M${x + 20} ${y + 40} h${w - 40} M${x + 20} ${y + 110} h${w - 40} M${x + 20} ${y + 180} h${w - 40}" stroke="${ink}" stroke-width="5" opacity="0.5"/>`;
      return `${shape(`M-40 ${gy} Q${W / 2} ${gy - 40} ${W + 40} ${gy} L${W + 40} ${H} L-40 ${H}Z`, mix(fill, '#000000', 0.15), ink)}
        ${shape(`M${x} ${y} h${w} v${h + 60} h-${w}Z`, fill, ink, rim)}${roof}
        ${windows(r, x + 24, y + 30, w - 48, h - 70, big ? 6 : 3, big ? 3 : 2, d.day ? 0.2 : 0.5, glow, ink)}
        <rect x="${x + w / 2 - 40}" y="${gy - 140}" width="80" height="140" rx="10" fill="${ink}" stroke="${ink}" stroke-width="6"/>`;
    }
    case 'ship': {
      const cx = 540 + (r() - 0.5) * 160, cy = 900 + (r() - 0.5) * 260;
      return `<g transform="translate(${cx} ${cy}) rotate(${(-12 + r() * 24).toFixed(1)})">
        <ellipse cx="-500" cy="0" rx="200" ry="20" fill="${p.glow}" opacity="0.6" filter="url(#glow)"/>
        <ellipse cx="-400" cy="0" rx="76" ry="30" fill="${p.accent}" stroke="${ink}" stroke-width="6" filter="url(#glow)"/>
        ${shape('M-370 40 L180 -70 L400 0 L180 70Z', fill, ink, rim)}
        ${shape('M-170 -16 L-40 -190 L46 -190 L6 -24Z', mix(fill, p.accent, 0.3), ink)}${shape('M-170 36 L-40 210 L46 210 L6 44Z', mix(fill, p.accent, 0.3), ink)}
        <ellipse cx="230" cy="-8" rx="58" ry="22" fill="${p.glow}" stroke="${ink}" stroke-width="6"/></g>`;
    }
    case 'station': {
      const x = 130 + r() * 100;
      return `${shape(`M-40 ${gy} L${W + 40} ${gy} L${W + 40} ${H} L-40 ${H}Z`, mix(fill, '#000000', 0.2), ink)}
        ${shape(`M${x} ${gy} A410 320 0 0 1 ${x + 820} ${gy}Z`, fill, ink, rim)}
        <path d="M${x + 60} ${gy - 120} A350 260 0 0 1 ${x + 760} ${gy - 120}" fill="none" stroke="${p.accent}" stroke-width="10" opacity="0.8"/>
        ${shape(`M${x + 370} ${gy - 320} v-260 h70 v260Z`, fill, ink)}
        <circle cx="${x + 405}" cy="${gy - 600}" r="34" fill="${p.accent}" stroke="${ink}" stroke-width="6" filter="url(#glow)"/>
        ${windows(r, x + 150, gy - 210, 520, 120, 8, 2, 0.75, p.accent, ink)}`;
    }
    case 'planet': {
      const cx = 280 + r() * 520, cy = 680 + r() * 300, rad = 250 + r() * 150;
      return `<ellipse cx="${cx}" cy="${cy}" rx="${rad * 1.75}" ry="${rad * 0.34}" fill="none" stroke="${ink}" stroke-width="22" transform="rotate(-14 ${cx} ${cy})"/>
        <circle cx="${cx}" cy="${cy}" r="${rad}" fill="url(#planet)" stroke="${ink}" stroke-width="8"/>
        <path d="M${cx - rad * 0.6} ${cy + rad * 0.5} A${rad} ${rad} 0 0 0 ${cx + rad * 0.95} ${cy - rad * 0.2}" fill="none" stroke="${ink}" stroke-width="${rad * 0.18}" opacity="0.35"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${rad * 1.75}" ry="${rad * 0.34}" fill="none" stroke="${p.glow}" stroke-width="12" opacity="0.8" transform="rotate(-14 ${cx} ${cy})" stroke-dasharray="${rad * 2.6} ${rad * 2.5}"/>
        ${shape(`M-40 ${gy + 130} Q${W / 2} ${gy - 90} ${W + 40} ${gy + 130} L${W + 40} ${H} L-40 ${H}Z`, fill, ink, rim)}
        <circle cx="${W * 0.3}" cy="${gy + 170}" r="40" fill="${ink}" opacity="0.35"/><circle cx="${W * 0.72}" cy="${gy + 120}" r="26" fill="${ink}" opacity="0.35"/>`;
    }
    case 'city': {
      let out = '', x = -30;
      while (x < W) {
        const w = 90 + r() * 140, h = 240 + r() * 520;
        const tone = mix(fill, p.accent, r() * 0.25);
        out += shape(`M${x.toFixed(0)} ${(gy - h).toFixed(0)} h${w.toFixed(0)} v${(h + 600).toFixed(0)} h-${w.toFixed(0)}Z`, tone, ink, rim);
        out += windows(r, x + 10, gy - h + 24, w - 20, h - 50, Math.max(2, Math.round(w / 40)), Math.max(3, Math.round(h / 56)), d.day ? 0.15 : 0.55, glow, ink);
        x += w + 14 + r() * 24;
      }
      return out + shape(`M-40 ${gy} L${W + 40} ${gy} L${W + 40} ${H} L-40 ${H}Z`, mix(fill, '#000000', 0.25), ink);
    }
    case 'forest': {
      let out = '';
      for (let i = 0; i < 14; i++) {
        const x = r() * W, h = 360 + r() * 460, w = h * 0.36;
        const tone = mix(fill, p.accent, r() * 0.15);
        out += shape(`M${x} ${gy - h} L${x + w * 0.42} ${gy - h * 0.55} L${x + w * 0.25} ${gy - h * 0.55} L${x + w / 2} ${gy + 30} L${x - w / 2} ${gy + 30} L${x - w * 0.25} ${gy - h * 0.55} L${x - w * 0.42} ${gy - h * 0.55}Z`, tone, ink, rim);
      }
      return out + shape(`M-40 ${gy + 20} L${W + 40} ${gy + 20} L${W + 40} ${H} L-40 ${H}Z`, mix(fill, '#000000', 0.2), ink);
    }
    case 'sea': {
      let waves = '';
      for (let i = 0; i < 7; i++) {
        const y = gy + 20 + i * 70, x = r() * W * 0.5;
        waves += `<path d="M${x} ${y} q40 -18 80 0 t80 0 t80 0" fill="none" stroke="${p.glow}" stroke-width="6" stroke-linecap="round" opacity="${(0.25 + r() * 0.35).toFixed(2)}"/>`;
      }
      return `<rect x="-40" y="${gy - 40}" width="${W + 80}" height="${H}" fill="${mix(p.sky[2], p.ink, 0.35)}" stroke="${ink}" stroke-width="7"/>
        <rect x="${W * 0.18}" y="${gy - 30}" width="${W * 0.5}" height="14" rx="7" fill="${glow}" opacity="0.5"/>${waves}
        ${shape(`M${W * 0.58} ${gy - 40} L${W * 0.7} ${gy - 360} L${W * 0.84} ${gy - 230} L${W + 40} ${gy - 400} L${W + 40} ${gy - 40}Z`, fill, ink, rim)}`;
    }
    case 'car':
      return `${shape(`M-40 ${gy} L${W + 40} ${gy} L${W + 40} ${H} L-40 ${H}Z`, mix(fill, '#000000', 0.2), ink)}
        <path d="M${W / 2 - 40} ${gy} L${W / 2 + 40} ${gy} L${W} ${H} L0 ${H}Z" fill="${p.glow}" opacity="0.08"/>
        <path d="M360 ${gy - 60} L-200 ${H} L600 ${H}Z" fill="url(#beam)" opacity="0.35"/><path d="M720 ${gy - 60} L480 ${H} L1300 ${H}Z" fill="url(#beam)" opacity="0.35"/>
        ${shape(`M280 ${gy - 20} L330 ${gy - 130} L750 ${gy - 130} L800 ${gy - 20} Q800 ${gy + 20} 760 ${gy + 20} L320 ${gy + 20} Q280 ${gy + 20} 280 ${gy - 20}Z`, fill, ink, rim)}
        <circle cx="360" cy="${gy - 50}" r="36" fill="${glow}" stroke="${ink}" stroke-width="6" filter="url(#glow)"/><circle cx="720" cy="${gy - 50}" r="36" fill="${glow}" stroke="${ink}" stroke-width="6" filter="url(#glow)"/>`;
    default: return '';
  }
}

function interiorLayers(r, p, d, ink) {
  const glow = p.glow;
  const vx = 540 + (r() - 0.5) * 180, vy = 900 + (r() - 0.5) * 180;
  const wall = mix(p.sky[1], p.sky[2], 0.3), wall2 = mix(p.sky[1], p.ink, 0.35);
  const bg = `<rect width="${W}" height="${H}" fill="${wall2}"/>
    <path d="M0 0 L${vx - 270} ${vy - 390} L${vx - 270} ${vy + 390} L0 ${H}Z" fill="${mix(wall, '#000000', 0.25)}" stroke="${ink}" stroke-width="7"/>
    <path d="M${W} 0 L${vx + 270} ${vy - 390} L${vx + 270} ${vy + 390} L${W} ${H}Z" fill="${mix(wall, '#000000', 0.38)}" stroke="${ink}" stroke-width="7"/>
    <path d="M0 ${H} L${vx - 270} ${vy + 390} L${vx + 270} ${vy + 390} L${W} ${H}Z" fill="${mix(p.ink, wall, 0.25)}" stroke="${ink}" stroke-width="7"/>
    <path d="M0 0 L${vx - 270} ${vy - 390} L${vx + 270} ${vy - 390} L${W} 0Z" fill="${mix(p.ink, wall, 0.15)}" stroke="${ink}" stroke-width="7"/>
    <rect x="${vx - 270}" y="${vy - 390}" width="540" height="780" fill="${wall}" stroke="${ink}" stroke-width="7"/>
    ${[1, 2, 3].map((i) => `<path d="M0 ${vy + 390 + i * 160} L${W} ${vy + 390 + i * 160}" stroke="${ink}" stroke-width="4" opacity="0.25"/>`).join('')}`;
  const door = r() > 0.4;
  const mid = (door
    ? `<rect x="${vx - 95}" y="${vy - 170}" width="190" height="560" rx="6" fill="${ink}" stroke="${ink}" stroke-width="8"/><rect x="${vx - 95}" y="${vy - 170}" width="${(36 + r() * 60).toFixed(0)}" height="560" fill="${glow}" opacity="0.9" filter="url(#glow)"/>`
    : `<rect x="${vx - 160}" y="${vy - 270}" width="320" height="320" rx="10" fill="${glow}" stroke="${ink}" stroke-width="10" filter="url(#glow)" opacity="0.85"/><path d="M${vx} ${vy - 270} v320 M${vx - 160} ${vy - 110} h320" stroke="${ink}" stroke-width="10"/>`)
    + `<circle cx="${(200 + r() * 100).toFixed(0)}" cy="${vy + 90}" r="80" fill="${glow}" opacity="0.35" filter="url(#soft)"/>
       ${shape(`M${150 + r() * 80} ${vy + 420} v-230 h110 v230Z`, mix(p.ink, wall, 0.3), ink)}
       ${shape(`M${120 + r() * 60} ${vy + 190} h170 l-30 -70 h-110Z`, glow, ink)}
       ${shape(`M${W - 380} ${vy + 300} h300 v190 h-300Z`, mix(p.ink, p.accent, 0.25), ink, glow)}`;
  const fg = d.beam ? `<path d="M${W * 0.85} ${H * 0.78} L${vx - 130} ${vy - 60} L${vx + 70} ${vy + 140}Z" fill="url(#beam)" opacity="0.5"/>` : '';
  return { bg, mid, fg };
}

function closeLayers(r, p, ink) {
  const side = r() > 0.5 ? 1 : -1, cx = 540 + side * 50;
  const bg = `${bandedSky(p.sky[0], p.sky[1], p.sky[2])}<circle cx="${540 - side * 300}" cy="760" r="430" fill="${p.accent}" opacity="0.35" filter="url(#soft)"/>`;
  const mid = `${shape(`M${cx - 400} ${H} Q${cx - 380} 1210 ${cx} 1170 Q${cx + 380} 1210 ${cx + 400} ${H}Z`, mix(p.ink, p.sky[1], 0.25), ink)}
    ${shape(`M${cx - 70} 1180 v-110 h140 v110Z`, mix(p.ink, p.sky[1], 0.2), ink)}
    <ellipse cx="${cx}" cy="820" rx="250" ry="320" fill="${mix(p.ink, p.sky[1], 0.2)}" stroke="${ink}" stroke-width="9"/>
    <path d="M${cx + side * 236} 600 Q${cx + side * 282} 820 ${cx + side * 226} 1050" stroke="${p.glow}" stroke-width="16" fill="none" stroke-linecap="round" filter="url(#glow)"/>
    <path d="M${cx - 250} 760 Q${cx - 120} 470 ${cx + 240} 700 Q${cx + 160} 520 ${cx - 40} 500 Q${cx - 220} 520 ${cx - 250} 760Z" fill="${ink}"/>`;
  return { bg, mid, fg: '' };
}

export function proceduralLayers({ prompt, genre, seed }) {
  const st = styleFor(genre);
  const p = st.palette;
  const r = rng(`${seed}|${prompt}`);
  const d = detect(prompt, genre);
  const ink = mix(p.ink, '#000000', 0.4);
  const defs = DEFS(p);
  let L;
  if (d.close) L = closeLayers(r, p, ink);
  else if (d.interior) L = interiorLayers(r, p, d, ink);
  else {
    const top = d.day && (genre === 'Comedy' || genre === 'Drama') ? p.sky[2] : p.sky[0];
    const low = d.day ? p.glow : p.sky[2];
    let bg = bandedSky(top, p.sky[1], low);
    if (d.space || !d.day) bg += sparkles(r, d.space ? 150 : 70, d.space ? H : 1050, '#ffffff');
    if (d.space) bg += `<ellipse cx="${(r() * W).toFixed(0)}" cy="${(450 + r() * 500).toFixed(0)}" rx="560" ry="250" fill="${p.accent}" opacity="0.28" filter="url(#soft)" transform="rotate(${(-30 + r() * 60).toFixed(0)} 540 800)"/>`;
    if (!d.space && !d.day) {
      const mx = 200 + r() * 680, my = 260 + r() * 240, mr = 80 + r() * 40;
      bg += `<circle cx="${mx}" cy="${my}" r="${mr * 1.8}" fill="${p.glow}" opacity="0.18" filter="url(#soft)"/><circle cx="${mx}" cy="${my}" r="${mr}" fill="${p.glow}" stroke="${ink}" stroke-width="6"/><circle cx="${mx - mr * 0.3}" cy="${my - mr * 0.15}" r="${mr * 0.22}" fill="${mix(p.glow, p.ink, 0.25)}"/><circle cx="${mx + mr * 0.35}" cy="${my + mr * 0.3}" r="${mr * 0.14}" fill="${mix(p.glow, p.ink, 0.25)}"/>`;
    }
    if (d.day) bg += `<circle cx="${(220 + r() * 640).toFixed(0)}" cy="${(960 + r() * 160).toFixed(0)}" r="170" fill="#ffffff" opacity="0.85" stroke="${mix(p.glow, p.accent, 0.4)}" stroke-width="10"/>`;
    if (!d.space) for (let i = 0; i < 3; i++) bg += toonCloud(80 + r() * 920, 240 + r() * 520, 60 + r() * 50, mix(p.sky[1], '#ffffff', d.day ? 0.6 : 0.18), mix(p.glow, '#ffffff', 0.3), mix(p.sky[0], '#000000', 0.3));
    if (!d.space && d.motif !== 'sea') bg += hills(r, 1330, mix(p.sky[1], p.ink, 0.35), ink, 280, 4);
    const fill = mix(p.ink, p.sky[1], 0.35), rim = mix(p.glow, '#ffffff', 0.2);
    L = { bg, mid: motif(d.motif, r, p, d, fill, ink, rim), fg: '' };
  }
  let fg = L.fg;
  if (d.fog) fg += [0, 1, 2].map((i) => `<ellipse cx="${(r() * W).toFixed(0)}" cy="${1380 + i * 160}" rx="${700 + r() * 300}" ry="${80 + r() * 50}" fill="${p.fog}" opacity="${(0.16 + r() * 0.12).toFixed(2)}" filter="url(#soft)"/>`).join('');
  if (d.rain) for (let i = 0; i < 120; i++) { const x = r() * W, y = r() * H; fg += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - 16).toFixed(0)}" y2="${(y + 64).toFixed(0)}" stroke="${p.fog}" stroke-opacity="0.35" stroke-width="3" stroke-linecap="round"/>`; }
  if (!d.interior && !d.close && !d.space) {
    // Foreground grass/rock silhouettes give the parallax something to slide past.
    const g = mix(p.ink, '#000000', 0.5);
    let blades = '';
    for (let i = 0; i < 22; i++) { const x = r() * W, h = 50 + r() * 110; blades += `M${x.toFixed(0)} ${H} q${(-20 + r() * 40).toFixed(0)} -${(h * 0.6).toFixed(0)} ${(-10 + r() * 20).toFixed(0)} -${h.toFixed(0)} q10 ${(h * 0.5).toFixed(0)} 26 ${h.toFixed(0)}Z `; }
    fg += `<path d="M-40 ${H} Q200 ${H - 120} 420 ${H - 40} T${W + 40} ${H - 60} L${W + 40} ${H + 10} L-40 ${H + 10}Z" fill="${g}"/><path d="${blades}" fill="${g}"/>`;
  }
  return { bg: svg(L.bg, defs), mid: svg(L.mid, defs), fg: svg(fg, defs), detected: d };
}

// Back-compat single-image composite (used by tests and previews).
export function proceduralArt(input) {
  const l = proceduralLayers(input);
  const strip = (s) => s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${strip(l.bg)}${strip(l.mid)}${strip(l.fg)}</svg>`;
}

// Provider registry — the seam for a real image model in v2.
const providers = {
  procedural: {
    label: 'Animation-art matte paintings, 3 parallax layers (procedural; no image model connected)',
    async generate(input) {
      const l = proceduralLayers(input);
      return { mime: 'image/svg+xml', ext: 'svg', layers: { bg: Buffer.from(l.bg), mid: Buffer.from(l.mid), fg: Buffer.from(l.fg) } };
    },
  },
};

export function sceneArtProvider() {
  return { id: 'procedural', ...providers.procedural };
}
