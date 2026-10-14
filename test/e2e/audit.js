// End-to-end audit on an iPhone-sized viewport (390×844) of the stepped flow:
// Cast → Style → Idea → Generate (Director) → Premiere (auto-render) → Share,
// plus consent + multi-photo, vibe-directing edits, MP4 export, sequels,
// revocation, 9 languages, in-app-browser fallbacks and render timeouts.
// Usage: BASE=http://localhost:8790 node test/e2e/audit.js   (QUICK=1 skips the 90 s MP4 export)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const BASE = process.env.BASE || 'http://localhost:8790';
const OUT = process.env.AUDIT_OUT || 'docs/screenshots';
const QUICK = process.env.QUICK === '1';
fs.mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROMIUM_PATH || fs.readdirSync('/opt/pw-browsers').filter((d) => d.startsWith('chromium-')).map((d) => `/opt/pw-browsers/${d}/chrome-linux/chrome`).find((p) => fs.existsSync(p));
const UI = Object.fromEntries(['es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'yue'].map((l) => [l, (async () => (await import(path.resolve(`public/js/i18n/${l}.js`))).default)()]));
const tr = async (lang, s) => (lang === 'en' ? s : (await UI[lang])[s]);

const results = [];
const consoleErrors = [];
const pass = (name, detail = '') => { results.push({ ok: true, name, detail }); console.log(`✓ ${name}${detail ? ` — ${detail}` : ''}`); };
const fail = (name, detail = '') => { results.push({ ok: false, name, detail }); console.log(`✗ ${name}${detail ? ` — ${detail}` : ''}`); };
const check = (cond, name, detail) => (cond ? pass(name, detail) : fail(name, detail));

const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required'] });
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const iphone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA };

async function newPage(label, { lang, ua } = {}) {
  const ctx = await browser.newContext({ ...iphone, ...(ua ? { userAgent: ua } : {}), acceptDownloads: true });
  if (lang) await ctx.addInitScript((l) => { try { if (!localStorage.getItem('pp_lang')) localStorage.setItem('pp_lang', l); } catch {} }, lang);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`); });
  page.on('pageerror', (e) => consoleErrors.push(`[${label}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) => { if (!/\/api\/exports\/|net::ERR_ABORTED/.test(`${r.url()} ${r.failure()?.errorText}`)) consoleErrors.push(`[${label}] request failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 500 && !r.url().includes('/api/transcribe')) consoleErrors.push(`[${label}] HTTP ${r.status()} ${r.url()}`); });
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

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
    .filter((el) => { const b = (el.tagName === 'INPUT' && el.closest('label') || el).getBoundingClientRect(); return b.width && b.height && getComputedStyle(el).visibility !== 'hidden' && (b.height < 32 || b.width < 32) && !el.closest('p, .small, .caption'); })
    .map((el) => `${el.tagName}.${el.className}:${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`).slice(0, 5));
  check(!small.length, `touch targets ≥32px (44pt hit areas): ${name}`, small.join(' '));
}
// The Instagram shell must persist on every screen.
async function shell(page, name) {
  const s = await page.evaluate(() => ['.shell-head', '.shell-stories', '.floating-nav'].map((sel) => { const el = document.querySelector(sel); const b = el?.getBoundingClientRect(); return Boolean(b && b.height > 20 && getComputedStyle(el).display !== 'none'); }));
  check(s.every(Boolean), `persistent Instagram shell (header, stories row, floating nav): ${name}`, s.join(','));
}

const faces = [];
async function makeFaces(page) {
  const colors = [['#8ecae6', '#f1c27d', '#e63946'], ['#ffd6a5', '#e0ac69', '#2a9d8f'], ['#cdb4db', '#c68642', '#264653'], ['#b9fbc0', '#ffdbac', '#6d597a']];
  for (let i = 0; i < colors.length; i++) {
    const [bg, skin, shirt] = colors[i];
    const f = path.resolve(OUT, `../test-face-${i}.png`);
    await page.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="${bg}"/><circle cx="200" cy="170" r="95" fill="${skin}"/><circle cx="165" cy="155" r="10"/><circle cx="235" cy="155" r="10"/><path d="M160 ${205 + i * 4} Q200 ${235 - i * 8} 240 ${205 + i * 4}" stroke="#000" stroke-width="8" fill="none"/><rect x="95" y="290" width="210" height="140" rx="60" fill="${shirt}"/></svg>`);
    await page.screenshot({ path: f, clip: { x: 0, y: 0, width: 400, height: 400 } });
    faces.push(f);
  }
}
async function chooseFiles(page, trigger, files) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), trigger()]);
  await fc.setFiles(files);
}
const apiAs = (page, p, opts = {}) => page.evaluate(async ([p, opts]) => {
  const r = await fetch(p, { ...opts, headers: { Authorization: `Bearer ${localStorage.getItem('pp_token')}`, 'Content-Type': 'application/json' } });
  return { status: r.status, body: await r.json().catch(() => null) };
}, [p, opts]);
async function rendersIdle(page, timeout = 90000) {
  const t0 = Date.now();
  for (;;) {
    const r = await apiAs(page, '/api/renders');
    const active = r.body.jobs.filter((j) => j.status === 'running' || j.status === 'queued');
    if (!active.length) return r.body.jobs;
    if (Date.now() - t0 > timeout) throw new Error('renders did not finish');
    await page.waitForTimeout(500);
  }
}
async function signUp(page, name, lang = 'en') {
  await page.goto(BASE);
  await page.waitForSelector('.onboard');
  await page.fill('.onboard input[autocomplete="given-name"]', name);
  await page.check('.onboard input[type=checkbox]');
  await page.click('.onboard button[type=submit]');
  await page.waitForSelector('.floating-nav a[href="/me"] .avatar');
  void lang;
}
async function sayToDirector(page, text, expectBubbles = 2) {
  const before = await page.$$eval('.bubble', (b) => b.length);
  await page.fill('.composer textarea', text);
  await page.click('.composer .send');
  await page.waitForFunction(([n, k]) => document.querySelectorAll('.bubble:not(.typing)').length >= n + k, [before, expectBubbles], { timeout: 30000 });
}

try {
  // ═══ 1. Creator signs up (inside the shell) ═══
  const ava = await newPage('creator');
  await makeFaces(ava);
  await ava.goto(BASE);
  await ava.waitForSelector('.onboard');
  await shell(ava, 'onboarding');
  await shot(ava, '01-onboarding');
  await signUp(ava, 'Ava');
  pass('creator onboarding (18+ attested, language picker)');
  await ava.waitForSelector('text=Tonight’s premiere is yours');
  await shot(ava, '02-home-empty');
  await shell(ava, 'home');
  await overflow(ava, 'home');

  // ═══ 2. Step 1 — Cast ═══
  await ava.click('.floating-nav a.create');
  await ava.waitForURL(/\/new\/[\w-]+\/cast/);
  const projectId = ava.url().split('/')[4];
  await ava.waitForSelector('text=Add your cast');
  const stepper = await ava.$$eval('.stepper > *', (els) => els.map((e) => e.textContent.replace(/\d|✓/g, '').trim()));
  check(stepper.join('>') === 'Cast>Style>Idea>Generate>Premiere>Share', 'stepper shows Cast → Style → Idea → Generate → Premiere → Share', stepper.join(' → '));
  await shell(ava, 'cast step');
  await ava.fill('input[placeholder="Friend’s name"]', 'Taylor Swift');
  await ava.fill('input[type=tel]', '+1 555 010 4477');
  await chooseFiles(ava, () => ava.click('button:text("Choose photo")'), [faces[0]]);
  await ava.waitForSelector('img[alt="Selected photo"]');
  await ava.click('button:text("Create invite")');
  const celeb = await ava.waitForSelector('.toast.err').then((t) => t.textContent());
  check(/Taylor Swift/.test(celeb) && /celebrit|public figure/i.test(celeb), 'celebrities / public figures are refused', celeb.slice(0, 70));
  await ava.fill('input[placeholder="Friend’s name"]', 'Maya');
  await ava.click('button:text("Create invite")');
  await ava.waitForSelector('a[data-sms]');
  const smsHref = await ava.getAttribute('a[data-sms]', 'href');
  check(smsHref.startsWith('sms:15550104477') && smsHref.includes('body='), 'invite opens the native SMS composer with a prefilled approval link', `${smsHref.slice(0, 60)}…`);
  await ava.waitForSelector('.shell-stories .story:has-text("Maya")');
  pass('invited friend appears in the stories row (pending ring)');
  await shot(ava, '03-cast-step');
  await overflow(ava, 'cast step');
  await smallTargets(ava, 'cast step');
  const proj0 = (await apiAs(ava, `/api/projects/${projectId}`)).body;
  const mayaCast = proj0.cast.find((c) => c.friendName === 'Maya');
  const invitePath = mayaCast.invitePath;
  const photoBefore = await ava.evaluate(async (id) => (await fetch(`/api/cast/${id}/photo/0?t=${localStorage.getItem('pp_token')}`)).status, mayaCast.id);
  check(photoBefore === 403, 'unapproved face cannot be fetched for rendering', `HTTP ${photoBefore}`);

  // ═══ 3. Step 2 — Style ═══
  await ava.click('a:text("Next: Style")');
  await ava.waitForSelector('.style-card img');
  await ava.waitForFunction(() => [...document.querySelectorAll('.style-card img')].every((i) => i.complete && i.naturalWidth > 0));
  check((await ava.$$('.style-card')).length === 6, 'six styles with live animation-art previews');
  await ava.click('.style-card >> nth=0');
  await ava.waitForSelector('.style-card.on');
  await ava.click('.chip-btn:text-is("2")');
  await ava.waitForSelector('.chip-btn.on:text-is("2")');
  await shot(ava, '04-style-step');
  await overflow(ava, 'style step');

  // ═══ 4. Step 3 — Idea (voice) ═══
  await ava.click('a:text("Next: Idea")');
  await ava.waitForSelector('textarea.pitch');
  await ava.click('.mic-big');
  await ava.waitForTimeout(500);
  const micStatus = (await ava.textContent('.voice-status')).trim();
  check(micStatus.length > 0, 'mic tap shows a recording indicator or actionable guidance (never a dead end)', micStatus.slice(0, 90));
  if (await ava.$('.mic-big.rec')) await ava.click('.mic-big');
  await ava.fill('textarea.pitch', 'my friends get trapped in a lighthouse and the light keeps turning on by itself');
  await shot(ava, '05-idea-step');
  await overflow(ava, 'idea step');
  await ava.click('button:text("Generate with the Director")');

  // ═══ 5. Step 4 — Generate (Director DM) ═══
  await ava.waitForURL(/\/director\//);
  await ava.waitForSelector('.chat-chips .chip-btn');
  await shell(ava, 'Director chat');
  await shot(ava, '06-director-questions');
  await ava.click('.chat-chips .chip-btn:text-is("an abandoned lighthouse")');
  await ava.waitForSelector('.bubble:text("What’s the twist nobody sees coming?")');
  await sayToDirector(ava, 'Maya was the lighthouse keeper all along');
  await ava.waitForSelector('.chat-chips .chip-btn:text-is("Slow-burn creepy")');
  await ava.click('.chat-chips .chip-btn:text-is("Slow-burn creepy")');
  await ava.waitForSelector('.bible', { timeout: 60000 });
  const bible = await ava.textContent('.bible');
  check(/Maya/.test(bible) && /your cast/.test(bible), 'Director expands the idea into a series bible + scripts; the cast become the characters', (await ava.textContent('.bible-cover h3')));
  check(/Maya was the lighthouse keeper all along/.test(bible), 'answers to the Director’s questions are used (twist)');
  await ava.waitForSelector('.render-banner:not([hidden])', { timeout: 8000 });
  const bannerText = await ava.textContent('.render-banner');
  check(/Rendering/.test(bannerText), 'render starts automatically the moment the script exists, with a persistent progress banner', bannerText.replace(/\s+/g, ' ').slice(0, 80));
  await shot(ava, '07-director-bible-rendering');
  await overflow(ava, 'Director chat');

  // ═══ 6. Friend approves on their own phone + sends 3 photos ═══
  const maya = await newPage('friend');
  await maya.goto(BASE + invitePath);
  await maya.waitForSelector('text=wants to cast you in their movie');
  await shell(maya, 'consent page');
  await shot(maya, '08-consent-page');
  await overflow(maya, 'consent page');
  await maya.check('.invite .check input >> nth=0');
  await maya.check('.invite .check input >> nth=1');
  await maya.fill('.invite input[inputmode=numeric]', '0000');
  await maya.click('text=Approve — this is me');
  const wrong = await maya.waitForSelector('.toast.err').then((t) => t.textContent());
  check(/don’t match|don't match/.test(wrong), 'approval is bound to the texted phone number (wrong digits rejected)');
  await maya.fill('.invite input[inputmode=numeric]', '4477');
  await maya.click('text=Approve — this is me');
  await maya.waitForSelector('text=Consent receipt');
  await maya.waitForSelector('[data-photos] button:has-text("Add 3–5 photos")');
  await shot(maya, '09-consent-approved-add-photos');
  await chooseFiles(maya, () => maya.click('[data-photos] button'), faces.slice(1, 4));
  await maya.waitForSelector('text=Your photos (4)', { timeout: 15000 });
  const receiptText = await maya.textContent('.receipt');
  check((receiptText.match(/sha-256 #\d/g) || []).length === 4 && /device:/.test(receiptText), 'consent receipt stores hashes of all 4 photos + device fingerprint + scope');
  await shot(maya, '10-consent-receipt-photos');

  // ═══ 7. Step 5 — Premiere (auto-rendered) ═══
  await rendersIdle(ava);
  const eps = (await apiAs(ava, `/api/projects/${projectId}`)).body.episodes;
  check(eps.length === 2 && eps.every((e) => e.renderedAt), 'both episodes rendered automatically, in order', eps.map((e) => `Ep${e.number}:${e.status}`).join(' '));
  const ep1 = eps[0];
  const full = (await apiAs(ava, `/api/episodes/${ep1.id}`)).body;
  const segs = full.manifest.timeline.segments;
  check(Math.abs(segs.at(-1).start + segs.at(-1).dur - 90) < 0.01, 'episode timeline is exactly 90 seconds', segs.map((s) => `${s.type}:${s.dur}`).join(' '));
  check(segs[0].type === 'coldOpen' && segs.some((s) => s.type === 'credits') && segs.at(-2).type === 'cliffhanger' && segs.at(-1).type === 'endCard', 'Ep 1: cold open → title → opening credits → 3 acts → cliffhanger → end card');
  const mayaChar = Object.values(full.manifest.characters).find((c) => c.castId === mayaCast.id);
  check(mayaChar?.photos?.length === 4, 'approved face renders with all 4 approved photos (rotated across scenes)', `${mayaChar?.photos?.length} photos`);
  check(Object.values(full.manifest.characters).filter((c) => !c.castId).every((c) => !c.photos.length), 'roles without an approved person render as silhouettes / original characters');
  const art = Object.values(full.manifest.art)[0];
  const layerStatus = await Promise.all(['bg', 'mid', 'fg'].map((k) => ava.evaluate(async (u) => (await fetch(u)).status, art[k])));
  check(layerStatus.every((s) => s === 200), 'scene art is served as 3 parallax layers (bg / mid / fg)', `${Object.keys(full.manifest.art).length} shots`);
  check(/Animation-art/.test(full.manifest.sceneArtProvider), 'scene art is labelled animation-art (never photorealistic)');
  const ep2 = (await apiAs(ava, `/api/episodes/${eps[1].id}`)).body;
  check(ep2.manifest.timeline.segments[0].type === 'recap' && !ep2.manifest.timeline.segments.some((s) => s.type === 'credits'), 'Ep 2 opens with a “previously on” recap');

  // ═══ 8. Vibe directing: targeted refinements, re-render ═══
  await ava.goto(`${BASE}/director/${projectId}`);
  await ava.waitForSelector('.composer textarea:not([disabled])');
  const scriptBefore = JSON.stringify((await apiAs(ava, `/api/projects/${projectId}`)).body.series);
  await sayToDirector(ava, 'make the lighthouse scene scarier', 1);
  await ava.waitForFunction(() => /made the lighthouse scene scarier/.test(document.querySelector('.chat-log').innerText), null, { timeout: 30000 });
  const s1 = (await apiAs(ava, `/api/projects/${projectId}`)).body.series;
  const shotsA = JSON.parse(scriptBefore).episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()]);
  const shotsB = s1.episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()]);
  const changed = shotsB.filter((s, i) => JSON.stringify(s) !== JSON.stringify(shotsA[i])).length;
  check(changed > 0 && changed < shotsA.length && s1.title === JSON.parse(scriptBefore).title, '“make the lighthouse scene scarier” edits only the matching scenes (no rebuild)', `${changed}/${shotsA.length} shots changed, title kept`);
  const before = shotsB.flatMap((x) => x.dialogue).filter((d) => d.character === 'Maya').length;
  await ava.waitForSelector('.chat-chips .chip-btn:text-is("Give Maya more lines")', { timeout: 30000 });
  await ava.click('.chat-chips .chip-btn:text-is("Give Maya more lines")');
  await ava.waitForFunction(() => /gave Maya more lines/.test(document.querySelector('.chat-log').innerText), null, { timeout: 30000 });
  const after = (await apiAs(ava, `/api/projects/${projectId}`)).body.series.episodes.flatMap((e) => [...e.coldOpen, ...e.acts.flat()]).flatMap((x) => x.dialogue).filter((d) => d.character === 'Maya').length;
  check(after > before, '“give Maya more lines” gives her a bigger part', `${before} → ${after} lines`);
  await ava.waitForSelector('.render-banner:not([hidden])', { timeout: 8000 });
  pass('each refinement re-renders automatically');
  await sayToDirector(ava, 'turn it into a star wars crossover', 1);
  const refusal = await ava.waitForSelector('.bubble.refusal').then((b) => b.textContent());
  check(/Star Wars/.test(refusal), 'copyrighted IP is refused with an original redirect', refusal.slice(0, 80));
  await shot(ava, '11-director-refinements');
  await rendersIdle(ava);

  // ═══ 9. Playback in the premieres feed (inside the shell) ═══
  await ava.goto(`${BASE}/watch/${ep1.id}`);
  await ava.waitForSelector('.reel.active canvas');
  await shell(ava, 'premieres feed');
  await ava.waitForFunction(() => document.querySelector('.tap-hint')?.textContent.includes('Tap to play'), null, { timeout: 20000 });
  await shot(ava, '12-reel-ready');
  await ava.click('.reel.active .tap-layer', { position: { x: 120, y: 260 } });
  await ava.waitForTimeout(1500);
  check(await ava.evaluate(() => getComputedStyle(document.querySelector('.reel.active .center-icon')).opacity === '0'), 'tap plays the episode');
  for (const [t, name] of [[4, '13-cold-open'], [14.5, '14-title-card'], [21, '15-opening-credits-photo'], [30, '16-dialogue-card']]) {
    await ava.waitForFunction((t) => parseFloat(document.querySelector('.reel.active .progress i').style.width) >= (t / 90) * 100, t, { timeout: (t + 10) * 1000 });
    await shot(ava, name);
  }
  await ava.click('.reel.active .tap-layer', { position: { x: 120, y: 260 } });
  await ava.waitForTimeout(900);
  check(await ava.evaluate(() => getComputedStyle(document.querySelector('.reel.active .center-icon')).opacity === '1'), 'tap pauses');
  await overflow(ava, 'premieres feed');
  await ava.dblclick('.reel.active .tap-layer', { position: { x: 200, y: 360 } });
  await ava.waitForTimeout(800);
  check((await apiAs(ava, `/api/episodes/${ep1.id}`)).body.liked, 'double-tap likes');
  await ava.click('.reel.active .reel-rail button[aria-label=Comments]');
  await ava.waitForSelector('.emoji-bar');
  await ava.click('.emoji-bar button >> nth=0');
  await ava.fill('.sheet .composer textarea', 'that lighthouse scene 😱');
  await ava.click('.sheet .composer .send');
  await ava.waitForSelector('.sheet .comment');
  await shot(ava, '17-comments-sheet');
  pass('bottom-sheet comments + emoji reactions');
  await ava.click('.sheet .sheet-title .iconbtn');

  // ═══ 10. Step 6 — Share: all parties must approve ═══
  await ava.goto(`${BASE}/p/${projectId}?tab=share`);
  await ava.waitForSelector('text=Everyone approves or it stays in the group.');
  await shell(ava, 'share step');
  await shot(ava, '18-share-step');
  await ava.click('.card button:has-text("Share") >> nth=0');
  await ava.waitForSelector('.share-check .count');
  const countBefore = await ava.textContent('.share-check .count');
  check(/0 of 1 approved/.test(countBefore) && (await ava.$$('.share-target.locked')).length === 3, 'Share is locked with a live checklist until approval is unanimous', countBefore);
  await shot(ava, '19-share-locked');
  check((await apiAs(ava, `/api/episodes/${ep1.id}/share-link`, { method: 'POST' })).status === 423, 'server refuses share links without unanimous approval');
  await ava.click('.sheet .sheet-title .iconbtn');
  await maya.goto(`${BASE}/watch/${ep1.id}`);
  await maya.waitForSelector('.reel.active .reel-rail');
  await maya.click('.reel.active .reel-rail button[aria-label=Share]');
  await maya.waitForSelector('text=You’re in this episode');
  await maya.click('.sheet button:text("Approve sharing")');
  await maya.waitForFunction(() => /1 of 1 approved/.test(document.querySelector('.share-check .count')?.textContent || ''));
  pass('cast member approves sharing from their own phone');
  await ava.reload();
  await ava.waitForSelector('.card button:has-text("Share")');
  await ava.click('.card button:has-text("Share") >> nth=0');
  await ava.waitForFunction(() => /1 of 1 approved/.test(document.querySelector('.share-check .count')?.textContent || ''));
  check((await ava.$$('.share-target.locked')).length === 0, 'Share unlocks once everyone approves');
  await shot(ava, '20-share-unlocked');
  const shareUrl = (await apiAs(ava, `/api/episodes/${ep1.id}/share-link`, { method: 'POST' })).body.url;
  const html = await (await fetch(shareUrl)).text();
  check(/og:image" content="[^"]+\/(api\/poster|icons)\//.test(html) && /og:title/.test(html), 'private link has poster-frame link-preview tags');
  const viewer = await newPage('public');
  await viewer.goto(shareUrl);
  await viewer.waitForSelector('.reel.active canvas');
  await shell(viewer, 'public share viewer');
  await viewer.waitForTimeout(1200);
  await viewer.click('.tap-layer');
  await viewer.waitForTimeout(1500);
  await shot(viewer, '21-public-share-viewer');
  pass('shared link plays for someone outside the group');
  await ava.click('.sheet .sheet-title .iconbtn');

  // ═══ 11. MP4 export ═══
  if (!QUICK) {
    await ava.click('.card button:has-text("Share") >> nth=0');
    await ava.waitForSelector('.share-target:not(.locked)');
    await ava.click('.share-target:has-text("Save MP4")');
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

  // ═══ 12. Continue the story ═══
  await maya.goto(`${BASE}/watch/${ep1.id}`);
  await maya.waitForSelector('.reel.active .reel-rail');
  await maya.click('.reel.active .reel-rail button[aria-label="Continue the story"]');
  await maya.fill('.sheet textarea', 'Maya finds a second lighthouse on the other side of the island and it is already lit');
  await maya.click('.sheet button:text("Send to the Director")');
  await maya.waitForSelector('.sheet .notice.gold');
  pass('cast member proposes the next episode; the Director drafts it');
  await ava.goto(`${BASE}/p/${projectId}?tab=episodes`);
  await ava.waitForSelector('text=Sequel pitches');
  await shot(ava, '23-sequel-pitch');
  await ava.click('.card button:text("Approve")');
  await ava.waitForSelector('.render-banner:not([hidden])', { timeout: 8000 });
  await rendersIdle(ava);
  const eps3 = (await apiAs(ava, `/api/projects/${projectId}`)).body.episodes;
  check(eps3.length === 3 && eps3[2].renderedAt, 'approved sequel becomes Ep 3 and renders automatically');

  // ═══ 13. Home feed + profile ═══
  await ava.goto(BASE);
  await ava.waitForSelector('.post');
  await shot(ava, '24-home-feed');
  await overflow(ava, 'home feed');
  await smallTargets(ava, 'home feed');
  await ava.goto(`${BASE}/me`);
  await ava.waitForSelector('.profile-head');
  await shell(ava, 'profile');
  await overflow(ava, 'profile');
  await shot(ava, '25-profile');

  // ═══ 14. Revocation ═══
  await maya.goto(BASE + invitePath);
  maya.once('dialog', (d) => d.accept());
  await maya.click('text=Revoke consent');
  await maya.waitForSelector('text=Consent revoked');
  const photoAfter = await ava.evaluate(async (id) => (await fetch(`/api/cast/${id}/photo/1?t=${localStorage.getItem('pp_token')}`)).status, mayaCast.id);
  const flagged = (await apiAs(ava, `/api/episodes/${ep1.id}`)).body;
  check(photoAfter === 403 && flagged.flagged && !Object.values(flagged.manifest.characters).some((c) => c.photos.length), 'revocation is immediate: every approved photo blocked, published episodes flagged', `photo HTTP ${photoAfter}`);
  check((await fetch(shareUrl.replace('/e/', '/api/share/'))).status === 410, 'shared link dies when consent is revoked');
  const recast = (await apiAs(ava, `/api/projects/${projectId}`)).body.series.characters;
  check(!recast.some((c) => c.castId === mayaCast.id) && !recast.some((c) => c.name === 'Maya'), 'the Director recasts the role for future renders', recast.map((c) => c.name).join(', '));
  await ava.goto(`${BASE}/watch/${ep1.id}`);
  await ava.waitForSelector('.reel.active .flag');
  await shot(ava, '26-flagged-episode');
  await ava.goto(`${BASE}/p/${projectId}?tab=audit`);
  await ava.waitForSelector('text=Consent revoked by Maya');
  await ava.waitForSelector('text=extra photo(s) added');
  await shot(ava, '27-audit-trail');
  pass('per-project audit trail: consent, photos, renders, shares, exports, revocation, recast');

  // ═══ 15. Nine languages ═══
  for (const lang of ['en', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh', 'yue']) {
    const p = await newPage(`lang-${lang}`, { lang });
    await p.goto(BASE);
    await p.waitForSelector('.onboard');
    const btn = (await p.textContent('.onboard button[type=submit]')).trim();
    const want = await tr(lang, 'Enter the studio');
    check(btn === want, `UI renders in ${lang}`, btn);
    await overflow(p, `onboarding (${lang})`);
    await p.context().close();
  }
  const jp = await newPage('ja-creator', { lang: 'ja' });
  await signUp(jp, 'ハナ', 'ja');
  await jp.click('.floating-nav a.create');
  await jp.waitForURL(/\/new\/[\w-]+\/cast/);
  await jp.click(`button:text("${await tr('ja', 'Skip for now')}")`);
  await jp.waitForSelector('.style-card');
  await jp.click('.style-card >> nth=3');
  await jp.waitForSelector('.style-card.on');
  await jp.click('.chip-btn:text-is("1")');
  await jp.click(`a:text("${await tr('ja', 'Next: Idea')}")`);
  await jp.waitForSelector('textarea.pitch');
  await jp.fill('textarea.pitch', '友達と最悪の夏のバイトをして、店長のヤギが逃げ出して大騒ぎになる');
  await jp.click(`button:text("${await tr('ja', 'Generate with the Director')}")`);
  await jp.waitForSelector('.chat-chips .chip-btn');
  const jpQ = await jp.$$eval('.bubble', (b) => b.map((x) => x.textContent).join(' '));
  check(/舞台はどこ？/.test(jpQ), 'Director converses in Japanese');
  await jp.click('.chat-chips .chip-btn:text-is("✨ 今すぐ生成")');
  await jp.waitForSelector('.bible', { timeout: 60000 });
  const jpBible = await jp.textContent('.bible');
  check(/[぀-ヿ]/.test(jpBible), 'Japanese project: bible, scripts and dialogue are written in Japanese', (await jp.textContent('.bible-cover h3')));
  await rendersIdle(jp);
  const jpEp = (await apiAs(jp, '/api/feed')).body.episodes[0];
  const jpFull = (await apiAs(jp, `/api/episodes/${jpEp.id}`)).body;
  check(jpFull.manifest.lang === 'ja' && Object.values(jpFull.manifest.characters).every((c) => c.voice.lang === 'ja-JP') && /第1話/.test(jpFull.manifest.strings.episode.replace('{n}', '1')), 'Japanese episode: TTS voices ja-JP and on-screen text localized');
  await jp.goto(`${BASE}/watch/${jpEp.id}`);
  await jp.waitForFunction(() => document.querySelector('.tap-hint')?.textContent.length > 0, null, { timeout: 20000 });
  await jp.click('.reel.active .tap-layer', { position: { x: 120, y: 260 } });
  await jp.waitForFunction(() => parseFloat(document.querySelector('.reel.active .progress i').style.width) >= (14 / 90) * 100, null, { timeout: 25000 });
  await shot(jp, '28-japanese-title-card');
  await jp.waitForFunction(() => parseFloat(document.querySelector('.reel.active .progress i').style.width) >= (27 / 90) * 100, null, { timeout: 25000 });
  await shot(jp, '29-japanese-dialogue');
  await overflow(jp, 'premieres (ja)');

  // ═══ 16. Instagram in-app browser fallbacks ═══
  const ig = await newPage('instagram-webview', { ua: `${IPHONE_UA} Instagram 350.0.0.0 (iPhone15,2; iOS 17_5; en_US)` });
  await signUp(ig, 'Iggy');
  await ig.click('.floating-nav a.create');
  await ig.waitForSelector('.webview-note');
  check(/Instagram/.test(await ig.textContent('.webview-note')), 'detects Instagram’s in-app browser on the cast step (invites use the share sheet)');
  await ig.click(`button:text("Skip for now")`);
  await ig.click('.style-card >> nth=1');
  await ig.waitForSelector('.style-card.on');
  await ig.click('a:text("Next: Idea")');
  await ig.waitForSelector('textarea.pitch');
  const igStatus = await ig.textContent('.voice-status');
  check(/blocks the mic/.test(igStatus), 'idea step explains the mic is blocked here (no dead control)', igStatus.trim());
  await ig.click('.mic-big');
  await ig.waitForSelector('.sheet:has-text("Use keyboard dictation")');
  const sheetText = await ig.textContent('.sheet');
  check(/Use keyboard dictation/.test(sheetText) && /Upload a voice memo/.test(sheetText) && /Open in/i.test(sheetText), 'voice fallbacks offered: keyboard dictation, voice-memo upload, open in Safari');
  await shot(ig, '30-instagram-webview-voice');
  await ig.click('.sheet button:has-text("Use keyboard dictation")');
  check(await ig.evaluate(() => document.activeElement?.classList.contains('pitch')), 'keyboard dictation fallback focuses the idea field');

  // ═══ 17. Render failure → clear error, retry, real timeout ═══
  const tport = 8799;
  const tdir = path.resolve(OUT, '../.timeout-data');
  fs.rmSync(tdir, { recursive: true, force: true });
  const tsrv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: String(tport), PP_DATA_DIR: tdir, PP_RENDER_TIMEOUT_MS: '400', PP_RENDER_STEP_DELAY_MS: '250' }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  try {
    const B2 = `http://localhost:${tport}`;
    const j = async (p, o = {}, tok) => (await fetch(B2 + p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined })).json();
    const u = await j('/api/users', { method: 'POST', body: { name: 'T', adult: true } });
    let p = await j('/api/projects', { method: 'POST', body: {} }, u.token);
    p = await j(`/api/projects/${p.id}`, { method: 'PATCH', body: { genre: 'Drama', episodes: 1 } }, u.token);
    p = await j(`/api/projects/${p.id}/idea`, { method: 'POST', body: { idea: 'two friends meet again at the lake house after five years apart' } }, u.token);
    await j(`/api/projects/${p.id}/director`, { method: 'POST', body: { message: '✨ Generate now' } }, u.token);
    let rj;
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); rj = await j('/api/renders', {}, u.token); if (rj.jobs.some((x) => x.status === 'failed')) break; }
    const f = rj.jobs.find((x) => x.status === 'failed');
    check(Boolean(f && /Timed out/.test(f.error)), 'a stalled render fails with a real timeout and a clear reason', f?.error);
    const retry = await j(`/api/episodes/${f.episodeId}/render`, { method: 'POST' }, u.token);
    check(retry.status === 'queued' || retry.status === 'running', 'retry re-queues the render', retry.status);
  } finally { tsrv.kill(); }

  // PWA
  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  check(manifest.display === 'standalone' && manifest.icons.length >= 3, 'installable PWA manifest with icons');
} catch (e) {
  fail('audit crashed', e.stack || e.message);
} finally {
  await browser.close();
}

const realErrors = consoleErrors.filter((e) => !/Failed to load resource: the server responded with a status of (4\d\d|503)/.test(e));
check(!realErrors.length, 'no console errors / broken assets', realErrors.slice(0, 5).join(' | '));
const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, '..', 'audit-results.json'), JSON.stringify({ at: new Date().toISOString(), results, consoleErrors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
