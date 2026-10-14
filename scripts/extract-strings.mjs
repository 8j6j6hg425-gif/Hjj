// Collects every UI string passed to t('…') (plus a few dynamic ones) so the
// language dictionaries in public/js/i18n/*.js can be checked for completeness.
import fs from 'node:fs';
import path from 'node:path';

const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (!p.includes('i18n')) walk(p); } else if (p.endsWith('.js')) files.push(p); } })('public/js');
const set = new Set();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) set.add(m[1].replace(/\\'/g, "'"));
}
// Dynamic strings that reach t() through variables.
const DYNAMIC = [
  'Cast', 'Style', 'Idea', 'Generate', 'Premiere', 'Share', 'Audit trail', 'Script', 'Cast & consent',
  'Invite sent — waiting', 'Approved ✓', 'Declined — recast', 'Revoked — recast', 'Removed',
  'approved', 'invited', 'declined', 'revoked', 'removed', 'pending',
  'Locking the script', 'Checking consent receipts', 'Building the 90-second shot list', 'Painting animation-style scene art', 'Casting character voices', 'Scoring music & stingers', 'Titles & credits', 'Assembling the premiere', 'Starting',
  'Offline Director', 'Claude Director', 'Director',
  'No AI key is configured on this server, so the Director writes from built-in templates. Add ANTHROPIC_API_KEY to switch to Claude.', 'Scripts are written by Claude.',
  'Animatic renderer v1 (client-side canvas, 3-layer parallax)', 'Animation-art matte paintings, 3 parallax layers (procedural; no image model connected)',
  'Native MP4 recording where the browser supports it; anything else is converted to H.264 MP4 on the server.',
  'Native MP4 recording where the browser supports it. Server conversion is unavailable (ffmpeg not installed).',
  'ffmpeg is not installed on the server, so uploaded audio can\'t be decoded.',
  'This browser can\'t record video from the app (MediaRecorder / canvas capture missing). Try Safari 14.5+ or Chrome.', 'This browser can\'t record a supported video format.',
  // renderer/index.js ABOUT_EPISODE
  'About this episode: Pocket Premiere v1 makes cinematic animatics — stylized animation-art scenes with parallax camera motion, character cards using your cast’s approved photos, text-to-speech voices and an original score. It is not photorealistic video of anyone. The renderer sits behind a seam (RendererSeam: renderer/index.js in the app, pipeline/jobs.js on the server) so a true video-generation model can replace it in v2.',
  // Server validation messages shown in toasts (toastErr runs them through t()).
  'Those digits don\'t match the number this invite was texted to', 'Confirm that this photo is you', 'Likeness features are 18+ only in v1',
  'Enter the phone number the invite text will go to', 'Who are you casting?', 'Pick a display name', 'Pocket Premiere v1 is 18+ only.',
  'Photo must be a JPEG, PNG or WebP image', 'Pick a style first', 'Add your idea first', 'Up to 6 cast members per movie in v1.',
  'Only people whose face is in this episode can approve sharing', 'Approve first, then add your photos', 'Add photos from the phone you approved with',
  'The Director is still writing — hang tight.', 'You look offline. Check your connection and try again.', 'Something went wrong on our side.',
];
DYNAMIC.forEach((s) => set.add(s));
const list = [...set].sort();
if (process.argv[2] === '--check') {
  let missing = 0;
  for (const f of fs.readdirSync('public/js/i18n')) {
    const dict = (await import(path.resolve('public/js/i18n', f))).default;
    const miss = list.filter((s) => !(s in dict));
    const extra = Object.keys(dict).filter((k) => !set.has(k));
    if (miss.length || extra.length) console.log(`${f}: ${miss.length} missing, ${extra.length} unused`, miss.slice(0, 5), extra.slice(0, 3));
    missing += miss.length;
  }
  process.exit(missing ? 1 : 0);
} else {
  fs.writeFileSync(process.argv[2] || '/dev/stdout', JSON.stringify(list, null, 1));
}
