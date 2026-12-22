# Pocket Premiere

A short-form episodic movie studio in your pocket. You cast your real friends, and each friend approves their own face by text. You pick a style and talk or type an idea. The AI Director turns it into a series of 90-second animated episodes, which start rendering on their own. The group premieres the episodes, reacts to them and continues the story together. Nothing leaves the group unless everyone in it approves.

The UI follows Instagram patterns 18–20 year olds already know. The **Instagram shell is persistent across the entire app**: the header, the stories row (cast bubbles with pending, approved or revoked rings) and the floating bottom nav. Inside the shell are a home feed, a vertical swipe "Premieres" feed (tap to play/pause, double-tap to like, right-side rail), bottom-sheet comments and share, and Director chats that look like DMs. Pocket Premiere has its own name, wordmark, icon and gold/red "premiere night" palette.

## Run it

```bash
npm install
npm start            # http://localhost:8787
```

| Env var | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | Turns on the **Claude Director** (`claude-opus-5-5`, structured JSON output). Without it, the **Offline Director** writes from built-in templates in all 9 languages, and the app says so. |
| `PP_DIRECTOR_MODEL`, `PP_OFFLINE_DIRECTOR=1` | Override the Director model / force the offline Director. |
| `PP_WHISPER_MODEL`, `PP_WHISPER_MODEL_DIR` | Server speech-to-text for uploaded voice memos and browsers without live speech. The default model is `onnx-community/whisper-base`, downloaded on first use. Alternatively, point `PP_WHISPER_MODEL_DIR` at a local copy. Needs the optional `@huggingface/transformers` dependency and `ffmpeg`. |
| `PP_RENDER_TIMEOUT_MS`, `PP_RENDER_STALL_MS`, `PP_RENDER_STEP_DELAY_MS` | Render watchdog: the overall timeout (default 120 s) and the no-progress stall limit (default 45 s). The third sets pacing between steps. |
| `PORT`, `PP_DATA_DIR`, `PP_PUBLIC_URL` | Server port, data directory (JSON store + files), public base URL for invite and share links. |

`ffmpeg`/`ffprobe` on the server are optional but recommended. They convert MP4 exports to H.264/AAC so they play on iPhones, and decode voice memos for transcription.

## The flow (a stepper inside the shell)

1. **Cast**: invite friends by SMS. The `sms:` composer opens with a prefilled one-tap approval link; inside Instagram's in-app browser, the system share sheet is used instead. The friend sees the exact photo and confirms three things: that it is them, the last 4 digits of the texted number, and that they are 18+. They then add **3–5 more photos**. Every photo's SHA-256 is stored on the consent receipt, and the photos rotate across scenes and exports. Celebrities and public figures are refused.
2. **Style**: Horror, Comedy, Drama, Romance, Thriller or Space Adventure, each with a live animation-art preview.
3. **Idea**: talk or type. Voice works on iPhone through live speech-to-text (Web Speech API), or by recording and server transcription where live speech isn't available. While recording it shows an indicator, a timer and a stop button. If the mic is blocked, it gives specific Safari or Settings guidance and never dead-ends. **In Instagram/TikTok/Facebook in-app browsers** it offers three alternatives: keyboard dictation, uploading a voice memo, or opening in Safari.
4. **Generate**: the Director asks only the questions that matter: setting, twist and pacing. "You decide" and "Generate now" are always available, and a thin idea gets a follow-up instead of a script. It then writes the bible and per-episode scripts with the cast as the main characters. **Rendering starts automatically** the moment the script exists. A persistent progress banner in the shell shows the step, the episode and the queue. Failures show the reason and a Retry button, and a real watchdog timeout prevents an endless spinner.
5. **Premiere**: an exact 90-second animatic per episode.
   - Ep 1: cold open → title → opening credits → 3 acts → cliffhanger → end card.
   - Ep 2+: "previously on" → cold open → title → 3 acts → cliffhanger → end card.
6. **Share**: shows a live "2 of 3 approved" checklist per episode. Share stays locked until approval is unanimous, and the server enforces the same rule for links and MP4 export.

**Vibe directing.** After the script exists, you refine it by talking to the Director, for example "make the lighthouse scene scarier", "give Maya more lines", "set it in a ski lodge", "rename Alex to Sam", "make it 3 episodes", or "add a twist". Each instruction is an **in-place edit** of the matching scenes. Titles, characters and the rest of the series stay consistent; only "new take" rebuilds. Changed episodes re-render automatically. Copyrighted worlds are refused with an original alternative.

## Scene swap (tool)

`tools/scene-swap` edits a real clip on a timeline (swap the person, voice, wall, objects or location) and lays the result out above the original footage, 1080×1920. It uses the HappyWan (Wan 4.0) `video-edit` model through WaveSpeed. It is a separate command-line tool and does not go through the app's consent flow, so only use footage of adults who agreed to it.

```bash
# Preview the prompt and estimated price (free, nothing is uploaded)
node tools/scene-swap/index.mjs --video clip.mp4 --plan tools/scene-swap/plan.example.json
# Run it (paid)
WAVESPEED_API_KEY=... node tools/scene-swap/index.mjs --video clip.mp4 --plan my-plan.json --out swap.mp4 --yes
```

Needs `ffmpeg` with `drawtext`. Clips must be 2–45 seconds; longer ones are cut to the first 45. `--resume <id>` collects an edit that was already paid for, and `--edited ai.mp4` builds the split screen from a video edited elsewhere.

## Languages

English, Español, Français, Deutsch, Português, 日本語, 한국어, 普通话 (Mandarin), 粵語 (Cantonese). Pick the language at onboarding or from the header. The choice applies to the UI, the Director's questions and writing, scripts and dialogue, on-screen titles and credits, text-to-speech voices (per-language BCP-47, with Cantonese as `zh-HK`) and voice transcription.

- UI strings: `i18n/keys.json` holds the English source and `i18n/<lang>.txt` the translations. `npm run i18n` builds `public/js/i18n/*.js`, validates placeholders and checks coverage.
- Director packs: `server/director/lang/<lang>.js` (shape-validated in `test/unit/langpacks.test.js`).

## Trust rules (enforced server-side)

- **Only approved faces render, ever.** Consent is checked at render time, at manifest read time, and on every photo request (`no-store`, so revocation can't be served from a cache). Roles without an approved person render as silhouettes or original characters.
- **Revocation is immediate.** Photos return 403, published episodes are flagged, share links die (410), and the role is recast as an original character.
- **Episodes stay in the group by default** and leave it only with unanimous approval.
- **A per-project audit trail** covers consent, photos, renders, shares, exports, sequels, revocation and recasts.
- 18+ only; original ideas only.

## Scope: what's real vs. the v2 seam

- Episodes are **animatics in a stylized animation-art look, never photorealistic**. Scene art is procedural: cel-banded skies, outlined, rim-lit shapes and toon clouds, delivered as 3 parallax layers (bg/mid/fg) and chosen from multilingual motif detection. Each animatic adds dialogue cards with approved photos, device TTS, a procedural score, titles, credits and an end card. The "About this episode" sheet and the end card both say this.
- **Renderer seam:** `server/pipeline/jobs.js` emits an engine-agnostic manifest, and `public/js/renderer/index.js` `createRenderer()` consumes it. An image model plugs into `server/pipeline/sceneArt.js`; a video model attaches `manifest.video` and returns a video renderer with the same interface.
- MP4 export records the animatic in real time and contains the picture, score, stingers and burned-in captions. It does not contain TTS voices, because browsers can't record system speech; the app says so before export.
- Phone binding means "link texted to the number + last 4 digits". There is no SMS verification backend.

## Architecture

```
server/
  index.js              HTTP API + static PWA + /e/:token share pages
  consent.js            receipts (multi-photo), likeness, share state, revocation
  transcribe.js         optional Whisper STT (ffmpeg → 16 kHz → transformers.js)
  director/             interview, Claude + offline engines, in-place revisions, lang packs
  pipeline/jobs.js      auto render queue + watchdog → episode manifest   ← RENDERER SEAM (server)
  pipeline/sceneArt.js  animation-art layers (procedural)                ← image-model slot
public/js/
  app.js                persistent shell (header, stories, render banner, nav) + router
  screens/wizard.js     Cast → Style → Idea steps; stepper.js
  voice.js              live STT / record+transcribe / in-app-browser fallbacks
  renderer/             createRenderer() ← RENDERER SEAM (client), animatic, tts, export
  i18n.js, i18n/*.js    9 UI languages
```

**App Store path:** a mobile-first PWA with ≥44pt targets, safe areas and no overflow at 390px. `capacitor.config.json` wraps `public/`; set `<meta name="pp-api-base">` to the hosted API.

## Verify

```bash
npm test                                        # unit: 9 languages × 6 styles, exact 90 s timelines, in-place edits, guardrails
BASE=http://localhost:8787 npm run audit:e2e    # full loop on a 390×844 iPhone viewport (QUICK=1 skips MP4 export)
```

The audit drives a creator, a friend, a Japanese-language creator and a public viewer through the whole flow. It also starts its own short-timeout server to prove that renders time out.

**Main flow**
- persistent shell on every screen
- Cast → consent with 4 photos
- Style → Idea (mic guidance)
- Director questions → bible → automatic render

**Checks on the result**
- exact 90 s timeline
- rotated photos
- parallax animation-art layers
- vibe-directing edits (scene-targeted, more lines)
- playback

**Sharing and after**
- share locked → unanimous → public link
- MP4 export (H.264/AAC via ffprobe)
- sequel
- revocation and recast

**Language and environment**
- all 9 onboarding languages
- a full Japanese episode
- Instagram webview fallbacks
- render timeout with retry

Results are written to `docs/audit-results.json` and screenshots to `docs/screenshots/`.
