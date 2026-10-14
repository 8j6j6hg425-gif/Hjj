// Renders the app icons + default link-preview image with the bundled Chromium.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const glyph = (s) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0" stop-color="#f5c542"/><stop offset=".38" stop-color="#ff8a1f"/><stop offset=".68" stop-color="#e5383b"/><stop offset="1" stop-color="#b5179e"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="__R__" fill="url(#g)"/>
  <g fill="none" stroke="#fff" stroke-width="30" stroke-linejoin="round" stroke-linecap="round">
    <rect x="118" y="188" width="276" height="200" rx="40"/>
    <path d="M118 188 l40 -64 l236 0 l0 64"/><path d="M200 124 l-28 64 M282 124 l-28 64 M364 124 l-28 64"/>
  </g>
  <path d="M232 238 L232 338 L312 288 Z" fill="#fff"/>
  <circle cx="392" cy="120" r="22" fill="#fff"/>
</svg>`;

const out = 'public/icons';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage();
async function shot(html, w, h, file) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
  await page.screenshot({ path: `${out}/${file}`, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
}
await shot(glyph(192).replace('__R__', '112'), 192, 192, 'icon-192.png');
await shot(glyph(512).replace('__R__', '112'), 512, 512, 'icon-512.png');
await shot(glyph(180).replace('__R__', '0'), 180, 180, 'apple-touch-icon.png');
await shot(glyph(512).replace('__R__', '0'), 512, 512, 'icon-maskable-512.png');
const fontUrl = 'data:font/woff2;base64,' + fs.readFileSync('public/fonts/grand-hotel-latin-400-normal.woff2').toString('base64');
await shot(`<div style="width:1200px;height:630px;background:radial-gradient(80% 90% at 20% 0%,rgba(229,56,59,.55),transparent 60%),radial-gradient(70% 80% at 100% 100%,rgba(245,197,66,.4),transparent 60%),#000;display:flex;align-items:center;justify-content:center;gap:40px;font-family:sans-serif;color:#fff">
  <style>@font-face{font-family:GH;src:url(${fontUrl})}</style>
  ${glyph(220).replace('__R__', '112')}<div><div style="font-family:GH;font-size:120px;line-height:1">Pocket Premiere</div><div style="font-size:34px;opacity:.8;margin-top:12px">Movies starring your friends — with their approval.</div></div></div>`, 1200, 630, 'og-default.png');
await browser.close();
console.log('icons written');
