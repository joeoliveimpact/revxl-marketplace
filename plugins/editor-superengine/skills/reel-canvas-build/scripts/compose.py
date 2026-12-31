"""The compositor (S6b): turn the client's Beat Map Send into the 720p preview, the OK, and the Master.

Run from the client's workspace folder with the editor's own Python:
  compose.py preview --reel-dir videos/<reel> [--hook-text "<text>"]   720x1280, renders/<Reel> Preview 720p - MM.DD.YY.mp4
  compose.py ok      --reel-dir videos/<reel> [--from-review]          records the client's OK of the latest preview
  compose.py master  --reel-dir videos/<reel> [--hook-text "<text>"]   1080x1920, renders/<Reel> Master - MM.DD.YY.mp4
  compose.py --selftest                                                 the rules below, no tools
Exit 0 done, 1 stopped by a check (the plain lines say why and what to do), 2 bad or missing input. The last line
of a successful render is one JSON summary {tier, out, frames, fps, audio, scenes, seconds}.

What a render does: the editing style's plan first (styles.py, in this process with the master's own frame rate;
no style in the Send or the saved style = stop with the ask line, before anything renders), written to
work/scale_track.json; the cut master (work/renders/master-<tag>.mp4) as the a-roll, untouched, inside a box that
takes each key's layout (layouts/<layout>.html, set hard on its frame; the beat's card plate shows over the beat's
frames) and a wrapper that takes the style's punch-ins and moves (the video element itself is never animated);
every beat's G2 scene
rendered on its own as an alpha MOV and placed over its frames (a scene on the first beat that has the `entrance`
param gets entrance "none", so it is complete at frame 0); a still hook title at frame 0 when the first beat
has no scene; the VES-1 effect gate before anything renders; `hyperframes lint` before every render; then ONE audio
stream muxed by stream copy: the sound pass's mix when it passed on this exact cut, else the cut's own sound.
compose.py ok is the only writer of work/render-ok.json; master refuses without an OK of the latest preview.
The picked caption look sits above the picture and scenes, clear of the speaker's head where space allows.
A line with `you` front, box or below also gets the speaker's cutout (cutout.py, only those frames, cached), placed
from the measured face anchors. Paint order, back to front: camera picture, footage, graphics that belong behind,
cutout or box, graphics in front, captions.
"""
import argparse
import copy
import contextlib
import html
import hashlib
import importlib.util
import io
import json
import math
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import unicodedata
from datetime import datetime
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent
P = HERE.parents[2]
sys.path.insert(0, str(HERE.parents[1] / "_shared"))
sys.path.insert(0, str(HERE.parents[1] / "_shared" / "checks"))
sys.path.insert(0, str(P / "scripts"))
sys.path.insert(0, str(HERE))
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
from heavy_job import heavy_job, working, HeavyJobError, free_ram_mb  # noqa: E402
import saved_style  # noqa: E402
import bundled_fonts  # noqa: E402
import beat_schema  # noqa: E402
import broll_mask  # noqa: E402
import effect_gate  # noqa: E402
import fps as fpsmod  # noqa: E402
import styles  # noqa: E402  (S6c: the editing style's plan)
import scene_check  # noqa: E402  (P/scripts: the G2-a scene contract)
import licence_rows  # noqa: E402  (G4's licence check, as mix.py imports it)
import cutout  # noqa: E402
import footage_check  # noqa: E402
import check as qa_check  # noqa: E402
import mix_approval  # noqa: E402
# --- G5 transitions (VES-1) ---
import transitions
# --- end G5 ---

_spec = importlib.util.spec_from_file_location("ig_safe_zones", HERE / "ig-safe-zones.py")
_ig = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_ig)
RESERVE = _ig.RESERVE  # Instagram's covered margins, as fractions of the frame

TIERS = {"preview": (720, 1280), "master": (1080, 1920)}
QUALITY = {"preview": ["--quality", "draft"], "master": ["--quality", "delivery", "--video-frame-format", "png"]}
MASTER_RE = re.compile(r"^.+ master - \d{2}\.\d{2}\.\d{2}\.mp4$", re.I)  # the Cockpit's rule (hooks/mod/logic.ts MASTER)
UNDERLAY = "#0e0f12"  # taste, not a rule: the neutral dark panel under back-to-back takeovers
FADE_F = 3            # underlay fade in and fade out, frames each (6 in total at most)
HOOK_MAX_CHARS = 70
HOOK_MAX_S = 5        # the hook title shows for the first beat, 5 s at most
Z_AROLL, Z_SCENE, Z_HOOK, Z_PIP = 100, 401, 450, 500  # H-R5 bands; the underlay sits on the scene floor (400)
SEND = "beat-map-selection.json"
OK_FILE = "work/render-ok.json"
NEED_OK = "The 720p preview needs your OK first: watch it, then tell me it's OK (or approve it in the Master review)."
NO_MIX = "the sound pass hasn't run; the final will pick up its sound once it has"
STALE_MIX = "the sound was mixed on an older cut; run the sound pass again"
FAILED_MIX = "the last sound mix didn't pass its check; run the sound pass again"
QA_OVERLAY_ADVICE = 'On the Look Picker, open Advanced controls and untick "Captions under small overlays", then Send.'
QA_NO_CAPTIONS_ADVICE = 'On the Look Picker, choose "No captions", then Send.'
QA_SHORT_HOOK_ADVICE = "Shorten the hook to one line, or use your opening words as the hook."
TEMPLATE = SKILL / "templates" / "render" / "index.html"
LAYOUTS = SKILL / "layouts"  # split, stack, pip, overlay; "full" is the whole frame with no card
PLATE_Z = Z_SCENE - 1        # a layout's card plate sits on the scene band's floor, under the beat's own scene
DRIFT = 1.05  # how far a still picture pushes in over its line
Z_BEHIND, Z_BOX, Z_YOU = 210, 288, 290  # graphics behind the speaker, the box window, the cutout (3D cards: 300+)
TOP_H = 1010                        # footage "top" (and "you: below") fills the frame down to here
CARD = (170, 270, 680, 580)         # footage "card": a tilted card up top
CHIN = 1300                         # front and below: the chin stays above this; the tallest caption band fits under
RUN_OFF = 1950                      # front and below: the body ends past the bottom edge, so the elbows rest off it
SHADE = "linear-gradient(180deg, rgba(0,0,0,0) 70%, rgba(0,0,0,0.65) 83%, rgba(0,0,0,0.96) 93%)"
BOX_WINDOW = (300, 930, 420, 390)   # "you: box": the small window the head breaks out of


class Stop(Exception):
    """A plain stop: exit code + the lines that say why and what to do."""

    def __init__(self, code, *lines):
        super().__init__(lines[0] if lines else "")
        self.code, self.lines = code, lines


# ---- pure rules (selftest covers these) ------------------------------------------------------------------
def ts(f, rate):
    """Frame f as seconds text that round(t * fps) turns back into f (from the exact Fraction, never summed floats)."""
    s = f"{float(round(Fraction(f) / rate, 6)):.6f}".rstrip("0").rstrip(".") or "0"
    if round(float(s) * rate) != f:
        raise ValueError(f"time for frame {f} at {rate} fps doesn't round back")
    return s


def word_param(beat, word, rate):
    """A cut word's nearest frame as beat-local seconds; beat end frames are exclusive."""
    start = word.get("out_start")
    if not isinstance(start, (int, float)) or isinstance(start, bool) or not math.isfinite(start):
        raise ValueError(f"Word {word.get('id', '?')} needs a finite cut start time (out_start).")
    rate = fpsmod.as_fraction(str(rate))
    position = Fraction(str(start)) * rate
    frame = round(position)
    if not (beat["start_f"] <= position < beat["end_f"] and beat["start_f"] <= frame < beat["end_f"]):
        raise ValueError(f"Word {word.get('id', '?')} is outside beat {beat['id']}.")
    return float(ts(frame - beat["start_f"], rate))


def cut_words(reel):
    """Read the cut word list shared by cue lookup and caption-band diagnostics."""
    try:
        words = json.loads((reel / "work/word_map.json").read_text(encoding="utf-8"))["words"]
        if not isinstance(words, list):
            raise ValueError
    except (OSError, ValueError, KeyError, TypeError):
        raise ValueError("The cut word list work/word_map.json is missing or unreadable.") from None
    return words


def cut_word(reel, word_id):
    """Resolve an explicit cut-word identity; never use source transcript times."""
    words = cut_words(reel)
    matches = [w for w in words if isinstance(w, dict) and w.get("id") == word_id]
    if len(matches) != 1:
        raise ValueError(f"Word {word_id} must appear exactly once in the cut word list.")
    return matches[0]


def check_word_params(beats, rate, reel):
    """Refuse one-frame drift in declared word cues before rendering or taking a job lock."""
    for beat in beats:
        scene = beat.get("scene") or {}
        if not scene.get("id", "").startswith("reel-"):
            continue
        for name, param in scene_params(scene, reel).items():
            if "word" not in param:
                continue
            wid = param["word"]
            try:
                expected = word_param(beat, cut_word(reel, wid), rate)
                value = scene.get("params", {}).get(name, param["default"])
                if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
                    raise ValueError("The timed value must be a finite number.")
                if abs(round(value * rate) - round(expected * rate)) >= 1:
                    raise ValueError("The timed value misses its word; get it from motion_review.py times.")
            except ValueError as error:
                raise ValueError(f"Beat {beat['id']}, {name}, word {wid}: {error}") from None


def us(f, rate):
    """Frame f's time in whole microseconds, rounded DOWN from the exact Fraction: HyperFrames seeks frame n to
    n / fps, so a set or a move placed here takes effect on frame f itself, never a frame late."""
    return math.floor(Fraction(f) / rate * 1_000_000)


def secs(n):
    return f"{n // 1_000_000}.{n % 1_000_000:06d}".rstrip("0").rstrip(".")


def at(f, rate):
    """Frame f as timeline seconds for a style key or move (see us)."""
    return secs(us(f, rate))


def window_name(beat, reel=None):
    """The layout name for a full-screen look (scene param stage light or dark): the speaker in a window, cropped
    around the face measured over this beat. None for every other beat."""
    stage = ((beat.get("scene") or {}).get("params") or {}).get("stage")
    if stage not in ("light", "dark"):
        return None
    samples = []
    if reel is not None:
        try:
            doc = json.loads((Path(reel) / styles.ANCHORS).read_text(encoding="utf-8"))
            samples = [p for seg in doc["segments"] for p in seg["samples"]]
        except (OSError, ValueError, KeyError, TypeError):
            pass
    samples = [p for p in samples if beat["start_f"] <= p["f"] < beat["end_f"]] or samples
    boxes = [p.get("box") or (p["x"] - .11, p["y"] - .1, p["x"] + .11, p["y"] + .35) for p in samples]
    face = [sorted(v)[len(v) // 2] for v in zip(*[(p["x"], b[1], b[3] - b[1]) for p, b in zip(samples, boxes)])]
    return "window|{}|{:.4f}|{:.4f}|{:.4f}".format(stage, *(face or (.5, .15, .45)))


def _window(name, s):
    """window|stage|face x|head top|head box height (frame fractions) -> the whole video, scaled and placed so the
    face sits in the window, and clipped to it: nothing is squeezed, and placer's cover-fit mapping stays true."""
    _, stage, *face = name.split("|")
    fx, top, tall = map(float, face)
    text = (LAYOUTS / f"window-{stage}.html").read_text(encoding="utf-8")
    attr = {k: v for k, v in re.findall(r'\bdata-(box|box-radius|head)="([^"]*)"', text)}
    wx, wy, ww, wh = map(float, attr["box"].split())
    head, radius = float(attr["head"]), float(attr["box-radius"])
    # As large as keeps their mouth above Instagram's buttons, never so small that the window shows a gap.
    scale = max(ww / 1080, wh / 1920, min(1.0, (1464 - wy - head) / (.75 * tall * 1920 + 12)))
    w, h = 1080 * scale, 1920 * scale
    x = min(wx, max(wx + ww - w, wx + ww / 2 - fx * w))
    y = min(wy, max(wy + wh - h, wy + head - top * h))
    inset = " ".join(f"{max(0, v) * s:.2f}px" for v in (wy - y, x + w - wx - ww, y + h - wy - wh, wx - x))
    return {"box": [round(v * s, 2) for v in (x, y, w, h)], "radius": 0, "shadow": "none", "z": Z_AROLL, "plate": "",
            "clip": f"inset({inset} round {radius * s:g}px)"}


def you_shown(beat):
    """True when this line draws the speaker's cutout (front, box or below)."""
    return beat.get("you") in beat_schema.YOU_SHOWN


def scene_spec(sid, reel=None):
    return json.loads((scene_check.scene_dir(sid, reel) / "scene.json").read_text(encoding="utf-8"))


def scene_kind(scene, spec):
    """"takeover" when the graphic paints the whole frame, else "overlay". A look with a `back` setting decides by
    it ("place" paints its own backdrop, "clear" covers nothing), whatever its kind says."""
    back = (spec.get("params") or {}).get("back")
    if back:
        return "takeover" if (scene.get("params") or {}).get("back", back.get("default")) == "place" else "overlay"
    if spec["kind"] == "world":
        return "takeover" if spec.get("area") == "full" else "overlay"
    return spec["kind"]


def on_speaker(beat, declared):
    """The beat, its graphic told it lies straight on the speaker (no footage, no cutout) when it has the setting:
    it then keeps compact and moves as one piece, so it fits off their face. A word set low on the screen goes back
    above the head when the cutout is there: it would stand behind their chest."""
    params = (beat.get("scene") or {}).get("params") or {}
    if "spot" in declared and params.get("spot") == "low" and you_shown(beat):
        return dict(beat, scene=dict(beat["scene"], params=dict(params, spot="head")))
    if "on_you" not in declared or beat.get("broll") or beat.get("you"):
        return beat
    scene = beat["scene"]
    return dict(beat, scene=dict(scene, params=dict(scene.get("params") or {}, on_you=True)))


def scene_behind(beat, reel=None):
    """True when the line's graphic is painted behind the cutout. Without a cutout it stays in front, as before."""
    return bool(you_shown(beat) and beat.get("scene")
                and scene_spec(beat["scene"]["id"], reel).get("layer") == "behind")


def you_face(beat, reel):
    """(face centre x, head top, head height, body end) as frame fractions, from the reel's measured face anchors over
    this line (the whole reel's when the line has none). The body ends where the desk or the frame cuts it off."""
    try:
        doc = json.loads((Path(reel) / styles.ANCHORS).read_text(encoding="utf-8"))
        samples = [p for seg in doc["segments"] for p in seg["samples"]]
        samples = [p for p in samples if beat["start_f"] <= p["f"] < beat["end_f"]] or samples
        # The anchor's box starts at the top of the hair; its y is about forehead height, so the chin is some 3.8
        # times that far down (measured on real footage: hair top 305 px, anchor 413, chin 800). The box ends at
        # three quarters of the way from the hair to where the body ends.
        values = [(p["x"], p["box"][1], 3.8 * (p["y"] - p["box"][1]),
                   p["box"][1] + (p["box"][3] - p["box"][1]) / .75) if p.get("box")
                  else (p["x"], p["y"] - .06, .23, 1.0) for p in samples]
        fx, top, tall, foot = (sorted(v)[len(v) // 2] for v in zip(*values))
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        raise Stop(1, "✗ The face step hasn't run on this cut (work/anchors.json), so the cutout can't be placed. "
                      "Run the face step, then render again.") from None
    tall = min(max(tall, .06), .45)
    return fx, top, tall, min(max(foot, top + tall), 1.0)


def you_place(you, face):
    """Where the cutout goes on the 1080x1920 grid: the whole camera frame's rect [x, y, w, h], the drawn head box
    [x0, y0, x1, y1], where the body ends, and for "box" its window. front and below show a desk shot at about its
    own size with the body running off the bottom; the head stays 440 to 540 px tall (a close-up shrinks, a far
    shot grows) and the chin above CHIN."""
    fx, top, tall, foot = face
    native = tall * 1920
    span = (foot - top) * 1920  # hair to where the body ends, at the camera's size
    if you == "box":
        wx, wy, ww, wh = BOX_WINDOW
        s = max(min(min(max(native, 250), 320) / native, 1.35), (ww + 40) / 1080)
        head_top = wy - .25 * s * native  # the hair breaks out above the window
    else:
        s = (RUN_OFF - 800) / span  # the approved stills: hair near y 800, the body running off the bottom
        if span > native:  # big enough to reach down there with the chin still above CHIN
            s = max(s, (RUN_OFF - CHIN) / (span - native))
        s = min(max(s, min(440 / native, 1.35)), min(540 / native, 1.35))
        head = s * native
        # front keeps the graphic's room above (y 220 to 760) clear; below overlaps the footage's edge
        high, low = ((760, CHIN - head) if you == "front"
                     else (min(TOP_H - .4 * head, CHIN - head), min(CHIN - head, TOP_H - .2 * head)))
        head_top = min(max(RUN_OFF - s * span, high), low)
    head, w, h = s * native, 1080 * s, 1920 * s
    half = .4 * head
    x = 510 - fx * w  # the middle of the safe area (60 to 960)
    if w >= 1079:  # cover the screen's sides when the head still stays in the safe area
        clamped = min(0, max(1080 - w, x))
        if 60 + half <= clamped + fx * w <= 960 - half:
            x = clamped
    if you == "box":
        x = min(wx, max(wx + ww - w, x))
    cx = x + fx * w
    return dict(frame=[round(v, 2) for v in (x, head_top - top * h, w, h)],
                head=[round(v, 2) for v in (cx - half, head_top, cx + half, head_top + head)],
                foot=round(head_top + s * span, 2), window=list(BOX_WINDOW) if you == "box" else None)


def back_fit(beat, size):
    """How a clip behind the user fills its place: cropped to cover when little is lost, else whole over a blurred
    copy of itself (never black). Only a line with `you` or a placed clip changes; any other renders as before."""
    clip = beat["broll"]
    place = "top" if beat.get("you") == "below" else clip.get("place", "full")
    if clip["fit"] != "cover" or not (beat.get("you") or place != "full"):
        return clip["fit"]
    _, _, w, h = (0, 0, 1080, TOP_H) if place == "top" else CARD if place == "card" else (0, 0, 1080, 1920)
    # only a clip much WIDER than its place loses its subject to the crop; a tall one keeps its middle
    return "cover" if (w / h) / (size[0] / size[1]) >= .7 else "blur-fill"


def in_reel(reel, path):
    """A project file may only point inside its own reel: asked before the path is ever opened."""
    return path.resolve().is_relative_to(Path(reel).resolve())


def fill_back(reel, beat):
    """The beat with back_fit's choice; call it before main_html and before linking the line's media."""
    clip = beat.get("broll")
    if not clip or not (beat.get("you") or clip.get("place", "full") != "full"):
        return beat
    if not in_reel(reel, Path(reel) / clip["src"]):
        return beat  # nothing outside the reel is opened; the footage checks name it
    try:
        size = cutout.frame_size(Path(reel) / clip["src"])
    except (cutout.CutoutError, fpsmod.FpsError, OSError, KeyError):
        return beat  # the footage checks name a clip that can't be read
    return dict(beat, broll=dict(clip, fit=back_fit(beat, size)))


FOCUS_AT = {"top": .2, "middle": .55, "bottom": .75}  # how far down the picture the subject sits


def focus_move(reel, beat):
    """(zoom, shift down on the 1080x1920 grid) that rests the subject of the picture behind a front speaker above
    the head, about y 480; None = leave it where it is."""
    clip = beat.get("broll") or {}
    if beat.get("you") != "front" or clip.get("focus") not in FOCUS_AT or clip.get("place", "full") != "full":
        return None
    try:  # how tall the picture itself stands in the frame: a wide one sits whole in the middle
        shot = Path(reel) / clip["src"]
        if clip["fit"] == "cover":  # a still was fitted on the way in; its own record says how
            entry = next((c for c in (_json_or_none(Path(reel) / "broll" / "clips.json") or {}).get("clips", [])
                          if c.get("ledger_id") == clip["ledger_id"]), {})
            shot = None
            if entry.get("framing") == "fill":
                shot = Path(reel) / entry["picture"]
        if shot and not in_reel(reel, shot):
            return None
        width, height = cutout.frame_size(shot) if shot else (1080, 1920)
    except (cutout.CutoutError, fpsmod.FpsError, OSError, KeyError, TypeError):
        return None
    tall = min(1920, 1080 * height / width)
    at = (1920 - tall) / 2 + FOCUS_AT[clip["focus"]] * tall
    if at <= 480:
        return None
    # Zooming a wide picture would cut its sides off; zooming onto a middle subject would push its top off screen.
    zoom = 1.5 if tall >= 1700 and clip["focus"] != "middle" else 1
    return zoom, round(480 - zoom * at)


def two_copies(reel, beat):
    """True when the line's clip is drawn twice: once soft behind, once on top."""
    clip = beat["broll"]
    return (clip["fit"] == "blur-fill" or clip.get("place", "full") != "full" or beat.get("you") == "below"
            or focus_move(reel, beat) is not None)


def you_slots(beats, reel):
    """[(start_f, end_f, drawn head box)] for every line that shows the cutout: the face checks and caption placing
    use these instead of the camera picture's head."""
    return [(b["start_f"], b["end_f"], tuple(you_place(b["you"], you_face(b, reel))["head"]))
            for b in beats if you_shown(b)]


def you_problem(beat, spec, reel=None):
    """Why this line's `you` can't work with its graphic, or None. The beat-only rules are beat_schema's."""
    you = beat.get("you")
    if not you:
        return None
    whole = scene_kind(beat["scene"], spec) == "takeover"
    if you == "hidden":
        return None if beat.get("broll") or whole else (
            "nothing covers you on this line: add footage or a full screen graphic, or show yourself another way")
    if whole and spec.get("layer") != "behind":
        return ("that graphic covers the whole screen in front of you; pick a graphic that goes behind you, "
                "or set this line to hidden")
    if not beat.get("broll") and not whole:
        return "there is nothing behind you on this line: add footage, or a full picture that goes behind you"
    return None


def cut_out(start, end, holes):
    """[start, end) minus the hole spans, as [(start, end)]."""
    pieces = [(start, end)]
    for a, e in holes:
        pieces = [(lo, hi) for s, t in pieces for lo, hi in ((s, min(t, a)), (max(s, e), t)) if lo < hi]
    return pieces


def layout(name, s):
    """A layout at scale s (render width / 1080): {box [x, y, w, h], radius, shadow, z, plate (markup)}."""
    if name.startswith("window|"):
        return _window(name, s)
    if name == "full":
        return {"box": [0, 0, round(1080 * s, 2), round(1920 * s, 2)], "radius": 0, "shadow": "none", "z": Z_AROLL,
                "plate": ""}
    text = re.sub(r"<!--.*?-->", "", (LAYOUTS / f"{name}.html").read_text(encoding="utf-8"), flags=re.S).strip()
    text = re.sub(r"(\d+(?:\.\d+)?)px", lambda m: f"{round(float(m.group(1)) * s, 2):g}px", text)

    def attr(k, default):
        m = re.search(r'\bdata-%s="([^"]*)"' % k, text)
        return m.group(1) if m else default
    return {"box": [round(float(v) * s, 2) for v in attr("box", "").split()],
            "radius": round(float(attr("box-radius", "0")) * s, 2), "shadow": attr("box-shadow", "none"),
            "z": Z_PIP if name == "pip" else Z_AROLL, "plate": text}  # the pip box paints above its card plate


def geom(lay):
    """The box rectangle as GSAP vars: position as x/y transforms (the box sits at left 0, top 0), so a layout move
    never tweens left/top (lint gsap_non_transform_motion); width/height stay box sizes (the video re-covers them)."""
    x, y, w, h = lay["box"]
    return f"x: {x:g}, y: {y:g}, width: {w:g}, height: {h:g}, borderRadius: {lay['radius']:g}"


def world_area(area):
    """Scene [x, y, w, h], derived from the composition's face boxes at authoring size."""
    _, _, w, h = layout("full", 1)["box"]
    if area == "full":
        return 0, 0, w, h
    if area == "stack":
        _, y, _, face_h = layout("stack", 1)["box"]
        return 0, y + face_h, w, h - y - face_h
    if area == "split":
        _, y, _, _ = layout("split", 1)["box"]
        return 0, 0, w, y
    raise ValueError("A world scene needs area full, stack or split.")


def face_layout(beat, edit_style, reel=None):
    """The drawn face layout shared by compose's world slots and Motion review."""
    sid = (beat.get("scene") or {}).get("id", "")
    world = False
    if beat["layout"] in ("stack", "split", "pip") and sid.startswith("reel-"):
        try:
            spec = json.loads((scene_check.scene_dir(sid, reel) / "scene.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass  # Scene validation reports this; uncertain inputs never exempt a head.
        else:
            area = "full" if beat["layout"] == "pip" else beat["layout"]
            world = spec.get("kind") == "world" and spec.get("area") == area
    return styles.face_layout(beat, edit_style, world=world)


def world_face_slots(beats, reel=None):
    """Draw-time face slots; the saved style track continues unchanged underneath."""
    slots = []
    for beat in beats:
        name = window_name(beat, reel) or face_layout(beat, {"style": "punch-in"}, reel)
        if name != "full":
            slots.append((beat["start_f"], beat["end_f"], name))
    return slots


def world_face_context(inp):
    """Read-only drawn geometry, when this reel has a style track to draw."""
    reel = inp.get("reel_dir")
    if reel is None or not ((Path(reel) / styles.TRACK).is_file() and (Path(reel) / styles.SEND).is_file()):
        return None
    import placer
    try:
        ctx = placer.load_ctx(reel)
    except (OSError, ValueError) as error:
        raise Stop(1, str(error)) from None
    if inp.get("track"):
        ctx = dict(ctx, track=inp["track"])
    return ctx


def world_area_problem(beat, spec, reel=None, *, ctx=None):
    """Area compatibility, including the explicit user choice; overlay never takes a world."""
    area, name = spec["area"], beat["layout"]
    # "hidden" is the user's own choice to be covered; a graphic behind the cutout covers nobody.
    if area == "full" and name == "full" and (beat.get("you") == "hidden"
                                              or you_shown(beat) and spec.get("layer") == "behind"):
        return None
    fits = (name != "overlay" and
            (area == "full" and (beat.get("cover_face") is True or name == "pip")
             or area == name and area in ("stack", "split")))
    if fits:
        if area in ("stack", "split") and ctx is None and reel is not None:
            ctx = world_face_context({"reel_dir": reel})
        if area in ("stack", "split") and ctx is not None:
            import placer
            head = placer.head_box_at(ctx, beat["start_f"], beat["end_f"] - 1)
            x, y, w, h = world_area(area)
            if head is not None and placer.hits(head, (x, y, x + w, y + h)):
                return (f"The graphic on beat {beat['id']} covers your drawn head in the {area} area. "
                        "Move the face clear of that area or rebuild the graphic before rendering.")
        return None
    if name == "overlay":
        return (f"Beat {beat['id']} uses the overlay layout, which can't hold a full graphic. "
                "Pick full, stack, split or pip for this beat.")
    title = scene_title(beat['scene']['id'], reel)
    if area == "full":
        return (f"{title} covers the whole screen, which hides you on beat {beat['id']}. "
                "Switch this beat to the pip layout, or tick 'Graphics take the whole screen "
                "(hides you)' for this beat.")
    target = "full" if name == "pip" else name
    advice = ("ask Claude to build a full-screen version and tick 'Graphics take the whole "
              "screen (hides you)'." if name == "full" else
              f"ask Claude to build this graphic for the {target} area.")
    return (f"{title} was made for the {area} layout, but beat {beat['id']} uses the {name} layout. "
            f"Switch the beat to the {area} layout, or {advice}")


def chrome(lay):
    return f"zIndex: {lay['z']}, boxShadow: {json.dumps(lay['shadow'])}"


def origin(ox, oy):
    return f"{round(ox * 100, 3):g}% {round(oy * 100, 3):g}%"


def out_names(reel, day):
    """(preview name, Master name) for the reel and date; the preview never passes the Master rule, the Master does."""
    prev, mast = f"{reel} Preview 720p - {day}.mp4", f"{reel} Master - {day}.mp4"
    if MASTER_RE.match(prev) or not MASTER_RE.match(mast):
        raise ValueError(f"output names break the Master rule: {prev!r} / {mast!r}")
    return prev, mast


def latest_preview(renders):
    """The newest finished preview in renders/ (never a .partial), or None."""
    found = [p for p in Path(renders).glob("* Preview 720p - *.mp4")
             if p.is_file() and not p.name.endswith(".partial.mp4")]
    return max(found, key=lambda p: p.stat().st_mtime) if found else None


def ok_problem(ok, name, mtime):
    """None when render-ok.json okays this preview (by name) and the preview hasn't changed since; else the line."""
    if name is None:
        return "There's no 720p preview yet; make the preview first, then OK it."
    if not isinstance(ok, dict) or ok.get("preview") != name:
        return NEED_OK
    try:
        at = datetime.fromisoformat(str(ok.get("ok_at"))).timestamp()
    except ValueError:
        return NEED_OK
    if mtime > at:
        return NEED_OK + " The preview changed after the last OK."
    return None


def review_problem(review, name):
    """None when the Master review Send approves exactly the latest preview; else the plain line."""
    if not isinstance(review, dict) or review.get("approve") is not True:
        return "The Master review doesn't approve the preview, so nothing was recorded; fix what it asks, then preview again."
    if review.get("preview") != name:
        return (f"The Master review approved {review.get('preview')!r}, but the latest preview is {name!r}; "
                f"review the latest one first.")
    return None


def audio_choice(report, cut_md5, has_final):
    """("mix" | "cut", plain line or None): the sound pass's mix only when it passed on this exact cut."""
    if not isinstance(report, dict) or not has_final:
        return "cut", NO_MIX
    if report.get("pass") is not True:
        return "cut", FAILED_MIX
    if not cut_md5 or report.get("video_md5") != cut_md5:
        return "cut", STALE_MIX
    return "mix", None


def hook_box(w, h):
    """(centre x, top y, width, font size) of the hook title, inside the Instagram safe zone, in tier pixels."""
    s = w / 1080
    x0, x1 = RESERVE["left"] * w, (1 - RESERVE["right"]) * w
    return (x0 + x1) / 2, RESERVE["top"] * h + 60 * s, (x1 - x0) - 60 * s, 72 * s


def hook_words(text):
    """Spoken-hook comparison ignores case and punctuation, never word order."""
    return [word for token in text.lower().split()
            if (word := "".join(c for c in token if not unicodedata.category(c).startswith("P")))]


def title_lines(text, width, size):
    """Estimate Inter wrapping at 0.55 em plus 10% room; retain wide-letter clearance."""
    text = " ".join(text.split())
    average = .55 + .4 * sum(c in "MWmw@%" for c in text) / max(1, len(text))
    chars = max(1, math.floor(width / (size * average * 1.1)))
    return max(1, len(textwrap.wrap(text, width=chars)))


def hook_record(inp):
    """The opening hook actually drawn, in master pixels, regardless of its source."""
    import placer
    opening = next((h for h in inp["hooks"] if h["start_f"] == 0), None)
    if opening is not None:
        return dict(schema=1, kind="plain", text=opening["text"], start_f=0, end_f=opening["end_f"],
                    box=list(placer.hook_still(opening["text"], 0, opening["end_f"], opening.get("box"))[2]),
                    spoken=opening["spoken"], words_shown=opening["word_count"] if opening["spoken"] else 0)
    first = next((b for b in inp["beats"] if b["start_f"] == 0 and b.get("scene")), None)
    if first is not None and first["scene"]["id"] == "hf-hook-title":
        scene = first["scene"]
        params = {k: p["default"] for k, p in scene_params(scene, inp.get("reel_dir")).items()}
        params.update(scene.get("params", {}))
        box = [60, params["top"], 960, params["top"] + params["height"]]
        measured = inp.get("scene_boxes", {}).get(str(first["id"]))
        if measured is not None and measured["box"] is not None:
            box = measured["box"]
        return dict(schema=1, kind="scene", text=scene.get("slots", {}).get("title", ""),
                    start_f=0, end_f=first["end_f"], box=box, spoken=False, words_shown=0)
    return dict(schema=1, kind="none", text="", start_f=0, end_f=0,
                box=[0, 0, 0, 0], spoken=False, words_shown=0)


def saved_hooks(reel, fallback=None):
    """Hook-file authority for every QA reader; only a missing file uses legacy inputs."""
    try:
        record = json.loads((Path(reel) / "work/hook.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return fallback
    if (not isinstance(record, dict) or record.get("schema") != 1
            or record.get("kind") not in ("plain", "scene", "none")
            or not isinstance(record.get("text"), str) or type(record.get("spoken")) is not bool
            or record.get("start_f") != 0 or type(record.get("end_f")) is not int or record["end_f"] < 0
            or type(record.get("words_shown")) is not int or record["words_shown"] < 0
            or not isinstance(record.get("box"), list) or len(record["box"]) != 4
            or any(type(v) not in (int, float) or not math.isfinite(v) for v in record["box"])):
        raise ValueError("The saved hook record is incomplete; make the preview again.")
    later = [h for h in (fallback or []) if h["start_f"] > 0 or h.get("label") == "highlighted sentence"]
    if record["kind"] == "none":
        return later
    count = len(hook_words(record["text"]))
    if (record["end_f"] <= 0 or record["box"][0] >= record["box"][2]
            or record["box"][1] >= record["box"][3]
            or record["words_shown"] != (count if record["spoken"] else 0)):
        raise ValueError("The saved hook record does not match its words; make the preview again.")
    return [dict(text=record["text"], kind=record["kind"], start_f=0, end_f=record["end_f"], box=record["box"],
                 spoken=record["spoken"], word_count=count, shown_words=list(range(record["words_shown"])))] + later


def plain_hook(text, first, rate, words, total):
    """Resolve the opening still once, for rendering, placement and saved QA."""
    text = " ".join(text.split())
    tokens = hook_words(text)
    count = len(tokens)
    spoken = bool(count and count <= len(words) and tokens == hook_words(" ".join(
        w["word"] if isinstance(w, dict) else w for w in words[:count])))
    minimum = round(Fraction(3, 2) * rate)
    beat_end = first["end_f"] if first else total
    limit = min(total, max(beat_end, minimum) if spoken else beat_end, round(HOOK_MAX_S * rate))
    end = limit
    if spoken and isinstance(words[count - 1], dict):
        end = min(limit, max(minimum,
                             round(Fraction(str(words[count - 1]["end"])) * rate)))
    return dict(text=text, start_f=0, end_f=end, spoken=spoken, word_count=count, shown_words=[])


def clear_plain_hooks(hooks, ctx):
    """Move a plain hook title that would lie across the face to below the chin: where captions sit (the lowest safe
    spot) when that is under it, else with the usual gap, or on a tight shot as low as the safe zone allows while
    still under it; else above the head. A moved title is marked for its bolder, backed look, since it lies over
    hands and desk; a title already clear of the face stays where and as it is."""
    import placer
    for hook in hooks:
        if "box" in hook or hook["end_f"] <= hook["start_f"]:
            continue
        x0, y0, x1, y1 = placer.hook_still(hook["text"], hook["start_f"], hook["end_f"])[2]
        band = placer.face_band(placer.visible_head_box_at(ctx, hook["start_f"], hook["end_f"] - 1))
        if band is None or not placer.hits((x0, y0, x1, y1), band):
            continue
        height = y1 - y0
        lowest = placer.SAFE[3] - height - 10  # the backing paints a little outside the words
        under = band[3] + placer.UNDER_HEAD_GAP
        for top in (lowest if lowest >= under else -1, under,
                    lowest if lowest >= band[3] - .15 * (band[3] - band[1]) else -1,
                    band[1] - placer.UNDER_HEAD_GAP - height):
            if placer.SAFE[1] <= top and top + height <= placer.SAFE[3]:
                hook.update(box=[x0, round(top), x1, round(top + height)], moved=True)
                break


def hook_captions(doc, hooks):
    """The still supplies all-hook chunks; a mixed or later chunk stays visible."""
    skipped = 0
    for hook in hooks:
        hook["shown_words"] = []
        kept = []
        for chunk in doc["chunks"]:
            positions = list(range(chunk["w0"], chunk["w1"] + 1))
            if (hook["spoken"] and hook["start_f"] <= chunk["start_f"] < hook["end_f"]
                    and positions and all(0 <= w < hook["word_count"] for w in positions)):
                hook["shown_words"].extend(positions)
                skipped += 1
            else:
                kept.append(chunk)
        doc["chunks"] = kept
    doc["hooks"] = hooks
    for i, chunk in enumerate(doc["chunks"]):
        chunk["i"] = i
    print(f"info: {skipped} captions are shown by the hook title instead")
    return skipped


# ---- a "no" on a line: the picks and the captions both read it here -------------------------------------------
NEGATORS = frozenset("not no never without nobody none nothing neither nor stop cannot".split())  # and any n't
# Pairs that look like a no and aren't one: "stop by our shop", "no matter the weather".
NOT_A_NO = frozenset(tuple(p.split()) for p in (
    "no matter", "not only", "why not", "no wonder", "no problem", "no worries", "no doubt", "stop by", "stop in",
    "one stop", "non stop", "bus stop", "nothing beats", "nobody beats", "can't beat", "cannot beat", "nothing like", "nothing better", "don't miss", "can't miss",
    "don't forget", "can't wait", "can't believe", "won't believe", "wouldn't believe", "couldn't believe"))
CLAUSE = re.compile(r"(?<!\d)[.,]|[.,](?!\d)|[;:!?\u2014]+")  # not the point or comma inside a number
# A no doesn't reach past one of these, or past a new "I", "we", "they" (or "you" after a side clause or "and").
TURNS = frozenset("but because though although whereas unless instead".split())
SUBJECTS = frozenset("i we they he she i'm i've i'll we're we've we'll they're they'll he's she's it's that's "
                     "you're you'll you've".split())
CARRIES = frozenset("""think thought believe say said saying mean guarantee guarantees guaranteed promise promises
    promised claim claiming want wants need needs know tell tells told feel suppose let get help make give bring
    that if how what whether""".split())  # "I don't think we...", "we can't promise you..." stay one thought
SIDE = frozenset("if when unless because since with without until while whenever after before".split())
MAYBE = re.compile(r"\b(?:[Uu]p to|may|might|could)\b")  # lower-case "may": May is a month
HEDGE = re.compile(r"promis|guarant|typical|realistic|expect")  # the start of a word: "not promised", "no promises"
# What is said after a number is about something else from one of these on: "$49 and you don't need a contract".
JOINS = TURNS | frozenset("and or so because if when while who which that plus".split())


def _is_no(words, j):
    w, after = words[j], words[j + 1] if j + 1 < len(words) else ""
    if w not in NEGATORS and not w.endswith("n't"):
        return False
    if (w, after) in NOT_A_NO or (j and (words[j - 1], w) in NOT_A_NO):
        return False
    return not (j == 0 and w.endswith("n't") and after in ("you", "we", "it", "they", "this", "that"))  # asks


def under_no(words, i):
    """True when words[i] sits under a "no" said earlier in the same clause (words: one clause, _norm'ed)."""
    side = next((w for w in words if w not in ("and", "so", "but", "now", "well")), "") in SIDE
    for j in range(i):
        if _is_no(words, j) and not any(
                words[k] in TURNS or words[k - 1] not in CARRIES and (
                    words[k] in SUBJECTS or words[k] in ("you", "it") and (side or words[k - 1] in ("and", "or")))
                or words[j] == "no" and words[k] in ("just", "only") and words[j + 1] not in ("way", "more")
                and not HEDGE.match(words[j + 1])  # "no contract just $49"
                for k in range(j + 2, i + 1)):
            return True
    return False


def says_no(text):
    return any(_is_no(words, j) for words in (beat_schema._norm(c).split() for c in CLAUSE.split(text))
               for j in range(len(words)))


def _denies(words):
    """A promise taken back in these words: "not ... guaranteed" or "no promises" (a "no" says only the next word)."""
    return any(_is_no(words, j) and any(HEDGE.match(w) for w in (
        words[j + 1:] if words[j] in ("not", "never", "cannot") or words[j].endswith("n't") else words[j + 1:j + 2]))
        for j in range(len(words)))


def loses_the_no(line, shown, unsure=False):
    """True when these on-screen words alone claim what the line denies or limits ("50 bookings" off "We don't
    guarantee 50 bookings"). A "no" about something else on the line doesn't count. unsure=True is also True when it
    might ("$99 isn't much"): a card is still offered then, but the captions stay on to say the rest."""
    clauses = [(c, beat_schema._norm(c).split()) for c in CLAUSE.split(line)]
    card = beat_schema._norm(shown).split()
    carries = _denies(card)  # "50 bookings not guaranteed" says its own limit
    for key in (w for w in card if len(w) > 2 or w[0].isdigit()):
        said = [(n, i) for n, (_, words) in enumerate(clauses) for i, w in enumerate(words) if w == key]
        if not said:
            continue
        # The card keeps the "no" only when it stands before this same word there too.
        if not carries and all(under_no(clauses[n][1], i) and not _span(clauses[n][1], i) for n, i in said) and not all(
                under_no(card, j) for j, w in enumerate(card) if w == key):
            return True
        if not key[0].isdigit():
            continue
        for n, i in said:
            c, words = clauses[n]
            before = " ".join([t for t in c.split() if beat_schema._norm(t)][:i])
            if MAYBE.search(before) and not MAYBE.search(shown):  # "up to 50"
                return True
            tail = words[i + 1:]
            after = clauses[n + 1][1] if n + 1 < len(clauses) else []
            if after[:1] in (["not"], ["never"]) and _denies(after):  # "50 bookings, not guaranteed"
                tail = tail + after
            tail = tail[:next((j for j, w in enumerate(tail) if w in JOINS), len(tail))]
            if not carries and (_denies(tail) or unsure and (  # "50 bookings is not promised"
                    any(_denies(w) for _, w in clauses)
                    or any(_is_no(tail, j) and (w in ("not", "never") or w.endswith("n't")) for j, w in enumerate(tail)))):
                return True
    return False


def _span(words, i):
    """"I've never missed one in 20 years": the "never" is about what was done, not the years."""
    k = i - (words[i] == "years")
    return k > 0 and words[k - 1] == "in" and words[k].isdigit() and words[k + 1:k + 2] == ["years"] and (
        "never" in words[:k])


# A graphic's word arrives on t1 (a slot ending in a number: on that t), except these.
SLOT_LANDS = {("phone-demo", "word"): "t2", ("split-reveal", "left"): None}


def _plain_words(text):
    return [t for t in (re.sub(r"[^\w$%]", "", w.lower()) for w in str(text).split()) if t]


def shown_words(beat, chunks, params, spec, rate):
    """The positions of the line's words that its graphic shows itself, exactly as said, while they are said."""
    anchor, scene, found = beat["speech_anchor"], beat["scene"], set()
    said = [(w, _plain_words(w["text"])) for c in chunks for w in c["words"] if anchor["w0"] <= w["w"] <= anchor["w1"]]
    for name, text in (scene.get("slots") or {}).items():
        want = _plain_words(text)
        key = SLOT_LANDS.get((scene["id"], name), f"t{name[-1]}" if name[-1].isdigit() else "t1")
        t = params.get(key, spec.get(key, {}).get("default", 0)) if key else 0
        lands = beat["start_f"] + (float(t or 0) - 0.15) * float(rate)
        for i in range(len(said) - len(want) + 1 if want else 0):
            run = said[i:i + len(want)]
            if [x for _, plain in run for x in plain] == want and run[0][0]["start_f"] >= lands:
                found.update(w["w"] for w, _ in run)
    return found


def quiet_captions(doc, beats, reel=None, rate=30):
    """A card with quiet on says its line's words itself, so that line's captions stay off. A graphic that shows
    the very words being said (its big word, a label) keeps just those off, unless it is told quiet off."""
    quiet, shown = [], set()
    for b in beats:
        scene = b.get("scene") or {}
        if not (scene.get("id") and b.get("speech_anchor")):
            continue
        params, spec = scene.get("params") or {}, scene_params(scene, reel)
        if params.get("quiet", spec.get("quiet", {}).get("default")):
            # A card may not stand alone over "We don't guarantee 50 bookings": then the captions stay on.
            if not loses_the_no(b["speech_anchor"].get("text", ""),
                                " ".join(str(v) for v in (scene.get("slots") or {}).values()), unsure=True):
                quiet.append(b)
        elif "quiet" in spec and "quiet" not in params:
            shown |= shown_words(b, doc["chunks"], params, spec, rate)
    hidden = {w for b in quiet for w in range(b["speech_anchor"]["w0"], b["speech_anchor"]["w1"] + 1)}
    if not hidden and not shown:
        return
    kept = []
    for chunk in doc["chunks"]:
        # A word taken out of the middle would leave a sentence with a hole: then the caption stays whole.
        at = [k for k, w in enumerate(chunk["words"]) if w["w"] not in hidden]
        words = [chunk["words"][k] for k in at] if not at or at[-1] - at[0] < len(at) else chunk["words"]
        rest = [w for w in words if w["w"] not in shown]
        if not rest or rest[-1]["w"] - rest[0]["w"] == len(rest) - 1:
            words = rest
        if len(words) == len(chunk["words"]):
            kept.append(chunk)
            continue
        left = {w["w"] for w in words}
        doc["declared_drops"].extend({"w": w["w"], "why": "card"} for w in chunk["words"] if w["w"] not in left)
        if words:  # a caption that runs over the line's edge keeps the other line's words
            first = words[0]["w"] == chunk["words"][0]["w"]
            over = chunk["words"][-1]["w"] in hidden  # it must not run on into a card that says the words itself
            end = chunk["end_f"] if not over else min(  # no card starts later when the word times tie
                [chunk["end_f"], *(b["start_f"] for b in quiet if b["start_f"] > words[-1]["start_f"])])
            kept.append(dict(chunk, words=words, w0=words[0]["w"], w1=words[-1]["w"], end_f=end,
                             start_f=chunk["start_f"] if first else words[0]["start_f"],
                             text=" ".join(w["text"] for w in words)))
    for i, chunk in enumerate(kept):
        chunk["i"] = i
    doc["chunks"] = kept
    doc["declared_drops"].sort(key=lambda d: d["w"])


def place_captions(doc, beats, rate, place):
    """Give every caption its box; place(first frame, last frame) finds one. A caption that runs over a cut never
    moves before the cut: each side keeps its own place and it changes exactly on the cut. Returns the placed spans."""
    cuts, out, todo = [b["start_f"] for b in beats[1:]], [], list(doc["chunks"])
    while todo:
        c = todo.pop(0)
        cut = next((f for f in cuts if c["start_f"] < f < c["end_f"]), None)
        if cut is not None:
            if c["end_f"] - cut <= round(rate / 5) and all(w["start_f"] <= cut + 1 for w in c["words"]):
                c["end_f"] = cut  # a last moment's hold past the cut is not worth a jump
                c["words"] = [dict(w, start_f=min(w["start_f"], cut - 1)) for w in c["words"]]
            elif cut - c["start_f"] <= 2:
                c["start_f"] = cut
                c["words"] = [dict(w, start_f=max(cut, w["start_f"])) for w in c["words"]]
                todo.insert(0, c)
                continue
            else:
                after = dict(c, start_f=cut, held=True)  # held: the same words, still up after the cut
                before_box = place(c["start_f"], cut - 1)
                if place(cut, c["end_f"] - 1) == before_box:
                    c["box"] = before_box
                    out.append(c)
                    continue
                c["end_f"] = cut
                todo.insert(0, after)
        c["box"] = place(c["start_f"], c["end_f"] - 1)
        out.append(c)
    for i, c in enumerate(out):
        c["i"] = i
    doc["chunks"] = out
    return [dict(start_f=c["start_f"], end_f=c["end_f"] - 1, box=c["box"]) for c in out]


def hook_shown_positions(hooks, words):
    """Validate saved hook coverage before counting omitted captions as shown."""
    shown = set()
    for hook in hooks:
        positions = hook.get("shown_words", [])
        if not positions:
            continue
        count = hook["word_count"]
        if (not hook["spoken"] or hook["start_f"] != 0 or hook["end_f"] <= 0
                or type(count) is not int or not 0 < count <= len(words)
                or len(hook_words(hook["text"])) != count
                or hook_words(hook["text"]) != hook_words(" ".join(w["word"] for w in words[:count]))
                or any(type(w) is not int or not 0 <= w < count for w in positions)):
            raise ValueError("The saved hook words do not match the speech; make the captions again.")
        shown.update(positions)
    return shown


def build_spans(beats, kinds, hook_f, extra_spans=None, *, reel=None):
    """Gate spans: the scenes (spans_from_beats; the a-roll's own moves are not made here) + the compose hook as an
    overlay + extra_spans (the editing style's moves from styles.py, so they face the same VES-1 check)."""
    mapped = {sid: "takeover" if kind == "world" else kind for sid, kind in kinds.items()}
    spans = effect_gate.spans_from_beats(beats, 0, scene_kind=mapped)
    for beat in beats:  # a look with a `back` setting covers the frame by it, not by its kind
        if not beat.get("scene"):
            continue
        try:
            spec = scene_spec(beat["scene"]["id"], reel)
        except (OSError, ValueError):
            continue  # the kinds given stand
        if "back" in (spec.get("params") or {}):
            for span in spans:
                if span.get("id") == beat["id"] and span["layer"] in ("takeover", "overlay"):
                    span["layer"] = scene_kind(beat["scene"], spec)
    for beat in beats:  # a graphic the speaker stands in front of takes nothing over, and gets no underlay
        if you_shown(beat):
            for span in spans:
                if span.get("id") == beat["id"] and span["layer"] == "takeover":
                    span["layer"] = "overlay"
    for beat in beats:
        scene = beat.get("scene")
        if scene and kinds.get(scene["id"]) == "world":
            spec = json.loads((scene_check.scene_dir(scene["id"], reel) / "scene.json").read_text(encoding="utf-8"))
            # A graphic-area world leaves the speaker visible and must not gain a full-frame underlay.
            if spec["area"] != "full" or beat["layout"] == "pip":
                for span in spans:
                    if span.get("id") == beat["id"] and span["layer"] == "takeover":
                        span["layer"] = "overlay"
    if hook_f:
        spans.append({"layer": "overlay", "start_f": 0, "end_f": hook_f, "id": "hook title"})
    return spans + list(extra_spans or [])


def picture_covers(beats, fps=None, *, opaque_only=False, reel=None):
    """Covering pictures shared with handoff proofs; ends are exclusive.

    Face checks need opaque coverage: transitions and underlay fades can still
    show the speaker. Proofs exclude those uncertain pictures as before.
    The rate is only needed for takeover underlays.
    """
    kinds = {b["scene"]["id"]: json.loads((scene_check.scene_dir(b["scene"]["id"], reel) / "scene.json")
             .read_text(encoding="utf-8"))["kind"] for b in beats if b.get("scene")}
    spans = build_spans(beats, kinds, 0, reel=reel)
    labels = {"broll": "B-roll", "takeover": "full-frame scenes"}
    if not opaque_only:
        labels["transition"] = "transition pictures"
    covers = [(s["start_f"], s["end_f"], labels[s["layer"]]) for s in spans if s["layer"] in labels]
    if kinds:
        for span in effect_gate.underlay(spans, fps):
            start, end = span["start_f"], span["end_f"]
            if opaque_only:
                fade = min(FADE_F, (end - start) // 2)
                start += fade if start else 0
                end -= fade
            if start < end:
                covers.append((start, end, "full-frame scenes"))
    shown = [(b["start_f"], b["end_f"]) for b in beats if you_shown(b)]
    if shown:  # their face is on screen there; a hand-off proof still counts it as covered
        covers = [(a, e, label) for start, end, label in covers for a, e in cut_out(start, end, shown)]
        if not opaque_only:
            covers += [(a, e, "your cutout") for a, e in shown]
    return covers


# ---- tools ---------------------------------------------------------------------------------------------------
class RenderProgress:
    """Plain, flushed updates at each 10% advance or after 30 seconds of silence."""

    def __init__(self, what):
        self.what = what
        self.start = self.last = time.monotonic()
        self.step, self.percent = -1, None

    def __call__(self, line=""):
        now = time.monotonic()
        found = re.search(r"(?<![\d.])(100|\d{1,2})(?:\.\d+)?\s*%", line)
        if found:
            self.percent = max(self.percent or 0, int(found[1]))
        step = self.percent // 10 if self.percent is not None else -1
        if step <= self.step and now - self.last < 30:
            return
        elapsed = max(0, int(now - self.start))
        percent = f"{self.percent}% " if self.percent is not None else ""
        print(f"Rendering the {self.what}: {percent}({elapsed // 60}:{elapsed % 60:02d} elapsed)", flush=True)
        self.step, self.last = step, now


def run(cmd, env, timeout=None, *, progress=None):
    try:
        if progress is not None:
            return stream_render(cmd, env, progress, timeout)
        r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, encoding="utf-8",
                           errors="replace", env=env, timeout=timeout)
        return r.returncode, r.stdout, r.stderr
    except (OSError, subprocess.TimeoutExpired) as e:
        return -1, "", str(e)


def stream_render(cmd, env, what, timeout=None):
    """Drain the render pipe while it runs; retain its log for the existing failure parser."""
    progress, output, pending = RenderProgress(what), [], queue.Queue()
    with subprocess.Popen([str(c) for c in cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding="utf-8", errors="replace", bufsize=1, env=env) as process:
        def read_output():
            try:
                for line in process.stdout:
                    pending.put(line)
            finally:
                pending.put(None)

        reader = threading.Thread(target=read_output, daemon=True)
        reader.start()
        try:
            while True:
                if timeout is not None and time.monotonic() - progress.start >= timeout:
                    raise subprocess.TimeoutExpired(cmd, timeout)
                try:
                    line = pending.get(timeout=1)
                except queue.Empty:
                    progress()
                    continue
                if line is None:
                    break
                output.append(line)
                progress(line)
            while process.poll() is None:
                if timeout is not None and time.monotonic() - progress.start >= timeout:
                    raise subprocess.TimeoutExpired(cmd, timeout)
                try:
                    process.wait(timeout=1)
                except subprocess.TimeoutExpired:
                    progress()
            return process.returncode, "".join(output), ""
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            reader.join()
            process.stdout.close()


def tail(s, n=300):
    return " ".join(s.split())[-n:]


def master_budget(free_mb, gpu):
    # ponytail: GPU and CPU caps are 2; masked-CPU 2 workers took 286 s, peak 2.4 GB Node.
    # Raise either cap only after a measured 3-worker pass.
    if free_mb is None:
        workers = 1
    elif not gpu:
        workers = 2 if free_mb >= 4096 else 1
    else:
        workers = max(1, min(2, (free_mb - 2048) // 2560))
    return workers, 1024 + 1536 * workers


def render_cause(output):
    if any(cause in output.lower() for cause in ("heap out of memory", "reached heap limit", "allocation failed")):
        return "ran out of memory; close other apps first"
    lines = output.splitlines()
    fatal = [line for line in lines if "fatal error" in line.lower()]
    if fatal:
        return tail(fatal[-1])
    lines = [line for line in lines if line.strip() and not line.lstrip().startswith("Lint:")
             and "--strict" not in line and not re.match(r"^\s*\d+:\s+[0-9A-Fa-f]{6,}", line)]
    errors = [line for line in lines if "error" in line.lower()]
    return tail(errors[-1] if errors else lines[-1] if lines else output)


def kill_warm():
    """Stop HyperFrames' leftover warmCheck.js helper from this install (on Windows it keeps the project open)."""
    try:
        node = str(Path(rt.tool("node")).resolve())
    except (KeyError, OSError):
        return
    if os.name == "nt":
        ps = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
        run([ps, "-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq "
             f"'{node}' -and $_.CommandLine -like '*warmCheck.js*' }} | ForEach-Object {{ Stop-Process -Id "
             "$_.ProcessId -Force }"], None, 60)
    else:
        run(["pkill", "-f", "warmCheck.js"], None, 30)


def remove_tree(d):
    for _ in range(5):
        shutil.rmtree(d, ignore_errors=True)
        if not d.exists():
            return True
        kill_warm()
        time.sleep(2)
    return False


def ffmpeg(*args):
    return run([rt.tool("ffmpeg"), "-v", "error", *args], rt.python_env())


def mux_audio(video, audio_src, partial):
    """Copy the rendered picture and selected audio into the delivery file."""
    return ffmpeg("-y", "-i", video, "-i", audio_src, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
                  "-c:a", "copy", "-movflags", "+faststart", partial)


def packet_md5(path, sel):
    """MD5 of a stream's packets ("v" or "a"): a stream copy keeps it, a re-encode changes it."""
    rc, out, _ = ffmpeg("-i", path, "-map", f"0:{sel}", "-c", "copy", "-f", "md5", "-")
    return out.strip() if rc == 0 else ""


def streams(path):
    rc, out, _ = run([rt.tool("ffprobe"), "-v", "error", "-show_entries", "stream=codec_type,duration,pix_fmt", "-of", "json",
                      path], rt.python_env())
    try:
        return json.loads(out).get("streams") or []
    except ValueError:
        return []


def link_or_copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def write_json(path, obj):
    data = (json.dumps(obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8")
    assert b"\r" not in data
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def read_json(path, missing):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise Stop(2, missing) from None
    except (OSError, ValueError) as e:
        raise Stop(2, f"✗ {path.name} can't be read ({e}); save it again from its board.") from None


# ---- inputs --------------------------------------------------------------------------------------------------
def sent_for_another_cut(reel, bm):
    """True when the Send was made on another cut than work/cuts.json plays: a graphic must not arrive over another
    sentence. A Send from before the cut was kept in it is judged by its words and timing, and only when the cut list
    is newer than it. Unreadable files answer False: the checks after this say what's wrong."""
    try:
        cuts = json.loads((reel / "work" / "cuts.json").read_text(encoding="utf-8"))
        if "cut" in bm:
            return bm["cut"] != beat_schema.cut_stamp(cuts)
        if (reel / "work" / "cuts.json").stat().st_mtime_ns <= (reel / SEND).stat().st_mtime_ns:
            return False
        heard = json.loads((reel / beat_schema.DEFAULT_WORDS).read_text(encoding="utf-8"))["words"]
        said = lambda a: " ".join(w["word"].strip() for w in heard[a["w0"]:a["w1"] + 1])  # noqa: E731
        return (any(beat_schema.said_key(b["speech_anchor"]["text"]) != beat_schema.said_key(said(b["speech_anchor"]))
                    for b in bm["beats"]) or beat_schema.off_their_words(bm["beats"], heard, bm["fps"]))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False


def hides_more(draft, send):
    """True when the board's draft hides something on a clip that the Send doesn't: building the Send would show it."""
    try:
        now, sent = draft.get("broll_masks") or {}, send.get("broll_masks") or {}
        return any(box not in (sent.get(clip) or []) for clip, boxes in now.items() for box in boxes)
    except (AttributeError, TypeError):
        return False


def load_inputs(reel):
    if not reel.is_dir():
        raise Stop(2, f"✗ There's no reel folder at {reel}; point --reel-dir at videos/<reel>.")
    bm = read_json(reel / SEND, "✗ Send the Beat Map first: press Send on the Beat Map board, then run this again.")
    if sent_for_another_cut(reel, bm):
        raise Stop(1, "✗ Your cut changed after this Beat Map was sent. Update the Beat Map for the new cut, then "
                      "press Send on it again.")
    if hides_more(_json_or_none(reel / "beat-map.state.json") or {}, bm):
        raise Stop(1, "✗ You hid something on a clip after your last Send, so it would still show. Press Send again on "
                      "the Beat Map board, then run this again.")
    try:
        words = beat_schema.load_words(reel / beat_schema.DEFAULT_WORDS)
        timed_words = read_json(reel / beat_schema.DEFAULT_WORDS, "The cut word list is missing.").get("words")
        beat_schema.validate_beat_map(bm, words, timed_words if "loops" in bm else None)
        if (reel / "sketches-selection.json").exists():
            beat_schema.validate_sketches(read_json(reel / "sketches-selection.json", ""), bm)
    except beat_schema.SchemaError as e:
        raise Stop(2, *[f"✗ {p}" for p in e.problems], "Fix it on the board and Send again.") from None
    cuts = read_json(reel / "work" / "cuts.json", "✗ There's no cut list (work/cuts.json) yet; make the cut first.")
    segs = cuts.get("segments") if isinstance(cuts, dict) else None
    num = (int, float)
    if not (isinstance(cuts, dict) and isinstance(cuts.get("fps"), num) and isinstance(cuts.get("speed"), num)
            and isinstance(segs, list) and segs and all(isinstance(s, dict) and isinstance(s.get("out_in_f"), int)
                                                       and isinstance(s.get("out_out_f"), int) for s in segs)):
        raise Stop(2, "✗ The cut list work/cuts.json is incomplete; make the cut again.")
    tag = ("%.2fx" % cuts["speed"]).replace(".", "")
    master = reel / "work" / "renders" / f"master-{tag}.mp4"
    if not master.is_file():
        raise Stop(2, f"✗ The cut master work/renders/{master.name} is missing; make the cut first.")
    if rt.stale_cut(master, cuts):
        raise Stop(1, "✗ " + rt.STALE_CUT)
    check_reel_scenes(bm["beats"], reel)
    return {"bm": bm, "beats": bm["beats"], "words": words, "timed_words": timed_words,
            "cuts": cuts, "master": master, "reel_dir": reel}


def probe_inputs(inp):
    """The real frame rate and length of the cut master, held against the cut list and the Beat Map."""
    try:
        fps_s = fpsmod.resolve_fps(inp["master"])
        rate = fpsmod.as_fraction(fps_s)
    except ValueError as e:
        raise Stop(2, f"✗ {e}") from None
    for what, v in (("cut list", inp["cuts"]["fps"]), ("Beat Map", inp["bm"]["fps"])):
        if abs(float(rate) - v) > 1e-3:
            raise Stop(1, f"✗ The cut master runs at {float(rate):.3f} fps but the {what} says {v} fps: the cut "
                          f"changed since the Beat Map; rebuild the Beat Map (make the cut again first if the cut "
                          f"list is the odd one out).")
    total = inp["cuts"]["segments"][-1]["out_out_f"]
    try:
        got = fpsmod.frame_count(inp["master"])
    except ValueError as e:
        raise Stop(2, f"✗ {e}") from None
    if got != total:
        raise Stop(1, f"✗ The cut master has {got} frames but the cut list says {total}; make the cut again.")
    inp.update(fps=fps_s, rate=rate, total=total, cut_frames=[s["out_in_f"] for s in inp["cuts"]["segments"][1:]])


# Proof is the user's own: an AI picture there would pass for the real thing.
REAL_ONLY = {"before-after": "A before and after has to be your real photos",
             "review": "A review has to be your real pictures"}
NUMBER_REAL = "A line with a number needs your real pictures (an AI one would look like proof)"
# Digits that claim nothing: a year, "24/7", "1st", "3D". The board keeps the same list (saysNumber).
NOT_A_CLAIM = re.compile(
    r"\b(?:in|since|year|january|february|march|april|may|june|july|august|september|october|november|december|"
    r"spring|summer|fall|autumn|winter)\s+"
    r"(?!(?:19|20)[05]0\s+(?!was\b|is\b|this\b|his\b|its\b|has\b)[a-z]{3,}s\b)(?:19|20)\d\d\b"  # "in 2000 homes"
    r"|\b24/7\b|\b\d+(?:st|nd|rd|th)\b|\b3-?d\b", re.I)
# Spelled out: any number before percent or money, two or more "times", and twenty and up as an amount. Not "one thing",
# "two of us", "first", "twenties" or "nine to five"; the sayings below are taken out first.
_TEENS = "ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen"
_SMALL = "two|three|four|five|six|seven|eight|nine|" + _TEENS
_TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety"
_BIG = "hundred|thousand|million|billion"
SPELLED_IDIOM = re.compile(
    rf"\b(?:a|one) (?:{_BIG})(?: and one)? (?:things|reasons|ways|questions|different)\b|\b(?:thanks a|one in a) (?:{_BIG})\b"
    rf"|\b(?:a|one) (?:{_BIG}) times\b(?! (?:more|as|better|faster|less)\b)"
    rf"|\b(?:a|one) hundred percent\b(?=,? (?:sure|certain|positive|confident|agreed?|behind|committed|with you)\b)"
    rf"|(?:^|[.!?] |\b(?:agreed?|yes|yeah),? )(?:a|one) hundred percent(?=[.!?,]|$)"
    rf"|\bfifty[ -]fifty\b|\btwenty[ -]four[ /-]seven\b"
    rf"|\b(?:in|since) (?:nineteen|twenty)[ -](?:{_TENS}|{_TEENS})(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?\b",
    re.I)
SPELLED = re.compile(
    rf"\b(?:zero|one|{_SMALL}|{_TENS}|{_BIG})[ -](?:percent|per cent|dollars?|bucks?)\b"
    rf"|\b(?:{_SMALL}|{_TENS}|{_BIG})[ -]times\b|\b(?:{_TENS}|(?:{_BIG})s?)\b", re.I)


def says_number(text):
    return bool(scene_check.numbers(NOT_A_CLAIM.sub(" ", text)) or SPELLED.search(SPELLED_IDIOM.sub(" ", text)))


def real_only(beat, need=None):
    """Why this line's pictures must be the user's own (a before and after, a review, a number), or None. need: the
    line's planned need. The picks, the board and the render all go by this."""
    sid = (beat.get("scene") or {}).get("id")
    return REAL_ONLY.get({"split-reveal": "before-after", "review-card": "review"}.get(sid, need)) or (
        NUMBER_REAL if beat.get("value") is not None
        or says_number((beat.get("speech_anchor") or {}).get("text", "")) else None)


def planned_needs(reel):
    """{beat id: need} from the picks and Claude's line list, so footage planned as proof is checked as proof."""
    if not reel:
        return {}
    rows = (_json_or_none(Path(reel) / "work" / "auto-pick.json") or {}).get("beats") or []
    needs = {r.get("beat_id"): r.get("need") for r in rows if isinstance(r, dict)}
    asked = _json_or_none(Path(reel) / "work" / "line-jobs.json")
    needs.update({k: v["need"] for k, v in (asked if isinstance(asked, dict) else {}).items()
                  if isinstance(v, dict) and v.get("need") in REAL_ONLY})
    return needs


def ai_picture_problems(beats, reel):
    """Lines whose graphic shows an AI picture where it would look like proof: a number, a before and after or a
    review."""
    needs, out = planned_needs(reel), []
    for b in beats:
        if not b.get("scene") or not any(row.get("origin") == "ai"
                                         for _, row in scene_pictures(b["scene"], reel).values()):
            continue
        real = real_only(b, needs.get(b["id"]))
        if real:
            out.append(f"✗ beat {b['id']}: {real}: this picture was made with AI")
        elif b.get("value") is not None or scene_spec(b["scene"]["id"], reel).get("category") in scene_check.NUMBER_SCENES:
            out.append(f"✗ beat {b['id']}: an AI picture can't sit on a line that shows a number: it would look like proof")
    return out


def broll_plan(inp):
    """Integrity and proof checks block both tiers; placement suggestions are only notes."""
    clips = [b for b in inp["beats"] if b.get("broll")]
    if not clips:
        return
    reel = inp["reel_dir"]
    uses = [dict(path=b["broll"]["src"], src_in_f=b["broll"]["in"], src_out_f=b["broll"]["out"]) for b in clips]
    problems = ["BLOCK " + p for p in footage_check.check(reel, uses)]
    if problems:
        raise Stop(1, *problems)
    try:
        ledger = footage_check.rows(reel)
        resolved = footage_check.resolve_rows(reel, ledger)
        needs = planned_needs(reel)
        for b in clips:
            clip = b["broll"]
            matches = [r for r, path in resolved if r.get("id") == clip["ledger_id"] and
                       footage_check.normalized(path) ==
                       footage_check.normalized(reel / clip["src"])]
            if len(matches) != 1:
                problems.append(f"BLOCK beat {b['id']}: the clip needs its matching footage ledger row")
                continue
            row = matches[0]
            category = None
            if b.get("scene"):
                spec = json.loads((scene_check.scene_dir(b["scene"]["id"], inp.get("reel_dir")) / "scene.json").read_text(encoding="utf-8"))
                category = spec.get("category")
            real = real_only(b, needs.get(b["id"])) if row.get("origin") == "ai" else None
            if real:
                problems.append(f"BLOCK beat {b['id']}: {real}: this clip was made with AI")
            elif row.get("origin") == "ai" and (b.get("value") is not None or category in scene_check.NUMBER_SCENES):
                problems.append(f"BLOCK beat {b['id']}: an AI clip can't sit on a beat that shows a number: it would look like proof")
            if clip["out"] > fpsmod.frame_count(reel / clip["src"]):
                problems.append(f"BLOCK beat {b['id']}: the B-roll clip is too short for this source range")
            if b["start_f"] < 3 * inp["rate"] or b["end_f"] > inp["total"] - 3 * inp["rate"]:
                print(f"note: beat {b['id']} uses B-roll in the first or last 3 seconds; consider leaving the speaker visible there")
            count = lambda beat: sum(beat["start_f"] < c < beat["end_f"] for c in inp["cut_frames"])
            dense = next((other for other in inp["beats"] if other["end_f"] - other["start_f"] == b["end_f"] - b["start_f"]
                          and count(other) >= 2), None)
            if count(b) == 0 and dense:
                print(f"note: consider B-roll on beat {dense['id']} instead of {b['id']}; it covers more jump cuts")
    except (OSError, ValueError, KeyError, TypeError) as e:
        problems.append("BLOCK the B-roll could not be checked: " + str(e).splitlines()[0])
    if problems:
        raise Stop(1, *problems, "Nothing was rendered; fix the B-roll and Send again.")


def masked_broll(reel, inp, b):
    """A single fail-closed boundary for every B-roll render consumer."""
    clip = b["broll"]
    boxes = inp["bm"].get("broll_masks", {}).get(clip["ledger_id"], [])
    if not boxes:
        return reel / clip["src"]
    try:
        path = broll_mask.masked_copy(reel, clip["src"], boxes)
        if not path.is_file() or broll_mask.check(reel, clip["src"], boxes, path):
            raise ValueError("private areas could not be verified")
        inp.setdefault("masked", {})[clip["ledger_id"]] = broll_mask.sha256(path)
        return path
    except Exception:
        raise Stop(1, f"Couldn't hide the private areas on clip {clip['ledger_id']}, so nothing was rendered. "
                      "Re-open Hide private details on that clip, or ask Claude to check it.") from None


def footage_licences(inp, tier):
    reel = inp["reel_dir"]
    pictures = [{"broll": {"src": path.relative_to(Path(reel).resolve()).as_posix(), "ledger_id": row["id"]}}
                for b in inp["beats"] if b.get("scene")
                for path, row in scene_pictures(b["scene"], reel).values()]
    rows = licence_rows.footage({"reel_dir": reel, "cuts": inp["cuts"], "beats": inp["beats"] + pictures})
    blocks = [r["msg"] for r in rows if r["level"] == "block"]
    if blocks and tier == "master":
        raise Stop(1, *["BLOCK " + m for m in blocks], "The Master wasn't made; complete the footage licence rows first.")
    for m in blocks:
        print(f"warning: {m} (the Master will refuse until it's fixed)")


def brand_params(spec, html, beat_params, saved):
    """Saved brand choices for declared scene params, then the beat's more specific choices; no I/O."""
    params, notes = {}, []
    declared = spec.get("params", {})
    if "accent" in declared and "accent" in saved:
        accent = saved["accent"]
        if isinstance(accent, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
            params["accent"] = accent
        else:
            notes.append("Your saved brand colour needs six colour digits, such as #E0218A, so the scenes use their own colours.")
    if "font" in declared and "font" in saved:
        try:
            face, note = saved_style.font_choice(saved["font"])
            params["font"] = face["family"]
            if note and "font" not in beat_params:
                notes.append(note)
        except (ValueError, TypeError):
            notes.append("Your saved brand font needs a family name, so the scenes use their own fonts.")
    params.update(beat_params)
    return params, notes


def saved_brand(reel=None):
    """Read only the saved brand keys; missing or unreadable taste choices never stop a render."""
    try:
        with contextlib.redirect_stderr(io.StringIO()) as note:
            saved = saved_style.load(reel)
        if note.getvalue():
            raise ValueError("saved style could not be read")
        if not isinstance(saved, dict):
            raise ValueError("saved style must be an object")
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        print("note: Your saved brand style couldn't be read, so the scenes use their own colours and fonts.")
        return {}
    return {key: saved[key] for key in ("accent", "font") if key in saved}


def print_notes(inp, notes):
    """Report each plain note once across the scene and caption planning stages."""
    printed = inp.setdefault("_printed_notes", [])
    for note in notes:
        if note not in printed:
            print(f"note: {note}")
            printed.append(note)


def check_reel_scenes(beats, reel, *, ctx=None):
    """One plain scene-specific refusal before any render or other planning."""
    for number, beat in enumerate(beats, 1):
        sid = (beat.get("scene") or {}).get("id")
        if not isinstance(sid, str) or not sid.startswith("reel-"):
            continue
        try:
            folder = scene_check.scene_dir(sid, reel)
        except (OSError, ValueError):
            raise Stop(1, f"The graphic for beat {number} ({sid}) is missing or unavailable. "
                          "Ask Claude to rebuild the motion.") from None
        try:
            problems = scene_check.scene_problems(folder)
        except (OSError, ValueError) as error:
            problems = [str(error)]
        if problems:
            raise Stop(1, f"Scene {sid}: {' '.join(problems[0].splitlines())}")
        spec = json.loads((scene_check.scene_dir(sid, reel) / "scene.json").read_text(encoding="utf-8"))
        if spec["kind"] == "world":
            problem = world_area_problem(beat, spec, reel, ctx=ctx)
            if problem:
                raise Stop(1, problem)


def plan(inp, hook_text, extra_spans=None, *, ctx=None):
    """Notes, scene checks, the hook, and the effect gate; raises Stop before anything renders."""
    beats, rate = inp["beats"], inp["rate"]
    if ctx is None and world_face_slots(beats, inp.get("reel_dir")):
        ctx = world_face_context(inp)
    check_reel_scenes(beats, inp.get("reel_dir"), ctx=ctx)
    try:
        check_word_params(beats, rate, inp.get("reel_dir"))
    except ValueError as error:
        raise Stop(1, str(error)) from None
    broll_plan(inp)
    for b in beats:
        if not b.get("you"):
            continue
        if you_shown(b):
            you_face(b, inp.get("reel_dir"))  # stops here, before anything renders, when the face step hasn't run
        if b.get("scene"):
            problem = you_problem(b, scene_spec(b["scene"]["id"], inp.get("reel_dir")), inp.get("reel_dir"))
            if problem:
                raise Stop(1, f"✗ beat {b['id']}: {problem}.")
    # --- G5 transitions (VES-1) ---
    try:
        transitions.plan(inp)
    except (ValueError, OSError, KeyError, subprocess.SubprocessError) as error:
        raise Stop(1, " ".join(str(error).splitlines())) from None
    # --- end G5 ---
    scened = [b for b in beats if b["scene"] is not None]
    saved = saved_brand(inp.get("style_reel", inp.get("reel_dir"))) if scened else {}
    opens = set()  # H-S6b-19: a scene that opens the reel is complete at frame 0 when it can be
    for b in scened:
        params = b["scene"].get("params", {})  # no params key = {} (as fill_problems reads it)
        declared = scene_params(b["scene"], inp.get("reel_dir"))
        if isinstance(params, dict):
            explicit_font = "font" in params
            try:
                page = (scene_check.scene_dir(b["scene"]["id"], inp.get("reel_dir")) / "scene.html").read_text(encoding="utf-8")
            except (OSError, ValueError):
                page = ""  # fill_problems names the missing scene below
            params, notes = brand_params({"params": declared}, page, params, saved)
            b["scene"] = dict(b["scene"], params=params)
            if "font" in declared and "font" in saved and not explicit_font:
                try:
                    b["_font_face"], _ = saved_style.font_choice(saved["font"])
                except (ValueError, TypeError):
                    b.pop("_font_face", None)
            print_notes(inp, notes)
        if isinstance(b["scene"].get("params", {}), dict):
            b["scene"] = on_speaker(b, declared)["scene"]
            params = b["scene"].get("params", {})
        if b["start_f"] == 0 and isinstance(params, dict) and "entrance" in declared:
            b["scene"] = dict(b["scene"], params=dict(params, entrance="none"))
            opens.add(b["id"])
    bad = [f"✗ beat {b['id']}: {p}" for b in scened
           for p in scene_check.fill_problems(b["scene"].get("id"), b, words=inp["words"], reel=inp.get("reel_dir"))]
    bad = bad or ai_picture_problems(scened, inp.get("reel_dir"))
    if bad:
        raise Stop(1, *bad, "Fix the scene on the Beat Map board and Send again; nothing was rendered.")
    specs = {b["scene"]["id"]: json.loads((scene_check.scene_dir(b["scene"]["id"], inp.get("reel_dir")) / "scene.json")
                                          .read_text(encoding="utf-8")) for b in scened}
    problems = []
    for b in scened:
        lo, hi = specs[b["scene"]["id"]]["dur"]
        secs = Fraction(b["end_f"] - b["start_f"]) / rate
        if not lo <= secs <= hi:
            problems.append(f"✗ beat {b['id']} runs {float(secs):.2f} s, but the {b['scene']['id']} scene fits "
                            f"{lo}-{hi} s; move the beat's edges or pick another scene")
        if b["scene"]["id"] == "slots":
            params = {k: p["default"] for k, p in specs["slots"]["params"].items()}
            params.update(b["scene"].get("params", {}))
            if any(float(t) >= float(secs) for t in params["section_starts"].split(",")):
                problems.append("The slots section starts must fit inside their existing beat; choose earlier starts or another scene.")
    first = next((b for b in beats if b["start_f"] == 0), None)
    hook_f, text, hooks = 0, None, []
    if any(b["start_f"] == 0 and b["scene"] is not None for b in beats):
        if any(b["start_f"] == 0 and b["id"] not in opens for b in scened):
            print("note: the first beat has a scene, so frame 0 shows that scene rather than a hook title; check that "
                  "frame 0 reads as a complete hook")
    elif first is not None or hook_text:
        text = " ".join((hook_text if hook_text is not None else first["speech_anchor"]["text"]).split())
        if not text:
            raise Stop(1, "✗ The first beat has no words for the hook title; tell me the hook text.")
        if len(text) > HOOK_MAX_CHARS:
            raise Stop(1, f"✗ The hook line is long ({len(text)} characters, {HOOK_MAX_CHARS} at most); "
                          f"shorten it or tell me the hook text.")
        hook = plain_hook(text, first, rate, inp.get("timed_words") or inp["words"], inp["total"])
        hooks.append(hook)
        hook_f = hook["end_f"]
    else:
        print("note: no beat starts at frame 0, so there's no hook title; tell me the hook text to add one")
    inp.update(scened=scened, hook_f=hook_f, hook_text=text, hooks=hooks,
               hook_spoken=bool(hooks and hooks[0]["spoken"]))
    title_notes = place_hook_titles(inp, ctx) if ctx is not None else []
    kinds = {sid: spec["kind"] for sid, spec in specs.items()}
    try:
        spans = build_spans(beats, kinds, inp["hook_f"], extra_spans, reel=inp.get("reel_dir"))
        spans.extend(dict(layer="overlay", start_f=h["start_f"], end_f=h["end_f"], id="hook title")
                     for h in inp["hooks"] if h["start_f"] > 0)
    except ValueError as e:
        raise Stop(1, f"✗ {e}") from None
    problems += [f"BLOCK {p}" for p in effect_gate.check(spans, inp["cut_frames"], inp["fps"], inp["total"])]
    if problems:
        raise Stop(1, *problems, "Nothing was rendered; fix these on the Beat Map board and Send again.")
    shown = [(b["start_f"], b["end_f"]) for b in beats if you_shown(b)]
    inp["under"] = [dict(u, start_f=a, end_f=e) for u in effect_gate.underlay(spans, inp["fps"])
                    for a, e in cut_out(u["start_f"], u["end_f"], shown)]
    return title_notes


def scene_params(scene, reel=None):
    """The params a scene's scene.json declares ({} when it can't be read; fill_problems then says why)."""
    try:
        spec = json.loads((scene_check.scene_dir(scene.get("id"), reel) / "scene.json").read_text(encoding="utf-8"))
        return spec.get("params") or {}
    except (OSError, ValueError, AttributeError):
        return {}


def scene_pictures(scene, reel=None):
    """{param: (picture, its footage row)} for the scene's filled picture slots; ValueError with the plain reason."""
    out = {}
    for name, param in scene_params(scene, reel).items():
        value = (scene.get("params") or {}).get(name, "")
        if param.get("type") == "image" and value:
            if reel is None:
                raise ValueError("A picture slot needs the reel folder.")
            out[name] = scene_check.picture_file(reel, value)
    return out


def picture_name(name, path):
    return f"pic-{name}{path.suffix.lower()}"


def scene_variables(beat, reel=None):
    """What the scene's page is given: its slots and params, each filled picture slot as ./assets/<name>."""
    scene = beat["scene"]
    values = {**scene.get("slots", {}), **(scene.get("params") or {})}
    for name, (path, _) in scene_pictures(scene, reel).items():
        values[name] = "./assets/" + picture_name(name, path)
    return values


def hidden_areas(reel):
    """{clip id: [areas]} hidden in their last Send or on the board since: once hidden, no new picture shows it."""
    out = {}
    for name in (SEND, "beat-map.state.json"):
        for ident, boxes in ((_json_or_none(Path(reel) / name) or {}).get("broll_masks") or {}).items():
            have = out.setdefault(ident, [])
            have += [box for box in boxes if box not in have]
    return out


def picture_hidden(reel, row):
    """(the still clip made from this picture, the areas hidden on that clip)."""
    clips = (_json_or_none(Path(reel) / "broll/clips.json") or {}).get("clips", [])
    clip = next((c for c in clips if c.get("picture_id") == row["id"]), None)
    return clip, hidden_areas(reel).get(clip["ledger_id"]) if clip else None


def picture_source(reel, path, row):
    """The picture as a graphic may show it: private areas hidden on its still clip stay hidden on the picture."""
    reel = Path(reel)
    clip, boxes = picture_hidden(reel, row)
    if not boxes:
        return path
    # A picture is one frame shown for as long as the graphic likes, so every hidden area stays hidden on all of it.
    boxes = [{k: v for k, v in box.items() if k not in ("from", "to")} for box in boxes]
    try:
        masked = broll_mask.masked_copy(reel, clip["src"], boxes)
        if broll_mask.check(reel, clip["src"], boxes, masked):
            raise ValueError("private areas could not be verified")
        # The still clip is the picture fitted into 1080x1920: take its first frame without the black bars.
        width, height = cutout.frame_size(path)
        fit = min(1080 / width, 1920 / height)
        out = masked.with_suffix(".png")
        whole = "null" if clip.get("framing") == "cover" else (
            f"crop={int(width * fit) // 2 * 2}:{int(height * fit) // 2 * 2}")
        rc, _, err = ffmpeg("-y", "-i", masked, "-frames:v", "1", "-vf", whole, out)
        if rc:
            raise ValueError(tail(err))
        return out
    except Exception:
        raise Stop(1, f"Couldn't hide the private areas on the picture {path.name}, so nothing was rendered. "
                      "Re-open Hide private details on that clip, or ask Claude to check it.") from None


def _json_or_none(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def scene_fill(scene):
    """Only the id, slots and params passed to the scene renderer."""
    return dict(id=scene["id"], slots=scene.get("slots") or {}, params=scene.get("params") or {})


def scene_fill_hash(scene):
    data = json.dumps(scene_fill(scene), sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def scene_title(sid, reel=None):
    """The Beat Map's sceneTitle fallback, with catalog titles preferred."""
    spec = json.loads((scene_check.scene_dir(sid, reel) / "scene.json").read_text(encoding="utf-8"))
    words = re.sub(r"^hf-", "", sid).replace("-", " ")
    return spec.get("title") or spec.get("label") or words[:1].upper() + words[1:]


def scene_box_entry(source, rendered, box, kind):
    entry = dict(scene=rendered["id"], fill=scene_fill_hash(rendered), box=box, kind=kind)
    if scene_fill_hash(source) != entry["fill"]:
        # Automatic brand, entrance and placement params must not stale the board's unchanged fill.
        entry.update(source_fill=scene_fill_hash(source), render_fill=copy.deepcopy(scene_fill(rendered)))
    return entry


def read_scene_boxes(path):
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        return doc["beats"] if doc.get("schema") == 1 and isinstance(doc.get("beats"), dict) else {}
    except (OSError, ValueError, AttributeError, KeyError, TypeError):
        return {}


def write_scene_boxes(path, beats):
    write_json(path, dict(schema=1, beats=beats))


def write_omitted_scene_boxes(path, sources, beats, *, layers="all", reel=None):
    """Record scenes removed with a placement note, including plain-hook replacements."""
    if layers not in ("all", "overlay"):
        return {}  # These layers do not render or measure scenes; preserve the box file.
    entries = {}
    for beat in beats:
        bid = str(beat["id"])
        if bid in sources and not beat.get("scene"):
            source = sources[bid]
            kind = json.loads((scene_check.scene_dir(source["id"], reel) / "scene.json").read_text(encoding="utf-8"))["kind"]
            entries[bid] = dict(scene_box_entry(source, source, None, kind), omitted=True)
    write_scene_boxes(path, entries)
    return entries


def matching_scene_box(entries, beat_id, scene):
    entry = entries.get(str(beat_id))
    if not isinstance(entry, dict) or entry.get("scene") != scene["id"] or "box" not in entry:
        return None
    current = scene_fill_hash(scene)
    if "source_fill" in entry:
        rendered = entry.get("render_fill")
        if (entry["source_fill"] != current or not isinstance(rendered, dict)
                or rendered.get("id") != scene["id"] or scene_fill_hash(rendered) != entry.get("fill")):
            return None
    elif entry.get("fill") != current:
        return None
    box = entry["box"]
    if box is not None and not (isinstance(box, list) and len(box) == 4
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in box)
            and 0 <= box[0] < box[2] <= 1080 and 0 <= box[1] < box[3] <= 1920):
        return None
    return entry


def parse_scene_bbox(log):
    """Union ffmpeg bbox's inclusive pixel bounds; a transparent frame has w=h=0."""
    boxes, seen = [], False
    for line in log.splitlines():
        match = re.search(r"x1:(\d+)\s+x2:(\d+)\s+y1:(\d+)\s+y2:(\d+)\s+w:(\d+)\s+h:(\d+)", line)
        if match is None:
            continue
        seen = True
        x0, x1, y0, y1, w, h = map(int, match.groups())
        if w and h:
            boxes.append((x0, y0, x1 + 1, y1 + 1))
    if not seen:
        raise ValueError("No frame boxes were measured.")
    return ([min(b[0] for b in boxes), min(b[1] for b in boxes),
             max(b[2] for b in boxes), max(b[3] for b in boxes)] if boxes else None)


def measure_scene_box(mov, env):
    # Normalize before bbox, so preview and master boxes always use master pixels. A picture that fills the frame is
    # saved without see-through pixels: the first format gives it some, so it measures as the whole frame.
    rc, out, err = run([rt.tool("ffmpeg"), "-nostdin", "-hide_banner", "-v", "info", "-i", mov,
                       "-an", "-vf", "format=rgba,alphaextract,format=gray,scale=1080:1920,"
                       "lut=y='if(gte(val,64),255,0)',bbox=min_val=1", "-f", "null", "-"], env, 120)
    if rc:
        raise Stop(1, "The card's visible position couldn't be measured. Make the preview again.", tail(err))
    try:
        return parse_scene_bbox(err + out)
    except ValueError:
        raise Stop(1, "The card's visible position couldn't be measured. Make the preview again.") from None


def overlay_dy(box, band, safe, *, explicit=False, obstacles=()):
    """Try above the face, then below, keeping the same gap from other cards."""
    import placer
    if explicit or box is None or band is None or not placer.hits(box, band, placer.CAPTION_PAD):
        return None
    up = math.floor(band[1] - placer.UNDER_HEAD_GAP - box[3])
    down = math.ceil(band[3] + placer.UNDER_HEAD_GAP - box[1])
    for dy in (up, down):
        moved = (box[0], box[1] + dy, box[2], box[3] + dy)
        if (-1400 <= dy <= 1400
                and safe[1] <= moved[1] and moved[3] <= safe[3]
                and not placer.hits(moved, band, placer.CAPTION_PAD)
                and not any(placer.hits(moved, other, placer.UNDER_HEAD_GAP) for other in obstacles)):
            return dy
    return None


def overlay_card_dy(beat, beats, entries, band, safe, *, explicit=False):
    """Choose against this pass's latest measured boxes, independent of beat layout."""
    entry = entries[str(beat["id"])]
    if entry["kind"] != "overlay" or beat["scene"]["id"] in ("hf-callout", "hf-hook-title"):
        return None
    obstacles = []
    for other in beats:
        if (other["id"] == beat["id"] or other["start_f"] >= beat["end_f"]
                or beat["start_f"] >= other["end_f"]):
            continue
        measured = entries.get(str(other["id"]))
        if measured and measured["kind"] == "overlay" and measured["box"] is not None:
            obstacles.append(measured["box"])
    return overlay_dy(entry["box"], band, safe, explicit=explicit, obstacles=obstacles)


def overlay_card_placement(ctx, beat, beats, entries, *, explicit=False):
    """Protect only the visible face, retaining every measured card obstacle."""
    import placer
    head = placer.visible_head_box_at(ctx, beat["start_f"], beat["end_f"] - 1)
    if head is None and ctx["median_box"] is None and placer.speaker_spans(ctx, beat["start_f"], beat["end_f"] - 1):
        return None, "The overlay cards weren't checked against your face because no face anchors were found."
    return overlay_card_dy(beat, beats, entries, placer.face_band(head), placer.SAFE, explicit=explicit), None


def face_clear_placement(head, size, floor, candidate):
    """Try full-size above, then below; only then shrink in the same order."""
    import placer
    safe_top, safe_bottom = placer.SAFE[1], placer.SAFE[3]
    protected = placer.face_band(head)
    regions = [(safe_top, min(safe_bottom, protected[1] - placer.UNDER_HEAD_GAP)),
               (max(safe_top, protected[3] + placer.UNDER_HEAD_GAP), safe_bottom)]
    while size >= floor:
        for lo, hi in regions:
            if hi > lo:
                placed = candidate(lo, hi, size)
                if placed is not None:
                    return placed
        size -= 1
    return None


def hook_title_placement(ctx, beat):
    """Fit above or below the protected face, else request a plain still."""
    import placer
    explicit = beat["scene"].get("params", {})
    placed = {"top": 220, "height": 1250, "size": 120}
    head = placer.visible_head_box_at(ctx, beat["start_f"], beat["end_f"] - 1)
    if head is None:
        placed.update({k: explicit[k] for k in placed if k in explicit})
        note = ("The hook title wasn't checked against your face because no face anchors were found."
                if ctx["median_box"] is None and placer.speaker_spans(ctx, beat["start_f"], beat["end_f"] - 1) else None)
        return placed, note
    title = beat["scene"].get("slots", {}).get("title", "Nobody tells you this about editing")

    def required_height(size):
        # The line is 640px wide; include its breath and the bow's 6-degree tilt.
        lines = title_lines(title, 640, size)
        half = lines * size * 1.05 * 1.035 / 2
        angle = math.radians(6)
        projected = half * math.cos(angle) / (1 - half * math.sin(angle) / 950)
        return 2 * projected + 48  # room for fringe and rest blur

    def candidate(lo, hi, size):
        top = explicit.get("top", lo)
        height = explicit.get("height", max(0, hi - top))
        if "height" not in explicit and lo >= placer.face_band(head)[3] + placer.UNDER_HEAD_GAP:
            # Only occupy the measured lower title, leaving captions room beneath it.
            height = min(height, math.ceil(required_height(size)))
        if lo <= top and top + height <= hi and required_height(size) <= height:
            return dict(top=top, height=height, size=size)

    size = explicit.get("size", 120)
    placed = face_clear_placement(head, size, size if "size" in explicit else 56, candidate)
    if placed is None:
        return None, "The hook title didn't fit above or below your face, so a plain hook title is used."
    return placed, None


CALLOUT_DROP = ("The highlighted sentence didn't fit clear of your face on this beat, so it was left out. "
                "Shorten the sentence or pick another card.")


def callout_box(scene, params=None):
    """Conservative wrapped text bounds, including the 24px entrance travel."""
    params = params if params is not None else scene.get("params", {})
    size, centre = params.get("size", 72), params.get("top", 845)
    text = scene.get("slots", {}).get("text", "")
    # Use wide glyph advances for every word as well as the shared wrapping estimate.
    chars = max(1, math.floor(840 / size))
    lines = max(title_lines(text, 840, size), len(textwrap.wrap(" ".join(text.split()), width=chars)), 1)
    half = lines * size * 1.3 / 2
    return (90, centre - half, 930, centre + half + 24)


def callout_placement(ctx, beat):
    import placer
    scene = beat["scene"]
    explicit = scene.get("params", {})
    placed = dict(top=explicit.get("top", 845), size=explicit.get("size", 72))
    head = placer.visible_head_box_at(ctx, beat["start_f"], beat["end_f"] - 1)
    if head is None:
        note = ("The highlighted sentence wasn't checked against your face because no face anchors were found."
                if ctx["median_box"] is None and placer.speaker_spans(ctx, beat["start_f"], beat["end_f"] - 1) else None)
        return placed, note
    protected = placer.face_band(head)

    def clear(box):
        return placer.SAFE[1] <= box[1] and box[3] <= placer.SAFE[3] and not placer.hits(box, protected)

    if clear(callout_box(scene, placed)):
        return placed, None

    def candidate(lo, hi, size):
        height = callout_box(scene, dict(top=0, size=size))[3] - callout_box(scene, dict(top=0, size=size))[1]
        params = dict(top=lo + (height - 24) / 2, size=size)
        if height <= hi - lo and clear(callout_box(scene, params)):
            return params

    placed = face_clear_placement(head, placed["size"], 36, candidate)
    if placed is None:
        return None, CALLOUT_DROP
    declared = scene_params(scene, ctx.get("reel_dir"))
    changed = {key for key in ("top", "size") if key in explicit
               and explicit[key] != declared[key]["default"] and placed[key] != explicit[key]}
    if "top" in changed:
        return placed, "Your position for the highlighted sentence would cover your face, so it was moved."
    if "size" in changed:
        return placed, "Your size for the highlighted sentence didn't fit clear of your face, so it was made smaller."
    return placed, None


def placement_hooks(inp):
    """Plain hooks plus fitted scene text boxes, solely for placement and QA."""
    hooks = list(inp["hooks"])
    for beat in inp["beats"]:
        scene = beat.get("scene")
        if scene and scene["id"] == "hf-hook-title":
            params = scene["params"]
            hooks.append(dict(text=scene["slots"]["title"], start_f=beat["start_f"], end_f=beat["end_f"],
                              kind="scene",
                              box=[60, params["top"], 960, params["top"] + params["height"]],
                              spoken=False, word_count=len(hook_words(scene["slots"]["title"])), shown_words=[]))
        elif scene and scene["id"] == "hf-callout":
            hooks.append(dict(text=scene["slots"]["text"], start_f=beat["start_f"], end_f=beat["end_f"],
                              box=list(callout_box(scene)), label="highlighted sentence",
                              spoken=False, word_count=len(hook_words(scene["slots"]["text"])), shown_words=[]))
        if scene and scene["id"] in ("hf-hook-title", "hf-callout"):
            measured = inp.get("scene_boxes", {}).get(str(beat["id"]))
            if measured is not None:
                if measured["box"] is None:
                    hooks.pop()
                else:
                    hooks[-1]["box"] = measured["box"]
    return hooks


def graphic_obstacles(scene_files, measured):
    """[(start_f, end_f, box)] for graphics that draw words or a card on part of the picture: captions go elsewhere.
    A graphic over half the picture or more is the picture itself."""
    found = []
    for b, _ in scene_files:
        box = measured[str(b["id"])]["box"]
        if box and (box[2] - box[0]) * (box[3] - box[1]) < 1080 * 1920 / 2:
            found.append((b["start_f"], b["end_f"], box))
    return found


def clear_callouts_from_captions(inp, ctx, bands, placement_state=None):
    """If captions have no clear spot, leave out their overlapping sentence card."""
    import placer
    dropped = False
    for beat in inp["beats"]:
        scene = beat.get("scene")
        if scene and scene["id"] == "hf-callout" and any(
                b["start_f"] < beat["end_f"] and b["end_f"] >= beat["start_f"]
                and placer.hits(b["box"], callout_box(scene), placer.CAPTION_PAD) for b in bands):
            beat["scene"] = None
            dropped = True
    if dropped:
        inp["scened"] = [b for b in inp["beats"] if b.get("scene") is not None]
        placer.set_hook_stills(ctx, placement_hooks(inp))
        if placement_state is not None:
            notes, fallbacks = placement_state
            ctx["notes"] = list(notes)
            if fallbacks is None:
                ctx.pop("fallbacks", None)
            else:
                ctx["fallbacks"] = list(fallbacks)
    return dropped


def place_hook_titles(inp, ctx):
    """Drop unfit prism scenes only for this render; preserve their title in a still."""
    notes = []
    for beat in inp["beats"]:
        scene = beat.get("scene")
        if scene and scene["id"] == "hf-callout":
            placed, note = callout_placement(ctx, beat)
            if placed is None:
                beat["scene"] = None
            else:
                scene.setdefault("params", {}).update(placed)
            if note and note not in notes:
                notes.append(note)
            continue
        if not scene or scene["id"] != "hf-hook-title":
            continue
        placed, note = hook_title_placement(ctx, beat)
        if placed is not None:
            scene.setdefault("params", {}).update(placed)
        else:
            beat["scene"] = None
            text = scene["slots"]["title"]
            if beat["start_f"] == 0:
                hook = plain_hook(text, beat, inp["rate"], inp.get("timed_words") or inp["words"], inp["total"])
                inp["hooks"] = [h for h in inp["hooks"] if h["start_f"] != 0] + [hook]
                inp.update(hook_text=text, hook_f=hook["end_f"], hook_spoken=hook["spoken"])
            else:
                inp["hooks"].append(dict(text=text, start_f=beat["start_f"],
                                         end_f=min(beat["end_f"], beat["start_f"] + round(HOOK_MAX_S * inp["rate"])),
                                         spoken=False, word_count=len(hook_words(text)), shown_words=[]))
        if note and note not in notes:
            notes.append(note)
    inp["scened"] = [b for b in inp["beats"] if b.get("scene") is not None]
    import placer
    placer.set_hook_stills(ctx, placement_hooks(inp))
    return notes


def choose_audio(reel, inp, tier):
    report = None
    try:
        report = json.loads((reel / "sound" / "mix-report.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    final = reel / "sound" / "final.mp4"
    kind, line = audio_choice(report, packet_md5(inp["master"], "v") if report else "", final.is_file())
    if line:
        print(f"note: the {tier} uses the cut's own sound: {line}")
    if kind == "mix":
        if tier == "master":
            try:
                mix_approval.require_approved_mix(reel, final)
            except mix_approval.MixApprovalError as error:
                raise Stop(1, str(error)) from None
        rows = licence_rows.music({"reel_dir": reel, "fps": float(inp["rate"]), "cuts": inp["cuts"],
                                 "beats": inp["beats"], "render": None})
        blocks = [r["msg"] for r in rows if r["level"] == "block"]
        if blocks and tier == "master":
            raise Stop(1, *[f"✗ {m}" for m in blocks], "The Master wasn't made: fix the music's licence row, "
                                                         "or pick other music on the Sound board.")
        for m in blocks:
            print(f"warning: {m} (the Master will refuse until it's fixed)")
    return kind, (final if kind == "mix" else inp["master"])


# ---- render --------------------------------------------------------------------------------------------------
def lint_or_stop(proj, what="the composition", env=None):
    """TRI-3, the gate before every render: `hyperframes lint --json` -> (ok, plain lines). Any error (or a lint
    that can't run) makes ok False and the render must not start; warnings are lines and the render goes on."""
    rc, out, err = run(rt.hyperframes_cmd("lint", proj, "--json"), env or rt.hyperframes_env(), 600)
    kill_warm()
    try:
        j = json.loads(out[out.index("{"):])
        errors = j["errorCount"]
        found = j.get("findings") or []
    except (ValueError, KeyError):
        return False, [f"✗ The layout check couldn't run on {what} (exit {rc}: {tail(out + err)}); run it again, "
                       f"and if it fails twice offer the failure report."]
    lines = [f"✗ {what}: {f.get('message', '')} [{f.get('code', '?')}]" for f in found if f.get("severity") == "error"]
    if errors and not lines:
        lines = [f"✗ {what}: {errors} layout errors"]
    lines += [f"warning: {what}: {f.get('message', '')} [{f.get('code', '?')}]" for f in found
              if f.get("severity") != "error"
              and f.get("code") != "composition_file_too_large"]  # about our own generated page
    return not errors, lines


@contextlib.contextmanager
def no_history(env):
    """HyperFrames keeps an undo copy of every project it renders, for good (25 GB after a few hundred). Ours are
    throwaway: the copy goes in a temp folder that is deleted with the render."""
    with tempfile.TemporaryDirectory(prefix="editor-hf-history-", ignore_cleanup_errors=True) as folder:
        yield dict(env, HYPERFRAMES_HISTORY_ROOT=folder)


def hf_render(proj, out, env, what, extra, *, tier=None):
    ok, lines = lint_or_stop(proj, what, env)
    print(f"info: lint {what}: {sum(l.startswith('✗') for l in lines)} errors, "
          f"{sum(l.startswith('warning:') for l in lines)} warnings")
    if not ok:
        raise Stop(1, *lines, "Nothing was rendered.")
    for line in lines:
        print(line)
    if tier == "master":
        free_mb, gpu = free_ram_mb(), rt.has_nvidia_gpu()
        workers, heap_mb = master_budget(free_mb, gpu)
        env = dict(env)
        options = re.sub(r'(?<!\S)(?:"--max-old-space-size(?:=|\s+)\d+"|'
                         r'--max-old-space-size(?:=|\s+)(?:"\d+"|\d+))(?=\s|$)',
                         "", env.get("NODE_OPTIONS", "")).strip()
        env["NODE_OPTIONS"] = f"{options} --max-old-space-size={heap_mb}".strip()
        extra = [*extra, "--workers", str(workers)]
        memory = "free RAM unknown" if free_mb is None else f"{free_mb / 1024:.1f} GB free"
        print(f"info: master render: {workers} worker{'s' if workers != 1 else ''}, {heap_mb} MB Node heap "
              f"({'NVIDIA GPU' if gpu else 'CPU only'}, {memory})")
    t0 = time.perf_counter()
    print(f"Rendering the {what}.", flush=True)
    with no_history(env) as env:
        rc, o, e = run(rt.hyperframes_cmd("render", proj, *extra, "-o", out), env, progress=what)
        kill_warm()
    if rc != 0 or not out.is_file():
        cause = render_cause(o + "\n" + e)
        reason = cause if cause.startswith("ran out of memory") else f"stopped (exit {rc}: {cause})"
        raise Stop(1, f"✗ The {what} render {reason}; run it again, and if it fails "
                      f"twice offer the failure report.")
    print(f"info: {what} rendered in {time.perf_counter() - t0:.1f} s")


def scene_project(dst, beat, rate, reel=None):
    sid = beat["scene"]["id"]
    check_reel_scenes([beat], reel)
    folder = scene_check.scene_dir(sid, reel)
    src = (folder / "scene.html").read_text(encoding="utf-8")
    root = re.search(r'<[^>]*\bdata-composition-id="%s"[^>]*>' % re.escape(sid), src)
    if not root or 'data-duration="' not in root.group(0):
        raise Stop(1, f"✗ The {sid} scene has no root duration to set; the scene file is damaged, reinstall the editor.")
    tag = re.sub(r'data-duration="[^"]*"', f'data-duration="{ts(beat["end_f"] - beat["start_f"], rate)}"',
                 root.group(0), count=1)
    (dst / "vendor").mkdir(parents=True)
    shutil.copy2(P / "runtime" / "gsap" / "gsap.min.js", dst / "vendor" / "gsap.min.js")
    shutil.copytree(P / "runtime" / "fonts", dst / "fonts")
    page = src[:root.start()] + tag + src[root.end():]
    face = beat.get("_font_face")
    if face is None and beat["scene"].get("params", {}).get("font"):
        font = bundled_fonts.parse_font(beat["scene"]["params"]["font"])
        if bundled_fonts.find(**font):
            face, _ = saved_style.font_choice(font)
    if face:
        rule = bundled_fonts.css_face(face["family"], face["weight"], face["style"])
        rule += (f'\n#{sid}, #{sid} * {{ font-family: "{face["family"]}" !important; '
                 f'font-weight: {face["weight"]} !important; font-style: {face["style"]} !important; '
                 'font-synthesis: none; }')
        page = page.replace("</head>", f"<style>{rule}</style>\n</head>", 1)
    if sid.startswith("reel-"):
        for name, source in scene_check.reel_assets(folder, src).items():
            (dst / "assets").mkdir(exist_ok=True)
            shutil.copy2(source, dst / "assets" / name)
    (dst / "index.html").write_bytes(page.encode("utf-8"))


# ---- N3: 3D scenes (category "3d", layer band 300-399, three.js from ./vendor) ----
Z_3D = 300
THREE_RUNTIME = P / "runtime" / "three"
_n3_scene_project = scene_project


def scene_is_3d(beat, reel=None):
    scene = beat.get("scene")
    if not scene:
        return False
    spec = json.loads((scene_check.scene_dir(scene["id"], reel) / "scene.json").read_text(encoding="utf-8"))
    return spec.get("category") == "3d"


def scene_z(beat, i, reel=None):
    if scene_is_3d(beat, reel):
        z = Z_3D + i
        if z >= 400:
            raise Stop(1, "This reel has more scenes than the 3D layer holds; use fewer scenes.")
        return z
    return Z_SCENE + i


def scene_project(dst, beat, rate, reel=None):
    result = _n3_scene_project(dst, beat, rate, reel)
    if scene_is_3d(beat, reel):
        files = ("three.module.js", "three.core.js")
        if not all((THREE_RUNTIME / name).is_file() for name in files):
            raise Stop(1, "The 3D engine files are missing, reinstall the editor.")
        for name in files:
            shutil.copy2(THREE_RUNTIME / name, dst / "vendor" / name)
    return result


# ---- G2-c: copy exactly the optional local runtime files a scene names ----
MOTION_RUNTIME = P / "runtime" / "motion"
_g2c_scene_project = scene_project


def scene_project(dst, beat, rate, reel=None):
    result = _g2c_scene_project(dst, beat, rate, reel)
    html = (scene_check.scene_dir(beat["scene"]["id"], reel) / "scene.html").read_text(encoding="utf-8")
    parser = scene_check._N3Scripts()
    parser.feed(html)
    sources = [attrs.get("src") for attrs, _ in parser.scripts]
    if scene_check.MOTION_SRC in sources:
        source = MOTION_RUNTIME / "motion.js"
        if not source.is_file():
            raise Stop(1, "The Motion engine file is missing, reinstall the editor.")
        shutil.copy2(source, dst / "vendor" / source.name)
    if scene_is_3d(beat, reel):
        # Validate before using map values as filesystem paths.
        maps = [body for attrs, body in parser.scripts if attrs.get("type", "").strip().lower() == "importmap"]
        if maps:
            try:
                doc = json.loads(maps[0])
                imports = doc["imports"]
                if (len(maps) != 1 or set(doc) != {"imports"} or "three" not in imports
                        or not all(scene_check.LEAD_IMPORTS.get(k) == v for k, v in imports.items())):
                    raise ValueError
            except (ValueError, TypeError, KeyError, AttributeError):
                raise Stop(1, "The 3D scene import map is invalid; use the shipped local engine files.")
            for value in imports.values():
                name = value.removeprefix("./vendor/")
                source = THREE_RUNTIME / name
                if not source.is_file():
                    raise Stop(1, "The 3D engine files are missing, reinstall the editor.")
                shutil.copy2(source, dst / "vendor" / name)
    return result


# ---- picture slots: copy each filled picture next to the page ----
_p_scene_project = scene_project


def scene_project(dst, beat, rate, reel=None):
    result = _p_scene_project(dst, beat, rate, reel)
    for name, (path, row) in scene_pictures(beat["scene"], reel).items():
        source = picture_source(reel, path, row)
        (dst / "assets").mkdir(exist_ok=True)
        target = dst / "assets" / picture_name(name, path)
        shutil.copy2(source, target)
        if source == path and footage_check.digest(target) != row["sha256"]:
            raise Stop(1, f"✗ The picture {path.name} changed while it was being copied; run it again.")
    return result


def safe_id(bid, i):
    return bid if re.fullmatch(r"[A-Za-z0-9_-]+", bid) else f"beat-{i}"


def broll_name(beat, i):
    # Include the index so two ids that need sanitizing can never collide.
    return f"broll-{safe_id(beat['id'], i)}-{i}"


def main_html(inp, w, h, scene_files, layers="all"):
    if layers not in ("all", "aroll", "overlay", "captions"):
        raise ValueError("unknown render layers")
    which = layers
    slots = world_face_slots(inp.get("beats", []), inp.get("reel_dir")) if which in ("all", "aroll") else []
    face_ctx = world_face_context(inp) if scene_files and slots else None
    if which == "aroll":
        inp = dict(inp, beats=[], under=[], hook_f=0, hooks=[], captions=None)
        scene_files = []
    elif which == "captions":
        inp = dict(inp, beats=[], under=[], hook_f=0, hooks=[], track={"keys": [], "tweens": [], "style": {}})
        scene_files = []
    elif which == "overlay":
        inp = dict(inp, captions=None)
    rate, s = inp["rate"], w / 1080
    track = inp.get("track") or {"keys": [], "tweens": [], "style": {}}
    baked = baked_spans(track, inp.get("beats", []), inp["total"]) if which == "overlay" else []
    if which == "overlay":
        track = dict(track, keys=[], tweens=[])
    lays = {}

    def lay(name):
        if name not in lays:
            lays[name] = layout(name, s)
        return lays[name]
    # the box takes the layout, the wrapper takes the style's scale and zoom centre; the video is never animated
    layers = [f'      <div id="aroll-box" class="band" style="z-index: {Z_AROLL}; overflow: hidden">'
              f'<div id="aroll-move" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%">'
              f'<video id="aroll" class="clip" src="media/aroll.mp4" data-start="0" '
              f'data-duration="{ts(inp["total"], rate)}" data-track-index="0" muted playsinline preload="auto" '
              f'style="width: 100%; height: 100%"></video></div></div>'] if which in ("all", "aroll") else []
    tl = []
    styled = set()  # CSS a reel only needs when it places footage or draws the cutout

    stills = {c.get("ledger_id") for c in (_json_or_none(Path(inp.get("reel_dir") or ".") / "broll/clips.json")
                                           or {}).get("clips", []) if c.get("still")}

    def drift(i, b, content):
        """A still picture never sits dead still: a slow push in, which can't uncover an edge."""
        if b["broll"].get("ledger_id") not in stills:
            return content
        secs_ = secs(us(b["end_f"], rate) - us(b["start_f"], rate))
        tl.append(f'        tl.fromTo("#drift-{i}", {{ scale: 1 }}, {{ scale: {DRIFT}, duration: {secs_}, ease: "none", '
                  f'immediateRender: false }}, {at(b["start_f"], rate)});')
        return (f'<div id="drift-{i}" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%">'
                f'{content}</div>')

    def show(element, start, end):
        tl.append(f'        tl.set("#{element}", {{ autoAlpha: 1, immediateRender: {"true" if start == 0 else "false"} }}, '
                  f'{at(start, rate)});')
        if end < inp["total"]:
            tl.append(f'        tl.set("#{element}", {{ autoAlpha: 0, immediateRender: false }}, {at(end, rate)});')

    def video(vid, src, start, end, media_start, track_index, css="", style=""):
        return (f'<video id="{vid}" class="clip{css}" src="{src}" data-start="{ts(start, rate)}" '
                f'data-duration="{ts(end - start, rate)}" data-media-start="{ts(media_start, rate)}" '
                f'data-track-index="{track_index}" muted {style}playsinline preload="auto"></video>')

    for i, b in enumerate(b for b in inp.get("beats", []) if b.get("broll")):
        clip, name = b["broll"], broll_name(b, i)
        place = "top" if b.get("you") == "below" else clip.get("place", "full")
        if place != "full":  # a placed clip sits on a blurred copy of itself, never on flat black
            styled.add("placed")
            track_index = len(scene_files) + 1 + i * 2
            layers.append('<div class="band" style="z-index: 200">' + video(
                name + "-back", f"media/{name}-back.mp4", b["start_f"], b["end_f"], clip["in"], track_index,
                " broll-back placed-back") + '</div>')
            x, y, pw, ph = (0, 0, 1080, TOP_H) if place == "top" else CARD
            frame = (f"border-bottom: {10 * s:g}px solid #fff; box-shadow: 0 {24 * s:g}px {60 * s:g}px rgba(0,0,0,0.6)"
                     if place == "top" else
                     f"border: {12 * s:g}px solid #fff; border-radius: {44 * s:g}px; transform: rotate(-4deg); "
                     f"box-shadow: 0 {60 * s:g}px {100 * s:g}px rgba(0,0,0,0.75)")
            fit = "contain" if clip["fit"] == "blur-fill" else "cover"
            layers.append(f'<div id="place-{i}" class="band broll-placed" style="z-index: 200; left: {x * s:g}px; '
                          f'top: {y * s:g}px; width: {pw * s:g}px; height: {ph * s:g}px; overflow: hidden; {frame}; '
                          f'opacity: 0; visibility: hidden">' + drift(i, b, video(
                name, f"media/{name}.mp4", b["start_f"], b["end_f"], clip["in"], track_index + 1,
                style=f'style="object-fit: {fit}" ')) + '</div>')
            show(f"place-{i}", b["start_f"], b["end_f"])
            continue
        videos = []
        move = focus_move(inp.get("reel_dir"), b)
        fits = ("broll-back", "broll-front") if clip["fit"] == "blur-fill" else ("broll-back", "") if move else ("",)
        if move:
            styled.add("placed")  # the soft copy is grown a little, so its blurred edges stay off screen
        for j, css in enumerate(fits):
            # every <video> needs an id (HyperFrames finds media by id; without one it renders frozen), and the
            # blurred back plate reads its own copy so the two never look like one duplicated media entry
            vid = name + ("-back" if css == "broll-back" else "")
            if move and css == "broll-back":
                css += " placed-back"
            videos.append(f'<video id="{vid}" class="clip {css}" src="media/{vid}.mp4" '
                          f'data-start="{ts(b["start_f"], rate)}" data-duration="{ts(b["end_f"] - b["start_f"], rate)}" '
                          f'data-media-start="{ts(clip["in"], rate)}" data-track-index="{len(scene_files) + 1 + i * 2 + j}" '
                          f'muted playsinline preload="auto"></video>')
        if move:  # the subject slides up, above the speaker's head
            zoom, down = move
            fade = (f"; -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - {200 * s:g}px), transparent)"
                    if clip["fit"] == "cover" and 1920 * zoom + down < 1920 else "")
            videos[-1] = (f'<div style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; '
                          f'transform-origin: 50% 0; transform: translate(0px, {down * s:g}px) scale({zoom:g}){fade}">'
                          f'{videos[-1]}</div>')
        layers.append('<div class="band" style="z-index: 200">' + drift(i, b, "".join(videos)) + '</div>')
    for k in track["keys"]:  # a key = the whole a-roll state, set hard on its frame
        t, imm = at(k["f"], rate), "true" if k["f"] == 0 else "false"
        tl.append(f'        tl.set("#aroll-move", {{ scale: {k["scale"]}, transformOrigin: "{origin(k["ox"], k["oy"])}", '
                  f'immediateRender: {imm} }}, {t});')
        tl.append(f'        tl.set("#aroll-box", {{ {geom(lay(k["layout"]))}, {chrome(lay(k["layout"]))}, '
                  f'immediateRender: {imm} }}, {t});')
    for m in track["tweens"]:  # a move = one fromTo, starting AND ending on whole frames (F-13)
        t0 = at(m["start_f"], rate)
        end = (f'duration: {secs(us(m["end_f"], rate) - us(m["start_f"], rate))}, ease: "{m["ease"]}", '
               f'immediateRender: false }}, {t0});')
        if m["prop"] == "scale":
            tl.append(f'        tl.fromTo("#aroll-move", {{ scale: {m["from"]} }}, {{ scale: {m["to"]}, {end}')
        elif m["prop"] == "origin":
            tl.append(f'        tl.fromTo("#aroll-move", {{ transformOrigin: "{origin(*m["from"])}" }}, '
                      f'{{ transformOrigin: "{origin(*m["to"])}", {end}')
        else:  # a layout move: the geometry moves; stacking and ring are the pip side's for the whole move
            a, b = lay(m["from"]), lay(m["to"])
            tl.append(f'        tl.set("#aroll-box", {{ {chrome(a if a["z"] > b["z"] else b)}, immediateRender: false }}, '
                      f'{t0});')
            tl.append(f'        tl.fromTo("#aroll-box", {{ {geom(a)} }}, {{ {geom(b)}, {end}')
            tl.append(f'        tl.set("#aroll-box", {{ {chrome(b)}, immediateRender: false }}, {at(m["end_f"], rate)});')
    # A world beat owns the outer face slot, even while a style tween crosses it.
    # CSS overrides drop scale only inside the beat; the original timeline resumes
    # at its exact current state on end_f, without rewriting or splitting its moves.
    slot_css = ""
    for name in sorted({name for _, _, name in slots}):
        face = lay(name)
        x, y, fw, fh = face["box"]
        selector = f'#aroll-box[data-world-face="{name}"]'
        slot_css += (f'{selector} {{ transform: translate({x:g}px, {y:g}px) !important; '
                     f'width: {fw:g}px !important; height: {fh:g}px !important; '
                     f'border-radius: {face["radius"]:g}px !important; '
                     f'box-shadow: {face["shadow"]} !important; z-index: {face["z"]} !important; '
                     f'clip-path: {face.get("clip", "none")} !important; }}\n'
                     f'{selector} #aroll-move {{ transform: none !important; }}\n')
    for frame in sorted({f for a, e, _ in slots for f in (a, e)}):
        name = next((name for a, e, name in slots if a <= frame < e), "")
        tl.append(f'        tl.set("#aroll-box", {{ attr: {{ "data-world-face": "{name}" }}, '
                  f'immediateRender: {"true" if frame == 0 else "false"} }}, {at(frame, rate)});')
    for i, (b, name) in enumerate(scene_files):
        spec = {}
        if b.get("scene") and b["scene"]["id"].startswith("reel-"):
            spec = json.loads((scene_check.scene_dir(b["scene"]["id"], inp.get("reel_dir")) / "scene.json").read_text(encoding="utf-8"))
        scene_style = ""
        if spec.get("kind") == "world":
            problem = world_area_problem(b, spec, inp.get("reel_dir"), ctx=face_ctx)
            if problem:
                raise Stop(1, problem)
            x, y, sw, sh = world_area(spec["area"])
            scene_style = (f'style="left: {x * s:g}px; top: {y * s:g}px; width: {sw * s:g}px; '
                           f'height: {sh * s:g}px; object-fit: fill" ')
        z = scene_z(b, i, inp.get("reel_dir"))
        if scene_behind(b, inp.get("reel_dir")):
            z = Z_BEHIND + i
        if z >= Z_PIP:
            raise Stop(1, "✗ This reel has more scenes than the scene layer holds; use fewer scenes.")
        layers.append(f'      <div class="band" style="z-index: {z}"><video id="scene-{name}" class="clip" '
                      f'src="media/{name}.mov" data-start="{ts(b["start_f"], rate)}" '
                      f'data-duration="{ts(b["end_f"] - b["start_f"], rate)}" data-track-index="{i + 1}" muted '
                      f'{scene_style}playsinline preload="auto"></video></div>')
    for i, b in enumerate(b for b in inp.get("beats", []) if you_shown(b)):
        cut = inp.get("you", {}).get(b["id"])
        if cut is None:
            raise Stop(1, f"✗ beat {b['id']}: the cutout for this line wasn't made; make the preview again.")
        styled.add("you")
        start, end, media = b["start_f"], b["end_f"], cut["media_start_f"]
        room = cut.get("room_start_f", media)
        x, y, fw, fh = (v * s for v in cut["place"]["frame"])
        clip_path = ""
        if cut["place"]["window"]:  # the box: the camera picture in a window, the head breaking out of its top
            wx, wy, ww, wh = (v * s for v in cut["place"]["window"])
            r = 38 * s
            layers.append(f'<div id="you-window-{i}" class="band" style="z-index: {Z_BOX}; opacity: 0; visibility: hidden">'
                          f'<div class="you-window" style="left: {wx:g}px; top: {wy:g}px; width: {ww:g}px; '
                          f'height: {wh:g}px; border-radius: {r:g}px; box-shadow: 0 0 0 {6 * s:g}px #fff, '
                          f'0 {30 * s:g}px {60 * s:g}px rgba(0,0,0,0.65)"><div class="you-src" style="left: {x - wx:g}px; '
                          f'top: {y - wy:g}px; width: {fw:g}px; height: {fh:g}px">'
                          + video(f"you-room-{i}", f"media/{cut['name']}-room.mp4", start, end, room, 901 + i * 2)
                          + '</div></div></div>')
            show(f"you-window-{i}", start, end)
            clip_path = (f"; clip-path: inset(0 {w - wx - ww:g}px {h - wy - wh:g}px {wx:g}px "
                         f"round 0 0 {r:g}px {r:g}px)")
        # A body that runs off the bottom gets the stills' dark shade there; one that stops higher fades out, so
        # nobody floats.
        runs_off = bool(not cut["place"]["window"] and cut["place"]["foot"] * s >= .95 * h)  # inside the dark shade
        low = min(h, cut["place"]["foot"] * s)
        # Soft edges wherever the camera frame ends on screen, so nobody floats with a hard cut-off.
        left, right = x > .5, x + fw < w - .5
        sides = (f"-webkit-mask-image: linear-gradient(90deg, {'transparent 0, #000 11%' if left else '#000 0'}, "
                 f"{'#000 89%, transparent 100%' if right else '#000 100%'})")
        low -= y
        bottom = "" if runs_off else (
            f"-webkit-mask-image: linear-gradient(180deg, #000 {low - 320 * s:g}px, transparent {low:g}px)")
        layers.append(f'<div id="you-{i}" class="band" style="z-index: {Z_YOU}; opacity: 0; visibility: hidden{clip_path}">'
                      f'<div class="you-cut" style="left: {x:g}px; top: {y:g}px; width: {fw:g}px; height: {fh:g}px">'
                      f'<div style="{sides}"><div style="{bottom}">'
                      + video(f"you-cut-{i}", f"media/{cut['name']}.mov", start, end, media, 900 + i * 2)
                      + '</div></div></div></div>')
        show(f"you-{i}", start, end)
        if runs_off:
            layers.append(f'<div id="you-shade-{i}" class="band" style="z-index: {Z_YOU}; background: {SHADE}; '
                          f'opacity: 0; visibility: hidden"></div>')
            show(f"you-shade-{i}", start, end)
    if "placed" in styled:
        slot_css += (".band.broll-placed video { width: 100%; height: 100%; }\n"
                     ".band video.placed-back { transform: scale(1.15); }\n")
    if "you" in styled:
        slot_css += (f".band .you-cut {{ position: absolute; filter: drop-shadow(0 {24 * s:g}px {40 * s:g}px "
                     "rgba(0,0,0,0.55)); }\n"
                     ".band .you-cut div { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }\n"
                     ".band .you-window, .band .you-src { position: absolute; }\n"
                     ".band .you-window { overflow: hidden; }\n"
                     ".band .you-cut video, .band .you-src video { width: 100%; height: 100%; }\n")
    for k, u in enumerate(inp["under"]):
        el, n = f'"#underlay-{k}"', u["end_f"] - u["start_f"]
        f = min(FADE_F, n // 2)
        layers.append(f'      <div id="underlay-{k}" class="underlay" style="opacity: 0"></div>')
        if u["start_f"] == 0 or not f:  # a run that starts the reel is opaque at frame 0
            tl.append(f"        tl.set({el}, {{ opacity: 1, immediateRender: {'true' if u['start_f'] == 0 else 'false'} }}, "
                      f"{ts(u['start_f'], rate)});")
        else:
            tl.append(f"        tl.fromTo({el}, {{ opacity: 0 }}, {{ opacity: 1, duration: {ts(f, rate)}, ease: \"none\", "
                      f"immediateRender: false }}, {ts(u['start_f'], rate)});")
        if f:
            tl.append(f"        tl.fromTo({el}, {{ opacity: 1 }}, {{ opacity: 0, duration: {ts(f, rate)}, ease: \"none\", "
                      f"immediateRender: false }}, {ts(u['end_f'] - f, rate)});")
        else:
            tl.append(f"        tl.set({el}, {{ opacity: 0 }}, {ts(u['end_f'], rate)});")
    if track["style"].get("style") == "layout-switch":  # each non-full beat's card plate over the beat's frames
        for k, b in enumerate(b for b in inp["beats"] if b["layout"] != "full"):
            el = f'"#plate-{k}"'
            layers.append(f'      <div id="plate-{k}" class="band" style="z-index: {PLATE_Z}; opacity: 0; '
                          f'visibility: hidden">{lay(b["layout"])["plate"]}</div>')
            tl.append(f"        tl.set({el}, {{ autoAlpha: 1, immediateRender: {'true' if b['start_f'] == 0 else 'false'} "
                      f"}}, {at(b['start_f'], rate)});")
            if b["end_f"] < inp["total"]:
                tl.append(f"        tl.set({el}, {{ autoAlpha: 0, immediateRender: false }}, {at(b['end_f'], rate)});")
    x, y, bw, size = hook_box(w, h)
    hooks = inp.get("hooks", [dict(text=inp["hook_text"], start_f=0, end_f=inp["hook_f"])]
                    if inp["hook_f"] else [])
    for i, hook in enumerate(hooks):
        hid = "hook" if hook["start_f"] == 0 else f"hook-{i}"
        moved = f"; top: {hook['box'][1] * s:.1f}px" if hook.get("box") else ""
        words, look = html.escape(hook["text"]), "plain-hook"
        if hook.get("moved"):
            words, look = f"<span>{words}</span>", "plain-hook moved"
        layers.append(f'      <div id="{hid}" class="{look}" style="opacity: 0; visibility: hidden{moved}">'
                      f'{words}</div>')
        imm = "true" if hook["start_f"] == 0 else "false"
        tl.append(f'        tl.set("#{hid}", {{ xPercent: -50, autoAlpha: 1, immediateRender: {imm} }}, '
                  f'{ts(hook["start_f"], rate)});')
        tl.append(f'        tl.set("#{hid}", {{ autoAlpha: 0, immediateRender: false }}, {ts(hook["end_f"], rate)});')
    caption_css = ""
    doc = inp.get("captions")
    if doc and doc["chunks"]:
        sys.path.insert(0, str(HERE.parents[1] / "reel-captions" / "scripts"))
        import captions
        caption_css, caption_layers, caption_tl = captions.layer(
            doc, [c["box"] for c in doc["chunks"]], s, lambda f: at(f, rate))
        layers.extend(caption_layers)
        tl.extend(caption_tl)
    # --- G5 transitions (VES-1) ---
    # A-roll handoff pages keep the base picture: the Master clip carries the move.
    if which in ("all", "overlay"):
        transition_layers, transition_tl, _, _ = transitions.layer(inp, w, h, rate)
        layers.extend(transition_layers)
        tl.extend(transition_tl)
    # --- end G5 ---
    if baked:
        layers = ['      <div id="handoff-overlay" class="band">' + "\n".join(layers) + '</div>']
        tl.append('        tl.set("#handoff-overlay", { opacity: 1, immediateRender: true }, 0);')
        for span in baked:
            imm = "true" if span["start_f"] == 0 else "false"
            tl.append(f'        tl.set("#handoff-overlay", {{ opacity: 0, immediateRender: {imm} }}, {at(span["start_f"], rate)});')
            tl.append(f'        tl.set("#handoff-overlay", {{ opacity: 1, immediateRender: false }}, {at(span["end_f"], rate)});')
    fill = {"W": str(w), "H": str(h), "UNDERLAY": UNDERLAY, "HOOK_X": f"{x:.1f}", "HOOK_Y": f"{y:.1f}",
            "HOOK_W": f"{bw:.1f}", "HOOK_SIZE": f"{size:.1f}", "DURATION": ts(inp["total"], rate),
            "HOOK_SHADOW": f"0 0 {6 * s:.1f}px rgba(0, 0, 0, 0.9), 0 {2 * s:.1f}px {4 * s:.1f}px rgba(0, 0, 0, 0.9)",
            "LAYERS": "\n".join(layers), "TIMELINE": "\n".join(tl), "CAPTION_CSS": caption_css + slot_css}
    out = TEMPLATE.read_text(encoding="utf-8").replace("#hook {", ".plain-hook {")
    if which in ("overlay", "captions"):
        out = out.replace("background: #000000;", "background: transparent;")
    for k, v in fill.items():
        out = out.replace("{{" + k + "}}", v)
    if "{{" in out:
        raise ValueError("the render template has an unfilled field")
    return out


def reel_light(reel, master, beats):
    """One light correction for the whole reel, cutouts and camera shots alike: the middle strength of the lines that
    cut you out and need easing. 0 = none does (or light.json says off), so everything stays as filmed."""
    if not cutout.light_on(reel):
        return 0
    got = sorted(s for s in (cutout.line_light(master, b["start_f"], b["end_f"], you_face(b, reel))
                             for b in beats if you_shown(b)) if s)
    return got[len(got) // 2] if got else 0


def prepare_you(reel, inp, beats, proj):
    """Cut the speaker out of just the lines that show them (cached per frames of this cut) and link the media the
    page needs into proj/media; records inp["you"][line id] for main_html."""
    shown = [(i, b) for i, b in enumerate(b for b in beats if you_shown(b))]
    if not shown:
        return
    master = inp["master"]
    missing = [f"{b['start_f']}-{b['end_f']}" for _, b in shown
               if cutout.span_files(master, b["start_f"], b["end_f"]) is None]
    if missing:
        sys.stdout.flush()
        code = subprocess.run([sys.executable, "-X", "utf8", "-I", str(HERE / "cutout.py"), str(master),
                               "--spans", *missing], env=rt.python_env()).returncode
        if code:
            raise Stop(1, "✗ Cutting you out of the background failed (the line above says why); run it again.")
    for i, b in shown:
        files = cutout.span_files(master, b["start_f"], b["end_f"])
        if files is None:
            raise Stop(1, "✗ Your cutout didn't come out; run it again.")
        mov, camera, first = files
        name = f"you-{safe_id(b['id'], i)}-{i}"
        face = you_face(b, reel)
        place = you_place(b["you"], face)
        light = inp.get("light", 0)
        clip = first  # the box's window keeps its own frames of the camera picture
        if light:
            mov, first = cutout.relit(master, mov, first, b["start_f"], b["end_f"], light), 0
            if place["window"]:
                camera, clip = cutout.relit_camera(master, light), b["start_f"]
        link_or_copy(mov, proj / "media" / (name + ".mov"))
        if place["window"]:
            link_or_copy(camera, proj / "media" / (name + "-room.mp4"))
        inp.setdefault("you", {})[b["id"]] = dict(name=name, media_start_f=first, room_start_f=clip, place=place)


def line_video(reel, beat, rate, scene_mov, out, env, work):
    """One line as the render draws it (footage, graphic, cutout; no captions or camera moves), for Motion review:
    720x1280, frame for frame with the line."""
    reel, proj = Path(reel), work / "line"
    (proj / "media").mkdir(parents=True)
    n = beat["end_f"] - beat["start_f"]
    beat = fill_back(reel, beat)
    line = dict(beat, start_f=0, end_f=n, transition=None)
    doc = next((d for d in (_json_or_none(reel / SEND), _json_or_none(reel / "beat-map.state.json")) if d), {})
    cuts = _json_or_none(reel / "work/cuts.json") or {}
    master = reel / "work" / "renders" / f"master-{('%.2fx' % cuts['speed']).replace('.', '')}.mp4"
    inp = dict(rate=rate, total=n, beats=[line], under=[], hook_f=0, hooks=[], captions=None, reel_dir=reel,
               track={"keys": [], "tweens": [], "style": {}}, master=master,
               bm=dict(doc, broll_masks=hidden_areas(reel)))
    scene_files = []
    if scene_mov is not None:
        link_or_copy(scene_mov, proj / "media" / "scene.mov")
        scene_files.append((line, "scene"))
    if beat.get("broll"):
        source = masked_broll(reel, inp, line)
        link_or_copy(source, proj / "media" / (broll_name(line, 0) + ".mp4"))
        if two_copies(reel, line):
            link_or_copy(source, proj / "media" / (broll_name(line, 0) + "-back.mp4"))
    if you_shown(beat):
        inp["light"] = reel_light(reel, master, doc.get("beats") or [beat])
    prepare_you(reel, inp, [beat], proj)
    (proj / "vendor").mkdir()
    shutil.copy2(P / "runtime" / "gsap" / "gsap.min.js", proj / "vendor" / "gsap.min.js")
    shutil.copytree(P / "runtime" / "fonts", proj / "fonts")
    (proj / "index.html").write_bytes(main_html(inp, *TIERS["preview"], scene_files, layers="overlay").encode("utf-8"))
    hf_render(proj, out, env, f"line {beat['id']}", ["--fps", fpsmod.parse_fps(str(rate)), *QUALITY["preview"]])


def baked_spans(track, beats, total):
    """Frames needing the finished picture; touching ranges merge, with combined layout labels."""
    ranges = []

    def add(start, end, layout):
        start, end = max(0, start), min(total, end)
        if start < end:
            ranges.append({"start_f": start, "end_f": end, "layout": layout})

    keys = sorted(track.get("keys", []), key=lambda k: k["f"])
    for i, key in enumerate(keys):
        if key["layout"] in ("pip", "overlay"):
            add(key["f"], keys[i + 1]["f"] if i + 1 < len(keys) else total, key["layout"])
    for move in track.get("tweens", []):
        if move["prop"] == "layout":
            for name in ("pip", "overlay"):
                if name in (move["from"], move["to"]):
                    add(move["start_f"], move["end_f"], name)
    if track.get("style", {}).get("style") == "layout-switch":
        for beat in beats:
            if beat["layout"] in ("pip", "overlay"):
                add(beat["start_f"], beat["end_f"], beat["layout"])
    # --- G5 transitions (VES-1) ---
    # Flash and overlay types (fade, push, wipe, shader) stay in the overlay layer;
    # only cut types that move the a-roll need frames from the finished Master.
    for span in transitions.spans(beats):
        spec = transitions.MENU[span["transition"]["type"]]
        if spec["kind"] == "cut" and spec.get("moves_aroll"):
            add(span["start_f"], span["end_f"], "transition")
    # --- end G5 ---
    merged = []
    for span in sorted(ranges, key=lambda r: (r["start_f"], r["end_f"])):
        if merged and span["start_f"] <= merged[-1]["end_f"]:
            merged[-1]["end_f"] = max(merged[-1]["end_f"], span["end_f"])
            merged[-1]["layout"] = "+".join(sorted(set(merged[-1]["layout"].split("+")) | {span["layout"]}))
        else:
            merged.append(dict(span))
    return merged


# --- G5 transitions (VES-1) ---
NEED_BAKED_MASTER = "Render the Master first: the picture-in-picture or blurred-card parts or transitions are taken from it."
# --- end G5 ---


def require_baked_master(reel, spans, total, rate):
    if not spans:
        return None
    candidates = [p for p in (reel / "renders").glob("*") if p.is_file() and MASTER_RE.fullmatch(p.name)]
    latest = max(candidates, key=lambda p: (p.stat().st_mtime_ns, p.name)) if candidates else None
    try:
        if latest is not None and fpsmod.as_fraction(fpsmod.resolve_fps(latest)) == rate and fpsmod.frame_count(latest) == total:
            return latest
    except (OSError, ValueError):
        pass
    raise Stop(1, NEED_BAKED_MASTER)


def render(reel, tier, hook_text, extra_spans=None, keep_project=False, layers="all", *, remember_choices=True, style_reel=None):
    """One preview or Master. extra_spans (internal, no CLI flag): more gate spans, e.g. a test's planted move."""
    t_start = time.perf_counter()
    if layers not in ("all", "aroll", "overlay", "captions"):
        raise Stop(2, "Choose all, aroll, overlay or captions layers.")
    if layers != "all":
        tier = "master"
    tmp = reel / "work" / "render-tmp"
    inp = load_inputs(reel)
    source_scenes = {str(b["id"]): copy.deepcopy(b["scene"]) for b in inp["beats"] if b.get("scene")}
    boxes_path = reel / "work/scene-boxes.json"
    style_reel = reel if style_reel is None else style_reel
    inp["style_reel"] = style_reel
    if tier == "master":
        latest = latest_preview(reel / "renders")
        ok = None
        try:
            ok = json.loads((reel / OK_FILE).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
        line = ok_problem(ok, latest.name if latest else None, latest.stat().st_mtime if latest else 0)
        if line:
            raise Stop(1, f"✗ {line}")
    probe_inputs(inp)
    # Check every private area before rendering any scene, plate or final output.
    broll_inputs = {b["id"]: masked_broll(reel, inp, b) for b in inp["beats"]
                    if b.get("broll") and layers in ("all", "overlay")}
    inp["beats"] = [fill_back(reel, b) for b in inp["beats"]]
    try:
        check_word_params(inp["beats"], inp["rate"], reel)
    except ValueError as error:
        raise Stop(1, str(error)) from None
    try:  # H-R36: no editing style anywhere = the ask line, and nothing renders
        track = styles.plan(reel, fps=inp["fps"], remember_choices=remember_choices, style_reel=style_reel)
    except styles.Stop as e:
        raise Stop(e.code, *e.lines) from None
    for line in track["warnings"]:
        print(f"note: {line}")
    inp["track"] = track
    styles.write_json(reel / styles.TRACK, track)  # S7 reads it
    check_reel_scenes(inp["beats"], reel, ctx=world_face_context(inp)
                      if world_face_slots(inp["beats"], reel) else None)
    if tier == "preview" and layers == "all":
        # The 3D envelope needs JSON only; refuse before rendering any scene/video.
        qa_pre_or_stop(reel, only={"three_d_check"})
    sys.path.insert(0, str(HERE.parents[1] / "reel-captions" / "scripts"))
    import captions
    import placer  # placer imports compose; keep this import inside render()
    import broll_bands
    try:
        ctx = None
        band_notes = []
        if any(b.get("scene") and b["scene"]["id"] in ("hf-hook-title", "hf-callout") for b in inp["beats"]):
            band_notes.extend(broll_bands.measure(reel, inp["beats"]))
            ctx = placer.load_ctx(reel)
        title_notes = plan(inp, hook_text, track["spans"] + list(extra_spans or []), ctx=ctx)
        if inp["hooks"]:
            try:
                clear_plain_hooks(inp["hooks"], ctx or placer.load_ctx(reel))
            except ValueError:
                pass  # no face or style to read: the title keeps its usual place
        baked = baked_spans(track, inp["beats"], inp["total"]) if layers != "all" else []
        require_baked_master(reel, baked, inp["total"], inp["rate"])
        footage_licences(inp, tier)
        def caption_plan():
            if remember_choices:
                result = captions.plan(reel, fps=inp["fps"], style_reel=style_reel, render_beats=inp["beats"])
            else:  # N5 scratch renders must not rewrite the shared saved caption choice.
                cs, _ = captions.pick_style(reel, remember=False, style_reel=style_reel)
                result = captions.plan(reel, fps=inp["fps"], _style=cs, style_reel=style_reel, render_beats=inp["beats"])
            hook_captions(result, inp["hooks"])
            quiet_captions(result, inp["beats"], reel, inp["rate"])
            return result

        doc = caption_plan()
        doc["hooks"] = placement_hooks(inp)
        doc["notes"].extend(title_notes)
        placement_notes = []
        if doc["chunks"]:
            if ctx is None:
                band_notes.extend(broll_bands.measure(reel, inp["beats"]))
                ctx = placer.load_ctx(reel, hook=(inp["hook_text"], inp["hook_f"]) if inp["hook_f"] else None)
            placer.set_hook_stills(ctx, doc["hooks"])
            cap_look = captions.STYLES[doc["style"]["style"]]
            placement_state = (list(ctx["notes"]), list(ctx["fallbacks"]) if "fallbacks" in ctx else None)

            def settle(doc):
                return place_captions(doc, inp["beats"], inp["rate"], lambda a, z: placer.place(
                    ctx, a, z, captions.band_h(cap_look)))

            bands = settle(doc)
            while clear_callouts_from_captions(inp, ctx, bands, placement_state):
                notes = doc["notes"] + ["The highlighted sentence didn't fit clear of your captions on this beat, so it was left out. "
                                        "Shorten the sentence or pick another card."]
                # Restore words that echo suppression attributed to the removed card.
                doc = caption_plan()
                doc["notes"] = list(dict.fromkeys(doc["notes"] + notes))
                doc["hooks"] = placement_hooks(inp)
                bands = settle(doc)
            placement_notes = ctx["notes"] + placer.ghosts(ctx, bands)
            doc["notes"].extend(placement_notes)
        doc["notes"].extend(band_notes)
    except captions.Stop as e:
        raise Stop(e.code, *e.lines) from None
    except (placer.NoRoom, ValueError) as e:
        raise Stop(2, str(e)) from None
    inp["captions"] = doc
    captions.write(reel, doc)  # S9 reads the placed chunks, including advisory notes
    if layers == "all":  # layer-only handoffs must not replace the preview/master QA record
        write_json(reel / "work/hook.json", hook_record(inp))
    printed_notes = 0
    audio, audio_src = choose_audio(reel, inp, tier) if layers == "all" else ("cut", inp["master"])
    w, h = TIERS[tier]
    name = out_names(reel.name, datetime.now().strftime("%m.%d.%y"))[0 if tier == "preview" else 1]
    renders = reel / "renders"
    if layers != "all":
        ext = "mov" if layers in ("overlay", "captions") else "mp4"
        label = {"overlay": "Overlay", "captions": "Captions", "aroll": "A-roll"}[layers]
        name = f"{reel.name} {label} - {datetime.now().strftime('%m.%d.%y')}.{ext}"
        renders = reel / "handoff"
    final, partial = renders / name, renders / (name[:-4] + ".partial.mp4")
    if layers in ("overlay", "captions"):
        partial = renders / (name[:-4] + ".partial.mov")
    print("info: encode generations: camera -> cut master (1) -> this render (2)")
    env, cache = rt.hyperframes_env(), tmp / "hf-cache"
    proj = tmp / "proj"
    doing = "Making your final video" if tier == "master" else "Making your preview"
    with heavy_job(f"{reel.name} {tier}"), working(reel, doing):
        if tmp.exists() and not remove_tree(tmp):  # an earlier run that crashed can leave it behind
            raise Stop(1, f"✗ The old work/render-tmp folder can't be deleted; close what uses it, then run this again.")
        # Replace old placements, retaining explicit records for compose's noted omissions.
        measured_boxes = write_omitted_scene_boxes(boxes_path, source_scenes, inp["beats"], layers=layers, reel=reel)
        try:
            (proj / "media").mkdir(parents=True)
            cache.mkdir()
            scene_files = []
            for i, b in enumerate(inp["scened"] if layers in ("all", "overlay") else []):
                sid, name_i = b["scene"]["id"], safe_id(b["id"], i)
                sproj = tmp / "scenes" / name_i
                scene_project(sproj, b, inp["rate"], reel)
                vf = tmp / "scenes" / f"{name_i}.vars.json"
                vf.write_bytes(json.dumps(scene_variables(b, reel)).encode("utf-8"))
                mov = proj / "media" / f"{name_i}.mov"
                hf_render(sproj, mov, env, f"scene {sid} (beat {b['id']})",
                          ["--format", "mov", "--fps", inp["fps"], "--strict-variables", "--variables-file", vf,
                           "--frames-cache-dir", cache])
                spec = scene_spec(sid, reel)
                # A look with a `back` setting is a card or a whole picture by it: face checks follow that.
                kind = scene_kind(b["scene"], spec) if "back" in (spec.get("params") or {}) else spec["kind"]
                box = measure_scene_box(mov, env)
                if scene_behind(b, reel):
                    kind = "behind"  # meant to be overlapped: no face check, no moving, no obstacle for cards
                measured_boxes[str(b["id"])] = scene_box_entry(source_scenes[str(b["id"])], b["scene"], box, kind)
                write_scene_boxes(boxes_path, measured_boxes)
                got, want = fpsmod.frame_count(mov), b["end_f"] - b["start_f"]
                if got != want:
                    raise Stop(1, f"✗ The {sid} scene came out {got} frames long, not {want}; run it again.")
                scene_files.append((b, name_i))
            # Measure every scene first, then settle cards in beat order. Each move
            # sees fixed titles, untouched later cards and remeasured earlier cards.
            for b, name_i in scene_files:
                sid = b["scene"]["id"]
                entry = measured_boxes[str(b["id"])]
                if entry["kind"] == "overlay":
                    if ctx is None:
                        ctx = placer.load_ctx(reel)
                    dy, note = overlay_card_placement(ctx, b, inp["beats"], measured_boxes,
                        explicit=(source_scenes[str(b["id"])].get("params") or {}).get("dy", 0) != 0)
                    if note is not None and note not in doc["notes"]:
                        doc["notes"].append(note)
                    if "dy" in scene_params(b["scene"], inp.get("reel_dir")):
                        if dy is not None:
                            sproj = tmp / "scenes" / name_i
                            vf = tmp / "scenes" / f"{name_i}.vars.json"
                            mov = proj / "media" / f"{name_i}.mov"
                            b["scene"].setdefault("params", {})["dy"] = dy
                            vf.write_bytes(json.dumps(scene_variables(b, reel)).encode("utf-8"))
                            moved_cache = cache / (name_i + "-dy")
                            moved_cache.mkdir()
                            mov.unlink()
                            hf_render(sproj, mov, env, f"scene {sid} (beat {b['id']})",
                                      ["--format", "mov", "--fps", inp["fps"], "--strict-variables", "--variables-file", vf,
                                       "--frames-cache-dir", moved_cache])
                            box = measure_scene_box(mov, env)
                            measured_boxes[str(b["id"])] = scene_box_entry(source_scenes[str(b["id"])], b["scene"], box, entry["kind"])
                            write_scene_boxes(boxes_path, measured_boxes)
                            got, want = fpsmod.frame_count(mov), b["end_f"] - b["start_f"]
                            if got != want:
                                raise Stop(1, f"✗ The {sid} scene came out {got} frames long, not {want}; run it again.")
                            number = inp["beats"].index(b) + 1
                            print(f"note: The {scene_title(sid, reel)} card would have covered your face on beat {number}, "
                                  f"so it was moved {'up' if dy < 0 else 'down'}.")
            inp["scene_boxes"] = measured_boxes
            hf_cards = any(b["scene"]["id"] in ("hf-hook-title", "hf-callout") for b, _ in scene_files)
            graphics = graphic_obstacles(scene_files, measured_boxes) if doc["chunks"] else []
            if hf_cards or graphics:
                # Captions are placed again, now that every graphic's real bounds are known.
                if hf_cards:
                    doc["hooks"] = placement_hooks(inp)
                    placer.set_hook_stills(ctx, doc["hooks"])
                ctx["graphics"] = graphics
                if doc["chunks"]:
                    ctx["notes"] = list(placement_state[0])
                    if placement_state[1] is None:
                        ctx.pop("fallbacks", None)
                    else:
                        ctx["fallbacks"] = list(placement_state[1])
                    bands = settle(doc)
                    doc["notes"] = list(dict.fromkeys([n for n in doc["notes"] if n not in placement_notes]
                                                      + ctx["notes"] + placer.ghosts(ctx, bands)))
                captions.write(reel, doc)
            if layers == "all":
                write_json(reel / "work/hook.json", hook_record(inp))
            if layers != "captions":
                inp["light"] = reel_light(reel, inp["master"], inp["beats"])
            if layers in ("all", "aroll"):
                link_or_copy(cutout.relit_camera(inp["master"], inp["light"]), proj / "media" / "aroll.mp4")
            for i, b in enumerate(b for b in inp["beats"] if b.get("broll") and layers in ("all", "overlay")):
                names = [broll_name(b, i)] + ([broll_name(b, i) + "-back"] if two_copies(reel, b) else [])
                for n in names:
                    link_or_copy(broll_inputs[b["id"]], proj / "media" / (n + ".mp4"))
            if layers in ("all", "overlay"):
                prepare_you(reel, inp, inp["beats"], proj)
            (proj / "vendor").mkdir()
            shutil.copy2(P / "runtime" / "gsap" / "gsap.min.js", proj / "vendor" / "gsap.min.js")
            # --- G5 transitions (VES-1) ---
            transitions.copy_vendor(inp, proj, layers)
            # --- end G5 ---
            shutil.copytree(P / "runtime" / "fonts", proj / "fonts")
            page = main_html(inp, w, h, scene_files, layers=layers).encode("utf-8")
            # --- G6 cover (embed) ---
            cover_file, cover_image = reel / "cover.json", reel / "cover.jpg"
            if layers == "all" and cover_file.is_file() and cover_image.is_file():
                cover = read_json(cover_file, "The cover choice could not be read; Send the Cover Picker again.")
                if cover.get("embed_first_frame") is True:
                    link_or_copy(cover_image, proj / "media" / "cover.jpg")
                    still = (f'<img id="cover-first-frame" src="media/cover.jpg" alt="" '
                             f'style="position:absolute;left:0;top:0;width:{w}px;height:{h}px;z-index:650;'
                             'visibility:hidden;object-fit:fill">\n')
                    sets = ('        tl.set("#cover-first-frame", { autoAlpha: 1, immediateRender: true }, 0);\n'
                            f'        tl.set("#cover-first-frame", {{ autoAlpha: 0, immediateRender: false }}, {at(1, inp["rate"])});\n')
                    page = page.replace(b'    </div>\n    <script>', still.encode("utf-8") + b'    </div>\n    <script>', 1)
                    page = page.replace(b'        window.__timelines =', sets.encode("utf-8") + b'        window.__timelines =', 1)
            # --- end G6 ---
            captions.write(reel, doc)  # layer() can add fitting notes
            print_notes(inp, doc["notes"][printed_notes:])
            assert b"\r" not in page
            (proj / "index.html").write_bytes(page)
            video = tmp / ("video.mov" if layers in ("overlay", "captions") else "video.mp4")
            hf_render(proj, video, env, f"{tier} ({w}x{h})",
                      ["--fps", inp["fps"], "--frames-cache-dir", cache, *QUALITY[tier],
                       *(["--format", "mov"] if layers in ("overlay", "captions") else [])], tier=tier)
            renders.mkdir(exist_ok=True)
            t0 = time.perf_counter()
            if layers in ("overlay", "captions"):
                rc, o, e = ffmpeg("-y", "-i", video, "-map", "0:v:0", "-an", "-c:v", "copy", partial)
            else:
                mix_sha256 = None
                if audio == "mix":
                    try:
                        mix_sha256 = (mix_approval.require_approved_mix(reel, audio_src) if tier == "master"
                                      else mix_approval.sha256(audio_src))
                    except mix_approval.MixApprovalError as error:
                        raise Stop(1, str(error)) from None
                rc, o, e = mux_audio(video, audio_src, partial)
            if rc != 0 or not partial.is_file():
                raise Stop(1, f"✗ Adding the sound stopped (exit {rc}: {tail(o + e)}); run it again.")
            print(f"info: sound added in {time.perf_counter() - t0:.1f} s")
            got = fpsmod.frame_count(partial)
            st = streams(partial)
            dur = {s.get("codec_type"): float(s.get("duration") or 0) for s in st}
            kinds = sorted(s.get("codec_type") for s in st)
            if layers in ("overlay", "captions"):
                pix = next((s.get("pix_fmt", "") for s in st if s.get("codec_type") == "video"), "")
                if got != inp["total"] or kinds != ["video"] or not alpha_pix_fmt(pix):
                    raise Stop(1, f"The {layers} layer has the wrong frame count or no transparent channel; run it again.")
            elif got != inp["total"] or kinds != ["audio", "video"] or abs(dur["audio"] - dur["video"]) > 1 / float(inp["rate"]):
                raise Stop(1, f"✗ The render came out wrong ({got} frames for {inp['total']}, streams {kinds}, sound "
                              f"{dur.get('audio', 0):.3f} s against picture {dur.get('video', 0):.3f} s), so it was "
                              f"deleted; run it again.")
            os.replace(partial, final)
            if tier == "preview" and layers == "all":
                write_json(final.with_suffix(".audio.json"), {"audio": audio, "mix_sha256": mix_sha256})
        finally:
            partial.unlink(missing_ok=True)
            kill_warm()
            if keep_project and proj.is_dir():
                print(f"info: render project kept at {proj}")
            elif not remove_tree(tmp):
                print("note: work/render-tmp couldn't be deleted; it's safe to delete by hand")
    label = tier.capitalize() if layers == "all" else {"aroll": "A-roll", "overlay": "Overlay", "captions": "Captions"}[layers]
    if tier == "master" and layers == "all":
        write_json(reel / OK_FILE, dict(ok, hook_text=inp["hook_text"] if hook_text is not None else None))
    if tier == "preview" and layers == "all":
        preview_ready(reel, final)
    else:
        print(f"✓ {label} ready: {renders.name}/{final.name}")
    return {"tier": tier, "out": f"{renders.name}/{final.name}", "frames": inp["total"], "fps": inp["fps"], "audio": None if layers in ("overlay", "captions") else audio,
            "scenes": len(inp["scened"]), "seconds": round(time.perf_counter() - t_start, 1), "masked": inp.get("masked", {})}


def alpha_pix_fmt(pix):
    return pix.startswith(("yuva", "gbrap", "rgba", "bgra", "argb", "abgr", "ya")) or pix in ("ayuv64le", "ayuv64be")


def caption_advice(cause, *, one_line_clears=False):
    if cause == "overlay":
        return QA_OVERLAY_ADVICE
    if cause == "plain-hook" and one_line_clears:
        return QA_SHORT_HOOK_ADVICE
    return QA_NO_CAPTIONS_ADVICE


def qa_block_lines(blocks):
    """One example per kind and advice; the saved report retains every finding."""
    groups = {}
    labels = {"caption-on-face": "a caption sits on your face",
              "word-covered": "a caption word sits on your face",
              "3d-head-band": "the 3D card covers your eyes or mouth", "placement-not-judged": "placement not judged",
              "card-on-face": "a card covers your eyes or mouth"}
    lines = []
    for row in blocks:
        kind = row["check"]
        if kind == "world-on-face":
            lines.append(" ".join(row["msg"].split()))
            continue
        advice = row.get("advice", "")
        if kind in ("caption-on-face", "word-covered") and not advice:
            advice = next((a for a in (caption_advice("overlay"),
                                      caption_advice("plain-hook", one_line_clears=True))
                           if a in row["msg"]), caption_advice("unknown"))
        if kind == "placement-not-judged" and not advice:
            advice = "Captions were planned again after this preview. Make the preview again, then OK it."
        groups.setdefault(kind, {}).setdefault(advice, []).append(row)
    for kind, advice_groups in groups.items():
        for advice, rows in advice_groups.items():
            row = rows[0]
            when = f" (first at {row['at']:.1f} s)" if "at" in row else ""
            message = " ".join(row["msg"].split())
            if advice and advice not in message:
                message += " " + advice
            lines.append(f"✗ {len(rows)} x {labels.get(kind, kind.replace('-', ' '))}{when}: {message}")
    return lines


def qa_pre_or_stop(reel, *, preview=None, checker=None, only=None):
    checker = qa_check if checker is None else checker
    try:
        ctx = checker.build_context(reel)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        findings = [dict(check="inputs-unreadable", level="block",
                         msg="The cut list or Beat Map could not be read. Restore these files and run QA again.",
                         where="work/cuts.json, beat-map-selection.json", module="check")]
    else:
        findings = (checker.run_checks(ctx, "pre") if only is None else
                    checker.run_checks(ctx, "pre", only=only))
    if not findings:
        findings = [dict(check="all-clear", level="pass", msg="Every check passed.", module="check")]
    blocks = [row for row in findings if row["level"] == "block"]
    # A clear subset cannot certify the full preview; its full gate still runs below.
    if only is not None and not blocks:
        return
    checker.write_report(reel, dict(
        phase="pre" if only is None else "pre-render", ran_at=datetime.now().astimezone().isoformat(), render=None,
        blocks=len(blocks), warns=sum(row["level"] == "warn" for row in findings), checks=findings))
    if blocks:
        first = (f"The preview was made at {preview.parent.name}/{preview.name} so you can look at it, "
                 "but the final can't be made from it yet." if preview is not None else
                 "✗ The QA check blocks the final and your OK.")
        raise Stop(1, first, *qa_block_lines(blocks), "Fix these, then make the preview again.")


def preview_ready(reel, final, *, checker=None):
    qa_pre_or_stop(reel, preview=final, checker=checker)
    print(f"✓ Preview ready: {final.parent.name}/{final.name}")


def cmd_ok(reel, from_review, *, checker=None):
    if not reel.is_dir():
        raise Stop(2, f"✗ There's no reel folder at {reel}; point --reel-dir at videos/<reel>.")
    latest = latest_preview(reel / "renders")
    if latest is None:
        raise Stop(1, "✗ There's no 720p preview to OK yet; make the preview first.")
    qa_pre_or_stop(reel, checker=checker)
    if from_review:
        review = read_json(reel / "review.json", "✗ There's no Master review Send (review.json) yet; "
                                                 "send it from the Master review first.")
        line = review_problem(review, latest.name)
        if line:
            raise Stop(1, f"✗ {line}")
    doc = {"ok_at": datetime.now().astimezone().isoformat(), "preview": latest.name}
    try:
        facts = json.loads(latest.with_suffix(".audio.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        facts = None
    if isinstance(facts, dict) and facts.get("audio") == "mix":
        doc["mix_sha256"] = facts.get("mix_sha256")
    write_json(reel / OK_FILE, doc)
    try:
        import style_learn
        for line in style_learn.record_approval(reel):
            print(line)
    except (OSError, ValueError):
        print("I couldn't update your style's learning history; your OK is still recorded.")
    print(f"✓ OK recorded for {latest.name}; the Master can be made now.")
    return doc


# ---- selftest ------------------------------------------------------------------------------------------------
def selftest():
    import copy
    import tempfile
    from unittest.mock import Mock, patch
    fails = []

    def expect(name, ok):
        if not ok:
            fails.append(name)

    import placer
    band, safe = (0, 600, 1080, 1200), (60, 220, 960, 1470)
    expect("overlay move: up", overlay_dy((80, 550, 600, 750), band, safe) == -190)
    expect("overlay move: down", overlay_dy((80, 1000, 600, 1200), (0, 400, 1080, 1200), safe) == 240)
    expect("overlay move: none fits", overlay_dy((80, 400, 600, 1400), band, safe) is None)
    expect("overlay move: explicit stays", overlay_dy((80, 550, 600, 750), band, safe, explicit=True) is None)
    expect("overlay move: reset to zero enables placement", overlay_dy((80, 550, 600, 750), band, safe, explicit=0) == -190)
    expect("overlay move: clear stays", overlay_dy((80, 300, 600, 500), band, safe) is None)
    expect("overlay move: above wins even when below is nearer",
           overlay_dy((80, 1000, 600, 1200), (0, 600, 1080, 1250), safe) == -640)
    blocked_above = [(90, 300, 860, 450)]
    expect("overlay move: blocked above tries below",
           overlay_dy((80, 550, 600, 750), band, safe, obstacles=blocked_above) == 690)
    expect("overlay move: blocked above and no room below stays",
           overlay_dy((80, 1150, 600, 1300), (0, 582, 1080, 1366), safe,
                      obstacles=[(91, 275, 861, 415)]) is None)
    expect("overlay move: authored horizontal extent does not block moving up",
           overlay_dy((55, 1150, 600, 1300), (0, 582, 1080, 1366), safe) == -758)
    expect("overlay move: same card at SAFE left edge moves when free",
           overlay_dy((60, 1150, 600, 1300), (0, 582, 1080, 1366), safe) == -758)
    expect("overlay move: other cards keep the face gap",
           overlay_dy((80, 550, 600, 750), band, safe, obstacles=[(90, 250, 860, 330)]) == 690)
    expect("overlay move: exact gap is clear",
           overlay_dy((80, 550, 600, 750), band, safe, obstacles=[(90, 250, 860, 320)]) == -190)
    reminder = dict(id="reminder", start_f=60, end_f=120, layout="full",
                    scene=dict(id="cta-reminder", params={}))
    sentence = dict(id="sentence", start_f=30, end_f=150, layout="full",
                    scene=dict(id="hf-callout", params={}))
    entries = {"reminder": dict(kind="overlay", box=[80, 550, 600, 750]),
               "sentence": dict(kind="overlay", box=[91, 275, 861, 415])}
    measured_entries = dict(entries, reminder=dict(kind="overlay", box=[55, 1150, 600, 1300]))
    expect("overlay move: measured card moves up when free despite its horizontal extent",
           overlay_card_dy(reminder, [reminder], measured_entries, (0, 582, 1080, 1366), safe) == -758)
    expect("overlay move: measured card stays when overlapping card blocks above and below is outside SAFE",
           overlay_card_dy(reminder, [sentence, reminder], measured_entries, (0, 582, 1080, 1366), safe) is None)
    for layout_name in ("full", "overlay"):
        card = dict(reminder, layout=layout_name)
        expect("overlay move: " + layout_name + " beat avoids overlapping fixed card",
               overlay_card_dy(card, [sentence, card], entries, band, safe) == 690)
        expect("overlay move: " + layout_name + " beat moves up when free",
               overlay_card_dy(card, [card], entries, band, safe) == -190)
    for start, end in ((0, 60), (120, 150)):
        other = dict(sentence, start_f=start, end_f=end)
        expect("overlay move: exclusive non-overlapping spans ignored " + str(start),
               overlay_card_dy(reminder, [other, reminder], entries, band, safe) == -190)
    for sid in ("hf-callout", "hf-hook-title"):
        fixed = dict(sentence, scene=dict(id=sid, params={}))
        expect("overlay move: " + sid + " stays fixed",
               overlay_card_dy(fixed, [fixed, reminder], entries, band, safe) is None)
    settled = dict(sentence, scene=dict(id="counter", params={}))
    expect("overlay move: clear earlier card stays",
           overlay_card_dy(settled, [settled, reminder], entries, band, safe) is None)
    expect("overlay move: later move avoids clear earlier card",
           overlay_card_dy(reminder, [settled, reminder], entries, band, safe) == 690)
    later_fixed = dict(sentence, start_f=80, end_f=150)
    expect("overlay move: earlier move avoids later fixed card",
           overlay_card_dy(reminder, [reminder, later_fixed], entries, band, safe) == 690)
    later = dict(reminder, id="later", start_f=80, end_f=140)
    entries["later"] = dict(kind="overlay", box=[80, 550, 600, 750])
    expect("overlay move: later card sees settled earlier box",
           overlay_card_dy(later, [sentence, later], entries, band, safe) == 690)
    entries["sentence"]["box"] = [91, 1240, 861, 1440]
    expect("overlay move: re-check uses updated measured box",
           overlay_card_dy(later, [sentence, later], entries, band, safe) == -190)
    head = (0, 400, 1080, 1400)
    face_ctx = dict(track=dict(total_f=150, keys=[dict(f=0, layout="full")], tweens=[]),
                    segments=[(0, 75), (75, 150)], boxes={0: head, 1: (0, 1500, 1080, 1900)},
                    median_box=head, layouts={"full": (0, 0, 1080, 1920)}, fps=Fraction(30), beats=[])
    card = dict(reminder, start_f=0, end_f=150)
    cover = dict(id="cover", start_f=0, end_f=150, layout="full", broll={"fit": "cover"})
    face_entries = {"reminder": dict(kind="overlay", box=[80, 550, 600, 750])}
    face_ctx["beats"] = [card]
    expect("overlay face: uncovered card moves", overlay_card_placement(
        face_ctx, card, [card], face_entries) == (-165, None))
    card["broll"] = {"fit": "cover"}
    expect("overlay face: covered card stays without a note", overlay_card_placement(
        face_ctx, card, [card], face_entries) == (None, None))
    card.pop("broll")
    face_ctx["beats"] = [card, cover]
    cover["end_f"] = 75
    expect("overlay face: only clear uncovered frames count", overlay_card_placement(
        face_ctx, card, [card, cover], face_entries) == (None, None))
    cover.update(start_f=75, end_f=150)
    expect("overlay face: crossing uncovered frames still move", overlay_card_placement(
        face_ctx, card, [card, cover], face_entries) == (-240, None))
    other = dict(sentence, start_f=75, end_f=150)
    obstructed = dict(face_entries, sentence=dict(kind="overlay", box=[91, 275, 861, 415]))
    expect("overlay face: cards during covered frames remain obstacles", overlay_card_placement(
        face_ctx, card, [card, cover, other], obstructed) == (640, None))
    cover.update(start_f=0, end_f=150)
    hidden_ctx = dict(face_ctx, boxes={0: (0, 0, 1080, 1920), 1: (0, 0, 1080, 1920)})
    for sid, slot, wanted in (("hf-callout", "text", {"top": 845, "size": 72}),
                              ("hf-hook-title", "title", {"top": 220, "height": 1250, "size": 120})):
        title = dict(card, scene=dict(id=sid, slots={slot: "A useful sentence"}, params={}))
        place_title = callout_placement if sid == "hf-callout" else hook_title_placement
        expect(sid + ": covered face does not move or drop the title", place_title(hidden_ctx, title) == (wanted, None))
    bbox_log = ("[Parsed_bbox_3 @ 000001] n:0 pts:0 pts_time:0 x1:80 x2:599 y1:1150 y2:1319 w:520 h:170 crop=520:170:80:1150\n"
                "[Parsed_bbox_3 @ 000001] n:1 pts:512 pts_time:0.0333333 x1:70 x2:609 y1:1140 y2:1329 w:540 h:190 crop=540:190:70:1140\n"
                "[Parsed_bbox_3 @ 000001] n:2 pts:1024 pts_time:0.0666667 x1:1080 x2:0 y1:1920 y2:0 w:0 h:0\n")
    expect("overlay bbox: visible union and exclusive edges", parse_scene_bbox(bbox_log) == [70, 1140, 610, 1330])
    expect("overlay bbox: transparent", parse_scene_bbox(bbox_log.splitlines()[-1]) is None)
    for sid, slot, params in (("hf-callout", "text", dict(top=845, size=72)),
                              ("hf-hook-title", "title", dict(top=220, height=400, size=72))):
        measured = [90, 250, 930, 450]
        inp = dict(hooks=[], beats=[dict(id="b_001", start_f=0, end_f=60,
                   scene=dict(id=sid, slots={slot: "A useful sentence"}, params=params))],
                   scene_boxes={"b_001": dict(box=measured)})
        expect("overlay captions: measured " + sid + " obstacle", placement_hooks(inp)[0]["box"] == measured)
        if sid == "hf-hook-title":
            expect("overlay hook record: measured opening box", hook_record(inp)["box"] == measured)
        inp["scene_boxes"]["b_001"]["box"] = None
        expect("overlay captions: transparent " + sid + " has no obstacle", placement_hooks(inp) == [])
    with tempfile.TemporaryDirectory() as home:
        path = Path(home) / "scene-boxes.json"
        scene = dict(id="cta-reminder", slots={"keyword": "NOTES"}, params={})
        entry = scene_box_entry(scene, scene, [80, 1150, 600, 1320], "overlay")
        write_scene_boxes(path, {"b_001": entry})
        stored = read_scene_boxes(path)
        expect("overlay box file: round trip", stored == {"b_001": entry} and b"\r" not in path.read_bytes())
        expect("overlay box file: current fill", matching_scene_box(stored, "b_001", scene) == entry)
        changed = dict(scene, slots={"keyword": "GUIDE"})
        expect("overlay box file: stale fill missing", matching_scene_box(stored, "b_001", changed) is None)
        stored["b_001"]["fill"] = "stale"
        expect("overlay box file: invalid render fill missing", matching_scene_box(stored, "b_001", scene) is None)
        original = path.read_bytes()
        for layers in ("captions", "aroll"):
            write_omitted_scene_boxes(path, {"b_001": scene}, [dict(id="b_001", scene=scene)], layers=layers)
            expect("overlay box file: " + layers + " render preserves bytes", path.read_bytes() == original)
        for layers in ("all", "overlay"):
            write_scene_boxes(path, {"stale": entry})
            measured = write_omitted_scene_boxes(path, {"b_001": scene}, [dict(id="b_001", scene=None)], layers=layers)
            replacement = {"b_001": dict(scene_box_entry(scene, scene, None, "overlay"), omitted=True)}
            expect("overlay box file: " + layers + " render replaces stale entries",
                   measured == replacement and read_scene_boxes(path) == replacement)

    def expect_omission_record(inp, sources, label):
        with tempfile.TemporaryDirectory() as home:
            path = Path(home) / "scene-boxes.json"
            write_omitted_scene_boxes(path, sources, inp["beats"])
            stored = read_scene_boxes(path)
            expect(label + ": omission path writes judged entries", set(stored) == set(sources) and
                   all(entry.get("omitted") is True and entry["box"] is None
                       and entry["kind"] == "overlay" and entry["fill"] == scene_fill_hash(sources[bid])
                       and matching_scene_box(stored, bid, sources[bid]) == entry
                       for bid, entry in stored.items()) and b"\r" not in path.read_bytes())

    with contextlib.redirect_stdout(io.StringIO()) as said:
        with patch.object(time, "monotonic", return_value=0):
            progress = RenderProgress("preview")
        for percent in range(0, 101):
            with patch.object(time, "monotonic", return_value=percent / 10):
                progress(f"Rendering frames: {percent}%")
    expect("render progress: every 10% step is printed",
           [int(re.search(r"(\d+)%", line)[1]) for line in said.getvalue().splitlines()]
           == list(range(0, 101, 10)))
    with contextlib.redirect_stdout(io.StringIO()) as said:
        with patch.object(time, "monotonic", return_value=0):
            progress = RenderProgress("master")
            progress("Rendering frames: 10%")
        with patch.object(time, "monotonic", return_value=29):
            progress()
        expect("render progress: no early heartbeat", len(said.getvalue().splitlines()) == 1)
        with patch.object(time, "monotonic", return_value=30):
            progress()
    expect("render progress: silent renderer gets a 30 second heartbeat",
           len(said.getvalue().splitlines()) == 2 and "0:30 elapsed" in said.getvalue())

    for free_mb, gpu, wanted in ((None, True, (1, 2560)), (None, False, (1, 2560)),
                                 (10_650, False, (2, 4096)), (3_000, False, (1, 2560)),
                                 (4_096, False, (2, 4096)),
                                 (11_000, True, (2, 4096)), (4_000, True, (1, 2560))):
        expect(f"master budget: {free_mb}, GPU {gpu}", master_budget(free_mb, gpu) == wanted)
    trace = "\n" + "  v8::internal::Heap::CollectGarbage\n" * 100
    for message in ("FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
                    "Reached heap limit", "Allocation failed"):
        cause = render_cause(message + trace)
        expect("render cause: memory failure survives the native trace",
               "ran out of memory" in cause and "close other apps first" in cause and "v8::" not in cause)
    expect("render cause: plain error", render_cause("Error: boom") == "Error: boom")
    expect("render cause: last error wins over a native trace",
           render_cause("Error: first\nerror: last" + trace) == "error: last")
    lint = ("Lint: 0 error(s), 1 warning(s)\n"
            "Continuing render despite lint issues. Use --strict to block errors.")
    native_trace = "  1: 00007FF node::errors::TriggerUncaughtException+123"
    for output, wanted in (
            (lint + "\nChrome exited unexpectedly (signal 11)", "Chrome exited unexpectedly (signal 11)"),
            ("Chrome exited unexpectedly (signal 11)\n" + native_trace + "\n" + lint,
             "Chrome exited unexpectedly (signal 11)"),
            ("FATAL ERROR: v8::ToLocalChecked Empty MaybeLocal\n" + native_trace + "\n" + lint,
             "FATAL ERROR: v8::ToLocalChecked Empty MaybeLocal"),
            ("fatal error: first\nFaTaL ErRoR: last\nError: later\n" + lint, "FaTaL ErRoR: last"),
            ("Error: Protocol error (Target closed)\n" + lint, "Error: Protocol error (Target closed)"),
            ("ERROR: first\nERROR: last\n" + native_trace + "\n" + lint, "ERROR: last"),
            ("Reached heap limit\nFATAL ERROR: later\n" + native_trace + "\n" + lint,
             "ran out of memory; close other apps first"),
            (lint, "Lint: 0 error(s), 1 warning(s) Continuing render despite lint issues. Use --strict to block errors."),
            ("", ""), ("Error: " + "x" * 400, "x" * 300)):
        expect(f"render cause: {wanted}", render_cause(output) == wanted)
    expect("render cause: unknown failure uses the old tail", render_cause("x" * 400) == "x" * 300)
    with tempfile.TemporaryDirectory() as t:
        out = Path(t) / "video.mp4"
        out.write_bytes(b"fixture")
        for tier, free_mb, gpu, options in (
                ("master", 11_000, True, "--trace-warnings --max-old-space-size=512 --no-warnings"),
                ("master", 10_650, False, "--max-old-space-size 512 --trace-warnings"),
                ("master", None, False, "--trace-warnings"),
                ("master", 3_000, False, ""), ("master", 4_096, False, ""),
                ("master", None, True, '"--max-old-space-size=512" --trace-warnings'),
                ("master", 4_000, True, ""), ("preview", 11_000, True, "--max-old-space-size=512"),
                (None, 11_000, True, "--trace-warnings")):
            env = {"NODE_OPTIONS": options, "KEEP": "unchanged"}
            extra = ["--fps", "30/1"]
            with patch.dict(globals(), lint_or_stop=lambda *args: (True, []), kill_warm=lambda: None), \
                    patch.object(rt, "hyperframes_cmd", side_effect=lambda *args: list(args)), \
                    patch.object(rt, "has_nvidia_gpu", return_value=gpu) as gpu_read, \
                    patch.dict(globals(), free_ram_mb=lambda: free_mb), \
                    patch.dict(globals(), run=Mock(return_value=(0, "", ""))) as patched, \
                    contextlib.redirect_stdout(io.StringIO()) as said:
                hf_render(Path(t), out, env, "fixture", extra, tier=tier)
                cmd, used_env = patched["run"].call_args.args
            expect("master budget: caller's environment and arguments stay unchanged",
                   env == {"NODE_OPTIONS": options, "KEEP": "unchanged"} and extra == ["--fps", "30/1"])
            if tier == "master":
                workers, heap_mb = master_budget(free_mb, gpu)
                expect("master budget: explicit workers and heap reach HyperFrames",
                       cmd[cmd.index("--workers") + 1] == str(workers)
                       and used_env is not env and used_env["KEEP"] == "unchanged"
                       and used_env["NODE_OPTIONS"].count("--max-old-space-size") == 1
                       and f"--max-old-space-size={heap_mb}" in used_env["NODE_OPTIONS"]
                       and "512" not in used_env["NODE_OPTIONS"] and gpu_read.call_count == 1
                       and said.getvalue().count("info: master render:") == 1)
                expect("master budget: unrelated Node options survive",
                       all(flag in used_env["NODE_OPTIONS"] for flag in ("--trace-warnings", "--no-warnings")
                           if flag in options))
            else:
                expect("master budget: previews and scenes keep their environment and worker choice",
                       used_env is env and "--workers" not in cmd and not gpu_read.called
                       and "info: master render:" not in said.getvalue())

    with tempfile.TemporaryDirectory() as t:
        reel = Path(t)
        overlay_advice = 'On the Look Picker, open Advanced controls and untick "Captions under small overlays", then Send.'
        no_captions = 'On the Look Picker, choose "No captions", then Send.'
        face = dict(check="caption-on-face", level="block", msg="The caption touches your face. " + overlay_advice,
                    advice=overlay_advice, at=1.25)
        word = dict(check="word-covered", level="block", msg="A caption word sits on your face. " + no_captions,
                    advice=no_captions, at=39.27)
        band = dict(check="3d-head-band", level="block", msg="The 3D card would cover your face here; move it to the top/bottom band.")
        rows = [face] * 5 + [word] * 20 + [band]
        lines = qa_block_lines(rows)
        expect("QA: every kind grouped in first-seen order with count, example, time and advice", lines == [
            "✗ 5 x a caption sits on your face (first at 1.2 s): " + face["msg"],
            "✗ 20 x a caption word sits on your face (first at 39.3 s): " + word["msg"],
            "✗ 1 x the 3D card covers your eyes or mouth: " + band["msg"]])
        expect("QA: a single kind without a time stays one line",
               qa_block_lines([band, band]) == ["✗ 2 x the 3D card covers your eyes or mouth: " + band["msg"]])
        expect("QA: face rows without metadata still name a real control",
               qa_block_lines([dict(check="word-covered", msg="A word covers your face.")])[0].endswith(no_captions))
        plain = dict(face, advice=no_captions, msg="The caption touches your face. " + no_captions)
        expect("QA: the same kind with different advice gets separate examples",
               qa_block_lines([face, plain, face]) == [
                   "✗ 2 x a caption sits on your face (first at 1.2 s): " + face["msg"],
                   "✗ 1 x a caption sits on your face (first at 1.2 s): " + plain["msg"]])
        shorten = caption_advice("plain-hook", one_line_clears=True)
        expect("QA: legacy messages retain proven shortening advice without adding another control",
               qa_block_lines([dict(check="caption-on-face", msg="The caption touches your face. " + shorten)])[0]
               .endswith(shorten))
        board = (HERE.parents[1] / "reel-captions/boards/look-picker/index.html").read_text(encoding="utf-8")
        label = re.search(r'<label><input\b[^>]*\bid="under-small-overlays"[^>]*>([^<]+)</label>', board)
        expect("QA: advice quotes the exact Look Picker label", label is not None
               and f'"{label[1]}"' in QA_OVERLAY_ADVICE and QA_OVERLAY_ADVICE == overlay_advice)
        none_label = re.search(r'<button\b[^>]*\bdata-look="none"[^>]*>([^<]+)</button>', board)
        expect("QA: advice quotes the exact No captions look", none_label is not None
               and f'"{none_label[1]}"' in QA_NO_CAPTIONS_ADVICE and QA_NO_CAPTIONS_ADVICE == no_captions)
        latest = reel / "renders/fixture Preview 720p - fixture.mp4"
        latest.parent.mkdir()
        latest.write_bytes(b"preview fixture")
        for command in ("preview", "ok", "master"):
            fake = Mock(wraps=qa_check)
            fake.run_checks.return_value = rows
            try:
                with contextlib.redirect_stdout(io.StringIO()) as said:
                    if command == "preview":
                        preview_ready(reel, latest, checker=fake)
                    elif command == "ok":
                        cmd_ok(reel, False, checker=fake)
                    else:
                        qa_pre_or_stop(reel, checker=fake)
            except Stop as stopped:
                expect("QA: " + command + " refuses with all grouped lines", stopped.code == 1
                       and list(stopped.lines[1:-1]) == lines
                       and stopped.lines[-1] == "Fix these, then make the preview again.")
                if command == "preview":
                    expect("QA: blocked preview gives the file path without ready or OK invitation",
                           stopped.lines[0] == "The preview was made at renders/" + latest.name
                           + " so you can look at it, but the final can't be made from it yet."
                           and "you can look at it" in stopped.lines[0]
                           and "final can't be made from it yet" in stopped.lines[0]
                           and "Preview ready" not in said.getvalue())
            else:
                expect("QA: " + command + " must stop", False)
            expect("QA: " + command + " runs and saves every row", fake.run_checks.call_count == 1
                   and fake.run_checks.call_args.args[1] == "pre"
                   and fake.write_report.call_args.args[1]["checks"] == rows)
        expect("QA: refused OK writes no approval", not (reel / OK_FILE).exists())
        fake = Mock(wraps=qa_check)
        fake.run_checks.return_value = [band]
        try:
            qa_pre_or_stop(reel, only={"three_d_check"}, checker=fake)
        except Stop as stopped:
            expect("QA: early 3D refusal uses the shared grouped gate", stopped.code == 1
                   and stopped.lines[1] == qa_block_lines([band])[0]
                   and "preview was made" not in stopped.lines[0])
        else:
            expect("QA: early 3D block stops before rendering", False)
        expect("QA: early 3D gate requests only the 3D module",
               fake.run_checks.call_args.kwargs == {"only": {"three_d_check"}})
        with patch.object(qa_check, "run_checks", return_value=[]), contextlib.redirect_stdout(io.StringIO()) as said:
            preview_ready(reel, latest)
        expect("QA: clear preview keeps its ready line", said.getvalue().strip() == "✓ Preview ready: renders/" + latest.name)
        replanned = dict(check="placement-not-judged", level="block", msg="Placement is missing.")
        expect("QA: replanned captions name the preview and OK steps",
               "Captions were planned again after this preview. Make the preview again, then OK it."
               in qa_block_lines([replanned])[0])
        block = dict(check="fixture", level="block", msg="Fix the fixture.", module="fixture")
        warn = dict(check="fixture", level="warn", msg="Check the fixture.", module="fixture")
        for rows in ([warn, block], [warn], []):
            rendered = Mock(return_value={"rendered": True})
            with patch.object(qa_check, "run_checks", return_value=rows) as checks, \
                    patch.dict(globals(), render=rendered), \
                    contextlib.redirect_stdout(io.StringIO()) as said:
                code = main(["master", "--reel-dir", str(reel)])
            output = said.getvalue()
            if block in rows:
                expect("QA: a block stops master before rendering with the next step",
                       code == 1 and "✗ 1 x fixture: Fix the fixture." in output
                       and "Fix these, then make the preview again." in output
                       and not rendered.called)
            else:
                expect("QA: warnings and all-clear allow master to render", code == 0 and rendered.call_count == 1)
            expect("QA: master runs the pre checks in process", checks.call_count == 1
                   and checks.call_args.args[1] == "pre" and checks.call_args.args[0]["reel_dir"] == reel.resolve())
            report_path = reel / "work/qa.json"
            report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.is_file() else {}
            expect("QA: master saves the standard report with all rows and LF endings",
                   report.get("phase") == "pre" and report.get("blocks") == int(block in rows)
                   and report.get("warns") == int(warn in rows) and report.get("render") is None
                   and bool(report.get("ran_at")) and report.get("checks") == (rows or [dict(
                       check="all-clear", level="pass", msg="Every check passed.", module="check")])
                   and b"\r" not in report_path.read_bytes())

    spec = {"params": {"accent": {"default": "#4f8cff"}, "font": {"default": "Inter"}}}
    face = '@font-face {font-family: "Inter"; src: url("./fonts/Inter-Regular.woff2");}'
    saved = {"accent": "#E0218A", "font": "Inter"}
    expect("brand: saved accent and licensed Inter apply",
           brand_params(spec, face, {}, saved) == (saved, []))
    beat_params = {"accent": "#123abc", "font": "Scene Font"}
    expect("brand: beat accent and font win",
           brand_params(spec, face, beat_params, saved)[0] == beat_params)
    params, notes = brand_params(spec, face, {}, {"font": "Comic Sans MS"})
    expect("brand: unlicensed font falls back with the plain note",
           params == {"font": "Inter"} and notes == ["Your style's font Comic Sans MS isn't one of the editor's built-in fonts, "
                                     "so it uses Inter Regular instead."])
    expect("brand: exact bundled weight and italic are accepted",
           brand_params(spec, face, {}, {"font": {"family": "Montserrat", "weight": 900, "style": "italic"}})
           == ({"font": "Montserrat"}, []))
    for accent in ("magenta", "#123", "#E0218A\n", None, [], 123):
        params, notes = brand_params(spec, face, {}, {"accent": accent})
        expect(f"brand: malformed accent {accent!r} is ignored with a note", params == {} and bool(notes))
    for font in (None, [], 123, "", "   "):
        params, notes = brand_params(spec, face, {}, {"font": font})
        expect(f"brand: malformed font {font!r} is ignored with a note", params == {} and bool(notes))
    expect("brand: undeclared keys never added", brand_params({"params": {}}, face, {}, saved) == ({}, []))
    expect("brand: no saved brand preserves beat params", brand_params(spec, face, beat_params, {}) == (beat_params, []))
    expect("brand: inputs stay unchanged", saved == {"accent": "#E0218A", "font": "Inter"}
           and beat_params == {"accent": "#123abc", "font": "Scene Font"})

    for rate in (Fraction(25), Fraction(30000, 1001), Fraction(24000, 1001)):
        expect(f"style times at {rate}: never after the frame, on the frame",
               all(Fraction(at(f, rate)) <= f / rate and round(float(at(f, rate)) * rate) == f for f in range(0, 5000, 7)))
    want = {"split": [0, 960, 1080, 960], "stack": [0, 0, 1080, 844], "pip": [648, 220, 312, 555],
            "overlay": [0, 0, 1080, 1920], "full": [0, 0, 1080, 1920]}
    expect("layout boxes on the 1080x1920 grid", all(layout(n, 1)["box"] == b for n, b in want.items()))
    expect("split's plate is the top half, at 720 wide too",
           "top: 0px; width: 720px; height: 640px; background: #0a0c12" in layout("split", 720 / 1080)["plate"]
           and layout("split", 720 / 1080)["box"] == [0, 640, 720, 640])
    expect("only pip's box paints above the plates", [n for n in want if layout(n, 1)["z"] > PLATE_Z] == ["pip"])
    prev, mast = out_names("Reel 7", "11.05.26")
    expect("names", (prev, mast) == ("Reel 7 Preview 720p - 11.05.26.mp4", "Reel 7 Master - 11.05.26.mp4"))
    expect("Master rule: preview fails, Master passes, a partial fails",
           not MASTER_RE.match(prev) and MASTER_RE.match(mast) and not MASTER_RE.match("Reel 7 Master - 11.05.26.partial.mp4"))
    expect("a reel named like a Master still gets a non-Master preview",
           not MASTER_RE.match(out_names("x Master - 01.02.03", "11.05.26")[0]))
    for rate in (Fraction(25), Fraction(30000, 1001), Fraction(24000, 1001), Fraction(60)):
        expect(f"times round back at {rate}", all(round(float(ts(f, rate)) * rate) == f for f in range(0, 20000, 7)))
    now = time.time()
    ok = {"ok_at": datetime.fromtimestamp(now).astimezone().isoformat(), "preview": prev}
    expect("OK of this preview passes", ok_problem(ok, prev, now - 5) is None)
    expect("no OK refuses", ok_problem(None, prev, now - 5) == NEED_OK)
    expect("OK of another preview refuses", ok_problem(dict(ok, preview="old.mp4"), prev, now - 5) == NEED_OK)
    expect("preview newer than the OK refuses", ok_problem(ok, prev, now + 5).startswith(NEED_OK))
    expect("no preview refuses", "no 720p preview" in ok_problem(ok, None, 0))
    rev = {"approve": True, "preview": prev, "note": "", "sent_at": "2026-11-05T10:00:00Z"}
    expect("review approving the latest passes", review_problem(rev, prev) is None)
    expect("review not approving refuses", review_problem(dict(rev, approve=False), prev) is not None)
    expect("review of an older preview refuses", review_problem(rev, "other.mp4") is not None)
    rep = {"pass": True, "video_md5": "abc"}
    expect("audio: passed mix on this cut", audio_choice(rep, "abc", True) == ("mix", None))
    expect("audio: no mix", audio_choice(None, "abc", False) == ("cut", NO_MIX))
    expect("audio: report but no final", audio_choice(rep, "abc", False) == ("cut", NO_MIX))
    expect("audio: stale mix", audio_choice(rep, "def", True) == ("cut", STALE_MIX))
    expect("audio: failed mix", audio_choice(dict(rep, **{"pass": False}), "abc", True) == ("cut", FAILED_MIX))

    def beat(i, s, e, layout="full", scene=None):
        return {"id": i, "start_f": s, "end_f": e, "speech_anchor": {"text": "", "w0": 0, "w1": 0}, "layout": layout,
                "value": None, "scene": scene and {"id": scene, "slots": {}, "params": {}}, "broll": None,
                "transition": None}
    kinds = {"lower-third": "overlay", "hook-title": "takeover", "cta-end-card": "takeover"}
    sp = build_spans([beat("b1", 0, 50), beat("b2", 50, 100, scene="lower-third")], kinds, 50)
    expect("spans: scene overlay + hook overlay, no moves",
           sorted((s["layer"], s["start_f"], s["end_f"]) for s in sp) == [("overlay", 0, 50), ("overlay", 50, 100)])
    expect("gate passes the plain reel", effect_gate.check(sp, [50], "25/1", 100) == [])
    br = beat("br", 40, 70)
    br["broll"] = {"src": "broll/ingested/own.mp4", "in": 6, "out": 36, "fit": "cover", "ledger_id": "f01"}
    sp = build_spans([br], {}, 0)
    expect("broll emits one span and crosses cuts", sp == [{"layer": "broll", "start_f": 40, "end_f": 70, "id": "br"}]
           and effect_gate.check(sp, [50], "25/1", 100) == [])
    expect("broll overlap blocks", any("overlaps broll" in p for p in effect_gate.check(
        sp + [{"layer": "broll", "start_f": 69, "end_f": 80}], [50], "25/1", 100)))
    expect("broll touching passes", effect_gate.check(
        sp + [{"layer": "broll", "start_f": 70, "end_f": 80}], [50], "25/1", 100) == [])
    sp = build_spans([beat("b1", 0, 50), beat("ov", 40, 70, "overlay", "hook-title"),
                      beat("b2", 50, 100, scene="cta-end-card")], kinds, 40)
    expect("gate blocks two takeovers at once", any("overlaps takeover" in p for p in effect_gate.check(sp, [50], "25/1", 100)))
    sp = build_spans([beat("b1", 0, 50), beat("b2", 50, 100)], kinds, 50,
                     [{"layer": "aroll_transform", "start_f": 48, "end_f": 52, "id": "move"}])
    expect("extra spans join the gate", any("runs across the cut" in p for p in effect_gate.check(sp, [50], "25/1", 100)))
    for sid, slots, opens, keyed in (("hook-title", {"kicker": "Part 1", "title": "Hi"}, True, True),
                                     ("hook-title", {"kicker": "Part 1", "title": "Hi"}, True, False),
                                     ("hf-hook-title", {"title": "Hi"}, True, True),
                                     ("hf-hook-title", {"title": "Hi"}, True, False),
                                     ("lower-third", {"name": "Alex", "title": "Founder"}, False, True)):
        b0 = beat("b1", 0, 50, scene=sid)
        b0["scene"]["slots"], b0["scene"]["params"] = slots, ({"entrance": "fade"} if opens else {})
        if not keyed:
            del b0["scene"]["params"]
        inp = {"beats": [b0, beat("b2", 50, 100)], "rate": Fraction(25), "words": [], "total": 100,
               "cut_frames": [50], "fps": "25/1"}
        with tempfile.TemporaryDirectory() as home, patch.object(rt, "state_dir", return_value=Path(home)), \
                contextlib.redirect_stdout(io.StringIO()) as said:
            plan(inp, None)
        expect(f"beat-0 {sid}{'' if keyed else ' (no params key)'}: entrance none only when the scene has it, the warning only when it hasn't, no hook",
               b0["scene"].get("params", {}).get("entrance") == ("none" if opens else None)
               and ("note: the first beat has a scene" in said.getvalue()) != opens and inp["hook_f"] == 0)
    import placer
    spoken_words = [{"word": word, "start": i / 10, "end": (i + 1) / 10}
                    for i, word in enumerate(("Claude", "just", "killed", "Instagram.", "Today"))]
    for word_end, beat_end, expected in ((.4, 200, 38), (2.4, 200, 60), (8, 200, 125),
                                         (.4, 20, 20), (8, 60, 60)):
        first = beat("spoken", 0, beat_end)
        first["speech_anchor"]["text"] = "Claude just killed Instagram."
        timed = [dict(w) for w in spoken_words]
        timed[3]["end"] = word_end
        opening = {"beats": [first], "rate": Fraction(25), "words": [w["word"] for w in timed],
                   "timed_words": timed, "total": beat_end, "cut_frames": [], "fps": "25/1"}
        with contextlib.redirect_stdout(io.StringIO()):
            plan(opening, "CLAUDE, just killed Instagram!")
        expect(f"spoken hook: word-end timing and clamps ({word_end}, {beat_end})",
               opening["hook_spoken"] and opening["hook_f"] == expected)
    first["end_f"] = 200
    short_beat = beat("short-opening", 0, 24)
    short_hook = plain_hook("Claude just killed Instagram.", short_beat, Fraction(30), spoken_words, 600)
    expect("spoken hook: 0.8-second first beat in a 20-second reel still shows for 1.5 seconds",
           short_hook["end_f"] == 45)
    different = plain_hook("Watch this before you post", first, Fraction(25), spoken_words, 200)
    expect("different-text hook: keeps today's end", not different["spoken"] and different["end_f"] == 125)
    expect("hook lines: average Inter advances keep the different-text hook to two lines",
           title_lines("Watch this before you post", 840, 72) == 2)
    matching = plain_hook("Claude just killed Instagram.", first, Fraction(25), spoken_words, 200)
    chunks = [{"i": i, "w0": a, "w1": b, "start_f": start, "end_f": start + 10,
               "text": " ".join(w["word"] for w in spoken_words[a:b + 1]),
               "words": [{"w": w, "text": spoken_words[w]["word"], "start_f": start,
                          "mark": None, "punch": False} for w in range(a, b + 1)]}
              for i, (a, b, start) in enumerate(((0, 1, 0), (2, 4, 5), (0, 0, 38)))]
    doc = {"chunks": [dict(c) for c in chunks]}
    with contextlib.redirect_stdout(io.StringIO()) as said:
        skipped = hook_captions(doc, [matching])
    expect("spoken hook: drops only all-hook chunks before its end, keeps mixed and later chunks",
           skipped == 1 and [c["w1"] for c in doc["chunks"]] == [4, 0]
           and [c["i"] for c in doc["chunks"]] == [0, 1]
           and hook_shown_positions(doc["hooks"], spoken_words) == {0, 1}
           and "info: 1 captions are shown by the hook title instead" in said.getvalue())
    doc = {"chunks": [dict(c) for c in chunks]}
    with contextlib.redirect_stdout(io.StringIO()):
        skipped = hook_captions(doc, [different])
    expect("different-text hook: keeps every caption", skipped == 0 and len(doc["chunks"]) == 3)
    head = (200, 650, 880, 1250)
    ctx = {"track": {"total_f": 100, "keys": [{"f": 0}], "tweens": []},
           "segments": [(0, 100)], "boxes": {0: head}, "median_box": head,
           "layouts": {"full": (0, 0, 1080, 1920)}, "stills": [], "notes": [], "fps": Fraction(25)}
    title_beat = beat("title", 0, 50, scene="hf-hook-title")
    close_head = (0, 406, 1080, 1576)
    close_ctx = dict(ctx, boxes={0: close_head}, median_box=close_head)
    close_beat = beat("close-title", 0, 50, scene="hf-hook-title")
    close_beat["scene"]["slots"] = {"title": "Claude just changed this"}
    close_inp = {"beats": [close_beat], "hooks": [], "rate": Fraction(25), "words": [], "total": 100}
    close_notes = place_hook_titles(close_inp, close_ctx)
    close_box = hook_record(close_inp)["box"]
    expect("hook title: real close-up shares hair, clears the face and stays safe without a plain fallback",
           close_beat["scene"] is not None and close_inp["hooks"] == [] and close_notes == []
           and not placer.hits(close_box, placer.face_band(close_head))
           and placer.SAFE[0] <= close_box[0] < close_box[2] <= placer.SAFE[2]
           and placer.SAFE[1] <= close_box[1] < close_box[3] <= placer.SAFE[3]
           and placer.active_hook(close_ctx, 0)[2] == tuple(close_box))
    title_beat["scene"]["slots"] = {"title": "Nobody tells you this about editing"}
    placed, note = hook_title_placement(ctx, title_beat)
    expect("hook title: shrinks and stays wholly above the face band with a gap",
           placed["top"] >= 220 and placed["top"] + placed["height"] <= 1470
           and placed["top"] + placed["height"] <= 700
           and 56 <= placed["size"] < 120 and note is None)
    title_beat["start_f"] = 50
    title_beat["end_f"] = 100
    later, _ = hook_title_placement(ctx, title_beat)
    expect("hook title: later beats also clear the face", later == placed)
    ctx["boxes"][0] = ctx["median_box"] = (200, 1320, 880, 1500)
    title_beat["scene"]["slots"]["title"] = "W" * 40
    tilted, note = hook_title_placement(ctx, title_beat)
    expect("hook title: perspective expansion of a tall title also clears the face",
           tilted["top"] + tilted["height"] <= 1307 and tilted["size"] < 120 and note is None)
    title_beat["scene"]["slots"]["title"] = "Nobody tells you this about editing"
    ctx["boxes"][0] = ctx["median_box"] = head
    title_beat["scene"]["params"] = {"top": 250, "height": 350, "size": 56}
    explicit, _ = hook_title_placement(ctx, title_beat)
    expect("hook title: safe explicit placement wins", explicit == {"top": 250, "height": 350, "size": 56})
    title_beat["scene"]["params"] = {}
    ctx["boxes"][0] = ctx["median_box"] = (200, 180, 880, 500)
    below, note = hook_title_placement(ctx, title_beat)
    expect("hook title: full size below a high face before shrinking",
           below is not None and below["size"] == 120 and below["top"] == 460
           and below["top"] + below["height"] <= placer.SAFE[3] and note is None
           and not placer.hits((60, below["top"], 960, below["top"] + below["height"]),
                               placer.face_band(ctx["median_box"])))
    expect("hook title: below-face params satisfy the scene contract",
           not scene_check.fill_problems("hf-hook-title", dict(title_beat["scene"], params=below)))
    below_beat = dict(title_beat, scene=dict(title_beat["scene"], params=below))
    below_ctx = dict(ctx, stills=[], notes=[])
    placer.set_hook_stills(below_ctx, placement_hooks(dict(beats=[below_beat], hooks=[])))
    below_caption = placer.place(below_ctx, title_beat["start_f"], title_beat["end_f"] - 1)
    expect("hook title: full-size lower placement leaves captions clear of the title and face",
           not placer.hits(below_caption, below_ctx["stills"][0][2], placer.CAPTION_PAD)
           and not placer.hits(below_caption, placer.face_band(ctx["median_box"]), placer.CAPTION_PAD))
    ctx["boxes"][0] = ctx["median_box"] = (200, 1300, 880, 1600)
    above, note = hook_title_placement(ctx, title_beat)
    expect("hook title: low face keeps the full-size upper box",
           above == {"top": 220, "height": 1085, "size": 120} and note is None)
    ctx["boxes"][0] = ctx["median_box"] = placer.SAFE
    title_beat["scene"]["slots"]["title"] = "W" * 40
    tight, note = hook_title_placement(ctx, title_beat)
    expect("hook title: impossible fit asks for a plain replacement",
           tight is None and note == "The hook title didn't fit above or below your face, so a plain hook title is used.")
    mouth = (200, 1020, 880, 1070)
    expect("hook title: protected face band includes the mouth beyond 60%",
           placer.hits(mouth, placer.face_band(ctx["median_box"])))
    title_beat["start_f"], title_beat["end_f"] = 0, 50
    title_beat["scene"]["slots"]["title"] = "Hi"
    ctx["boxes"][0] = ctx["median_box"] = (0, 0, 1080, 1920)
    fallback = {"beats": [title_beat], "scened": [title_beat], "hooks": [], "rate": Fraction(25),
                "words": ["Hi"], "timed_words": [{"word": "Hi", "start": 0, "end": .2}], "total": 100}
    fallback_source = {title_beat["id"]: copy.deepcopy(title_beat["scene"])}
    notes = place_hook_titles(fallback, ctx)
    expect("hook title: unfit scene becomes the same plain spoken hook",
           title_beat["scene"] is None and fallback["scened"] == []
           and fallback["hook_text"] == "Hi" and fallback["hook_spoken"] and fallback["hook_f"] == 38
           and notes == ["The hook title didn't fit above or below your face, so a plain hook title is used."])
    expect_omission_record(fallback, fallback_source, "hook title fallback")
    # The checker's fitted-title probe must survive the same still setup as render().
    fitted_beat = beat("fitted", 0, 50, scene="hf-hook-title")
    fitted_beat["scene"]["slots"] = {"title": "Claude just killed Instagram."}
    head = (200, 700, 880, 1450)
    fitted_ctx = dict(ctx, boxes={0: head}, median_box=head, stills=[], notes=[])
    fitted = {"beats": [fitted_beat], "hooks": [], "rate": Fraction(25), "words": [], "total": 100}
    place_hook_titles(fitted, fitted_ctx)
    expect("fitted title: checker geometry", fitted_beat["scene"]["params"] == {
        "top": 220, "height": 552.5, "size": 113})
    placer.set_hook_stills(fitted_ctx, placement_hooks(fitted))
    fitted_box = hook_record(fitted)["box"]
    caption_box = placer.place(fitted_ctx, 0, 49)
    expect("fitted title: caption clears the scene text box and face band",
           placer.active_hook(fitted_ctx, 0) is not None and not placer.hits(caption_box, fitted_box)
           and not placer.hits(caption_box, placer.face_band(head), placer.CAPTION_PAD))
    expect("fitted title: exclusive scene end restores base placement", placer.active_hook(fitted_ctx, 50) is None)
    sentence = beat("sentence", 0, 50, scene="hf-callout")
    sentence["scene"]["slots"] = {"text": "A clear sentence"}
    head = (200, 700, 880, 1200)
    sentence_ctx = dict(ctx, boxes={0: head}, median_box=head, stills=[], notes=[])
    positioned, note = callout_placement(sentence_ctx, sentence)
    sentence["scene"]["params"] = positioned
    expect("sentence card: moves clear of the face at full size",
           positioned is not None and positioned["size"] == 72 and positioned["top"] != 845
           and note is None and not placer.hits(callout_box(sentence["scene"]), placer.face_band(head)))
    expect("sentence card: placed params satisfy the scene contract",
           not scene_check.fill_problems("hf-callout", sentence["scene"]))
    for params in ({"top": 800}, {"top": 800, "size": 71}):
        chosen = dict(sentence, scene=dict(sentence["scene"], params=params))
        moved, note = callout_placement(sentence_ctx, chosen)
        expect("sentence card: changed explicit position is explained and clears the face",
               moved is not None and moved["top"] != 800
               and not placer.hits(callout_box(chosen["scene"], moved), placer.face_band(head))
               and note == "Your position for the highlighted sentence would cover your face, so it was moved.")
        chosen_inp = dict(beats=[copy.deepcopy(chosen)], hooks=[])
        expect("sentence card: explicit position note follows the placement note path",
               place_hook_titles(chosen_inp, sentence_ctx) == [note])
    chosen = dict(sentence, scene=dict(sentence["scene"], params={"top": 350}))
    kept, note = callout_placement(sentence_ctx, chosen)
    expect("sentence card: clear explicit position is kept exactly without a note",
           kept == {"top": 350, "size": 72} and note is None)
    chosen["scene"]["params"] = {"top": 845, "size": 72}
    moved, note = callout_placement(sentence_ctx, chosen)
    expect("sentence card: values equal to scene defaults do not get an explicit-change note",
           moved is not None and moved["top"] != 845 and note is None)
    moving_ctx = dict(sentence_ctx, segments=[(0, 25), (25, 100)],
                      boxes={0: (0, 0, 1080, 800), 1: (0, 800, 1080, 1920)})
    expect("sentence card: the whole beat's head envelope is protected",
           callout_placement(moving_ctx, sentence) == (None, CALLOUT_DROP))
    long_sentence = dict(sentence, scene=dict(sentence["scene"], slots={"text": "W" * 80}, params={}))
    smaller, note = callout_placement(sentence_ctx, long_sentence)
    expect("sentence card: shrinks only after neither full-size space fits",
           smaller is not None and 36 <= smaller["size"] < 72 and note is None
           and not placer.hits(callout_box(long_sentence["scene"], smaller), placer.face_band(head)))
    chosen = dict(long_sentence, scene=dict(long_sentence["scene"], params={"size": 71}))
    smaller, note = callout_placement(sentence_ctx, chosen)
    expect("sentence card: changed explicit size is explained and clears the face",
           smaller is not None and smaller["size"] < 71
           and not placer.hits(callout_box(chosen["scene"], smaller), placer.face_band(head))
           and note == "Your size for the highlighted sentence didn't fit clear of your face, so it was made smaller.")
    real_head = (0, 406, 1080, 1576)
    real_ctx = dict(sentence_ctx, boxes={0: real_head}, median_box=real_head, stills=[], notes=[])
    real_sentence = dict(sentence, scene=dict(sentence["scene"], params={}, slots={
        "text": "The highlighted sentence can share the hair above the eyebrows."}))
    real_placed, note = callout_placement(real_ctx, real_sentence)
    real_box = callout_box(real_sentence["scene"], real_placed) if real_placed is not None else None
    expect("sentence card: real 1080x1920 close-up fits 63 characters clear of eyes and mouth",
           len(real_sentence["scene"]["slots"]["text"]) == 63 and real_box is not None and note is None
           and not placer.hits(real_box, placer.face_band(real_head))
           and placer.SAFE[0] <= real_box[0] <= real_box[2] <= placer.SAFE[2]
           and placer.SAFE[1] <= real_box[1] <= real_box[3] <= placer.SAFE[3])
    if real_placed is not None:
        real_sentence["scene"]["params"] = real_placed
        real_inp = dict(beats=[real_sentence], hooks=[])
        placer.set_hook_stills(real_ctx, placement_hooks(real_inp))
        real_caption = placer.place(real_ctx, 0, 49, 180)
        expect("sentence card: real close-up captions move clear and keep the card",
               not placer.hits(real_caption, real_box, placer.CAPTION_PAD)
               and not clear_callouts_from_captions(real_inp, real_ctx, [
                   dict(start_f=0, end_f=49, box=real_caption)])
               and real_sentence["scene"] is not None)
    sentence["scene"]["params"] = {}
    sentence_ctx.update(boxes={0: (0, 0, 1080, 1920)}, median_box=(0, 0, 1080, 1920))
    positioned, note = callout_placement(sentence_ctx, sentence)
    expect("sentence card: impossible fit has the plain omission note", positioned is None and note == CALLOUT_DROP)
    omitted = dict(beats=[copy.deepcopy(sentence)], hooks=[])
    expect("sentence card: impossible fit is removed from this render with a note",
           place_hook_titles(omitted, sentence_ctx) == [CALLOUT_DROP] and omitted["scened"] == []
           and omitted["beats"][0]["scene"] is None)
    expect_omission_record(omitted, {sentence["id"]: copy.deepcopy(sentence["scene"])}, "sentence face omission")
    sentence_ctx.update(boxes={}, median_box=None)
    positioned, note = callout_placement(sentence_ctx, sentence)
    expect("sentence card: no face keeps the shipped defaults and explains the unchecked face",
           positioned == {"top": 845, "size": 72}
           and note == "The highlighted sentence wasn't checked against your face because no face anchors were found.")
    head = (200, 1200, 880, 1500)
    sentence_ctx.update(boxes={0: head}, median_box=head)
    positioned, note = callout_placement(sentence_ctx, sentence)
    expect("sentence card: clear face leaves the shipped defaults unchanged",
           positioned == {"top": 845, "size": 72} and note is None)
    sentence["scene"]["params"] = positioned
    sentence_inp = dict(beats=[sentence], hooks=[])
    with tempfile.TemporaryDirectory() as home:
        write_json(Path(home) / "work/hook.json", dict(schema=1, kind="none", text="", start_f=0, end_f=0,
                                                     box=[0, 0, 0, 0], spoken=False, words_shown=0))
        expect("sentence card: opening box survives the saved hook record for QA",
               saved_hooks(home, placement_hooks(sentence_inp)) == placement_hooks(sentence_inp))
    placer.set_hook_stills(sentence_ctx, placement_hooks(sentence_inp))
    caption = placer.place(sentence_ctx, 0, 49)
    expect("sentence card: captions avoid its box outside the hook window",
           placer.active_hook(sentence_ctx, 0) is None and not placer.hits(caption, callout_box(sentence["scene"])))
    collision = dict(start_f=0, end_f=49, box=callout_box(sentence["scene"]))
    collision_source = {sentence["id"]: copy.deepcopy(sentence["scene"])}
    expect("sentence card: an impossible caption collision leaves the card out",
           clear_callouts_from_captions(sentence_inp, sentence_ctx, [collision])
           and sentence["scene"] is None and not sentence_ctx["stills"])
    expect_omission_record(sentence_inp, collision_source, "sentence caption omission")
    retry_scene = dict(id="hf-callout", slots={"text": "Hi"}, params={"top": 1400, "size": 36})
    retry_inp = dict(beats=[dict(sentence, scene=retry_scene)], hooks=[dict(text="Hi", start_f=0, end_f=50,
                       box=[60, 220, 960, 1320], spoken=False, word_count=1, shown_words=[])])
    retry_ctx = dict(sentence_ctx, median_box=None, boxes={}, notes=[], stills=[])
    placer.set_hook_stills(retry_ctx, placement_hooks(retry_inp))
    first_caption = placer.place(retry_ctx, 0, 49)
    had_warning = any("overlap the hook title" in n for n in retry_ctx["notes"])
    retried = clear_callouts_from_captions(retry_inp, retry_ctx,
                                         [dict(start_f=0, end_f=49, box=first_caption)], ([], None))
    final_caption = placer.place(retry_ctx, 0, 49)
    expect("sentence card: retry discards warnings and fallbacks from the omitted card",
           had_warning and retried and not retry_ctx.get("fallbacks")
           and not any("overlap the hook title" in n for n in retry_ctx["notes"])
           and not placer.hits(final_caption, retry_inp["hooks"][0]["box"], placer.CAPTION_PAD))
    gated_beat = beat("gated-title", 0, 50, scene="hf-hook-title")
    gated_beat["scene"]["slots"] = {"title": "Hi"}
    gated = {"beats": [gated_beat], "rate": Fraction(25), "words": ["Hi"], "total": 100,
             "cut_frames": [], "fps": "25/1"}
    with patch.object(effect_gate, "check", wraps=effect_gate.check) as checked, \
            contextlib.redirect_stdout(io.StringIO()):
        plan(gated, None, ctx=ctx)
    expect("gate: fallback is checked as its rendered plain overlay",
           gated_beat["scene"] is None and checked.call_count == 1
           and checked.call_args.args[0] == [dict(layer="overlay", start_f=0, end_f=50, id="hook title")])
    scene_beat = beat("record-scene", 0, 50, scene="hf-hook-title")
    scene_beat["scene"].update(slots={"title": "Hi"}, params={"top": 220, "height": 390, "size": 64})
    records = [("plain", hook_record({"hooks": [different], "beats": []})),
               ("scene", hook_record({"hooks": [], "beats": [scene_beat]})),
               ("fallback", hook_record(fallback)),
               ("none", hook_record({"hooks": [], "beats": []}))]
    with tempfile.TemporaryDirectory() as home:
        record_path = Path(home) / "work/hook.json"
        for name, record in records:
            with patch.object(os, "replace", wraps=os.replace) as replaced:
                write_json(record_path, record)
            data = record_path.read_bytes()
            expect(f"hook record: {name} is written atomically as UTF-8 with LF",
                   json.loads(data.decode("utf-8")) == record and data.endswith(b"\n") and b"\r" not in data
                   and replaced.call_count == 1 and not record_path.with_name("hook.json.tmp").exists())
            expect(f"hook record: {name} describes the render",
                   record["schema"] == 1 and record["start_f"] == 0
                   and record["kind"] == ("plain" if name == "fallback" else name))
        expect("hook record: different text stores the exact still envelope and no spoken coverage",
               records[0][1]["box"] == [90, 280, 930, 445.6]
               and records[0][1]["end_f"] == 125 and not records[0][1]["spoken"]
               and records[0][1]["words_shown"] == 0)
        expect("hook record: a scene stores its fitted box and lifetime",
               records[1][1]["box"] == [60, 220, 960, 610] and records[1][1]["end_f"] == 50)
        write_json(record_path, records[1][1])
        saved_scene = saved_hooks(Path(home))
        expect("hook record: QA restores the exact scene box without claiming spoken coverage",
               len(saved_scene) == 1 and saved_scene[0]["box"] == [60, 220, 960, 610]
               and saved_scene[0]["end_f"] == 50 and not saved_scene[0]["spoken"]
               and saved_scene[0]["shown_words"] == [])
        expect("hook record: fallback preserves spoken words and duration",
               records[2][1]["spoken"] and records[2][1]["words_shown"] == 1
               and records[2][1]["end_f"] == 38)
    title_beat["scene"] = {"id": "hf-hook-title", "slots": {"title": "Hi"}, "params": {}}
    title_beat["start_f"], title_beat["end_f"] = 50, 100
    later_fallback = {"beats": [title_beat], "scened": [title_beat], "hooks": [],
                      "rate": Fraction(25), "words": ["Hi"], "total": 100}
    place_hook_titles(later_fallback, ctx)
    expect("hook title: a later replacement stays on its beat",
           later_fallback["scened"] == [] and later_fallback["hooks"][0]["start_f"] == 50
           and later_fallback["hooks"][0]["end_f"] == 100 and not later_fallback["hooks"][0]["spoken"])
    title_beat["scene"] = {"id": "hf-hook-title", "slots": {"title": "Hi"}, "params": {}}
    ctx["median_box"] = None
    unchecked, note = hook_title_placement(ctx, title_beat)
    expect("hook title: missing anchors keep defaults with a face-check note",
           unchecked == {"top": 220, "height": 1250, "size": 120}
           and note is not None and "wasn't checked against your face" in note)
    for w, h in TIERS.values():
        x, y, bw, size = hook_box(w, h)
        expect(f"hook box inside the safe zone at {w}x{h}",
               not _ig.violations("hook", x - bw / 2, y, bw, size * 1.15 * 3, w, h))
    with tempfile.TemporaryDirectory() as t:
        r = Path(t)
        state = r / "state"
        with patch.object(rt, "state_dir", return_value=state):
            expect("brand: missing saved style is empty", saved_brand(r) == {})
            path = state / "styles/default.json"
            write_json(path, {**saved, "caption_style": {"style": "clean"}})
            expect("brand: an unpicked reel does not use the default", saved_brand(r) == {})
            saved_style.pick(r, "default")
            expect("brand: only brand keys are loaded", saved_brand(r) == saved)
            for data in (b"{", b"[]", b"\xff"):
                path.write_bytes(data)
                with contextlib.redirect_stdout(io.StringIO()) as said:
                    got = saved_brand(r)
                expect("brand: unreadable style is a note, never a stop", got == {} and "note: " in said.getvalue())
            write_json(path, {"accent": "#E0218A", "font": "Comic Sans MS"})
            first = beat("brand-first", 0, 50, scene="hook-title")
            first["scene"].update(slots={"kicker": "Part 1", "title": "Hi"}, params={"accent": "#123abc"})
            second = beat("brand-second", 50, 100, scene="lower-third")
            second["scene"]["slots"] = {"name": "Alex", "title": "Founder"}
            branded = {"beats": [first, second], "rate": Fraction(25), "words": [], "total": 100,
                       "cut_frames": [50], "fps": "25/1", "style_reel": r}
            with contextlib.redirect_stdout(io.StringIO()) as said:
                plan(branded, None)
            expect("brand: plan applies before fill checks, keeps beat override and entrance none",
                   first["scene"]["params"] == {"accent": "#123abc", "font": "Inter", "entrance": "none"}
                   and second["scene"]["params"] == {"accent": "#E0218A", "font": "Inter"})
            expect("brand: plan prints each distinct font note once",
                   said.getvalue().count("note: Your style's font Comic Sans MS") == 1)
            font_note = saved_style.font_choice("Comic Sans MS")[1]
            caption_notes = [font_note]
            with contextlib.redirect_stdout(said):
                print_notes(branded, caption_notes)
            expect("brand: the caption reporting stage retains the note but does not print it twice",
                   caption_notes == [font_note]
                   and said.getvalue().count("note: Your style's font Comic Sans MS") == 1)
        for i, n in enumerate((prev, "Reel 7 Preview 720p - 11.04.26.mp4", "Reel 7 Preview 720p - 11.06.26.partial.mp4")):
            (r / n).write_bytes(b"x")
            os.utime(r / n, (now - 100 + i * 10, now - 100 + i * 10))
        expect("latest preview: newest, never a partial", latest_preview(r).name == "Reel 7 Preview 720p - 11.04.26.mp4")
        inp = {"rate": Fraction(25), "total": 100, "under": [{"layer": "underlay", "start_f": 0, "end_f": 60}],
               "hook_f": 50, "hook_text": "Three <edits> & more"}
        page = main_html(inp, 720, 1280, [(beat("b2", 50, 100, scene="lower-third"), "b2")])
        expect("page: filled, escaped, no CR", "{{" not in page and "Three &lt;edits&gt; &amp; more" in page
               and "\r" not in page)
        expect("page: TRI-4 / F-13 rules", "repeat: -1" not in page and "translateX(-50%" not in page
               and "@keyframes" not in page and "onComplete" not in page and "xPercent: -50" in page)
        later_hook = dict(text="Later hook", start_f=50, end_f=100)
        replacement_page = main_html(dict(inp, hooks=[later_hook], hook_f=0), 720, 1280, [])
        expect("page: later plain replacements are hidden before their beat and end with it",
               'id="hook-0" class="plain-hook" style="opacity: 0; visibility: hidden"' in replacement_page
               and 'tl.set("#hook-0", { xPercent: -50, autoAlpha: 1, immediateRender: false }, 2);' in replacement_page
               and 'tl.set("#hook-0", { autoAlpha: 0, immediateRender: false }, 4);' in replacement_page)
        br["broll"]["fit"] = "blur-fill"
        bpage = main_html(dict(inp, beats=[br]), 720, 1280, [(beat("scene", 50, 100), "scene")])
        expect("broll page: two muted videos with ids, own copies, one offset, tracks distinct from scenes",
               bpage.count('src="media/broll-br-0.mp4"') == 1 and bpage.count('src="media/broll-br-0-back.mp4"') == 1
               and 'id="broll-br-0"' in bpage and 'id="broll-br-0-back"' in bpage and bpage.count('data-media-start="0.24"') == 2
               and 'data-track-index="2" muted' in bpage and 'data-track-index="3" muted' in bpage
               and 'class="clip broll-front"' in bpage and 'z-index: 200' in bpage)
        expect("page: underlay from frame 0 is opaque at 0", 'tl.set("#underlay-0", { opacity: 1, immediateRender: true }, 0)'
               in page)
        expect("page: caption CSS field is empty without captions",
               "{{CAPTION_CSS}}" not in page and "#captions" not in page and "\n\n    </style>" in page)
        doc = {"style": {"style": "clean", "accent": "#FFD84D"}, "notes": [], "chunks": [
            {"i": i, "start_f": a, "end_f": e, "text": "Caption", "box": [100, 1400, 900, 1600],
             "words": [{"w": i, "text": "Caption", "start_f": a, "mark": None, "punch": False}]}
            for i, (a, e) in enumerate(((5, 25), (40, 60)))]}
        cap_page = main_html(dict(inp, captions=doc), 720, 1280, [])
        expect("page: captions sit at 600 and fill their CSS", 'id="captions" style="z-index: 600"' in cap_page
               and "#captions .caption" in cap_page and "{{CAPTION_CSS}}" not in cap_page)
        for c in doc["chunks"]:
            expect(f"page: caption {c['i']} centres and hard-kills on its end frame",
                   f'tl.set("#cap-{c["i"]}", {{xPercent: -50, autoAlpha: 0, immediateRender: true}}, 0);' in cap_page
                   and f'tl.set("#cap-{c["i"]}", {{autoAlpha: 0}}, {at(c["end_f"], inp["rate"])});' in cap_page)
        expect("page: captions use the root timeline only", "@keyframes" not in cap_page and "translateX" not in cap_page)
        aroll_page = main_html(dict(inp, captions=doc), 720, 1280, [(beat("scene", 50, 100), "scene")], layers="aroll")
        overlay_page = main_html(dict(inp, captions=doc), 720, 1280, [], layers="overlay")
        captions_page = main_html(dict(inp, captions=doc), 720, 1280, [(beat("scene", 50, 100), "scene")], layers="captions")
        expect("layers: captions alone on transparency", 'id="captions"' in captions_page and 'id="aroll-box"' not in captions_page
               and 'id="scene-' not in captions_page and '"#aroll-box"' not in captions_page and "background: transparent;" in captions_page)
        expect("layers: overlay excludes captions", "#captions" not in overlay_page and 'id="captions"' not in overlay_page)
        expect("layers: a-roll alone", 'id="aroll-box"' in aroll_page and "#captions" not in aroll_page
               and 'id="scene-' not in aroll_page and 'id="underlay-' not in aroll_page)
        expect("layers: transparent overlay without a-roll", 'id="aroll-box"' not in overlay_page
               and '"#aroll-box"' not in overlay_page and "background: transparent;" in overlay_page)
        expect("layers: all preserves the default page", cap_page == main_html(dict(inp, captions=doc), 720, 1280, [], layers="all"))
        fallback = {"keys": [{"f": f, "layout": name} for f, name in ((0, "full"), (20, "pip"), (30, "pip"), (50, "full"))],
                    "tweens": [{"prop": "layout", "from": "full", "to": "pip", "start_f": 15, "end_f": 20},
                               {"prop": "layout", "from": "pip", "to": "full", "start_f": 45, "end_f": 55}],
                    "style": {"style": "layout-switch"}}
        fallback_beats = [beat("plain", 0, 60), beat("glass", 60, 75, "overlay"), beat("plain-end", 75, 100)]
        expect("layers: pip moves and blurred-card frames become two finished-picture spans",
               baked_spans(fallback, fallback_beats, 100) == [
                   {"start_f": 15, "end_f": 55, "layout": "pip"}, {"start_f": 60, "end_f": 75, "layout": "overlay"}])
        expect("layers: touching spans merge with both layout names",
               baked_spans({"keys": [{"f": 0, "layout": "pip"}, {"f": 25, "layout": "full"}],
                            "tweens": [], "style": {"style": "layout-switch"}},
                           [beat("glass", 25, 50, "overlay")], 50) == [{"start_f": 0, "end_f": 50, "layout": "overlay+pip"}])
        expect("layers: full, split, stack and overlays without a blurred card need no finished picture",
               all(baked_spans({"keys": [{"f": 0, "layout": name}], "tweens": []}, [], 100) == []
                   for name in ("full", "split", "stack"))
               and baked_spans({"keys": [{"f": 0, "layout": "full"}], "tweens": [], "style": {"style": "punch-in"}},
                               [beat("plain-overlay", 0, 100, "overlay")], 100) == [])
        # --- G5 transitions (VES-1) ---
        whip = dict(beat("whip", 0, 100), transition={"type": "whip", "at_cut_frame": 60, "dur_frames": 3})
        expect("layers: a moving cut transition uses the finished picture",
               baked_spans({}, [whip], 100) == [{"start_f": 57, "end_f": 63, "layout": "transition"}])
        expect("layers: flash and fade stay in the overlay layer",
               baked_spans({}, [dict(whip, transition=dict(whip["transition"], type="flash")),
                                dict(beat("fade", 0, 100, "overlay"), transition={
                                    "type": "fade", "at_cut_frame": None, "dur_frames": 3, "edge": "both"})], 100) == [])
        expect("layers: a transition touching pip merges with both names",
               baked_spans({"keys": [{"f": 0, "layout": "pip"}, {"f": 57, "layout": "full"}]},
                           [whip], 100) == [{"start_f": 0, "end_f": 63, "layout": "pip+transition"}])
        # --- end G5 ---
        masked = main_html(dict(inp, track=fallback, beats=fallback_beats), 720, 1280, [], layers="overlay")
        expect("layers: the overlay hides and restores on each finished-picture boundary",
               'id="handoff-overlay"' in masked and all(
                   f'tl.set("#handoff-overlay", {{ opacity: {opacity}, immediateRender: false }}, {at(frame, inp["rate"])});' in masked
                   for frame, opacity in ((15, 0), (55, 1), (60, 0), (75, 1))))
        masked_all = main_html(dict(inp, track={"keys": [{"f": 0, "layout": "pip"}], "tweens": [], "style": {}}),
                               720, 1280, [], layers="overlay")
        expect("layers: a finished-picture span can cover frame zero through the exclusive end",
               'tl.set("#handoff-overlay", { opacity: 0, immediateRender: true }, 0);' in masked_all
               and f'tl.set("#handoff-overlay", {{ opacity: 1, immediateRender: false }}, {at(inp["total"], inp["rate"])});' in masked_all)
        trk = {"style": {"style": "layout-switch"},
               "keys": [{"f": 0, "scale": 1.0, "ox": 0.5, "oy": 0.38, "layout": "full"},
                        {"f": 50, "scale": 1.0, "ox": 0.5, "oy": 0.38, "layout": "pip"}],
               "tweens": [{"start_f": 60, "end_f": 75, "prop": "layout", "from": "pip", "to": "split",
                           "ease": "power2.inOut", "id": "layout b3"}]}
        sb = [beat("b1", 0, 50), beat("b2", 50, 60, "pip"), beat("b3", 60, 100, "split")]
        page = main_html(dict(inp, track=trk, beats=sb), 720, 1280, [])
        pip = 'x: 432, y: 146.67, width: 208, height: 370, borderRadius: 9.33'
        expect("page: the layout is set hard on the cut frame, the move is one fromTo of whole frames",
               f'tl.set("#aroll-box", {{ {pip}, zIndex: 500' in page
               and page.split(f'tl.set("#aroll-box", {{ {pip}')[1].split("\n")[0].endswith(", 2);")
               and f'tl.fromTo("#aroll-box", {{ {pip} }}, {{ x: 0, y: 640, width: 720, height: 640, borderRadius: 0, '
                   f'duration: 0.6, ease: "power2.inOut", immediateRender: false }}, 2.4);' in page)
        expect("page: no move tweens left/top (they snap to whole pixels; lint gsap_non_transform_motion)",
               not any(("left:" in l or "top:" in l) for l in page.splitlines() if "tl.fromTo(" in l or "tl.to(" in l))
        expect("page: the video element is never animated; one plate per non-full beat",
               '"#aroll"' not in page and page.count('class="layout-card"') == 2 and 'id="plate-1"' in page)
    with tempfile.TemporaryDirectory() as t:
        root = Path(t)
        scenes = root / "scenes"
        shutil.copytree(scene_check.SCENES / "callout", scenes / "callout")
        spec_path = scenes / "callout" / "scene.json"
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
        spec["category"] = "3d"
        spec_path.write_text(json.dumps(spec), encoding="utf-8")
        three = root / "runtime" / "three"
        three.mkdir(parents=True)
        for name in ("three.module.js", "three.core.js"):
            (three / name).write_bytes(f"// {name}\n".encode("utf-8"))
        b = beat("three", 0, 50, scene="callout")
        with patch.object(scene_check, "SCENES", scenes), patch.dict(globals(), THREE_RUNTIME=three):
            expect("3d: scene video starts in the 3D band", scene_z(b, 7) == 307)
            expect("3d: the composition uses the 3D layer for its scene video",
                   '<div class="band" style="z-index: 300"><video id="scene-three"' in main_html(
                       {"rate": Fraction(25), "total": 50, "under": [], "hook_f": 0}, 720, 1280, [(b, "three")]))
            expect("3d: last 3D layer stays below 400", scene_z(b, 99) == 399)
            try:
                scene_z(b, 100)
                expect("3d: too many scenes stop", False)
            except Stop as s:
                expect("3d: too many scenes stop", s.code == 1 and "3D layer" in s.lines[0])
            scene_project(root / "project", b, Fraction(25))
            expect("3d: the project copies both engine files",
                   all((root / "project" / "vendor" / name).read_bytes() == (three / name).read_bytes()
                       for name in ("three.module.js", "three.core.js")))
            branded = dict(b, _font_face=saved_style.font_choice({
                "family": "Montserrat", "weight": 900, "style": "italic"})[0])
            scene_project(root / "font-project", branded, Fraction(25))
            branded_page = (root / "font-project/index.html").read_text(encoding="utf-8")
            expect("brand: scene draws the exact bundled variable weight and style without synthesis",
                   bundled_fonts.css_face("Montserrat", 900, "italic") in branded_page
                   and 'font-weight: 900 !important; font-style: italic !important;' in branded_page
                   and 'font-synthesis: none;' in branded_page
                   and hashlib.sha256((root / "font-project/fonts/Montserrat-Variable-Italic.woff2").read_bytes()).hexdigest()
                   == bundled_fonts.find("Montserrat", 900, "italic")["sha256"])
            with patch.dict(globals(), THREE_RUNTIME=root / "missing"):
                try:
                    scene_project(root / "missing-project", b, Fraction(25))
                    expect("3d: missing runtime stops", False)
                except Stop as s:
                    expect("3d: missing runtime stops with a plain line", s.code == 1 and s.lines == (
                        "The 3D engine files are missing, reinstall the editor.",))
            spec["category"] = "callout"
            spec_path.write_text(json.dumps(spec), encoding="utf-8")
            expect("3d: 2d scenes keep their layer", scene_z(b, 7) == 408)
            with patch.dict(globals(), THREE_RUNTIME=root / "missing"):
                scene_project(root / "2d-project", b, Fraction(25))
            expect("3d: 2d projects do not need the engine",
                   not (root / "2d-project" / "vendor" / "three.module.js").exists())
    for f in fails:
        print(f"selftest FAILED: {f}")
    if not fails:
        print("selftest ok")
    return 1 if fails else 0


# ---- CLI -----------------------------------------------------------------------------------------------------
def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="Compose a reel: the 720p preview, the OK, and the Master.")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks (no tools) and exit")
    sub = ap.add_subparsers(dest="cmd")
    for name, what in (("preview", "render the 720p preview"), ("master", "render the 1080p Master (needs the OK)")):
        p = sub.add_parser(name, help=what)
        p.add_argument("--reel-dir", required=True, help="the reel folder, videos/<reel>")
        p.add_argument("--hook-text", help="the hook title's words (default: the first beat's words)")
        p.add_argument("--keep-project", action="store_true", help="keep the render project for inspection")
    p = sub.add_parser("layers", help="render the approved a-roll, transparent overlay and captions for an editor")
    p.add_argument("--reel-dir", required=True)
    p.add_argument("--which", choices=("aroll", "overlay", "captions", "all"), default="all")
    o = sub.add_parser("ok", help="record the client's OK of the latest preview")
    o.add_argument("--reel-dir", required=True, help="the reel folder, videos/<reel>")
    o.add_argument("--from-review", action="store_true", help="take the OK from the Master review Send (review.json)")
    a = ap.parse_args(argv)
    if a.selftest:
        return selftest()
    if not a.cmd:
        ap.print_help()
        return 2
    reel = Path(a.reel_dir).resolve()
    try:
        if a.cmd == "master":
            qa_pre_or_stop(reel)
        if a.cmd == "layers":
            summary = [render(reel, "master", None, layers=which)
                       for which in (("aroll", "overlay", "captions") if a.which == "all" else (a.which,))]
            print(json.dumps(summary, ensure_ascii=False))
            return 0
        summary = cmd_ok(reel, a.from_review) if a.cmd == "ok" else render(
            reel, a.cmd, a.hook_text, keep_project=a.keep_project)
    except HeavyJobError as s:
        print(str(s))
        return 1
    except cutout.CutoutError as s:
        print(f"✗ {s}")
        return 1
    except Stop as s:
        if a.cmd == "layers":
            print(" ".join(s.lines))
            return s.code
        for line in s.lines:
            print(line)
        return s.code
    print(json.dumps(summary, ensure_ascii=False))
    return 0


def guarded(fn):
    """The last line of defence: an unexpected failure is one plain line and exit 1, never a traceback."""
    try:
        return fn()
    except KeyboardInterrupt:
        raise
    except Exception as e:  # noqa: BLE001  (known failures print their own lines)
        msg = str(e).strip().splitlines()[0][:200] if str(e).strip() else ""
        print(f"✗ The render step stopped unexpectedly ({type(e).__name__}{': ' + msg if msg else ''}). Run it again; "
              f"if it fails twice, offer the failure report.")
        return 1


if __name__ == "__main__":
    sys.exit(guarded(main))
