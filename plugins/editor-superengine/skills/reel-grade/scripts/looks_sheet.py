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
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "_shared")]   # -I leaves the script folder off the path
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
from apply_grade import filter_arg, run  # noqa: E402
import bake_grade as bg  # noqa: E402
import saved_style  # noqa: E402
import skin_guard as sg  # noqa: E402

COLS = 3
VIDEO = (".mp4", ".mov", ".m4v", ".mkv")
TILE_W, TILE_H = 540, 676   # two across is 1080, a phone's width


def off(measured):
    """The look that answers what measures off, and why in plain words. None when nothing does."""
    if measured["skin_hue"] < 14 or measured["skin_hue"] > 300:   # healthy skin sits around 15-30
        return "warm", "your skin reads a bit pink and cool in this light, and warmer light evens it out"
    if measured["black"] > 0.07 or measured["white"] < 0.70:
        return "punchy", "the picture is a bit flat (grey darks or dull highlights), and this adds depth"
    if measured["skin_sat"] < 0.22:
        return "punchy", "the colours look a bit washed out, and this brings them back"
    return None


def choose(measured, looks, ok, preferred=None):
    """-> {choices: {letter: {look, name, strength}}, suggest, why}.

    preferred = (look id or "none", strength, why): a sibling reel's look or the saved one. ok(look, strength) is
    the skin guard; a look it refused at full strength is never offered.
    """
    names = {lk["id"]: lk["name"] for lk in looks if lk["guard"]["ok"]}

    def usable(lid, start=1.0):
        steps = [start, *(s for s in (0.75, 0.5, 0.25) if s < start)]
        return next((s for s in steps if lid in names and ok(lid, s)), None)

    found = off(measured)
    wanted = [(found[0], 1.0, found[1])] if found else []
    if preferred and preferred[0] != "none":
        wanted.insert(0, preferred)
    second, why = None, None
    for lid, start, reason in wanted:
        strength = usable(lid, start)
        if strength:
            second, why = (lid, strength), reason
            break
    suggest = "B"
    if preferred and preferred[0] == "none":
        suggest, why = "A", preferred[2]
    elif not second:
        suggest, why = "A", ("nothing measures off (darks, highlights and skin are all in a normal range), "
                             "so I'd leave it as it is")
    second = second or next(((lid, usable(lid)) for lid in ("warm", "punchy", "soft-matte", "natural")
                             if usable(lid)), None)
    choices = {"A": {"look": "none", "name": "No change", "strength": 1.0}}
    if second:
        lid, strength = second
        choices["B"] = {"look": lid, "name": names[lid], "strength": strength}
        choices["C"] = {"look": lid, "name": names[lid] + ", half", "strength": strength / 2}
        other = next((o for o in ("punchy", "warm", "soft-matte", "natural") if o != lid and usable(o)), None)
        if other:
            choices["D"] = {"look": other, "name": names[other], "strength": usable(other)}
    return {"choices": choices, "suggest": suggest, "why": why}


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
        look = json.loads(path.read_text(encoding="utf-8")).get("look") or {}
        if look.get("id", "none") != "none":
            return look["id"], float(look.get("strength", 1.0)), "it's the same as your last reel from this recording"
    look = saved_style.load(reel_dir).get("look")
    if not look:
        return None
    lid = str(look.get("id") or "none")
    why = "you usually leave the colour as it is" if lid == "none" else "it's the look you saved"
    return lid, float(look.get("strength", 1.0)), why


def face_crop(frame, hue):
    """A 4:5 box (w, h, x, y) with the face large, from the skin mask; the upper centre when there is none."""
    im = Image.open(frame).convert("RGB")
    W, H = im.size
    k = min(1.0, 640 / W)
    small = np.asarray(im.resize((round(W * k), round(H * k))), dtype=np.float64) / 255.0
    ys, xs = np.nonzero(sg.skin_mask(small, hue))
    cx, top, width = W / 2, H * 0.12, W * 0.6
    if len(xs):
        skin = (xs.max() - xs.min()) / k
        cx = float(np.median(xs)) / k
        top = float(np.percentile(ys, 2)) / k - skin * 0.9   # room for forehead and hair above the lit skin
        width = min(W * 0.62, max(W * 0.5, skin * 1.9))
    w = int(min(width, H * 0.8)) // 2 * 2
    h = int(w * TILE_H / TILE_W) // 2 * 2
    x = int(min(max(cx - w / 2, 0), W - w))
    y = int(min(max(top, 0), H - h))
    return w, h, x, y


def cube_at(reel_dir, lid, strength):
    """The look's cube at this strength (make_grade baked the full ones)."""
    if strength == 1.0:
        return reel_dir / "grade" / "looks" / f"{lid}.cube"
    path = reel_dir / "grade" / "looks" / f"{lid}-{round(strength * 1000)}.cube"
    lat, _, _ = bg.bake({"look": {"id": lid, "strength": strength}})
    bg.write_cube(path, lat, 33, f"look {lid} {strength:g}")
    return path


def label(sheet, tiles, marked):
    """Big letters along the bottom of each tile, and the suggested one framed."""
    im = Image.open(sheet).convert("RGB")
    draw = ImageDraw.Draw(im)
    big, small = ImageFont.load_default(size=64), ImageFont.load_default(size=36)
    for i, (letter, name) in enumerate(tiles):
        x, y = (i % 2) * TILE_W, (i // 2) * TILE_H
        draw.rectangle((x, y + TILE_H - 92, x + TILE_W - 1, y + TILE_H - 1), fill=(14, 14, 16))
        draw.text((x + 24, y + TILE_H - 46), letter, fill=(255, 255, 255), font=big, anchor="lm")
        draw.text((x + 96, y + TILE_H - 46), name, fill=(255, 255, 255), font=small, anchor="lm")
        if letter == marked:
            draw.rectangle((x + 3, y + 3, x + TILE_W - 4, y + TILE_H - 4), outline=(255, 106, 82), width=8)
            draw.rectangle((x + 3, y + 3, x + 250, y + 62), fill=(255, 106, 82))
            draw.text((x + 22, y + 33), "Suggested", fill=(16, 16, 18), font=small, anchor="lm")
    draw.line((TILE_W, 0, TILE_W, im.height), fill=(14, 14, 16), width=6)
    im.save(sheet, quality=92)


def message(doc):
    c = doc["choices"]
    listed = " · ".join(f"{k} {v['name'].lower() if k == 'A' else v['name']}" for k, v in c.items())
    best = doc["suggest"]
    return "\n".join([
        "Colour first, so every preview from here looks right.",
        listed,
        f"I suggest {best}: {doc['why']}.",
        "Reply with a letter and I'll put it on the video, or say \"skip\" for this reel, "
        "or say \"open the Grade Board\" to fine-tune."])


def choices(reel_dir, cfg):
    skin = np.array(cfg["measured"]["skin_rgb"])

    def ok(lid, strength):
        neutral = next(lk["neutral"] for lk in cfg["looks"] if lk["id"] == lid)
        return sg.check(skin, cube_at(reel_dir, lid, strength), neutral)[0]

    doc = choose(cfg["measured"], cfg["looks"], ok, preferred_look(reel_dir))
    frame = reel_dir / "grade" / cfg["face_frame"]
    w, h, x, y = face_crop(frame, cfg["measured"]["skin_hue"])
    n = len(doc["choices"])
    chains = [f"[0:v]crop={w}:{h}:{x}:{y},scale={TILE_W}:{TILE_H},split={n}" + "".join(f"[s{i}]" for i in range(n))]
    for i, c in enumerate(doc["choices"].values()):
        cube = None if c["look"] == "none" else cube_at(reel_dir, c["look"], c["strength"])
        chains.append(f"[s{i}]" + (filter_arg(cube) if cube else "null") + f"[t{i}]")
    layout = "|".join(f"{(i % 2) * TILE_W}_{(i // 2) * TILE_H}" for i in range(n))
    sheet = reel_dir / "grade" / "choices.jpg"
    stack = "".join(f"[t{i}]" for i in range(n)) + (f"xstack=inputs={n}:layout={layout}:fill=black[out]" if n > 1
                                                    else "null[out]")
    run([rt.tool("ffmpeg"), "-y", "-v", "error", "-i", str(frame), "-filter_complex", ";".join([*chains, stack]),
         "-map", "[out]", "-frames:v", "1", "-q:v", "2", "-update", "1", str(sheet)])
    label(sheet, [(k, v["name"]) for k, v in doc["choices"].items()], doc["suggest"])
    doc["at"] = datetime.now().isoformat(timespec="seconds")
    (reel_dir / "grade" / "choices.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    print(f"-> {sheet}")
    print("MESSAGE:")
    print(message(doc))
    return 0


def main():
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="One image of the face frame through every look")
    ap.add_argument("--reel-dir", required=True, help="videos/<reel>")
    ap.add_argument("--tile", type=int, default=480, help="tile width in pixels")
    ap.add_argument("--choices", action="store_true", help="the up-to-four picture for picking in chat")
    a = ap.parse_args()
    reel_dir = Path(a.reel_dir).resolve()
    cfg_path = reel_dir / "grade" / "grade-config.json"
    if not cfg_path.is_file():
        print(f"There's no grade set up for this reel yet ({cfg_path} is missing). Run make_grade.py first.")
        return 1
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    if a.choices:
        return choices(reel_dir, cfg)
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
    sys.exit(main())
