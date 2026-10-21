// End-to-end check on an iPhone viewport against the SYNTHETIC fixture feed:
// generates the feed, runs a refresh, starts the server, visits every tab in light
// and dark mode, asserts key content and zero console errors, writes screenshots.
//   npm run e2e            (OUT=docs/screenshots by default)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { generate } from '../fixtures/generate.js';

const OUT = process.env.OUT || 'docs/screenshots';
const FEED = path.resolve('test/.fixture-feed');
const DATA = path.resolve('test/.e2e-data');
const PORT = 8799;
const NOW = '2026-10-21T14:00:00Z'; // 7:00 AM MST, after the morning publish
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
generate(FEED, '2026-10-21');
const env = { ...process.env, NBA_FIXTURE_DIR: FEED, NBA_DATA_DIR: DATA, NBA_NOW: NOW, NBA_NO_SCHEDULER: '1', PORT: String(PORT), ANTHROPIC_API_KEY: '' };
execFileSync('node', ['scripts/refresh.js'], { env, stdio: 'inherit' });
const server = spawn('node', ['server/index.js'], { env, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 800));

const exe = process.env.CHROMIUM_PATH || fs.readdirSync('/opt/pw-browsers').filter((d) => d.startsWith('chromium-')).map((d) => `/opt/pw-browsers/${d}/chrome-linux/chrome`).find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const results = [];
const errors = [];
const check = (ok, name) => { results.push({ ok, name }); console.log(`${ok ? '✓' : '✗'} ${name}`); };

try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, timezoneId: 'America/Phoenix' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${scheme}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${scheme}] ${e.message}`));
    for (const tab of ['today', 'watch', 'pick', 'charts', 'teams', 'season', 'method']) {
      await page.goto(`http://localhost:${PORT}/#/${tab}`);
      await page.waitForSelector('main h2');
      const text = await page.locator('main').innerText();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      check(!overflow, `${scheme}/${tab}: no horizontal overflow`);
      if (scheme === 'light') {
        if (tab === 'today') {
          check(/Today's slate · 6 games/.test(text), 'today: 6-game slate rendered');
          check(/Confidence \(calibrated win probability\)/.test(text), 'today: confidence label');
          check(/Market = median of 3 books/.test(text), 'today: market labelled with books');
          check(/Subscription/.test(text), 'today: watch box classified');
          check(await page.locator('.banner').count() === 1, 'today: fixture banner shown');
        }
        if (tab === 'watch') {
          check(/Watch settings/.test(text) && await page.locator('a.wbtn').count() >= 6, 'watch: provider buttons for your services');
          check(!/password/i.test(await page.locator('input[type=password]').count() ? 'password' : ''), 'watch: no password fields anywhere');
        }
        if (tab === 'pick') check(/True probability \(model\)/.test(text) && /Why the model likes it/.test(text), 'pick: probability, price and reasons');
        if (tab === 'charts') {
          check(await page.locator('svg.chart').count() >= 2, 'charts: SVG charts rendered');
          await page.locator('#elo-teams button').nth(5).click();
          check(await page.locator('#elo-teams button[aria-pressed="true"]').count() === 3, 'charts: Elo team selector caps at 3');
        }
        if (tab === 'teams') check(await page.locator('#team-list details').count() === 30, 'teams: all 30 teams');
        if (tab === 'season') check(/Backtest/.test(text) && /Model record/.test(text), 'season: record + backtest');
        if (tab === 'method') check(/No model picks NBA winners at 90%/.test(text), 'method: calibration rule stated');
      }
      if (tab === 'today') await page.locator('main details').nth(1).evaluate((d) => { d.open = true; });
      await page.screenshot({ path: path.join(OUT, `${scheme}-${tab}.png`) });
    }
    // Game Mode on the live fixture game.
    const state = await (await fetch(`http://localhost:${PORT}/api/state`)).json();
    const liveId = [...state.slate].sort((a, b) => a.id.localeCompare(b.id))[0].id;
    await page.goto(`http://localhost:${PORT}/#/game/${liveId}`);
    await page.waitForSelector('.gm-bug .num');
    const gm = await page.locator('#gm-root').innerText();
    if (scheme === 'light') {
      check(/Q3 · 5:32/.test(gm), 'game mode: live clock');
      check(/Win probability \(live\)/i.test(gm) && /Shooting streaks/i.test(gm), 'game mode: live win probability + streaks');
      check(/RUN · \w+ \d+–0/i.test(gm), 'game mode: scoring run flagged');
    }
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `${scheme}/game: no horizontal overflow`);
    await page.screenshot({ path: path.join(OUT, `${scheme}-game.png`) });
    await ctx.close();
  }
  check(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
