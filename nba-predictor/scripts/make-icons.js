// Renders the app icons with the bundled Chromium: a basketball split by a probability arc.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const glyph = (s, r) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${r}" fill="#121211"/>
  <circle cx="256" cy="256" r="150" fill="#eb6834"/>
  <g fill="none" stroke="#121211" stroke-width="14" stroke-linecap="round">
    <path d="M106 256h300M256 106v300"/>
    <path d="M150 150c45 40 45 172 0 212M362 150c-45 40-45 172 0 212"/>
  </g>
  <path d="M256 70a186 186 0 1 1 -161 93" fill="none" stroke="#3987e5" stroke-width="26" stroke-linecap="round"/>
</svg>`;

const out = 'public/icons';
fs.mkdirSync(out, { recursive: true });
const exe = process.env.CHROMIUM_PATH || (fs.existsSync('/opt/pw-browsers') ? fs.readdirSync('/opt/pw-browsers').filter((d) => d.startsWith('chromium-')).map((d) => `/opt/pw-browsers/${d}/chrome-linux/chrome`).find((p) => fs.existsSync(p)) : undefined);
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage();
async function shot(svg, w, file) {
  await page.setViewportSize({ width: w, height: w });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: `${out}/${file}`, omitBackground: true, clip: { x: 0, y: 0, width: w, height: w } });
}
await shot(glyph(192, 112), 192, 'icon-192.png');
await shot(glyph(512, 112), 512, 'icon-512.png');
await shot(glyph(1024, 0), 1024, 'icon-1024.png'); // App Store marketing icon (no transparency, no rounding)
await shot(glyph(180, 0), 180, 'apple-touch-icon.png');
await shot(glyph(512, 0), 512, 'icon-maskable-512.png');
await browser.close();
console.log('icons written');
