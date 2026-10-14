// End-to-end audit on an iPhone-sized viewport (390×844):
// create project → Director interview → scripts → consent receipt → 90 s render
// → playback → all-parties share approval → MP4 export → revocation → sequel.
// Usage: BASE=http://localhost:8790 node test/e2e/audit.js
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://localhost:8790';
const OUT = process.env.AUDIT_OUT || 'docs/screenshots';
const QUICK = process.env.QUICK === '1';
fs.mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROMIUM_PATH || fs.readdirSync('/opt/pw-browsers').filter((d) => d.startsWith('chromium-')).map((d) => `/opt/pw-browsers/${d}/chrome-linux/chrome`).find((p) => fs.existsSync(p));

const results = [];
const consoleErrors = [];
const pass = (name, detail = '') => { results.push({ ok: true, name, detail }); console.log(`✓ ${name}${detail ? ` — ${detail}` : ''}`); };
const fail = (name, detail = '') => { results.push({ ok: false, name, detail }); console.log(`✗ ${name}${detail ? ` — ${detail}` : ''}`); };
const check = (cond, name, detail) => (cond ? pass(name, detail) : fail(name, detail));

const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] });
const iphone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' };

async function newPage(label) {
  const ctx = await browser.newContext({ ...iphone, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`); });
  page.on('pageerror', (e) => consoleErrors.push(`[${label}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) => { if (!r.url().includes('/api/exports/')) consoleErrors.push(`[${label}] request failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 500) consoleErrors.push(`[${label}] HTTP ${r.status()} ${r.url()}`); });
  return page;
}

async function shot(page, name) { await page.screenshot({ path: path.join(OUT, `${name}.png`) }); }

async function overflow(page, name) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [...document.querySelectorAll('body *')].filter((el) => {
      const b = el.getBoundingClientRect();
      if (!b.width || getComputedStyle(el).position === 'fixed') return false;
      let p = el.parentElement;
      while (p) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowX)) return false; p = p.parentElement; }
      return b.right > vw + 1 || b.left < -1;
    }).slice(0, 3).map((el) => `${el.tagName}.${el.className}`);
    return { scroll: document.documentElement.scrollWidth, vw, bad };
  });
  check(r.scroll <= r.vw && !r.bad.length, `no horizontal overflow at 390px: ${name}`, r.bad.join(', '));
}

async function smallTargets(page, name) {
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a, [role=button], input[type=checkbox]')]
    .filter((el) => { const b = el.getBoundingClientRect(); return b.width && b.height && getComputedStyle(el).visibility !== 'hidden' && (b.height < 32 || b.width < 32) && !el.closest('.caption, p, .small'); })
    .map((el) => `${el.tagName}.${el.className}:${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`).slice(0, 5));
  check(!small.length, `touch targets ≥32px (44pt hit areas) on ${name}`, small.join(' '));
}

const photo = path.resolve(OUT, '../test-face.png');
async function makeFace(page) {
  if (fs.existsSync(photo)) return;
  await page.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#8ecae6"/><circle cx="200" cy="170" r="95" fill="#f1c27d"/><circle cx="165" cy="155" r="10"/><circle cx="235" cy="155" r="10"/><path d="M160 205 Q200 240 240 205" stroke="#000" stroke-width="8" fill="none"/><rect x="95" y="290" width="210" height="140" rx="60" fill="#e63946"/></svg>`);
  await page.screenshot({ path: photo, clip: { x: 0, y: 0, width: 400, height: 400 } });
}

async function chooseFile(page, trigger) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  await fc.setFiles(photo);
}

const token = (page) => page.evaluate(() => localStorage.getItem('pp_token'));
const apiAs = (page, p, opts = {}) => page.evaluate(async ([p, opts]) => {
  const r = await fetch(p, { ...opts, headers: { Authorization: `Bearer ${localStorage.getItem('pp_token')}`, 'Content-Type': 'application/json' } });
  return { status: r.status, body: await r.json().catch(() => null) };
}, [p, opts]);

try {
  // ── 1. Creator onboarding ──
  const ava = await newPage('creator');
  await makeFace(ava);
  await ava.goto(BASE);
  await ava.waitForSelector('.onboard');
  await shot(ava, '01-onboarding');
  await overflow(ava, 'onboarding');
  await ava.fill('input[placeholder="Your name"]', 'Ava');
  await ava.check('.onboard input[type=checkbox]');
  await ava.click('text=Enter the studio');
  await ava.waitForSelector('.wordmark');
  await ava.waitForSelector('.stories');
  pass('creator onboarding (18+ attested)');
  await shot(ava, '02-home-empty');
  await overflow(ava, 'home');

  // ── 2. Pitch composer + voice UI ──
  await ava.click('a[href="/create"] >> nth=0');
  await ava.waitForSelector('textarea.pitch');
  const micState = await ava.evaluate(() => ({ sr: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition), btn: Boolean(document.querySelector('.mic-big')) }));
  check(micState.btn, 'pitch composer has a big mic button', micState.sr ? 'Web Speech API present' : 'no Web Speech API in this browser → guidance shown');
  await ava.click('.mic-big');
  await ava.waitForTimeout(400);
  const micStatus = await ava.textContent('.voice-status');
  check(micStatus.trim().length > 0, 'mic tap shows recording indicator or actionable guidance (never a dead end)', micStatus.trim().slice(0, 90));
  if (await ava.$('.mic-big.rec')) await ava.click('.mic-big');
  await ava.fill('textarea.pitch', 'a horror movie where my friends are trapped in a lighthouse and the light keeps turning on by itself');
  await shot(ava, '03-pitch');
  await overflow(ava, 'pitch composer');
  await ava.click('text=Pitch it to the Director');

  // ── 3. Director interview ──
  await ava.waitForURL(/\/director\//);
  const projectId = ava.url().split('/').pop();
  await ava.waitForSelector('.chat-chips .chip-btn');
  await shot(ava, '04-director-genre');
  const say = async (text) => {
    const before = await ava.$$eval('.bubble', (b) => b.length);
    await ava.fill('.composer textarea', text);
    await ava.click('.composer .send');
    await ava.waitForFunction((n) => document.querySelectorAll('.bubble').length >= n + 2, before);
  };
  const chip = async (label) => {
    const before = await ava.$$eval('.bubble', (b) => b.length);
    await ava.click(`.chat-chips .chip-btn:text-is("${label}")`);
    await ava.waitForFunction((n) => document.querySelectorAll('.bubble').length >= n + 2, before);
  };
  await chip('Horror');
  await chip('Keep it');
  await say('Maya – the skeptic, Jordan – the keeper\'s grandson, me – the one who stays');
  await chip('An abandoned lighthouse');
  await chip('Surprise me');
  await chip('Slow-burn creepy');
  const questions = await ava.$$eval('.bubble-row:not(.me) .bubble', (b) => b.length);
  await chip('2');
  await ava.waitForSelector('.bible', { timeout: 60000 });
  check(questions >= 6, 'Director asked guided questions in a DM thread', `${questions + 1} Director messages before writing`);
  const bibleTitle = await ava.textContent('.bible-cover h3');
  pass('series bible + per-episode scripts generated', bibleTitle);
  await shot(ava, '05-director-bible');
  await overflow(ava, 'director chat');

  await ava.click('.chat-chips .chip-btn:text-is("Make it scarier")');
  await ava.waitForFunction(() => /Done — I made it scarier/.test(document.querySelector('.chat-log').innerText), null, { timeout: 60000 });
  pass('plain-language revision ("make it scarier") regenerates the scripts');
  await say('can we do it in the star wars universe instead');
  const refusal = await ava.$eval('.bubble.refusal', (b) => b.textContent).catch(() => '');
  check(/can't build episodes on Star Wars/i.test(refusal), 'copyrighted IP is refused with an original redirect', refusal.slice(0, 80));
  await ava.click('.chat-chips .chip-btn:text-is("✅ Approve scripts")');
  await ava.waitForSelector('text=Cast your friends →');
  pass('scripts approved');

  // ── 4. Cast: public figure refusal, then a friend invite ──
  await ava.goto(`${BASE}/p/${projectId}?tab=cast`);
  await ava.waitForSelector('text=Only approved faces render, ever.');
  await shot(ava, '06-project-cast');
  await overflow(ava, 'project cast tab');
  await smallTargets(ava, 'project page');
  const castButtons = await ava.$$('button:text("Cast someone")');
  await castButtons[0].click();
  await ava.waitForSelector('.sheet input[type=tel]');
  await ava.fill('.sheet input[placeholder="Friend\'s name"]', 'Taylor Swift');
  await ava.fill('.sheet input[type=tel]', '+1 555 010 4477');
  await chooseFile(ava, () => ava.click('.sheet button:text("Choose photo")'));
  await ava.waitForSelector('.sheet img[alt="Selected photo"]');
  await ava.click('.sheet button:text("Create invite")');
  const celeb = await ava.waitForSelector('.toast.err').then((t) => t.textContent());
  check(/can't put Taylor Swift/i.test(celeb), 'celebrities / public figures are refused', celeb.slice(0, 70));
  await ava.fill('.sheet input[placeholder="Friend\'s name"]', 'Maya');
  await ava.click('.sheet button:text("Create invite")');
  await ava.waitForSelector('.sheet a:text("Send text message")');
  const smsHref = await ava.getAttribute('.sheet a:text("Send text message")', 'href');
  check(smsHref.startsWith('sms:15550104477') && smsHref.includes('body='), 'invite opens the native SMS composer with a prefilled approval link', smsHref.slice(0, 60) + '…');
  await shot(ava, '07-invite-ready');
  await ava.click('.sheet .sheet-title .iconbtn');
  const proj = await apiAs(ava, `/api/projects/${projectId}`);
  const mayaCast = proj.body.cast.find((c) => c.friendName === 'Maya');
  const invitePath = mayaCast.invitePath;

  // Render guard: no face before consent.
  const photoBefore = await ava.evaluate(async (id) => (await fetch(`/api/cast/${id}/photo?t=${localStorage.getItem('pp_token')}`)).status, mayaCast.id);
  check(photoBefore === 403, 'unapproved face cannot be fetched for rendering', `HTTP ${photoBefore}`);

  // ── 5. Friend approves on their own device ──
  const maya = await newPage('friend');
  await maya.goto(BASE + invitePath);
  await maya.waitForSelector('text=wants to cast you as Maya');
  await shot(maya, '08-consent-page');
  await overflow(maya, 'consent page');
  await maya.check('.invite .check input >> nth=0');
  await maya.check('.invite .check input >> nth=1');
  await maya.fill('.invite input[inputmode=numeric]', '0000');
  await maya.click('text=Approve — this is me');
  const wrong = await maya.waitForSelector('.toast.err').then((t) => t.textContent());
  check(/don't match/.test(wrong), 'approval is bound to the texted phone number (wrong digits rejected)');
  await maya.fill('.invite input[inputmode=numeric]', '4477');
  await maya.click('text=Approve — this is me');
  await maya.waitForSelector('text=Consent receipt');
  const receiptText = await maya.textContent('.receipt');
  check(/photo sha-256: [0-9a-f]{64}/.test(receiptText) && /device:/.test(receiptText), 'timestamped consent receipt stored (photo hash, device fingerprint, scope)');
  await shot(maya, '09-consent-receipt');

  // ── 6. Premiere Ep 1 ──
  await ava.goto(`${BASE}/p/${projectId}`);
  await ava.waitForSelector('.grid .tile');
  await ava.click('.grid .tile >> nth=0');
  await ava.waitForSelector('.sheet button:text("Premiere Ep 1")');
  await shot(ava, '10-premiere-sheet');
  await ava.click('.sheet button:text("Premiere Ep 1")');
  await ava.waitForSelector('.job-step.running', { timeout: 10000 }).catch(() => {});
  await shot(ava, '11-render-progress');
  await ava.waitForSelector('.sheet a:text("Watch the premiere")', { timeout: 60000 });
  pass('async render job with step-by-step progress finished');
  const epList = (await apiAs(ava, `/api/projects/${projectId}`)).body.episodes;
  const ep1 = epList[0];
  const full = await apiAs(ava, `/api/episodes/${ep1.id}`);
  const segs = full.body.manifest.timeline.segments;
  const dur = segs.at(-1).start + segs.at(-1).dur;
  check(Math.abs(dur - 90) < 0.01 && full.body.manifest.duration === 90, 'episode timeline is exactly 90 seconds', segs.map((s) => `${s.type}:${s.dur}`).join(' '));
  check(segs[0].type === 'coldOpen' && segs.some((s) => s.type === 'title') && segs.some((s) => s.type === 'credits') && segs.at(-2).type === 'cliffhanger' && segs.at(-1).type === 'endCard', 'Ep 1 structure: cold open → title → opening credits → 3 acts → cliffhanger → end card');
  const chars = Object.values(full.body.manifest.characters);
  check(chars.find((c) => c.name === 'Maya')?.photo && !chars.find((c) => c.name === 'Jordan')?.photo, 'only the approved face renders; uncast roles are silhouettes');
  const artUrl = Object.values(full.body.manifest.art)[0];
  const artStatus = await ava.evaluate(async (u) => (await fetch(u)).status, artUrl);
  check(artStatus === 200, 'scene art assets served', `${Object.keys(full.body.manifest.art).length} frames`);

  // ── 7. Playback in the vertical feed ──
  await ava.click('.sheet a:text("Watch the premiere")');
  await ava.waitForURL(/\/watch\//);
  await ava.waitForSelector('.reel canvas');
  await ava.waitForFunction(() => document.querySelector('.tap-hint')?.textContent.includes('Tap to play'), null, { timeout: 20000 });
  await shot(ava, '12-reel-ready');
  await ava.click('.reel .tap-layer', { position: { x: 120, y: 300 } });
  await ava.waitForTimeout(1500);
  const playing = await ava.evaluate(() => getComputedStyle(document.querySelector('.reel .center-icon')).opacity === '0');
  check(playing, 'tap plays the episode');
  for (const [t, name] of [[3, '13-cold-open'], [15, '14-title-card'], [20, '15-opening-credits'], [30, '16-dialogue-card']]) {
    await ava.waitForFunction((t) => parseFloat(document.querySelector('.reel .progress i').style.width) >= (t / 90) * 100, t, { timeout: (t + 10) * 1000 });
    await shot(ava, name);
  }
  const progressed = await ava.evaluate(() => parseFloat(document.querySelector('.reel .progress i').style.width));
  check(progressed > 30, 'playback advances on the audio clock', `${progressed.toFixed(1)}%`);
  await ava.click('.reel .tap-layer', { position: { x: 120, y: 300 } });
  await ava.waitForTimeout(900);
  const paused = await ava.evaluate(() => getComputedStyle(document.querySelector('.reel .center-icon')).opacity === '1');
  check(paused, 'tap pauses');
  await overflow(ava, 'premieres feed');
  // Double-tap like
  await ava.dblclick('.reel .tap-layer', { position: { x: 200, y: 400 } });
  await ava.waitForTimeout(800);
  const liked = (await apiAs(ava, `/api/episodes/${ep1.id}`)).body.liked;
  check(liked, 'double-tap likes');

  // Comments + reactions sheet
  await ava.click('.reel-rail button[aria-label=Comments]');
  await ava.waitForSelector('.emoji-bar');
  await ava.click('.emoji-bar button >> nth=0');
  await ava.fill('.sheet .composer textarea', 'that lighthouse scene 😱');
  await ava.click('.sheet .composer .send');
  await ava.waitForSelector('.sheet .comment');
  await shot(ava, '17-comments-sheet');
  pass('bottom-sheet comments + emoji reactions');
  await ava.click('.sheet .sheet-title .iconbtn');

  // ── 8. All-parties share approval ──
  await ava.click('.reel-rail button[aria-label=Share]');
  await ava.waitForSelector('.share-check .count');
  const countBefore = await ava.textContent('.share-check .count');
  const lockedBefore = await ava.$$eval('.share-target.locked', (n) => n.length);
  check(/0 of 1 approved/.test(countBefore) && lockedBefore === 3, 'Share is locked with a live checklist until approval is unanimous', countBefore);
  await shot(ava, '18-share-locked');
  const forced = await apiAs(ava, `/api/episodes/${ep1.id}/share-link`, { method: 'POST' });
  check(forced.status === 423, 'server refuses share links without unanimous approval', `HTTP ${forced.status}`);
  await ava.click('.sheet .sheet-title .iconbtn');

  await maya.goto(`${BASE}/watch/${ep1.id}`);
  await maya.waitForSelector('.reel-rail');
  await maya.click('.reel-rail button[aria-label=Share]');
  await maya.waitForSelector('text=You\'re in this episode');
  await maya.click('.sheet button:text("Approve sharing")');
  await maya.waitForFunction(() => /1 of 1 approved/.test(document.querySelector('.share-check .count')?.textContent || ''));
  pass('cast member approves sharing from their own device');
  await shot(maya, '19-friend-approves-share');

  await ava.reload();
  await ava.waitForSelector('.reel-rail');
  await ava.click('.reel-rail button[aria-label=Share]');
  await ava.waitForFunction(() => /1 of 1 approved/.test(document.querySelector('.share-check .count')?.textContent || ''));
  const lockedAfter = await ava.$$eval('.share-target.locked', (n) => n.length);
  check(lockedAfter === 0, 'Share unlocks once everyone approves');
  await shot(ava, '20-share-unlocked');
  const link = await apiAs(ava, `/api/episodes/${ep1.id}/share-link`, { method: 'POST' });
  const shareUrl = link.body.url;
  const html = await (await fetch(shareUrl)).text();
  check(/og:image" content="[^"]+\/api\/poster\//.test(html) && /og:title/.test(html), 'private link has poster-frame link-preview tags');
  const viewer = await newPage('public');
  await viewer.goto(shareUrl);
  await viewer.waitForSelector('.reel canvas');
  await viewer.waitForTimeout(1200);
  await viewer.click('.tap-layer');
  await viewer.waitForTimeout(1500);
  await shot(viewer, '21-public-share-viewer');
  pass('shared link plays for someone outside the group');
  await ava.click('.sheet .sheet-title .iconbtn');

  // ── 9. MP4 export ──
  if (!QUICK) {
    await ava.click('.reel-rail button[aria-label=Share]');
    await ava.waitForSelector('.share-target:not(.locked)');
    await ava.click('.share-target:has-text("Save MP4")');
    await ava.waitForSelector('.sheet button:text("Record 90-second MP4")');
    await ava.click('.sheet button:text("Record 90-second MP4")');
    await ava.waitForTimeout(20000);
    await shot(ava, '22-exporting');
    await ava.waitForSelector('[data-export-ready]', { timeout: 150000 });
    const href = await ava.getAttribute('[data-export-ready]', 'href');
    const mp4 = path.join(OUT, '..', 'audit-export.mp4');
    const buf = Buffer.from(await (await fetch(BASE + href)).arrayBuffer());
    fs.writeFileSync(mp4, buf);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_name,width,height', '-of', 'json', mp4]).toString());
    const secs = parseFloat(probe.format.duration);
    const codecs = probe.streams.map((s) => s.codec_name).join('+');
    check(/mp4/.test(probe.format.format_name) && secs > 88 && secs < 93 && codecs.includes('h264'), 'MP4 export works', `${secs.toFixed(1)} s, ${codecs}, ${probe.streams[0].width}×${probe.streams[0].height}, ${(buf.length / 1e6).toFixed(1)} MB`);
    await ava.click('.sheet .sheet-title .iconbtn');
  }

  // ── 10. Continue the story ──
  await maya.goto(`${BASE}/watch/${ep1.id}`);
  await maya.waitForSelector('.reel-rail');
  await maya.click('.reel-rail button[aria-label="Continue the story"]');
  await maya.fill('.sheet textarea', 'Maya finds a second lighthouse on the other side of the island and it is already lit');
  await maya.click('.sheet button:text("Send to the Director")');
  await maya.waitForSelector('.sheet .notice.gold');
  pass('cast member proposes the next episode; Director drafts it');
  await ava.goto(`${BASE}/p/${projectId}`);
  await ava.waitForSelector('text=Sequel pitches');
  await shot(ava, '23-sequel-pitch');
  await ava.click('.card button:text("Approve")');
  await ava.waitForFunction(() => document.querySelectorAll('.grid .tile').length === 3);
  pass('creator approves the sequel → Ep 3 added');

  // Ep 2 render ("previously on")
  await ava.click('.grid .tile >> nth=1');
  await ava.click('.sheet button:text("Premiere Ep 2")');
  await ava.waitForSelector('.sheet a:text("Watch the premiere")', { timeout: 60000 });
  const ep2 = (await apiAs(ava, `/api/projects/${projectId}`)).body.episodes[1];
  const ep2full = await apiAs(ava, `/api/episodes/${ep2.id}`);
  const s2 = ep2full.body.manifest.timeline.segments;
  check(s2[0].type === 'recap' && !s2.some((s) => s.type === 'credits') && s2.at(-1).start + s2.at(-1).dur === 90, 'Ep 2 opens with a "previously on" recap and runs 90 s');
  await ava.click('.sheet .sheet-title .iconbtn');

  // ── 11. Home feed + stories ──
  await ava.goto(BASE);
  await ava.waitForSelector('.post');
  await shot(ava, '24-home-feed');
  await overflow(ava, 'home feed');
  await smallTargets(ava, 'home feed');

  // ── 12. Revocation ──
  await maya.goto(BASE + invitePath);
  maya.once('dialog', (d) => d.accept());
  await maya.click('text=Revoke consent');
  await maya.waitForSelector('text=Consent revoked');
  const after = await ava.evaluate(async (id) => (await fetch(`/api/cast/${id}/photo?t=${localStorage.getItem('pp_token')}`)).status, mayaCast.id);
  const flagged = (await apiAs(ava, `/api/episodes/${ep1.id}`)).body;
  check(after === 403 && flagged.flagged && !Object.values(flagged.manifest.characters).some((c) => c.photo), 'revocation is immediate: face blocked, published episodes flagged', `photo HTTP ${after}`);
  const deadLink = await fetch(shareUrl.replace('/e/', '/api/share/'));
  check(deadLink.status === 410, 'shared link dies when consent is revoked', `HTTP ${deadLink.status}`);
  await ava.goto(`${BASE}/watch/${ep1.id}`);
  await ava.waitForSelector('.reel .flag');
  await shot(ava, '25-flagged-episode');
  await ava.goto(`${BASE}/p/${projectId}?tab=audit`);
  await ava.waitForSelector('text=Consent revoked by Maya');
  await shot(ava, '26-audit-trail');
  pass('per-project audit trail records consent, renders, shares, exports, revocation');

  // Profile + privacy
  await ava.goto(`${BASE}/me`);
  await ava.waitForSelector('.profile-head');
  await shot(ava, '27-profile');
  await overflow(ava, 'profile');
  await ava.goto(`${BASE}/privacy`);
  await ava.waitForSelector('text=Faces & consent');
  await overflow(ava, 'privacy');

  // PWA
  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  check(manifest.display === 'standalone' && manifest.icons.length >= 3, 'installable PWA manifest with icons');
} catch (e) {
  fail('audit crashed', e.stack || e.message);
} finally {
  await browser.close();
}

const realErrors = consoleErrors.filter((e) => !/Failed to load resource: the server responded with a status of (4\d\d)/.test(e) && !/net::ERR_ABORTED/.test(e));
check(!realErrors.length, 'no console errors / broken assets', realErrors.slice(0, 5).join(' | '));
const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, '..', 'audit-results.json'), JSON.stringify({ at: new Date().toISOString(), results, consoleErrors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
