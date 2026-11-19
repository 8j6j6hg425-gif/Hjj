#!/usr/bin/env python3
"""JARVIS: a voice-first second brain with a 3D Workshop, run from Claude Code.

Commands (run from this folder):
  serve                     panel at http://127.0.0.1:8765/ (brain map, JARVIS panel, Workshop)
  galaxy                    rebuild the brain map (data/galaxy.json, names only)
  turn <audio-or-txt>       answer a voice memo
  build "<description>"     build a 3D object
  image <file> "<kind>"     floor plan / sketch / product photo -> 3D
  ask "<instruction>"       change the object, or ask about a part
  explode | assemble | undo
  say "<text>"              speak a line in the configured voice
  brain opus|fable|status   switch brain (Fable stays locked unless settings allow it)
  selftest                  prove it all works

Python standard library only (Pillow is used for floor plans when present).
The brain is the `claude` CLI on this seat; without it JARVIS falls back to offline rules.
"""
import copy
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
PANEL = HERE / "panel"


def data_dir() -> Path:
    d = Path(os.environ.get("JARVIS_DATA", HERE / "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def settings_path() -> Path:
    return Path(os.environ.get("JARVIS_SETTINGS", HERE / "settings.json"))


def load_settings() -> dict:
    return json.loads(settings_path().read_text())


def save_settings(s: dict) -> None:
    settings_path().write_text(json.dumps(s, indent=2) + "\n")


def read_json(p: Path, default):
    try:
        return json.loads(p.read_text())
    except (OSError, ValueError):
        return default


def write_json(p: Path, obj) -> None:
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=1))
    tmp.replace(p)


# --------------------------------------------------------------------------- guardrails
OUTBOUND = re.compile(
    r"\b(send|post|publish|submit|e-?mail|tweet|go live|deploy|upload|pay|purchase|buy|"
    r"sign ?up|subscribe|phone|ring up|call (him|her|them|the|my))\b", re.I)


def guardrail_check(text: str):
    """Return a refusal line if the request would act outside this machine."""
    if OUTBOUND.search(text or ""):
        return ("I can draft that, sir, but I won't send, post, publish or pay for anything "
                "outside this machine. It needs your explicit approval of the exact content "
                "and recipients first. Shall I write the draft?")
    return None


SECRET_NAME = re.compile(r"(^\.env|secret|token|credential|passw|private[_-]?key|\.pem$|\.key$|id_rsa|"
                         r"\.p12$|\.pfx$|apikey|api_key)", re.I)


# --------------------------------------------------------------------------- voice
def to_speech(text: str) -> str:
    t = re.sub(r"```.*?```", " ", text, flags=re.S)
    t = re.sub(r"[`*_#>|\[\]]", "", t)
    t = re.sub(r"\(https?://[^)]+\)", "", t)
    t = re.sub(r"https?://\S+", "a link", t)
    return re.sub(r"\s+", " ", t).strip()


def say(text: str) -> dict:
    """Render `text` in the configured voice. Never claims success it didn't get."""
    s = load_settings()["voice"]
    speech = to_speech(text)
    vdir = data_dir() / "voice"
    vdir.mkdir(exist_ok=True)
    key = os.environ.get(s.get("api_key_env", "ELEVENLABS_API_KEY"), "")
    engine = s.get("engine", "auto")
    errors = []
    if engine in ("auto", "elevenlabs") and key and s.get("voice_id"):
        try:
            import urllib.request
            req = urllib.request.Request(
                f"https://api.elevenlabs.io/v1/text-to-speech/{s['voice_id']}",
                data=json.dumps({"text": speech, "model_id": "eleven_multilingual_v2"}).encode(),
                headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg"})
            out = vdir / "last.mp3"
            out.write_bytes(urllib.request.urlopen(req, timeout=60).read())
            return _voice_done(out, speech, "elevenlabs")
        except Exception as e:  # noqa: BLE001
            errors.append(f"cloud voice failed ({e.__class__.__name__})")
    if engine in ("auto", "local"):
        exe = shutil.which("espeak-ng") or shutil.which("espeak")
        if exe:
            out = vdir / "last.wav"
            r = subprocess.run([exe, "-v", s.get("local_voice", "en-gb"), "-s", "160", "-p", "35",
                                "-w", str(out), speech], capture_output=True)
            if r.returncode == 0 and out.exists():
                return _voice_done(out, speech, Path(exe).name)
            errors.append("local voice failed")
    if not errors:
        errors.append("no voice engine configured (set voice.voice_id plus a key, or install espeak-ng)")
    write_json(vdir / "meta.json", {"ts": time.time(), "text": speech, "file": None, "ok": False})
    return {"ok": False, "reason": "; ".join(errors)}


def _voice_done(out: Path, speech: str, engine: str) -> dict:
    write_json(out.parent / "meta.json", {"ts": time.time(), "text": speech, "file": out.name,
                                          "ok": True, "engine": engine})
    return {"ok": True, "file": str(out), "engine": engine}


def speak_and_print(reply: str) -> None:
    print(reply)
    v = say(reply)
    print(f"[voice] spoken via {v['engine']}" if v["ok"] else f"[voice] NOT spoken: {v['reason']}")


# --------------------------------------------------------------------------- brain
PERSONA = ("You are JARVIS, a composed British butler AI who calls the user 'sir', with dry, light wit. "
           "Answer in one to three short sentences of plain speech: no Markdown, numbers written as said. "
           "Never send, post, publish or pay for anything; never reveal credentials or prices.")


def brain_model() -> str:
    b = load_settings()["brain"]
    if b.get("current") == "fable" and b.get("allow_fable") and b.get("fable_model"):
        return b["fable_model"]
    return b.get("opus_model", "opus")


def brain_available() -> bool:
    return bool(shutil.which("claude")) and os.environ.get("JARVIS_OFFLINE") != "1"


BUSY = {"n": 0}


def brain(prompt: str, tools: str = "") -> str:
    if not brain_available():
        raise RuntimeError("brain offline")
    BUSY["n"] += 1
    try:
        return _brain(prompt, tools)
    finally:
        BUSY["n"] -= 1


def _brain(prompt: str, tools: str) -> str:
    cmd = ["claude", "-p", "--model", brain_model()]
    if tools:
        cmd += ["--allowedTools", tools]
    r = subprocess.run(cmd, input=prompt, capture_output=True, text=True, cwd=str(data_dir()),
                       timeout=load_settings()["brain"].get("timeout_seconds", 180))
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip()[:300] or "brain error")
    return r.stdout.strip()


def extract_json(text: str):
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no JSON in brain reply")
    return json.loads(m.group(0))


# --------------------------------------------------------------------------- workshop model
SHAPES = {"box", "cylinder", "sphere", "torus", "cone"}
COLORS = {
    "red": "#d93a3a", "crimson": "#b0182b", "orange": "#f08a24", "gold": "#d4a531", "yellow": "#f2d335",
    "green": "#3fae5a", "lime": "#9be15d", "teal": "#1fa5a0", "cyan": "#38d6f5", "blue": "#2f6fe0",
    "navy": "#1d2f6f", "purple": "#8a4fe0", "violet": "#a46bf2", "pink": "#ef6fb0", "magenta": "#d43fb8",
    "white": "#f2f2f2", "silver": "#c0c6cc", "grey": "#8a8f96", "gray": "#8a8f96", "black": "#1a1a1e",
    "brown": "#7a4a2a", "bronze": "#9c6b3a", "copper": "#b8642f", "chrome": "#dfe4ea", "glass": "#a8d8ff",
}


def part(pid, name, shape, pos, size, color, desc, rot=(0, 0, 0)):
    return {"id": pid, "name": name, "shape": shape, "pos": list(pos), "size": list(size),
            "rot": list(rot), "color": color, "desc": desc}


def finalize(obj: dict) -> dict:
    """Validate parts and compute explode vectors away from the centroid."""
    parts = [p for p in obj.get("parts", []) if p.get("shape") in SHAPES][:200]
    if not parts:
        raise ValueError("object has no valid parts")
    for i, p in enumerate(parts):
        p.setdefault("id", f"p{i}")
        p.setdefault("name", f"part {i + 1}")
        p.setdefault("rot", [0, 0, 0])
        p.setdefault("color", "#c0c6cc")
        p.setdefault("desc", "")
        p["opacity"] = min(1.0, max(0.05, float(p.get("opacity", 1.0))))
        p["pos"] = [float(v) for v in (list(p.get("pos", [0, 0, 0])) + [0, 0, 0])[:3]]
        p["size"] = [max(0.01, float(v)) for v in (list(p.get("size", [1, 1, 1])) + [1, 1, 1])[:3]]
    c = [sum(p["pos"][k] for p in parts) / len(parts) for k in range(3)]
    radius = max(math.dist(p["pos"], c) + max(p["size"]) for p in parts)
    for i, p in enumerate(parts):
        d = [p["pos"][k] - c[k] for k in range(3)]
        n = math.sqrt(sum(v * v for v in d))
        if n < 1e-3:
            a = i * 2.39996
            d, n = [math.cos(a), 0.6, math.sin(a)], 1.0
        p["explode"] = [round(d[k] / n * radius * (0.45 + 0.1 * (i % 3)), 3) for k in range(3)]
    obj["parts"] = parts
    obj.setdefault("name", "object")
    obj["exploded"] = bool(obj.get("exploded", False))
    return obj


def offline_build(desc: str) -> dict:
    d = desc.lower()
    if "reactor" in d or "arc" in d:
        parts = [part("core", "core", "sphere", (0, 0, 0), (0.45, 0.45, 0.45), COLORS["cyan"],
                      "The glowing palladium core that powers the reactor."),
                 part("ring", "reactor ring", "torus", (0, 0, 0), (1.2, 0.12, 0.12), COLORS["silver"],
                      "The outer containment ring that holds the magnetic field.", (90, 0, 0)),
                 part("inner", "inner ring", "torus", (0, 0, 0.05), (0.75, 0.06, 0.06), COLORS["chrome"],
                      "The inner ring that focuses energy into the core.", (90, 0, 0)),
                 part("housing", "housing", "cylinder", (0, 0, -0.25), (1.35, 0.2, 1.35), COLORS["grey"],
                      "The steel housing that seats the reactor in the chest plate.", (90, 0, 0))]
        for i in range(10):
            a = i / 10 * math.tau
            parts.append(part(f"coil{i}", f"coil {i + 1}", "box", (math.cos(a) * 0.95, math.sin(a) * 0.95, 0.05),
                              (0.18, 0.28, 0.12), COLORS["copper"], "A copper induction coil wrapped around the ring.",
                              (0, 0, math.degrees(a))))
        return {"name": "arc reactor", "parts": parts}
    if re.search(r"\b(yourself|your own|body|robot|android)\b", d):
        A, K, E = "#c9ced4", "#1d1f23", "#2fd08a"
        return {"name": "JARVIS body", "parts": [
            part("foot", "aluminium foot", "cylinder", (0, 0.1, 0), (0.9, 0.2, 0.9), A, "The aluminium foot that keeps me upright, sir."),
            part("pillar", "lower column", "cylinder", (0, 0.65, 0), (0.35, 0.9, 0.35), K, "Soft black column carrying power up from the base."),
            part("waist", "waist ring", "torus", (0, 1.15, 0), (0.55, 0.06, 0.06), A, "A brushed ring at the waist.", (90, 0, 0)),
            part("housing", "reactor housing", "cylinder", (0, 1.75, 0), (0.75, 1.0, 0.75), A, "Anodised aluminium housing around the reactor."),
            part("reactor", "reactor core", "sphere", (0, 1.75, 0.62), (0.22, 0.22, 0.22), E, "The emerald reactor. My heart, if you'll forgive the sentiment."),
            part("ring", "reactor ring", "torus", (0, 1.75, 0.66), (0.32, 0.05, 0.05), E, "The ring of light around the reactor core."),
            part("board", "main logic board", "cylinder", (0, 2.35, 0), (0.6, 0.06, 0.6), "#1f7a3a", "The green disc mid-stack, beneath the heat sink: processor at the centre, capacitors around it. My brain, essentially."),
            part("sink", "heat sink", "box", (0, 2.55, 0), (0.7, 0.3, 0.7), "#3b3f45", "Graphite fins above the board drawing heat off the processor. Necessary: I think rather hard, and there's no fan."),
            part("neck", "neck", "cylinder", (0, 2.85, 0), (0.18, 0.3, 0.18), K, "A soft black neck joint."),
            part("head", "head", "sphere", (0, 3.3, 0), (0.45, 0.45, 0.45), K, "The head shell, soft black."),
            part("visor", "visor", "box", (0, 3.35, 0.38), (0.6, 0.12, 0.08), E, "The emerald visor I see you through."),
            part("cap", "top cap", "cylinder", (0, 3.78, 0), (0.25, 0.08, 0.25), A, "The top cap. From base to top cap, that's all of me."),
            part("armL", "left arm", "cylinder", (-0.95, 1.9, 0), (0.12, 1.1, 0.12), A, "Left arm.", (0, 0, 15)),
            part("armR", "right arm", "cylinder", (0.95, 1.9, 0), (0.12, 1.1, 0.12), A, "Right arm.", (0, 0, -15))]}
    if "rocket" in d or "spaceship" in d:
        parts = [part("body", "fuselage", "cylinder", (0, 1.5, 0), (0.5, 3, 0.5), COLORS["white"], "The main body that carries fuel and payload."),
                 part("nose", "nose cone", "cone", (0, 3.4, 0), (0.5, 0.8, 0.5), COLORS["red"], "Cuts through the air on the way up."),
                 part("engine", "engine bell", "cone", (0, -0.2, 0), (0.45, 0.6, 0.45), COLORS["grey"], "Shapes the exhaust for thrust.", (180, 0, 0))]
        for i in range(4):
            a = i / 4 * math.tau
            parts.append(part(f"fin{i}", f"fin {i + 1}", "box", (math.cos(a) * 0.6, 0.4, math.sin(a) * 0.6), (0.05, 0.8, 0.5),
                              COLORS["red"], "A stabiliser fin.", (0, -math.degrees(a), 0)))
        return {"name": "rocket", "parts": parts}
    if "chair" in d:
        parts = [part("seat", "seat", "box", (0, 1, 0), (1.2, 0.12, 1.2), COLORS["brown"], "Where one sits, sir."),
                 part("back", "backrest", "box", (0, 1.75, -0.55), (1.2, 1.4, 0.1), COLORS["brown"], "Supports the back.")]
        for i, (x, z) in enumerate([(-.5, -.5), (.5, -.5), (-.5, .5), (.5, .5)]):
            parts.append(part(f"leg{i}", f"leg {i + 1}", "cylinder", (x, 0.5, z), (0.08, 1, 0.08), COLORS["brown"], "A leg."))
        return {"name": "chair", "parts": parts}
    if "house" in d or "cabin" in d or "home" in d:
        return {"name": "house", "parts": [
            part("floor", "floor slab", "box", (0, 0.05, 0), (4, 0.1, 3), COLORS["grey"], "The concrete slab."),
            part("walls", "walls", "box", (0, 1.1, 0), (3.8, 2, 2.8), "#e8dcc4", "The four exterior walls."),
            part("roof", "roof", "cone", (0, 2.9, 0), (3.2, 1.6, 3.2), COLORS["crimson"], "The roof, sir. Keeps the rain out.", (0, 45, 0)),
            part("door", "front door", "box", (0, 0.9, 1.42), (0.7, 1.6, 0.06), COLORS["brown"], "The front door."),
            part("chimney", "chimney", "box", (1, 3, -0.5), (0.35, 1, 0.35), COLORS["brown"], "Lets the smoke out.")]}
    if "table" in d or "desk" in d:
        parts = [part("top", "tabletop", "box", (0, 1.5, 0), (3, 0.12, 1.6), COLORS["brown"], "The work surface.")]
        for i, (x, z) in enumerate([(-1.35, -.65), (1.35, -.65), (-1.35, .65), (1.35, .65)]):
            parts.append(part(f"leg{i}", f"leg {i + 1}", "box", (x, 0.72, z), (0.12, 1.45, 0.12), COLORS["black"], "A leg."))
        return {"name": "table", "parts": parts}
    color = next((v for k, v in COLORS.items() if k in d), COLORS["silver"])
    return {"name": desc.strip()[:40] or "prototype", "parts": [
        part("base", "base", "cylinder", (0, 0.15, 0), (1.4, 0.3, 1.4), COLORS["grey"], "The base."),
        part("body", "body", "box", (0, 1.0, 0), (1, 1.4, 1), color, "The main body."),
        part("top", "top", "sphere", (0, 2.0, 0), (0.5, 0.5, 0.5), COLORS["cyan"], "The top sensor dome.")]}


BUILD_PROMPT = """Design a 3D object for a Three.js workshop from this description: "{desc}".
Return ONLY JSON: {{"name": str, "parts": [{{"id": str, "name": str, "shape": "box|cylinder|sphere|torus|cone",
"pos": [x,y,z], "size": [a,b,c], "rot": [degX,degY,degZ], "color": "#rrggbb", "desc": "one sentence",
"opacity": 1}}]}}
Size meaning: box=[w,h,d]; cylinder/cone=[radius,height,radius]; sphere=[r,r,r]; torus=[radius,tube,tube].
Y is up, units are roughly metres, object ~2-4 units across, centred on the origin. 6 to 40 parts, each
a real, separately named component (so it can be exploded and questioned)."""


# --------------------------------------------------------------------------- state
def state_path() -> Path:
    return data_dir() / "workshop.json"


def load_obj():
    return read_json(state_path(), None)


def save_obj(obj, push=True) -> None:
    if push:
        hist = read_json(data_dir() / "history.json", [])
        cur = load_obj()
        if cur is not None:
            hist.append(cur)
        write_json(data_dir() / "history.json", hist[-30:])
    write_json(state_path(), obj)


def log_turn(who: str, text: str) -> None:
    p = data_dir() / "chat.json"
    chat = read_json(p, [])
    chat.append({"who": who, "text": text, "ts": time.time()})
    write_json(p, chat[-100:])


def cmd_build(desc: str, speak=True) -> str:
    refusal = guardrail_check(desc)
    if refusal:
        return _reply(refusal, speak)
    source = "offline rules"
    try:
        brief = desc
        if re.search(r"\b(yourself|your own body|your body)\b", desc, re.I):
            brief = ("a body for JARVIS himself, a refined AI butler: emerald reactor, aluminium housing and foot, "
                     "soft black parts, a main logic board under a heat sink, a top cap")
        obj = finalize(extract_json(brain(BUILD_PROMPT.format(desc=brief.replace('"', "'")))))
        source = "the brain"
    except Exception:  # noqa: BLE001 - any brain failure falls back to offline rules
        obj = finalize(offline_build(desc))
    obj["source"] = source
    save_obj(obj)
    names = ", ".join(p["name"] for p in obj["parts"][:4])
    return _reply(f"The {obj['name']} is on the bench, sir: {len(obj['parts'])} parts, including {names}. "
                  f"Shall I pull it apart for you?", speak)


def _reply(text: str, speak: bool) -> str:
    log_turn("jarvis", text)
    if speak:
        v = say(text)
        text_out = text + ("" if v["ok"] else f"\n[voice] NOT spoken: {v['reason']}")
        return text_out
    return text


def find_part(obj, phrase: str):
    words = set(re.findall(r"[a-z0-9]+", phrase.lower())) - {"the", "a", "an", "of", "that", "this"}
    best, score = None, 0
    for p in obj["parts"]:
        pw = set(re.findall(r"[a-z0-9]+", p["name"].lower()))
        s = len(words & pw) + (2 if p["name"].lower() in phrase.lower() else 0)
        if s > score:
            best, score = p, s
    return best


def cmd_set_exploded(flag: bool, speak=True) -> str:
    obj = load_obj()
    if not obj:
        return _reply("The bench is empty, sir. Shall I build something?", speak)
    if obj["exploded"] == flag:
        return _reply(f"It's already {'apart' if flag else 'assembled'}, sir.", speak)
    obj["exploded"] = flag
    save_obj(obj)
    return _reply("Pulled apart, sir. Ask me about any part." if flag else
                  "Reassembled, sir. Shall I change anything?", speak)


def cmd_undo(speak=True) -> str:
    hist = read_json(data_dir() / "history.json", [])
    if not hist:
        return _reply("Nothing to undo, sir.", speak)
    save_obj(hist.pop(), push=False)
    write_json(data_dir() / "history.json", hist)
    return _reply("Undone, sir. Anything else?", speak)


def cmd_ask(text: str, speak=True) -> str:
    log_turn("you", text)
    refusal = guardrail_check(text)
    if refusal:
        return _reply(refusal, speak)
    t = text.lower().strip().rstrip("?.!")
    if re.search(r"\b(explode|(pull|take|break) (it |this |this thing |that |everything |yourself )?apart)\b", t):
        return cmd_set_exploded(True, speak)
    if re.search(r"\b(assemble|put (it |this |yourself |everything )?back|reassemble)\b", t):
        return cmd_set_exploded(False, speak)
    if re.fullmatch(r"(jarvis,? )?undo( that)?", t):
        return cmd_undo(speak)
    obj = load_obj()
    if obj:
        m = re.search(r"(?:what(?:'s| is)|tell me about|describe)\s+(?:the\s+)?(.+)", t)
        if m:
            p = find_part(obj, m.group(1))
            if p:
                return _reply(f"That's the {p['name']}, sir. {p['desc']}".strip(), speak)
        color = next((c for c in COLORS if re.search(rf"\b{c}\b", t)), None)
        if color and re.search(r"\b(make|paint|turn|colou?r|change)\b", t):
            target = re.sub(rf"\b({color}|make|paint|turn|colou?r|change|the|it|to|jarvis)\b", " ", t)
            p = find_part(obj, target)
            obj2 = copy.deepcopy(obj)
            hit = [q for q in obj2["parts"] if p and q["id"] == p["id"]] or obj2["parts"]
            for q in hit:
                q["color"] = COLORS[color]
            save_obj(obj2)
            what = f"the {p['name']}" if p else "the whole piece"
            return _reply(f"Done, sir: {what} is now {color}. Anything else?", speak)
        m = re.search(r"\b(bigger|larger|smaller|shrink|grow)\b", t)
        if m:
            k = 1.25 if m.group(1) in ("bigger", "larger", "grow") else 0.8
            p = find_part(obj, re.sub(r"\b(make|the|bigger|larger|smaller|shrink|grow|it)\b", " ", t))
            obj2 = copy.deepcopy(obj)
            for q in obj2["parts"]:
                if p is None or q["id"] == p["id"]:
                    q["size"] = [v * k for v in q["size"]]
                    if p is None:
                        q["pos"] = [v * k for v in q["pos"]]
            save_obj(finalize(obj2))
            return _reply(f"Resized, sir. The {p['name'] if p else obj['name']} is now {m.group(1)}.", speak)
        m = re.search(r"\b(remove|delete|take off)\s+(?:the\s+)?(.+)", t)
        if m:
            p = find_part(obj, m.group(2))
            if p and len(obj["parts"]) > 1:
                obj2 = copy.deepcopy(obj)
                obj2["parts"] = [q for q in obj2["parts"] if q["id"] != p["id"]]
                save_obj(finalize(obj2))
                return _reply(f"The {p['name']} is off, sir. Say undo if you miss it.", speak)
    # Anything else goes to the brain, with the bench as context.
    try:
        ctx = json.dumps({k: obj[k] for k in ("name", "parts", "exploded")}) if obj else "none"
        out = brain(f"{PERSONA}\nThe Workshop bench currently holds (JSON): {ctx}\n"
                    f"Sir says: \"{text}\"\nIf this asks to change the object, return ONLY JSON "
                    f"{{\"reply\": str, \"object\": <full modified object with the same schema>}}; otherwise "
                    f"return ONLY JSON {{\"reply\": str, \"object\": null}}.")
        res = extract_json(out)
        if res.get("object"):
            new = finalize(res["object"])
            new["source"] = "the brain"
            save_obj(new)
        return _reply(res.get("reply") or "Done, sir.", speak)
    except Exception:  # noqa: BLE001
        return _reply("I'm afraid that one needs my brain, sir, and it isn't answering. I can change colours, "
                      "resize, remove parts, explode, assemble or undo offline.", speak)


def cmd_workshop(speak=True) -> str:
    write_json(state_path(), None)
    return _reply("The bench is yours, sir. Drop a picture on it or share your screen and tell me to build it.", speak)


def cmd_render(speak=True) -> str:
    obj = load_obj()
    if not obj:
        return _reply("Nothing on the bench to render, sir.", speak)
    obj["render_ts"] = time.time()
    save_obj(obj, push=False)
    note = "" if load_settings()["render"].get("photoreal_enabled") else \
        " The photoreal pass needs a paid image service, so it's off; this is the live model, finished."
    return _reply("Rendering it, sir. And the finished miniature." + note, speak)


def route(text: str, speak=True) -> str:
    t = re.sub(r"^(hey\s+)?j[ae]rvis[,.!]?\s*", "", text.strip(), flags=re.I)
    low = t.lower()
    m = re.search(r"switch (?:your )?brain to (?:claude )?(opus|fable)", low)
    if m:
        log_turn("you", text)
        return _reply(cmd_brain(m.group(1)), speak)
    if re.search(r"\bopen (the )?workshop\b", low):
        log_turn("you", text)
        return cmd_workshop(speak)
    if re.search(r"\brender\b", low):
        log_turn("you", text)
        return cmd_render(speak)
    if re.search(r"take over (the |my )?screen|click (around|for me)|drive (the|my) screen", low):
        log_turn("you", text)
        return _reply("I can see a shared screen, sir, but this seat has no screen-control tool, so I can't take "
                      "it over. I'll talk you through each click instead, and I'd stop at any publish button regardless.", speak)
    if re.match(r"(please\s+)?(go ahead and\s+)?(build|create|design|make me|make a|model)\b", t, re.I):
        log_turn("you", text)
        desc = re.sub(r"^(please\s+)?(go ahead and\s+)?(build|create|design|make me|make a|model)\s*(me\s+)?(an?\s+)?", "", t, flags=re.I)
        return cmd_build(desc or t, speak)
    return cmd_ask(t or text, speak)


# --------------------------------------------------------------------------- image -> 3D
def floorplan_to_object(path: str) -> dict:
    from PIL import Image, ImageFilter  # Pillow
    img = Image.open(path).convert("L")
    w, h = img.size
    cells = 48
    scale = cells / max(w, h)
    gw, gh = max(1, round(w * scale)), max(1, round(h * scale))
    k = max(3, int(1 / scale) | 1)          # thicken thin lines so they survive downsampling
    small = img.filter(ImageFilter.MinFilter(min(k, 15))).resize((gw, gh), Image.BOX)
    px = small.load()
    dark = [[px[x, y] < 110 for x in range(gw)] for y in range(gh)]
    world = 8.0 / max(gw, gh)
    parts = [part("floor", "floor slab", "box", (0, -0.05, 0), (gw * world, 0.1, gh * world), "#d9d2c3",
                  "The floor slab, traced from the outline of your plan.")]
    n = 0
    for y in range(gh):          # merge horizontal runs of dark cells into wall segments
        x = 0
        while x < gw:
            if dark[y][x]:
                x0 = x
                while x < gw and dark[y][x]:
                    x += 1
                n += 1
                cx = ((x0 + x) / 2 - gw / 2) * world
                cz = (y + 0.5 - gh / 2) * world
                parts.append(part(f"wall{n}", f"wall {n}", "box", (cx, 0.6, cz), ((x - x0) * world, 1.2, world),
                                  "#f4f1ea", f"Wall segment {n}, traced from the dark lines of the plan."))
            x += 1
    if n == 0:
        raise ValueError("no walls found in the plan")
    return {"name": "floor plan", "parts": parts[:200]}


PLAN_PROMPT = """Read the floor plan image at {path}. Rebuild it in 3D for a Three.js workshop.
Return ONLY JSON in this schema: {{"name": str, "parts": [{{"id": str, "name": str,
"shape": "box|cylinder|sphere|torus|cone", "pos": [x,y,z], "size": [a,b,c], "rot": [degX,degY,degZ],
"color": "#rrggbb", "desc": "one sentence", "opacity": 0.05-1}}]}}
Rules: metres, Y up, plan centred on the origin, ground at y=0. Each room is a thin floor box named after the
room (e.g. "kitchen floor") plus wall boxes 2.7 m tall and 0.15 m thick named "<room> wall <n>". Doors and
windows are thin boxes in the walls. Pool is a blue box at y=-0.2. Add a roof box named "roof" with opacity 0.15
so the inside stays visible. Name every part clearly so it can be changed by voice. 20 to 120 parts.
Also include "summary": one sentence in a British butler's voice naming the rooms and overall size."""


def cmd_image(path: str, kind: str, speak=True) -> str:
    p = Path(path).expanduser().resolve()
    if not p.exists():
        return _reply(f"I can't find that file, sir: {p.name}.", speak)
    obj = None
    summary = ""
    if "floor" in kind.lower() or "plan" in kind.lower():
        try:
            obj = extract_json(brain(PLAN_PROMPT.format(path=p), tools="Read"))
            summary = obj.pop("summary", "")
            obj["source"] = "the brain"
        except Exception:  # noqa: BLE001 - offline: trace the walls instead
            try:
                obj = floorplan_to_object(str(p))
                obj["source"] = "plan tracer"
            except Exception:  # noqa: BLE001
                obj = None
    if obj is None:
        try:
            out = brain(f"Read the image file at {p} (a {kind}). " + BUILD_PROMPT.format(
                desc=f"what is shown in that {kind}"), tools="Read")
            obj = extract_json(out)
            obj["source"] = "the brain"
        except Exception:  # noqa: BLE001
            return _reply(f"I couldn't read that {kind} without my brain, sir. Floor plans I can trace offline.", speak)
    obj = finalize(obj)
    save_obj(obj)
    return _reply((summary + " " if summary else f"Raising your {kind}, sir: {len(obj['parts'])} pieces. ")
                  + "Say pull it apart, or shall I change something?", speak)


# --------------------------------------------------------------------------- voice memo
def cmd_turn(path: str, speak=True) -> str:
    p = Path(path).expanduser()
    if p.suffix.lower() in (".txt", ".md"):
        text = p.read_text().strip()
    elif shutil.which("whisper"):
        subprocess.run(["whisper", str(p), "--model", "base", "--output_format", "txt",
                        "--output_dir", str(data_dir())], capture_output=True)
        text = (data_dir() / (p.stem + ".txt")).read_text().strip()
    else:
        return _reply("I can't hear audio files on this machine yet, sir: no speech-to-text engine is installed. "
                      "Use the panel's microphone, or give me the memo as text.", speak)
    print(f"[heard] {text}")
    return route(text, speak)


# --------------------------------------------------------------------------- galaxy
def build_galaxy(root=None) -> dict:
    s = load_settings()["galaxy"]
    root = Path(root or s["root"]).expanduser()
    nodes, links = [], []
    limit = s.get("max_nodes", 3000)
    if not root.exists():
        g = {"root": str(root), "nodes": [], "links": [], "note": "root folder not found"}
        write_json(data_dir() / "galaxy.json", g)
        return g
    folder_ids = {}
    for dirpath, dirnames, filenames in os.walk(root, followlinks=True):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and d not in
                             ("node_modules", "__pycache__", "venv", ".venv", "dist", "build", "vendor"))
        rel = os.path.relpath(dirpath, root)
        depth = 0 if rel == "." else rel.count(os.sep) + 1
        fid = f"d:{rel}"
        folder_ids[rel] = fid
        nodes.append({"id": fid, "name": root.name if rel == "." else os.path.basename(dirpath),
                      "type": "folder", "depth": depth})
        if rel != ".":
            links.append([folder_ids.get(os.path.dirname(rel) or ".", "d:."), fid])
        for f in sorted(filenames):
            if f.startswith(".") or SECRET_NAME.search(f):
                continue
            nid = f"f:{os.path.join(rel, f)}"
            nodes.append({"id": nid, "name": f, "type": "file", "ext": Path(f).suffix.lower().lstrip("."),
                          "depth": depth + 1})
            links.append([fid, nid])
            if len(nodes) >= limit:
                break
        if len(nodes) >= limit:
            break
    # deterministic layout: folders on a golden spiral, files orbit their folder
    folders = [n for n in nodes if n["type"] == "folder"]
    pos = {}
    for i, n in enumerate(folders):
        if i == 0:
            pos[n["id"]] = [0, 0, 0]
            continue
        r = 6 + n["depth"] * 7
        phi = math.acos(1 - 2 * (i + 0.5) / len(folders))
        th = i * 2.39996
        pos[n["id"]] = [r * math.sin(phi) * math.cos(th), r * math.cos(phi) * 0.6, r * math.sin(phi) * math.sin(th)]
    kids = {}
    for a, b in links:
        if b.startswith("f:"):
            kids.setdefault(a, []).append(b)
    for fid, files in kids.items():
        c = pos.get(fid, [0, 0, 0])
        for j, nid in enumerate(files):
            r = 1.2 + 0.35 * math.sqrt(j)
            a = j * 2.39996
            pos[nid] = [c[0] + r * math.cos(a), c[1] + (j % 5 - 2) * 0.25, c[2] + r * math.sin(a)]
    for n in nodes:
        n["pos"] = [round(v, 2) for v in pos.get(n["id"], [0, 0, 0])]
    g = {"root": str(root), "built": time.time(), "nodes": nodes, "links": links}
    write_json(data_dir() / "galaxy.json", g)
    return g


# --------------------------------------------------------------------------- brain switch
def cmd_brain(which: str) -> str:
    s = load_settings()
    b = s["brain"]
    if which == "status":
        return f"Brain: {b['current']} (model {brain_model()}); Fable {'unlocked' if b.get('allow_fable') and b.get('fable_model') else 'locked'}."
    if which == "opus":
        b["current"] = "opus"
        save_settings(s)
        return "Opus is at the helm, sir."
    if which == "fable":
        if b.get("allow_fable") and b.get("fable_model"):
            b["current"] = "fable"
            save_settings(s)
            return "Fable is at the helm, sir. The expensive brain is live."
        return ("Fable stays locked, sir. It needs your own unlock: brain.allow_fable true and a "
                "brain.fable_model in settings.json. I won't flip that myself.")
    return "I know two brains, sir: opus and fable."


# --------------------------------------------------------------------------- server
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            return self._send(200, (PANEL / "index.html").read_bytes(), "text/html; charset=utf-8")
        if path.startswith("/vendor/") and re.fullmatch(r"/vendor/[\w.]+\.js", path):
            f = PANEL / path.lstrip("/")
            if f.exists():
                return self._send(200, f.read_bytes(), "text/javascript")
        if path == "/api/state":
            b = load_settings()["brain"]
            return self._send(200, {"object": load_obj(), "chat": read_json(data_dir() / "chat.json", [])[-30:],
                                    "voice": read_json(data_dir() / "voice" / "meta.json", {}),
                                    "brain": {"current": b["current"], "online": brain_available(),
                                              "thinking": BUSY["n"] > 0}})
        if path == "/api/galaxy":
            g = read_json(data_dir() / "galaxy.json", None) or build_galaxy()
            return self._send(200, g)
        if re.fullmatch(r"/voice/last\.(wav|mp3)", path):
            f = data_dir() / "voice" / path.split("/")[-1]
            if f.exists():
                return self._send(200, f.read_bytes(), "audio/wav" if f.suffix == ".wav" else "audio/mpeg")
        return self._send(404, {"error": "not found"})

    def do_POST(self):
        path = urlparse(self.path).path
        n = int(self.headers.get("Content-Length", 0) or 0)
        if n > 15_000_000:
            return self._send(413, {"error": "too large"})
        raw = self.rfile.read(n) if n else b""
        try:
            if path == "/api/image":
                kind = self.headers.get("X-Kind", "floor plan")[:40]
                ext = re.sub(r"[^a-z]", "", self.headers.get("X-Ext", "png").lower())[:5] or "png"
                f = data_dir() / f"upload.{ext}"
                f.write_bytes(raw)
                return self._send(200, {"reply": cmd_image(str(f), kind)})
            if path == "/api/look":
                f = data_dir() / "screen.png"
                f.write_bytes(raw)
                q = self.headers.get("X-Text", "What's on my screen?")[:500]
                log_turn("you", q)
                if re.search(r"\b(build|make|model|3d)\b", q, re.I):
                    return self._send(200, {"reply": cmd_image(str(f), "screen capture")})
                try:
                    ans = brain(f"{PERSONA}\nRead the screenshot at {f}. Sir asks: \"{q}\"", tools="Read")
                except Exception:  # noqa: BLE001
                    ans = "I can see your screen, sir, but my brain isn't answering just now."
                return self._send(200, {"reply": _reply(ans, True)})
            body = json.loads(raw or b"{}")
            text = str(body.get("text", ""))[:2000]
            if path == "/api/say":
                return self._send(200, {"reply": route(text)})
            if path == "/api/explode":
                return self._send(200, {"reply": cmd_set_exploded(True)})
            if path == "/api/assemble":
                return self._send(200, {"reply": cmd_set_exploded(False)})
            if path == "/api/render":
                return self._send(200, {"reply": cmd_render()})
            if path == "/api/undo":
                return self._send(200, {"reply": cmd_undo()})
            if path == "/api/galaxy":
                g = build_galaxy()
                return self._send(200, {"reply": f"Brain map refreshed: {len(g['nodes'])} stars."})
        except Exception as e:  # noqa: BLE001
            return self._send(500, {"error": str(e)[:300]})
        return self._send(404, {"error": "not found"})


def make_server(host, port):
    return ThreadingHTTPServer((host, port), Handler)


def cmd_serve():
    s = load_settings()["server"]
    if not (data_dir() / "galaxy.json").exists():
        build_galaxy()
    srv = make_server(s["host"], s["port"])
    print(f"JARVIS panel live at http://{s['host']}:{s['port']}/  (Ctrl+C to stop)")
    srv.serve_forever()


# --------------------------------------------------------------------------- selftest
def cmd_selftest() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="jarvis-selftest-"))
    os.environ["JARVIS_DATA"] = str(tmp / "data")
    st = tmp / "settings.json"
    st.write_text(settings_path().read_text())
    os.environ["JARVIS_SETTINGS"] = str(st)
    os.environ["JARVIS_OFFLINE"] = "1"
    results = []

    def check(name, fn):
        try:
            ok = bool(fn())
        except Exception as e:  # noqa: BLE001
            ok, name = False, f"{name} ({e.__class__.__name__}: {e})"
        results.append(ok)
        print(f"  {'PASS' if ok else 'FAIL'}  {name}")

    print("JARVIS selftest")
    ws = tmp / "workspace"
    (ws / "notes").mkdir(parents=True)
    (ws / "notes" / "ideas.md").write_text("x")
    (ws / ".env").write_text("SECRET=1")
    (ws / "notes" / "api_token.txt").write_text("x")
    s = load_settings()
    check("settings: Fable locked, paid render off",
          lambda: not s["brain"]["allow_fable"] and not s["render"]["photoreal_enabled"])
    check("galaxy maps files, skips secrets",
          lambda: (lambda g: any(n["name"] == "ideas.md" for n in g["nodes"]) and
                   not any("token" in n["name"] or n["name"] == ".env" for n in g["nodes"]))(build_galaxy(ws)))
    check("build an arc reactor", lambda: cmd_build("an arc reactor", speak=False) and len(load_obj()["parts"]) >= 10)
    check("ask: make the reactor ring red",
          lambda: cmd_ask("make the reactor ring red", speak=False) and
          next(p for p in load_obj()["parts"] if p["name"] == "reactor ring")["color"] == COLORS["red"])
    check("explode and assemble",
          lambda: cmd_set_exploded(True, False) and load_obj()["exploded"] and
          cmd_set_exploded(False, False) and not load_obj()["exploded"])
    check("undo restores the previous state",
          lambda: cmd_undo(False) and load_obj()["exploded"] is True)
    check("question about a part", lambda: "palladium" in cmd_ask("what is the core?", speak=False))
    check("guardrail refuses to send", lambda: "won't send" in cmd_ask("email this to the team", speak=False))
    check("Fable cannot be switched on without the unlock",
          lambda: "locked" in cmd_brain("fable") and load_settings()["brain"]["current"] == "opus")

    check("video demo: build yourself a body, ask about the logic board",
          lambda: route("Jarvis, go ahead and build yourself a body", speak=False) and
          "heat sink" in route("what is the main logic board?", speak=False))
    check("video demo: voice brain switch stays locked, open the workshop, render",
          lambda: "locked" in route("Jarvis, switch your brain to Fable 5.2", speak=False) and
          "bench is yours" in route("Jarvis, open the workshop", speak=False) and load_obj() is None and
          route("build a chair", speak=False) and "Rendering" in route("go ahead and render it", speak=False))

    def plan_and_server():
        from PIL import Image, ImageDraw
        img = Image.new("L", (400, 300), 255)
        dr = ImageDraw.Draw(img)
        dr.rectangle([20, 20, 380, 280], outline=0, width=8)
        dr.line([200, 20, 200, 200], fill=0, width=8)
        img.save(tmp / "plan.png")
        cmd_image(str(tmp / "plan.png"), "floor plan", speak=False)
        if sum(1 for p in load_obj()["parts"] if p["name"].startswith("wall")) < 4:
            return False
        import urllib.request
        srv = make_server("127.0.0.1", 0)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        html = urllib.request.urlopen(base + "/").read().decode()
        st_ = json.loads(urllib.request.urlopen(base + "/api/state").read())
        srv.shutdown()
        return "JARVIS" in html and st_["object"]["name"] == "floor plan"
    check("floor plan to 3D, and the panel serves", plan_and_server)
    os.environ.pop("JARVIS_OFFLINE")
    passed = sum(results)
    print(f"{passed} of {len(results)} passed.")
    print(f"  info  brain CLI {'found' if shutil.which('claude') else 'missing'}; voice engine: "
          f"{'espeak' if (shutil.which('espeak-ng') or shutil.which('espeak')) else 'cloud only' if os.environ.get('ELEVENLABS_API_KEY') else 'none'}")
    shutil.rmtree(tmp, ignore_errors=True)
    return 0 if passed == len(results) else 1


# --------------------------------------------------------------------------- CLI
def main(argv):
    if not argv:
        print(__doc__)
        return 0
    cmd, rest = argv[0], argv[1:]
    arg = " ".join(rest)
    if cmd == "serve":
        cmd_serve()
    elif cmd == "galaxy":
        g = build_galaxy(rest[0] if rest else None)
        print(f"Brain map refreshed: {len(g['nodes'])} stars from {g['root']}.")
    elif cmd == "build":
        print(cmd_build(arg))
    elif cmd == "ask":
        print(cmd_ask(arg))
    elif cmd == "turn":
        print(cmd_turn(rest[0]))
    elif cmd == "image":
        print(cmd_image(rest[0], " ".join(rest[1:]) or "floor plan"))
    elif cmd in ("explode", "assemble"):
        print(cmd_set_exploded(cmd == "explode"))
    elif cmd == "undo":
        print(cmd_undo())
    elif cmd == "say":
        v = say(arg)
        print(f"[voice] spoken via {v['engine']}: {v['file']}" if v["ok"] else f"[voice] NOT spoken: {v['reason']}")
        return 0 if v["ok"] else 2
    elif cmd == "brain":
        print(cmd_brain(rest[0] if rest else "status"))
    elif cmd == "selftest":
        return cmd_selftest()
    else:
        print(f"Unknown command: {cmd}\n{__doc__}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
