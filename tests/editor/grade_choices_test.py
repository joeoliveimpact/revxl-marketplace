"""Colour in chat: up to four labelled choices on the user's own frame, one reply picks, a skip is remembered.

Run with the editor's Python and EDITOR_SE_HOME set (ffmpeg only; no browser).
"""
import contextlib
import io
import json
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills/reel-grade/scripts"
sys.path.insert(0, str(SCRIPTS))
sys.path.insert(0, str(SCRIPTS.parents[1] / "_shared"))
import looks_sheet as sheet  # noqa: E402
import runtime as rt  # noqa: E402

LOOKS = [dict(id=i, name=n, neutral=i == "mono", guard=dict(ok=True))
         for i, n in (("natural", "Natural"), ("warm", "Warm"), ("punchy", "Punchy"),
                      ("soft-matte", "Soft matte"), ("mono", "Mono"))]
NORMAL = dict(black=0.02, white=0.92, skin_hue=22.0, skin_sat=0.4)
OK = lambda look, strength: True


def picks(measured, preferred=None, looks=LOOKS, ok=OK):
    got = sheet.choose(measured, looks, ok, preferred)
    return got["suggest"], {k: (v["look"], v["strength"]) for k, v in got["choices"].items()}, got["why"]


# nothing measurably off: A, and say so
suggest, choices, why = picks(NORMAL)
assert suggest == "A" and choices["A"] == ("none", 1.0) and "leave" in why, (suggest, choices, why)
assert choices["C"] == (choices["B"][0], choices["B"][1] / 2) and choices["D"][0] != choices["B"][0], choices
# pink skin, flat picture, washed-out colour: the measurement decides
assert picks(dict(NORMAL, skin_hue=8.0))[:2] == ("B", {"A": ("none", 1.0), "B": ("warm", 1.0), "C": ("warm", 0.5),
                                                        "D": ("punchy", 1.0)})
assert picks(dict(NORMAL, black=0.12))[1]["B"] == ("punchy", 1.0)
assert picks(dict(NORMAL, skin_sat=0.15))[1]["B"] == ("punchy", 1.0)
# a sibling reel or a saved look takes B; a saved "no change" suggests A
suggest, choices, why = picks(NORMAL, ("soft-matte", 0.8, "same as your last reel"))
assert suggest == "B" and choices["B"] == ("soft-matte", 0.8) and "same as your last reel" in why, (choices, why)
assert picks(dict(NORMAL, skin_hue=8.0), ("none", 1.0, "you usually leave the colour as it is"))[0] == "A"
# a look the skin guard refused is never offered; one too strong for this skin is offered weaker
refused = [dict(lk, guard=dict(ok=lk["id"] != "warm")) for lk in LOOKS]
assert "warm" not in {c[0] for c in picks(dict(NORMAL, skin_hue=8.0), looks=refused)[1].values()}
assert picks(dict(NORMAL, skin_hue=8.0), ok=lambda look, s: look != "warm" or s <= 0.75)[1]["B"] == ("warm", 0.75)


def run(script, *args):
    r = subprocess.run([sys.executable, "-X", "utf8", "-I", str(SCRIPTS / script), *map(str, args)],
                       capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


with tempfile.TemporaryDirectory() as tmp:
    videos = Path(tmp) / "videos"
    reel, sibling = videos / "new", videos / "old"
    for folder in (reel, sibling):
        (folder / "raw").mkdir(parents=True)
    video = reel / "raw/take.mp4"
    # a pinkish face-sized patch on a dark set
    subprocess.run([rt.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=0x141018:s=720x1280:r=30:d=2",
                    "-vf", "drawbox=x=260:y=250:w=200:h=280:color=0xc97870:t=fill,"
                    "drawbox=x=180:y=600:w=360:h=680:color=0x7fb0e0:t=fill", "-c:v", "libx264", str(video)], check=True)
    (sibling / "raw/take.mp4").write_bytes(video.read_bytes())
    (sibling / "grade.json").write_text(json.dumps({"look": {"id": "soft-matte", "strength": 1.0}}), encoding="utf-8")
    run("make_grade.py", "--reel", "new", "--video", video, "--reel-dir", reel)

    out = run("looks_sheet.py", "--reel-dir", reel, "--choices")
    doc = json.loads((reel / "grade/choices.json").read_text(encoding="utf-8"))
    assert doc["suggest"] == "B" and doc["choices"]["B"]["look"] == "soft-matte", doc  # the sibling recording's look
    assert "Reply with a letter and I'll put it on the video" in out and out.rstrip().endswith(
        "or say \"open the Grade Board\" to fine-tune."), out
    from PIL import Image
    width, height = Image.open(reel / "grade/choices.jpg").size
    assert width == 1080 and height > width, (width, height)

    before = (reel / "grade.json").read_bytes()
    run("make_grade.py", "--reel-dir", reel, "--skip")
    assert json.loads((reel / "grade-choice.json").read_text(encoding="utf-8"))["choice"] == "skip"
    assert (reel / "grade.json").read_bytes() == before
    run("make_grade.py", "--reel-dir", reel, "--pick", "b", "--temp", "0.1")
    grade = json.loads((reel / "grade.json").read_text(encoding="utf-8"))
    assert grade["look"] == {"id": "soft-matte", "strength": 1.0}, grade
    assert grade["takes"][0]["correction"]["temp"] == 0.1, grade
    assert json.loads((reel / "grade-choice.json").read_text(encoding="utf-8"))["choice"] == "B"
    run("make_grade.py", "--reel-dir", reel, "--pick", "D", "--strength", "0.5")
    assert json.loads((reel / "grade.json").read_text(encoding="utf-8"))["look"]["strength"] == 0.5
print("grade_choices_test PASS")
