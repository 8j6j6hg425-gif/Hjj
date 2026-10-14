# Pocket Premiere

A short-form episodic movie studio in your pocket. Pitch a movie idea by talking or typing. The AI Director interviews you in a DM-style chat, writes a series bible and per-episode scripts, and you cast your real friends. Each friend approves their own face by text. Then you premiere 90-second cinematic episodes that the group watches, reacts to, and continues together.

The UI follows Instagram patterns 18–20 year olds already know: a home feed with a stories row, a vertical swipe "Premieres" feed (tap to play/pause, double-tap to like, right-side action rail), bottom-sheet comments and share, a profile-style project page, and Director chats that look like DMs. Pocket Premiere has its own name, wordmark, icon and gold/red "premiere night" palette.

## Run it

```bash
npm install
npm start            # http://localhost:8787
```

| Env var | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Turns on the **Claude Director** (`claude-opus-5-5`, structured JSON output). Without it, the **Offline Director** writes from built-in templates, and the app says so. |
| `PP_DIRECTOR_MODEL` | Override the Director model. |
| `PP_OFFLINE_DIRECTOR=1` | Force the offline Director even when a key is set. |
| `PORT`, `PP_DATA_DIR`, `PP_PUBLIC_URL` | Server port, data directory (JSON store + files), public base URL for invite and share links. |

`ffmpeg`/`ffprobe` on the server are optional. When present, MP4 exports recorded as WebM or VP9 are converted to H.264/AAC so they play on iPhones.

## The loop

1. **Dream**: the "Pitch your movie" composer takes text or voice. Voice uses live speech-to-text (Web Speech API; Safari on iPhone 14.5+). It shows a recording indicator with a timer and a stop control. If the mic is blocked or speech is unavailable, it gives specific iPhone/desktop guidance, including the keyboard dictation fallback.
2. **Direct**: 7 guided questions (genre, logline, cast, setting, twist, tone, episode count). A thin idea gets a follow-up question instead of a script. Plain-language revisions work, e.g. "make it scarier", "set it in a ski lodge", "rename Maya to Mia", "make it 3 episodes", "new take". The Director refuses copyrighted IP and redirects to an original take, and refuses celebrities and public figures.
3. **Cast**: the invite opens the phone's native SMS composer (`sms:` link) with a prefilled approval link. The friend sees the exact photo and project, confirms "this is me", confirms the last 4 digits of the texted number, and attests to being 18+. A consent receipt is stored: SHA-256 of the photo, timestamp, hashed device fingerprint, phone hash, and scope (one project or all of the creator's projects). Revoking takes one tap.
4. **Premiere**: an async render job with real per-step progress produces an exact 90-second timeline:
   - Ep 1: cold open → title card → opening credits → 3 acts → cliffhanger → end card.
   - Ep 2+: "previously on" recap → cold open → title card → 3 acts → cliffhanger → end card.
5. **Share**: home feed, likes, emoji reactions, comments, and "continue the story" sequel pitches (the Director drafts, the creator approves). **All parties must approve**: the Share sheet shows a live "2 of 3 approved" checklist and stays locked until approval is unanimous. The server enforces the same rule for private links and MP4 export.

## Trust rules (enforced server-side)

- **Only approved faces render, ever.** Consent is checked when an episode renders and again on every photo request (`/api/cast/:id/photo`). Uncast or unapproved roles appear as silhouettes.
- **Revocation is immediate.** The photo endpoint returns 403, published episodes are flagged, and share links stop working (410).
- **Episodes stay inside the group by default.** They leave it only with unanimous approval. Anyone can mark themselves not shareable.
- **Per-project audit trail** (shield tab on the project page) covering consent, renders, shares, exports, sequels and revocations.

## Honest v1 scope

- Episodes are **cinematic animatics**, not photorealistic video. Each one is built from procedural matte-painting scene art (per-category palettes and motifs), Ken Burns and parallax motion, character dialogue cards using approved cast photos, device text-to-speech voices, a procedural score with stingers, titles, credits and an end card. Every end card and the "About this episode" sheet say this.
- Scene art comes from a procedural provider, so no image model is called. The provider registry in `server/pipeline/sceneArt.js` is the slot for an image model.
- MP4 export records the animatic in real time (90 s) with MediaRecorder. The file contains picture, score, stingers and burned-in captions. TTS voices are not in the file because browsers can't record system speech voices. The app tells the user this before they export.
- Phone binding is "link texted to the number + last 4 digits". There is no SMS verification backend.

## Architecture

```
server/
  index.js              HTTP API + static PWA + /e/:token share pages (OG poster tags)
  db.js                 JSON-file store (atomic writes)
  consent.js            receipts, likeness, share state, revocation
  director/             interview state machine, Claude + offline engines, originality checks
  pipeline/jobs.js      async render jobs → engine-agnostic episode manifest   ← RENDERER SEAM (server)
  pipeline/timeline.js  exact 90 s timeline
  pipeline/sceneArt.js  scene-art provider registry (procedural v1)
  pipeline/styles.js    per-category visual grammar, music palette, title style
public/
  js/renderer/index.js  createRenderer()                                        ← RENDERER SEAM (client)
  js/renderer/animatic.js, audio.js, tts.js, export.js
  js/screens/*          home, premieres, create, director, project, invite, …
```

**v2 seam:** `pipeline/jobs.js` emits a manifest (timeline + assets). A video-generation model can consume the same manifest and attach `manifest.video`. `createRenderer()` then returns a video renderer with the same interface. No screen changes.

**App Store path:** mobile-first PWA (manifest, icons, safe areas, ≥44pt targets). `capacitor.config.json` points at `public/`. Set `<meta name="pp-api-base">` to the hosted API when wrapping with Capacitor. Native Android is covered by the same path.

## Verify

```bash
npm test                                   # unit: 90 s timelines for all 6 categories, guardrails, interview
BASE=http://localhost:8787 npm run audit:e2e   # full loop on a 390×844 iPhone viewport (needs Chromium)
```

The audit drives two devices (creator and friend) plus a public viewer through the full loop: create project → Director questions → scripts → consent receipt → 90-second render → playback → share approval → MP4 export (checked with ffprobe) → sequel → revocation. It also checks for 390px overflow and console errors. It writes screenshots to `docs/screenshots/` and results to `docs/audit-results.json`.
