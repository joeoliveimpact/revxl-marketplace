"""The looks contact sheet: the reel's face frame through None and every look, as one labelled image.

    <editor python> -X utf8 -I looks_sheet.py --reel-dir <videos/<reel>> [--tile 480]

Reads <reel-dir>/grade/grade-config.json (make_grade.py writes it, with the face frame and each look's baked cube)
and writes <reel-dir>/grade/looks-sheet.jpg: ffmpeg applies each cube with lut3d and lays the tiles out with
xstack, 3 per row, None first and then the looks in looks.json order; Pillow writes each tile's name on it.
Works without the Grade Board, so a look can be picked from this one picture.

    ... looks_sheet.py --reel-dir <videos/<reel>> --choices

The picture for picking in chat: grade/choices.jpg (1080 wide, the face cropped large) with up to four labelled
choices (A no change, B the suggested look, C the same at half strength, D a different one), grade/choices.json
(make_grade.py --pick reads it) and the message to send with it, printed after "MESSAGE:".
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "_shared")]   # -I leaves the script folder off the path
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
from apply_grade import duration, filter_arg, run  # noqa: E402
import bake_grade as bg  # noqa: E402
import saved_style  # noqa: E402
from make_grade import NO_RECORDING, cut_frame  # noqa: E402
import skin_guard as sg  # noqa: E402
import grade_math as gm  # noqa: E402
sys.path.insert(0, str(HERE.parents[1] / "reel-cover" / "scripts"))
from cover_pick import laplacian_variance  # noqa: E402

COLS = 3
VIDEO = (".mp4", ".mov", ".m4v", ".mkv")
TILE_W, TILE_H, BAR = 540, 676, 92   # two across is 1080, a phone's width; the label sits under the picture
SHOWN_H = TILE_H - BAR


def pink(measured):
    return measured["skin_hue"] < 14 or measured["skin_hue"] > 300   # healthy skin sits around 15-30


def chroma_limit(measured):
    """How much more colourful a tile may make the skin: the guard has no ceiling, and red faces pass it.
    Skin that is already pink or strongly coloured gets less."""
    return 1.25 if pink(measured) or measured["skin_sat"] > 0.5 else 1.4


def off(measured):
    """The look that answers what measures off, and why in plain words. None when nothing does."""
    if pink(measured):
        return "warm", "your skin reads a bit pink and cool in this light, and warmer light evens it out"
    if measured["black"] > 0.07:
        return "punchy", "the picture is a bit flat (the darks look grey), and this adds depth"
    if measured["skin_sat"] < 0.22:
        return "punchy", "the colours look a bit washed out, and this brings them back"
    if measured["white"] < 0.80:
        return "bright", "the picture is a bit dim, and this lifts it"
    return None


# A tile is only worth showing when it is visibly different from the others: mean CIE Lab delta E on the skin,
# or over the whole picture. Tuned on real footage: a pair at 5 / 8 reads as the same picture on a phone.
MIN_SKIN, MIN_FRAME = 10.0, 7.0
WARMER = {"name": "Warmer", "look": "warm", "strength": 1.0, "tune": {"temp": 0.15}}
COMBO = {"name": "Warm + Punchy", "look": "warm", "strength": 1.0, "tune": {"con": 0.2, "sat": 0.15}}
BRIGHT = {"name": "Brighter", "look": "none", "strength": 1.0, "tune": {"exposure": 0.3, "sat": -0.05}}
WARM_BRIGHT = {"name": "Warmer + Brighter", "look": "warm", "strength": 1.0, "tune": {"exposure": 0.25, "sat": -0.1}}
CALM = {"name": "Warm, calmer", "look": "warm", "strength": 1.0, "tune": {"sat": -0.12}}
COOLER = {"name": "Cooler", "look": "none", "strength": 1.0, "tune": {"temp": -0.25}}
NONE = {"name": "No change", "look": "none", "strength": 1.0}


def different(a, b, distance):
    skin, frame = distance(a, b)
    return skin >= MIN_SKIN or frame >= MIN_FRAME


def half(c):
    return dict(c, name=c["name"] + ", half", strength=c["strength"] / 2,
                **({"tune": {k: v / 2 for k, v in c["tune"].items()}} if "tune" in c else {}))


def choose(measured, looks, ok, preferred, distance):
    """-> {choices: {letter: {look, name, strength, tune?}}, suggest, why}.

    preferred = (look id or "none", strength, why) or None: a sibling reel's look or the saved one.
    ok(choice) is the skin guard; distance(a, b) -> (skin delta E, whole picture delta E).
    A look the guard refused at full strength is never offered.
    """
    names = {lk["id"]: lk["name"] for lk in looks if lk["guard"]["ok"]}

    def look(lid, start=1.0):
        steps = [start, *(s for s in (0.75, 0.5, 0.25) if s < start)]
        return next((c for c in ({"name": names[lid], "look": lid, "strength": s} for s in steps) if ok(c)),
                    None) if lid in names else None

    def built(c):
        return c if (c["look"] == "none" or c["look"] in names) and ok(c) else None

    def clear(c, shown):
        return c is not None and all(different(c, other, distance) for other in shown)

    found = off(measured)
    second, suggest, why = None, "A", None
    if preferred:
        lid, start, reason, tune, name = (*preferred, None, None)[:5]
        if lid == "none" and not tune:
            why = reason
        else:
            mine = built({"name": name or names.get(lid, "Your look"), "look": lid, "strength": start,
                          "tune": tune}) if tune else look(lid, start)
            if mine:   # their own look takes B even when it shows little here
                second, suggest = mine, "B"
                why = reason + ("" if clear(mine, [NONE]) else " (the change is small on this footage)")
            else:
                why = reason + ", but on this footage it would push your skin too far, so I'd leave it"
    elif found:
        steps = {"warm": (look, "warm", CALM, WARM_BRIGHT, COMBO), "punchy": (look, "punchy", COMBO),
                 "bright": (built, BRIGHT, WARM_BRIGHT)}[found[0]]
        first, rest = steps[0](steps[1]), steps[2:]
        ladder = [first, *map(built, rest)]
        second = next((c for c in ladder if clear(c, [NONE])), None)
        if second:
            brighter = "exposure" in second.get("tune", {}) and found[0] != "bright"
            suggest, why = "B", found[1] + (" (and it comes up a little brighter)" if brighter else "")
        else:
            why = "no safe look changes this footage enough to matter, so I'd leave it as it is"
    else:
        why = ("nothing measures off (darks, highlights and skin are all in a normal range), "
               "so I'd leave it as it is")

    shown = [NONE] + ([second] if second else [])
    pool = [lambda: built(half(second)) if second else None, lambda: built(BRIGHT), lambda: look("warm"),
            lambda: look("punchy"), lambda: look("soft-matte"), lambda: built(COOLER), lambda: built(WARMER),
            lambda: built(COMBO), lambda: built(CALM), lambda: look("natural")]
    for make in pool:
        if len(shown) == 4:
            break
        c = make()
        if clear(c, shown):
            shown.append(c)
    return {"choices": dict(zip("ABCD", shown)), "suggest": suggest, "why": why}


def recording(reel_dir):
    """What a reel was recorded from: name and size of each raw video."""
    files = [*(reel_dir / "raw").glob("*"), reel_dir / "RAW.mp4"]
    return {(f.name.lower(), f.stat().st_size) for f in files if f.suffix.lower() in VIDEO and f.is_file()}


def preferred_look(reel_dir):
    """A sibling reel from the same recording first, so the two match; else the saved look."""
    mine = recording(reel_dir)
    graded = [d / "grade.json" for d in reel_dir.parent.iterdir()
              if d != reel_dir and (d / "grade.json").is_file() and mine & recording(d)]
    for path in sorted(graded, key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            look = json.loads(path.read_text(encoding="utf-8")).get("look") or {}
        except (OSError, ValueError):
            continue   # a cut-off grade.json next door is no reason to stop this reel
        if look.get("id", "none") != "none" or look.get("tune"):
            return (look.get("id", "none"), float(look.get("strength", 1.0)),
                    "it's the same as your last reel from this recording", look.get("tune"), look.get("name"))
    look = saved_style.load(reel_dir).get("look")
    if not look:
        return None
    lid = str(look.get("id") or "none")
    why = "you usually leave the colour as it is" if lid == "none" and not look.get("tune") else "it's the look you saved"
    return lid, float(look.get("strength", 1.0)), why, look.get("tune"), look.get("name")


def face_crop(frame, hue):
    """A box (w, h, x, y) that holds the whole face, hair to chin, as large as that allows. From the skin: where
    it starts and how wide the face is just below. A face too big for the tile's shape keeps its height and is
    shrunk to fit (zoomed out), never cut."""
    im = Image.open(frame).convert("RGB")
    W, H = im.size
    k = min(1.0, 360 / W)
    small = np.asarray(im.resize((round(W * k), round(H * k))), dtype=np.float64) / 255.0
    hh, ss, vv = gm.rgb_to_hsv(small)
    near = (np.abs((hh - hue + 180) % 360 - 180) <= 25) & (ss >= 0.12) & (ss <= 0.75) & (vv >= 0.12) & (vv <= 0.97)
    h_, w_ = near.shape
    near[:int(h_ * 0.05)] = near[int(h_ * 0.9):] = near[:, :int(w_ * 0.1)] = near[:, int(w_ * 0.9):] = False
    blob = sg._largest_blob(near)
    ys, xs = np.nonzero(blob)
    if not len(ys):
        w = int(min(W, H * TILE_W / SHOWN_H)) // 2 * 2
        h = int(w * SHOWN_H / TILE_W) // 2 * 2
        return w, h, (W - w) // 2, int((H - h) * 0.25)
    first = int(np.percentile(ys, 1))
    upper = blob[first:first + int(h_ * 0.2)]                      # the face itself, above hands and shoulders
    upper = upper[upper.any(1)]
    face = float(np.percentile([np.ptp(np.nonzero(row)[0]) for row in upper], 90)) / k
    cx = float(np.median(np.nonzero(upper)[1])) / k
    head, chin = first / k - 0.3 * face, first / k + 1.65 * face   # hair above the lit skin; chin below it
    h = int(min(H, max((chin - head) * 1.08, H * 0.38))) // 2 * 2
    w = int(min(W, h * TILE_W / SHOWN_H)) // 2 * 2
    x = int(min(max(cx - w / 2, 0), W - w))
    y = int(min(max(head - h * 0.04, 0), H - h))
    return w, h, x, y


def spec_of(c):
    return {"look": {"id": c["look"], "strength": c["strength"], "tune": c.get("tune") or {}}}


def cube_of(reel_dir, c):
    """The choice's cube, baked once."""
    text = json.dumps(spec_of(c), sort_keys=True)
    path = reel_dir / "grade" / "looks" / f"choice-{hashlib.sha256(text.encode()).hexdigest()[:10]}.cube"
    if not path.is_file():
        lat, _, _ = bg.bake(spec_of(c))
        bg.write_cube(path, lat, 33, f"choice {c['name']}")
    return path


def calm_frames(video, box, width, start=0.0, span=None, openness=None, apart=2.0, keep=8):
    """Moments for the picture, best first: the sound quiet (mouth at rest), the face still, sharp, and contrast
    in the eye area (eyes more likely open). box is the face crop (w, h, x, y) on a frame `width` wide.
    start and span (seconds) look at that part of the video only; the times are then counted from start.
    openness(crop) measures how open the eyes are when box is tight on them; it then counts above everything."""
    dur = span or duration(video)
    part = [] if span is None else ["-ss", f"{start:.3f}", "-t", f"{span:.3f}"]
    step, W = max(0.2 if span is None else 0.1, dur / 250), 360
    k = W / width
    w, h, x, y = (int(v * k) for v in box)
    raw = subprocess.run([rt.tool("ffmpeg"), "-v", "error", *part, "-i", str(video), "-vf",
                          f"fps={1 / step:.6f},scale={W}:-2,crop={w}:{h}:{x}:{y},format=gray", "-f", "rawvideo", "-"],
                         capture_output=True, check=True, timeout=600).stdout
    frames = np.frombuffer(raw, np.uint8)[:len(raw) // (w * h) * w * h].reshape(-1, h, w).astype(np.float32)
    pcm = subprocess.run([rt.tool("ffmpeg"), "-v", "error", *part, "-i", str(video), "-vn", "-ac", "1", "-ar", "8000",
                          "-f", "s16le", "-"], capture_output=True, timeout=600).stdout
    sound = np.frombuffer(pcm[:len(pcm) // 2 * 2], np.int16).astype(np.float32)
    rows = []
    for i, f in enumerate(frames):
        t = i * step
        near = sound[int(max(0, t - 0.15) * 8000):int((t + 0.15) * 8000)]
        moved = [np.abs(f - frames[j]).mean() for j in (i - 1, i + 1) if 0 <= j < len(frames)]
        eyes = f[int(h * 0.28):int(h * 0.55), w // 4:w * 3 // 4]
        rows.append((t, float(np.sqrt((near ** 2).mean())) if near.size else 0.0, float(max(moved, default=0)),
                     laplacian_variance(f), float(eyes.std()) if openness is None else openness(f)))
    if not rows:
        return []
    table = np.array(rows)
    rank = table.argsort(0).argsort(0) / max(1, len(rows) - 1)   # 0..1 per column
    score = 2 * (1 - rank[:, 1]) + 2 * (1 - rank[:, 2]) + rank[:, 3] + rank[:, 4] * (1 if openness is None else 20)
    picked = []
    for i in np.argsort(-score):
        t = float(table[i, 0])
        if all(abs(t - other) >= apart for other in picked):
            picked.append(t)
        if len(picked) == keep:
            break
    return picked


def label(sheet, tiles, marked):
    """Big letters along the bottom of each tile, and the suggested one framed."""
    im = Image.open(sheet).convert("RGB")
    draw = ImageDraw.Draw(im)
    big, small = ImageFont.load_default(size=64), ImageFont.load_default(size=36)
    for i, (letter, name) in enumerate(tiles):
        x, y = (i % 2) * TILE_W, (i // 2) * TILE_H
        draw.rectangle((x, y + SHOWN_H, x + TILE_W - 1, y + TILE_H - 1), fill=(14, 14, 16))
        draw.text((x + 24, y + TILE_H - 46), letter, fill=(255, 255, 255), font=big, anchor="lm")
        draw.text((x + 96, y + TILE_H - 46), name, fill=(255, 255, 255), font=small, anchor="lm")
        if letter == marked:
            draw.rectangle((x + 3, y + 3, x + TILE_W - 4, y + TILE_H - 4), outline=(255, 106, 82), width=8)
            draw.rectangle((x + 3, y + 3, x + 250, y + 62), fill=(255, 106, 82))
            draw.text((x + 22, y + 33), "Suggested", fill=(16, 16, 18), font=small, anchor="lm")
    if len(tiles) == 3:   # the empty corner says what to do
        draw.rectangle((TILE_W, TILE_H, im.width - 1, im.height - 1), fill=(14, 14, 16))
        draw.multiline_text((TILE_W * 3 / 2, TILE_H * 3 / 2), "Reply with\nA, B or C", fill=(255, 255, 255), font=big,
                            anchor="mm", align="center", spacing=16)
    draw.line((TILE_W, 0, TILE_W, im.height), fill=(14, 14, 16), width=6)
    im.save(sheet, quality=92)


def message(doc):
    c = doc["choices"]
    listed = " · ".join(f"{k} {v['name'].lower() if k == 'A' else v['name']}" for k, v in c.items())
    best = doc["suggest"]
    return "\n".join([
        f"Colour first, so every preview from here looks right. (Colour picture {doc['sheet']}.)",
        listed,
        f"I suggest {best}: {doc['why']}.",
        "Reply with a letter and I'll put it on the video, or say \"skip\" for this reel, "
        "or say \"open the Grade Board\" to fine-tune."])


def choices(reel_dir, cfg, which=0):
    skin = np.array(cfg["measured"]["skin_rgb"])
    hue = cfg["measured"]["skin_hue"]
    neutral = {lk["id"] for lk in cfg["looks"] if lk["neutral"]}
    frame = reel_dir / "grade" / cfg["face_frame"]
    rel = cfg.get("cut_rel") or cfg.get("video_rel")
    video = reel_dir / rel if rel else None
    if video and video.is_file():
        with Image.open(frame) as im:
            width = im.width
        moments = calm_frames(video, face_crop(frame, hue), width)
        if moments:
            frame = reel_dir / "grade" / "choices-frame.jpg"
            try:   # the moment is found in the master; its colour comes from the recording
                cut_frame(reel_dir, video, moments[which % len(moments)], frame)
            except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
                print(NO_RECORDING)
                return 1
    w, h, x, y = face_crop(frame, hue)
    with Image.open(frame) as im:
        tile = np.asarray(im.convert("RGB").crop((x, y, x + w, y + h)).resize((TILE_W // 2, SHOWN_H // 2)),
                          dtype=np.float64) / 255.0
    mask = sg.skin_mask(tile, hue)
    seen = {}

    def graded(c):
        cube = cube_of(reel_dir, c)
        if cube not in seen:
            seen[cube] = sg.rgb_to_lab(bg.through_cube(cube, tile))
        return seen[cube]

    def distance(a, b):
        d = np.linalg.norm(graded(a) - graded(b), axis=-1)
        return (float(d[mask].mean()) if mask.any() else 0.0), float(d.mean())

    limit = chroma_limit(cfg["measured"])

    def ok(c):
        good, numbers, _ = sg.check(skin, cube_of(reel_dir, c), c["look"] in neutral)
        return good and numbers["chroma_kept"] <= limit

    doc = choose(cfg["measured"], cfg["looks"], ok, preferred_look(reel_dir), distance)
    shown = list(doc["choices"].items())
    doc["differences"] = {a + b: [round(v, 1) for v in distance(ca, cb)]
                          for i, (a, ca) in enumerate(shown) for b, cb in shown[i + 1:]}
    n = len(doc["choices"])
    chains = [f"[0:v]crop={w}:{h}:{x}:{y},scale={TILE_W}:{SHOWN_H}:force_original_aspect_ratio=decrease:"
              f"force_divisible_by=2,split={n}" + "".join(f"[s{i}]" for i in range(n))]
    for i, c in enumerate(doc["choices"].values()):
        cube = None if c == NONE else cube_of(reel_dir, c)
        chains.append(f"[s{i}]" + (filter_arg(cube) if cube else "null") + f",pad={TILE_W}:{TILE_H}:(ow-iw)/2:0[t{i}]")
    layout = "|".join(f"{(i % 2) * TILE_W}_{(i // 2) * TILE_H}" for i in range(n))
    sheet = reel_dir / "grade" / "choices.jpg"
    stack = "".join(f"[t{i}]" for i in range(n)) + (f"xstack=inputs={n}:layout={layout}:fill=black[out]" if n > 1
                                                    else "null[out]")
    run([rt.tool("ffmpeg"), "-y", "-v", "error", "-i", str(frame), "-filter_complex", ";".join([*chains, stack]),
         "-map", "[out]", "-frames:v", "1", "-q:v", "2", "-update", "1", str(sheet)])
    label(sheet, [(k, v["name"]) for k, v in doc["choices"].items()], doc["suggest"])
    # names this very picture (another frame or cut can offer the same menu), so an older answer is not read off it
    doc["sheet"] = hashlib.sha256(sheet.read_bytes()).hexdigest()[:4]
    doc["at"] = datetime.now().isoformat(timespec="seconds")
    (reel_dir / "grade" / "choices.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    print(f"-> {sheet}")
    print("skin / picture difference (delta E): " + ", ".join(f"{k} {a}/{b}" for k, (a, b) in doc["differences"].items()))
    print("MESSAGE:")
    print(message(doc))
    return 0


def main():
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="One image of the face frame through every look")
    ap.add_argument("--reel-dir", required=True, help="videos/<reel>")
    ap.add_argument("--tile", type=int, default=480, help="tile width in pixels")
    ap.add_argument("--choices", action="store_true", help="the up-to-four picture for picking in chat")
    ap.add_argument("--frame", type=int, default=0,
                    help="with --choices: the next-best moment (eyes shut or mouth open on this one)")
    a = ap.parse_args()
    reel_dir = Path(a.reel_dir).resolve()
    cfg_path = reel_dir / "grade" / "grade-config.json"
    if not cfg_path.is_file():
        print(f"There's no grade set up for this reel yet ({cfg_path} is missing). Run make_grade.py first.")
        return 1
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    if a.choices:
        return choices(reel_dir, cfg, a.frame)
    tiles = [("None", None)] + [(lk["name"], reel_dir / lk["cube"]) for lk in cfg["looks"]]
    for name, cube in tiles:
        if cube is not None and not cube.is_file():
            print(f"The {name} look's cube is missing ({cube}). Run make_grade.py again.")
            return 1
    n = len(tiles)
    rows = -(-n // COLS)
    chains = [f"[0:v]scale={a.tile}:-2,split={n}" + "".join(f"[s{i}]" for i in range(n))]
    for i, (_, cube) in enumerate(tiles):
        chains.append(f"[s{i}]" + (filter_arg(cube) if cube else "null") + f"[t{i}]")
    # every tile is the same size, so the layout is plain multiples of the first tile's w0/h0
    layout = "|".join("+".join(["w0"] * (i % COLS) or ["0"]) + "_" + "+".join(["h0"] * (i // COLS) or ["0"])
                      for i in range(n))
    chains.append("".join(f"[t{i}]" for i in range(n)) + f"xstack=inputs={n}:layout={layout}:fill=black[out]")
    sheet = reel_dir / "grade" / "looks-sheet.jpg"
    run([rt.tool("ffmpeg"), "-y", "-v", "error", "-i", str(reel_dir / "grade" / cfg["face_frame"]),
         "-filter_complex", ";".join(chains), "-map", "[out]", "-frames:v", "1", "-q:v", "2", "-update", "1",
         str(sheet)])
    im = Image.open(sheet).convert("RGB")
    tw, th = im.width // COLS, im.height // rows
    draw = ImageDraw.Draw(im)
    font = ImageFont.load_default(size=max(14, tw // 16))
    for i, (name, _) in enumerate(tiles):
        x, y = (i % COLS) * tw + 8, (i // COLS) * th + 8
        box = draw.textbbox((x, y), name, font=font)
        draw.rectangle((box[0] - 4, box[1] - 4, box[2] + 4, box[3] + 4), fill=(20, 20, 20))
        draw.text((x, y), name, fill=(240, 240, 240), font=font)
    im.save(sheet, quality=92)
    print(f"-> {sheet} ({im.width}x{im.height}, {n} tiles: {', '.join(t[0] for t in tiles)})")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared"))
    from heavy_job import working_run
    with working_run("Making your colour choices"):
        sys.exit(main())
