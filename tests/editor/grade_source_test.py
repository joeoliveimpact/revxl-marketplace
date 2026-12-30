#!/usr/bin/env python3
"""The colour pictures and numbers come from the recording behind the cut, never from a graded master (F5). Synthetic
clips; needs the editor's ffmpeg, no GPU, no model. usage: <editor python> -X utf8 -I tests/editor/grade_source_test.py"""
import json, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
from PIL import Image

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
RG = PLUGIN / "skills" / "reel-grade" / "scripts"
sys.path[:0] = [str(RG), str(PLUGIN / "skills" / "_shared")]
import bake_grade as bg  # noqa: E402
import runtime as rt  # noqa: E402

fails = []
SET, SKIN = (32, 40, 48), (192, 136, 104)


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)), flush=True)
    if not ok:
        fails.append(name)


def script(name, *args):
    p = subprocess.run([sys.executable, "-B", "-X", "utf8", "-I", str(RG / name), *map(str, args)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300)
    return p.returncode, p.stdout + p.stderr


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def clip(path, red=0):
    """2 s, 1080x1920, BT.709: a set with a skin-coloured box; red > 0 stands for a burned-in warm grade."""
    path.parent.mkdir(parents=True, exist_ok=True)
    colour = "0x%02x%02x%02x" % (SKIN[0] + red, SKIN[1], SKIN[2])
    subprocess.run([rt.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x202830:s=1080x1920:d=2:r=10",
                    "-vf", "format=rgb24,drawbox=x=300:y=360:w=480:h=660:color=%s:t=fill,scale=out_color_matrix=bt709:"
                    "out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709" % colour,
                    "-pix_fmt", "yuv420p", str(path)], check=True, timeout=120)


def box(path):
    """The mean colour of the middle of the skin box, as a picture viewer shows the jpg."""
    im = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64)
    h, w, _ = im.shape
    return im[int(h * .28):int(h * .45), int(w * .38):int(w * .62)].reshape(-1, 3).mean(0)


def near(path, want):
    return float(np.abs(box(path) - want).max()) <= 3


with tempfile.TemporaryDirectory() as td:
    reel = Path(td) / "videos" / "r"
    raw, master = reel / "raw" / "take.mp4", reel / "work" / "renders" / "master-100x.mp4"
    clip(raw)
    clip(master, red=40)   # the master has a grade burned in: visibly redder than the recording
    (reel / "work" / "probe.json").write_text(json.dumps({"input": str(raw), "video": {}}), encoding="utf-8")
    (reel / "work" / "cuts.json").write_text(json.dumps({"fps": 10, "speed": 1.0, "segments": [
        {"src_in_f": 0, "src_out_f": 20}]}), encoding="utf-8")
    measure = ("make_grade.py", "--reel", "r", "--video", master, "--reel-dir", reel)

    rc, out = script(*measure)
    cfg = load(reel / "grade" / "grade-config.json") if rc == 0 else {}
    frame = reel / "grade" / "grade-f50.jpg"
    ck("the measured frames are the recording's colour, not the graded master's", rc == 0 and near(frame, SKIN),
       (rc, box(frame).round(1).tolist() if rc == 0 else out[-600:]))
    skin = [round(v * 255) for v in cfg["measured"]["skin_rgb"]]
    ck("the measured skin is the recording's", max(abs(a - b) for a, b in zip(skin, SKIN)) <= 3, skin)
    ck("with no grade yet the Board may play the master", cfg.get("video_rel") == "work/renders/master-100x.mp4", cfg.get("video_rel"))

    rc, out = script("looks_sheet.py", "--reel-dir", reel, "--choices")
    ck("the choices picture is taken from the recording", rc == 0 and near(reel / "grade" / "choices-frame.jpg", SKIN),
       out[-600:])

    rc, out = script("make_grade.py", "--reel-dir", reel, "--pick", "B")
    cfg = load(reel / "grade" / "grade-config.json")
    ck("after a look is picked the Board stops playing the master", rc == 0 and cfg["video_rel"] is None
       and cfg["cut_rel"] == "work/renders/master-100x.mp4", (rc, cfg.get("video_rel"), out[-300:]))
    rc, out = script(*measure)
    ck("... and stays off it when measured again", rc == 0 and load(reel / "grade" / "grade-config.json")["video_rel"] is None,
       out[-300:])

    # a matched recording: the pictures carry the match between recordings, never the look
    other = reel / "raw" / "other.mp4"
    clip(other)
    second = reel / "work" / "take2"
    second.mkdir()
    (second / "probe.json").write_text(json.dumps({"video": {}}), encoding="utf-8")
    (reel / "work" / "cuts.json").write_text(json.dumps({"fps": 10, "speed": 1.0, "takes": {
        "1": {"raw": "raw/take.mp4", "work": "work"}, "2": {"raw": "raw/other.mp4", "work": "work/take2"}}, "segments": [
        {"take": 1, "src_in_f": 0, "src_out_f": 10}, {"take": 2, "src_in_f": 0, "src_out_f": 10}]}), encoding="utf-8")
    (second.parent / "probe.json").write_text(json.dumps({"video": {}}), encoding="utf-8")
    measured = load(reel / "grade" / "grade-config.json")["measured"]
    takes = [dict(range=[0, 1], measured=measured, correction=c) for c in ({}, {"exposure": 0.3})]
    doc, problems = bg.write_grade(reel, takes, {"id": "warm", "strength": 1.0}, take_ids=[1, 2])
    assert doc, problems
    rc, out = script(*measure)
    lat = bg.bake({"correction": {"exposure": 0.3}})[0]
    cube = Path(td) / "want.cube"
    bg.write_cube(cube, lat, 33, "want")
    want = bg.through_cube(cube, np.array(SKIN) / 255.0) * 255.0
    ck("recording 1's frame carries no look", rc == 0 and near(reel / "grade" / "grade-f25.jpg", SKIN),
       (out[-300:], box(reel / "grade" / "grade-f25.jpg").round(1).tolist()))
    ck("recording 2's frame carries its match and no look", near(reel / "grade" / "grade-f75.jpg", want),
       (box(reel / "grade" / "grade-f75.jpg").round(1).tolist(), want.round(1).tolist()))

    # sped up, the render's frame 6 is joined source frame 7, the first of recording 2 (takes.py lookup)
    import make_grade
    clip(other, red=40)
    fast = json.loads((reel / "work" / "cuts.json").read_text(encoding="utf-8"))
    fast.update(speed=1.15)
    fast["segments"][0]["src_out_f"] = 7
    (reel / "work" / "cuts.json").write_text(json.dumps(fast), encoding="utf-8")
    (reel / "grade.json").unlink()
    make_grade.cut_frame(reel, master, 0.6, reel / "grade" / "fast.jpg")
    ck("sped up, the picture is the frame the render shows", near(reel / "grade" / "fast.jpg", (SKIN[0] + 40, *SKIN[1:])),
       box(reel / "grade" / "fast.jpg").round(1).tolist())

    raw.unlink()
    rc, out = script(*measure)
    ck("a missing recording stops with a plain line", rc == 1 and "recording behind this cut" in out and "Traceback" not in out,
       (rc, out[-300:]))

print("grade_source " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
