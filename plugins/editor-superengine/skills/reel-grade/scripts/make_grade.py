"""Set up the grade for one reel: measure the footage, bake the looks, write grade.json at the identity.

    <editor python> -X utf8 -I make_grade.py --reel <name> --video <raw or cut .mp4> --reel-dir <videos/<reel>> \
        [--look <id> --strength <0-1>]
    ... make_grade.py --reel-dir <videos/<reel>> --pick <letter> [--sheet <id>] [--half] [--strength <0-1>] [--temp <-0.4..0.4>]
    ... make_grade.py --reel-dir <videos/<reel>> --skip

--pick takes a choice from looks_sheet.py --choices (--temp: warmer above 0, cooler below) without measuring again;
--skip leaves colour alone. Both write <reel-dir>/grade-choice.json, so colour is not raised again for this reel.
Every picture and number comes from the recording behind the cut (work/cuts.json), never from a graded master.

Writes into <reel-dir>/grade/: grade-config.json, three reference frames (grade-f25/50/75.jpg) and looks/<id>.cube
(each look baked at full strength and run through the skin guard). Then <reel-dir>/grade.json: one take (the whole
video), correction at the identity, the chosen look (default none) and the cube for the cut with its sha256. A
grade.json already saved for the reel is kept (only --look / --strength or a --pick replace it), unless the cut now
plays other recordings than it was made for.

The grade opens at the identity: nothing changes until you pick something. What it measures goes in "suggested",
the one-click fix the Grade Board offers:
  - the black point (0.5th percentile luma) and white point (99.5th) across the three frames;
  - the skin hue, from the dominant saturated hue in the upper-centre of each frame (median of three);
  - which frame carries the most face (skin-mask area), the frame the looks are judged on.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "_shared")]   # -I leaves the script folder off the path
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
import grade_math as gm  # noqa: E402
import bake_grade as bg  # noqa: E402
import skin_guard as sg  # noqa: E402
from apply_grade import duration, filter_arg, read_frame, run  # noqa: E402

NO_RECORDING = ("The recording behind this cut couldn't be read, so the colours can't be shown as they will render. "
                "Check the recording is still in the reel folder.")

MEASURE_W = 640          # frames are measured at this width at most: enough for percentiles, light on memory


def snap(v, name):
    """Snapped to the slider's own step, so the number on the board is the number that gets sent."""
    step = gm.RANGES[name][2]
    return round(round(v / step) * step, 6)


def read_grade(reel_dir):
    """grade.json, or {} when there is none or it doesn't parse."""
    try:
        doc = json.loads((reel_dir / "grade.json").read_text(encoding="utf-8"))
        return doc if isinstance(doc, dict) else {}
    except (OSError, ValueError):
        return {}


def saved_grade(reel_dir):
    """grade.json when it still works (it parses and its cube is the one it names), else None."""
    doc = read_grade(reel_dir)
    try:
        return doc if bg.sha256(reel_dir / doc["cube"]) == doc["cube_sha"] else None
    except (OSError, KeyError, TypeError):
        return None


def several(ids):
    """The recordings, when there is more than one to tell apart; else nothing."""
    return set(ids) if len(set(ids)) > 1 else set()


def fits_cut(doc, reel_dir):
    """False when work/cuts.json plays other recordings than the grade was made for (a re-cut in between)."""
    try:
        cuts = json.loads((reel_dir / "work/cuts.json").read_text(encoding="utf-8"))
        now = [str(s.get("take", 1)) for s in cuts["segments"]] if cuts.get("takes") else []
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return True   # no cut to compare with
    then = doc.get("takes")
    return several(now) == several(then if isinstance(then, dict) else [])


def cut_frame(reel_dir, video, t, out):
    """A jpg of the cut at t seconds, before any look. The master may already carry a grade, so the picture comes from
    the recording through work/cuts.json, conformed as render.py does it, with this reel's match between recordings.
    Only a render (work/renders) can carry a grade: any other video, or a reel with no cut list, is read as it is."""
    src, chain, at = video, [], t
    cuts_file = reel_dir / "work/cuts.json"
    if cuts_file.is_file() and video.resolve().parent == (reel_dir / "work" / "renders").resolve():
        sys.path.insert(0, str(HERE.parents[1] / "reel-first-cuts" / "scripts"))
        import render
        cuts = json.loads(cuts_file.read_text(encoding="utf-8"))
        left = t * cuts["fps"] * cuts.get("speed", 1.0)   # recording frames into the cut
        for seg in cuts["segments"]:
            length = seg["src_out_f"] - seg["src_in_f"]
            if left < length:
                break
            left -= length
        take = str(seg.get("take", 1))
        entry = (cuts.get("takes") or {}).get(take)
        probe = json.loads((reel_dir / (entry or {}).get("work", "work") / "probe.json").read_text(encoding="utf-8"))
        src = reel_dir / (entry["raw"] if entry else probe["input"])   # an absolute path stays itself
        at = max(0.0, (seg["src_in_f"] + min(int(left), length - 1) - 0.5) / cuts["fps"])
        crop = reel_dir / "work/crop.json"
        crop = json.loads(crop.read_text(encoding="utf-8")) if crop.is_file() and (not entry or take == "1") else None
        chain.append(render.conform(probe.get("video"), crop))
        grade = read_grade(reel_dir)
        match = grade.get("takes")
        if isinstance(match, dict) and take in match and fits_cut(grade, reel_dir):
            cube = reel_dir / "grade/looks" / f"match-{take}.cube"
            bg.write_cube(cube, bg.bake({"correction": match[take]["correction"]})[0], 33, f"match of recording {take}")
            chain += ["format=gbrp16le", filter_arg(cube)]
    # through real RGB and with the video's colour tag dropped: a jpg is always read back as BT.601, so one written
    # with the BT.709 matrix comes out a few levels off
    run([rt.tool("ffmpeg"), "-y", "-v", "error", "-ss", f"{at:.3f}", "-i", str(src), "-frames:v", "1", "-vf",
         ",".join(chain + ["format=gbrp16le", "format=rgb24", "setparams=colorspace=unknown"]), "-q:v", "2", "-update",
         "1", str(out)])


def record(reel_dir, choice, **extra):
    doc = dict(choice=choice, **extra, at=datetime.now().isoformat(timespec="seconds"))
    (reel_dir / "grade-choice.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))


def save_grade(reel_dir, takes, look, skin, ref=0, take_ids=None):
    """write_grade with the skin guard on every take; prints the outcome. -> exit code."""
    _, neutral = bg.look_stack(look)
    # `skin` is the biggest face in the whole reel, which in a matched reel may be another recording's
    ref_skin = takes[ref]["measured"].get("skin_rgb", skin)

    def guard(i, cube):
        if i == ref:
            ok, _, msg = sg.check(ref_skin, cube, neutral)
            return None if ok else msg
        # a matched recording is held to the reference's graded skin, as grade_match.py holds it: a look that is safe
        # on the reference can still clip another recording's skin once it sits on top of that one's correction
        ref_out = bg.through_cube(cube.parent / f"take-{ref + 1}.cube", ref_skin)
        ok, _, msg = sg.check(takes[i]["measured"]["skin_rgb"], cube, neutral, ref_out=ref_out)
        return None if ok else f"Recording {take_ids[i] if take_ids else i + 1}: {msg}"
    doc, problems = bg.write_grade(reel_dir, takes, look, ref=ref, guard=guard, take_ids=take_ids)
    if problems:
        print(f"{problems[0]} (grade.json was not written)")
        return 1
    print(f"  -> {reel_dir / 'grade.json'} (look {doc['look']['id']}, cube {doc['cube']})")
    return 0


def pick(reel_dir, letter, strength, temp, half=False, sheet=None):
    """A letter from the choices picture becomes the grade. Matched recordings keep their own corrections."""
    try:
        doc = json.loads((reel_dir / "grade/choices.json").read_text(encoding="utf-8"))
        if sheet and sheet.lower() != doc.get("sheet"):
            print("That letter answers an older colour picture, so nothing was changed. "
                  "Show the colour choices again, then pick.")
            return 1
        chosen = doc["choices"][letter]
        cfg = json.loads((reel_dir / "grade/grade-config.json").read_text(encoding="utf-8"))
    except (OSError, KeyError):
        print(f"There is no choice {letter!r} to pick. Show the colour choices again first.")
        return 1
    look = {"id": chosen["look"], "strength": chosen["strength"] if strength is None else strength}
    take = dict(range=[0.0, cfg["duration"]], measured=cfg["measured"], correction=gm.defaults(gm.PRE))
    takes, ids, ref = [take], None, 0
    have = read_grade(reel_dir)
    if have and not fits_cut(have, reel_dir):
        have = {}
    if isinstance(have.get("takes"), dict):
        ids = list(have["takes"])
        takes = [{k: v for k, v in have["takes"][n].items() if k not in ("cube", "cube_sha", "tune")} for n in ids]
        ref = next((i for i, n in enumerate(ids) if have["takes"][n].get("cube") == have.get("cube")), 0)
        ids = [int(n) for n in ids]
    tune = dict(chosen.get("tune") or {})
    if half:
        look["strength"] /= 2
        tune = {k: v / 2 for k, v in tune.items()}
    if temp is not None:
        tune["temp"] = max(-0.4, min(0.4, tune.get("temp", 0.0) + temp))
    if tune:
        name = chosen["name"]
        if temp and chosen["look"] == "none" and not chosen.get("tune"):   # "A a bit warmer" is no longer "No change"
            name = "A bit warmer" if temp > 0 else "A bit cooler"
        look.update(tune=tune, name=name)
    code = save_grade(reel_dir, takes, look, np.array(cfg["measured"]["skin_rgb"]), ref, ids)
    if code == 0:
        record(reel_dir, letter, look=look["id"], strength=look["strength"], tune=tune)
    return code


def main():
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="Measure a reel and write its grade at the identity")
    ap.add_argument("--reel")
    ap.add_argument("--video")
    ap.add_argument("--reel-dir", required=True, help="videos/<reel>")
    ap.add_argument("--look", help="save this look; without it a grade already saved is kept")
    ap.add_argument("--strength", type=float)
    ap.add_argument("--temp", type=float, help="with --pick: warmer above 0, cooler below")
    ap.add_argument("--half", action="store_true", help="with --pick: that choice at half strength")
    ap.add_argument("--sheet", help="with --pick: the id on the message of the picture that was answered")
    what = ap.add_mutually_exclusive_group()
    what.add_argument("--pick", help="a letter from the choices picture")
    what.add_argument("--skip", action="store_true", help="leave colour alone for this reel")
    a = ap.parse_args()

    reel_dir = Path(a.reel_dir).resolve()
    if a.skip:
        record(reel_dir, "skip")
        print("Colour is skipped for this reel and won't be raised again.")
        return 0
    if a.temp is not None and not -0.4 <= a.temp <= 0.4:
        ap.error("--temp is between -0.4 and 0.4")
    if a.pick:
        return pick(reel_dir, a.pick.upper(), a.strength, a.temp, a.half, a.sheet)
    if not (a.reel and a.video):
        ap.error("--reel and --video are needed to measure")
    video = Path(a.video).resolve()
    if not video.is_file():
        print(f"There's no video at {video}.")
        return 1
    out = reel_dir / "grade"
    out.mkdir(parents=True, exist_ok=True)
    dur = duration(video)

    frames = []
    for pct in (25, 50, 75):
        t = dur * pct / 100.0
        name = f"grade-f{pct}.jpg"
        try:
            cut_frame(reel_dir, video, t, out / name)
        except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
            print(NO_RECORDING)
            return 1
        px = read_frame(out / name, 0.0, MEASURE_W)
        dh = sg.dominant_hue(px)
        frames.append(dict(pct=pct, t=round(t, 3), file=name, _px=px,
                           _hue=None if dh is None else dh[0], _sat=None if dh is None else dh[1]))
    hues = [f["_hue"] for f in frames if f["_hue"] is not None]
    if not hues:
        print("No face found in the upper-centre of any frame, so the skin can't be measured. "
              "Is this a graphics-only video? Ask Claude to set the skin hue by hand.")
        return 1
    off = [(x - hues[0] + 180.0) % 360.0 - 180.0 for x in hues]
    skin_hue = (hues[0] + float(np.median(off))) % 360.0
    skin_sat = float(np.median([f["_sat"] for f in frames if f["_sat"] is not None]))
    luma = np.concatenate([(f["_px"] * gm.LUMA).sum(-1).reshape(-1) for f in frames])
    black, white = float(np.percentile(luma, 0.5)), float(np.percentile(luma, 99.5))
    for f in frames:
        f["skin_area"] = round(float(sg.skin_mask(f["_px"], skin_hue).mean()), 5)
    face = max(frames, key=lambda f: f["skin_area"])
    skin = sg.skin_rgb([face["_px"]])
    for f in frames:
        for k in ("_px", "_hue", "_sat"):
            f.pop(k)

    # every look baked at full strength and checked against this reel's skin
    looks = []
    for lid, lk in bg.load_looks().items():
        rel = f"grade/looks/{lid}.cube"
        lat, _, _ = bg.bake({"look": {"id": lid, "strength": 1.0}})
        bg.write_cube(reel_dir / rel, lat, 33, f"look {lk['name']}")
        ok, nums, msg = sg.check(skin, reel_dir / rel, bool(lk.get("neutral")))
        looks.append(dict(id=lid, name=lk["name"], neutral=bool(lk.get("neutral")), cube=rel, stack=lk["stack"],
                          guard=dict(ok=ok, **nums)))
        print(f"  {'✓' if ok else '✗'} look {lk['name']}: {msg} {nums}")

    measured = dict(black_pct=0.5, black=round(black, 4), white_pct=99.5, white=round(white, 4),
                    skin_hue=round(skin_hue, 1), skin_sat=round(skin_sat, 3), per_frame_hue=[round(x, 1) for x in hues],
                    skin_rgb=[round(float(x), 4) for x in skin])
    suggested = dict(black=snap(black, "black"), white=snap(white, "white"), skin_hue=snap(skin_hue, "skin_hue"))
    # the Grade Board plays the video only when it sits in the reel folder (the board server serves only that)
    cut_rel = video.relative_to(reel_dir).as_posix() if video.is_relative_to(reel_dir) else None
    # the Board plays it only while it can't carry a grade already, or it would show the grade twice
    video_rel = cut_rel if bg.plain(read_grade(reel_dir)) else None
    cfg = dict(reel=a.reel, video=video.name, video_rel=video_rel, cut_rel=cut_rel, duration=round(dur, 3), math_version=gm.SPEC["version"],
               measured=measured, correction=gm.defaults(gm.PRE), suggested=suggested,
               frames=frames, face_frame=face["file"], looks=looks)
    (out / "grade-config.json").write_bytes((json.dumps(cfg, indent=1) + "\n").encode("utf-8"))

    print(f"\n{a.reel}: {dur:.2f}s · black {black:.4f} · white {white:.4f} · skin hue {skin_hue:.1f} deg"
          f" · face frame {face['file']}")
    print(f"  -> {out / 'grade-config.json'}")
    kept = saved_grade(reel_dir) if a.look is None and a.strength is None else None
    if kept and not fits_cut(kept, reel_dir):
        print("  -> the saved grade was made for different recordings than this cut uses, so colour starts fresh")
        kept = None
    if kept:   # asking about colour again must not wipe what the user approved
        print(f"  -> the grade already saved for this reel is kept (look {kept['look']['id']}); a new pick replaces it")
        return 0
    look = {"id": a.look or "none", "strength": 1.0 if a.strength is None else a.strength}
    take = dict(range=[0.0, round(dur, 3)], measured=measured, correction=gm.defaults(gm.PRE))
    return save_grade(reel_dir, [take], look, skin)


if __name__ == "__main__":
    sys.exit(main())
