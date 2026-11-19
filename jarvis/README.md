# JARVIS

A voice-first second brain with a 3D Workshop. It runs from Claude Code and uses the `claude` CLI on the
same machine as its brain. The Claude Code skill (`/jarvis`) expects this folder at
`~/workspace/jarvis-clone/reed-run/`; a symlink works.

```
python3 jarvis.py serve              # panel at http://127.0.0.1:8765/
python3 jarvis.py galaxy             # brain map of ~/workspace (names only, secret-looking files skipped)
python3 jarvis.py build "an arc reactor"
python3 jarvis.py ask "make the reactor ring red"
python3 jarvis.py ask "what is the core?"
python3 jarvis.py explode | assemble | undo
python3 jarvis.py image plan.png "floor plan"
python3 jarvis.py turn memo.txt      # audio needs a local `whisper`; text memos always work
python3 jarvis.py say "Good evening, sir."
python3 jarvis.py brain status|opus|fable
python3 jarvis.py selftest           # 12 checks, runs offline in a temp folder
```

**Panel:** brain map (3D star map of your files, hover for names), the Workshop (click a part for its
description, plus explode, assemble, undo, floor plan to 3D and save picture), and the JARVIS chat with mic input
(the browser's speech recognition only listens; JARVIS's voice is always rendered on the server).

**Brain:** `claude -p --model opus`. If the CLI is missing or fails, JARVIS falls back to offline rules
(built-in templates, colour, size and remove edits, part questions, explode, assemble and undo). Floor plans are traced offline
with Pillow; other images need the brain.

**Voice:** set `voice.voice_id` in `settings.json` and put the key in the `ELEVENLABS_API_KEY` environment
variable, or install `espeak-ng` for a free local voice. With neither, replies show as text and say so.
The voice is never claimed as spoken when it wasn't.

**Guardrails:** anything that would send, post, publish, pay or sign up is refused with an offer to draft it.
Fable stays locked until `brain.allow_fable` is true and `brain.fable_model` is set, and JARVIS never flips
that itself. The paid photoreal render is off.

## The video's demos, by voice or typed in the panel

| Say | What happens |
|---|---|
| "Jarvis, switch your brain to Fable 5.2" | Switches only if you've unlocked Fable in settings.json; otherwise says it's locked |
| "Jarvis, go ahead and build yourself a body" | Builds JARVIS's own body: emerald reactor, aluminium, soft black, logic board, heat sink |
| "Change the reactor housing to red" | Recolours that part |
| "Pull this thing apart" / "Put it back together" | Exploded view with labels / reassembled |
| "What is the main logic board?" | Describes the part |
| "Jarvis, open the workshop" | Clears the bench for a picture, a screen share or a description |
| Floor plan → 3D (button) | The brain reads the plan and names every room, with a see-through roof; offline, it traces the walls |
| "Remove the stairs", "make the living room bigger", "add flowers and a palm by the pool" | The brain edits the model |
| "Render it" | Finished miniature on a plinth, with shadows; Save picture keeps it |
| Share screen, then "what's on my screen?" or "build what's on my screen" | JARVIS looks at a frame of your shared screen |
| "Take over the screen" | Declined: this seat has no screen-control tool, so JARVIS talks you through it instead |

Parts appear one by one as a build lands, and "Opus is thinking" shows while the brain works.
