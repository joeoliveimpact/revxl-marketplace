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
sys.path.insert(0, str(Path(__file__).resolve().parent))
import looks_sheet as sheet  # noqa: E402
import runtime as rt  # noqa: E402

LOOKS = [dict(id=i, name=n, neutral=i == "mono", guard=dict(ok=True))
         for i, n in (("natural", "Natural"), ("warm", "Warm"), ("punchy", "Punchy"),
                      ("soft-matte", "Soft matte"), ("mono", "Mono"))]
NORMAL = dict(black=0.02, white=0.92, skin_hue=22.0, skin_sat=0.4)
OK = lambda c: True
# how strongly each choice changes the picture, in delta E from the original; a pair differs by the gap
REACH = {"No change": 0, "Warm": 5, "Warm, half": 2, "Warmer": 16, "Punchy": -12, "Warm + Punchy": 30,
         "Soft matte": -26, "Cooler": -40, "Natural": 2, "Warm, calmer": 4, "Warmer + Brighter": 22, "Brighter": 40}


def gap(a, b):
    d = abs(REACH.get(a["name"], 0) - REACH.get(b["name"], 0))
    return d, d


def picks(measured, preferred=None, looks=LOOKS, ok=OK, distance=gap):
    got = sheet.choose(measured, looks, ok, preferred, distance)
    return got["suggest"], [c["name"] for c in got["choices"].values()], got


# nothing measurably off: A, and say so
suggest, shown, got = picks(NORMAL)
assert suggest == "A" and shown[0] == "No change" and "leave" in got["why"], (suggest, shown)
# every pair shown is visibly different; a half that looks like its neighbours is not a tile
for i, a in enumerate(got["choices"].values()):
    for b in list(got["choices"].values())[i + 1:]:
        assert sheet.different(a, b, gap), (a, b)
assert not any(name.endswith(", half") for name in shown), shown
# the measurement decides; a suggestion too close to "no change" gets stronger
assert picks(dict(NORMAL, skin_hue=8.0))[2]["choices"]["B"]["name"] == "Warmer + Brighter"
assert picks(dict(NORMAL, white=0.7))[2]["choices"]["B"]["name"] == "Brighter"   # dim
# skin that is already pink may not be made much more colourful
assert sheet.chroma_limit(dict(NORMAL, skin_hue=8.0)) < sheet.chroma_limit(NORMAL)
assert picks(dict(NORMAL, black=0.12))[:2][0] == "B" and picks(dict(NORMAL, black=0.12))[1][1] == "Punchy"
# nothing differs enough: only what differs is shown, and A is suggested honestly
flat = lambda a, b: (1.0, 1.0)
suggest, shown, got = picks(dict(NORMAL, skin_hue=8.0), distance=flat)
assert suggest == "A" and shown == ["No change"] and "leave" in got["why"], (suggest, shown, got["why"])
# a sibling reel or a saved look takes B; a saved "no change" suggests A
suggest, shown, got = picks(NORMAL, ("soft-matte", 0.8, "it's the same as your last reel"))
assert suggest == "B" and got["choices"]["B"] == {"name": "Soft matte", "look": "soft-matte", "strength": 0.8}, got
assert picks(dict(NORMAL, skin_hue=8.0), ("none", 1.0, "you usually leave the colour as it is"))[0] == "A"
# the user's own look takes B even when it barely changes this footage, and says so
suggest, shown, got = picks(NORMAL, ("natural", 1.0, "it's the look you saved"))
assert suggest == "B" and got["choices"]["B"]["look"] == "natural" and "small" in got["why"], got
# a look the skin guard refused is never offered; one too strong for this skin is offered weaker
refused = [dict(lk, guard=dict(ok=lk["id"] != "warm")) for lk in LOOKS]
assert not any(c["look"] == "warm" for c in picks(dict(NORMAL, skin_hue=8.0), looks=refused)[2]["choices"].values())
weak = picks(dict(NORMAL, black=0.12), ok=lambda c: c["look"] != "punchy" or c["strength"] <= 0.75)[2]
assert weak["choices"]["B"]["strength"] == 0.75, weak


# the crop holds the whole face, hairline to chin, for a small face and one that fills the frame
from PIL import Image, ImageDraw  # noqa: E402
with tempfile.TemporaryDirectory() as tmp:
    for size, face in (((1080, 1920), (400, 350, 680, 750)), ((1440, 2560), (300, 700, 1140, 1980))):
        frame = Path(tmp) / "f.png"
        im = Image.new("RGB", size, (20, 16, 24))
        ImageDraw.Draw(im).ellipse(face, fill=(196, 140, 112))
        im.save(frame)
        w, h, x, y = sheet.face_crop(frame, 20.0)
        assert x <= face[0] and x + w >= face[2] and y <= face[1] - 0.15 * (face[2] - face[0]) and \
            y + h >= face[3] + 20, (size, (w, h, x, y))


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
    assert (grade["look"]["id"], grade["look"]["strength"]) == ("soft-matte", 1.0), grade
    assert grade["look"]["tune"]["temp"] == 0.1, grade
    assert json.loads((reel / "grade-choice.json").read_text(encoding="utf-8"))["choice"] == "B"
    run("make_grade.py", "--reel-dir", reel, "--pick", "B", "--half")
    assert json.loads((reel / "grade.json").read_text(encoding="utf-8"))["look"]["strength"] == 0.5
    assert (reel / "grade/choices-frame.jpg").is_file()
# round trip: a combined pick is saved and offered again with the same picture
import os  # noqa: E402
from editor_test_state import copy_tool_state  # noqa: E402

COMBINED = {"name": "Warmer + Brighter", "look": "warm", "strength": 1.0, "tune": {"exposure": 0.25, "sat": -0.1}}


def one_reel(folder, raw):
    (folder / "raw").mkdir(parents=True)
    video = folder / "raw/take.mp4"
    subprocess.run([rt.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=0x141018:s=720x1280:r=30:d=2",
                    "-vf", f"drawbox=x=260:y=250:w=200:h=280:color={raw}:t=fill", "-c:v", "libx264", str(video)],
                   check=True)
    run("make_grade.py", "--reel", folder.name, "--video", video, "--reel-dir", folder)
    return video


def offered(folder):
    run("looks_sheet.py", "--reel-dir", folder, "--choices")
    return json.loads((folder / "grade/choices.json").read_text(encoding="utf-8"))


with tempfile.TemporaryDirectory() as tmp:
    home = Path(tmp) / "home"
    home.mkdir()
    copy_tool_state(rt.state_dir(), home)
    os.environ["EDITOR_SE_HOME"] = str(home)
    work = Path(tmp) / "workspace"
    (work / "editor").mkdir(parents=True)
    (work / "editor/editor.config.json").write_text(json.dumps({"paths": {"videos": "videos"}}), encoding="utf-8")
    first = work / "videos/first"
    video = one_reel(first, "0xc97870")
    (first / "grade/choices.json").write_text(json.dumps({"choices": {"B": COMBINED}}), encoding="utf-8")
    run("make_grade.py", "--reel-dir", first, "--pick", "B")
    picked = json.loads((first / "grade.json").read_text(encoding="utf-8"))
    saved_style_py = SCRIPTS.parents[1] / "_shared/saved_style.py"
    saved = subprocess.run([sys.executable, "-X", "utf8", "-I", str(saved_style_py), "save-from-reel", str(first),
                            "--name", "default"], capture_output=True, text=True, encoding="utf-8")
    assert saved.returncode == 0 and "Warmer + Brighter" in saved.stdout, saved.stdout + saved.stderr
    kept = json.loads((home / "styles/default.json").read_text(encoding="utf-8"))["look"]
    assert kept["tune"] == COMBINED["tune"] and kept["id"] == "warm", kept

    again = work / "videos/again"                       # same recording: "same as your last reel"
    (again / "raw").mkdir(parents=True)
    (again / "raw/take.mp4").write_bytes(video.read_bytes())
    run("make_grade.py", "--reel", "again", "--video", again / "raw/take.mp4", "--reel-dir", again)
    other = work / "videos/other"                       # another recording: the saved style
    one_reel(other, "0xc08068")
    subprocess.run([sys.executable, "-X", "utf8", "-I", str(saved_style_py), "pick", str(other), "style-1"],
                   capture_output=True)
    subprocess.run([sys.executable, "-X", "utf8", "-I", str(saved_style_py), "pick", str(other), "default"],
                   capture_output=True)
    for folder, words in ((again, "same as your last reel"), (other, "you saved")):
        doc = offered(folder)
        b = doc["choices"]["B"]
        assert doc["suggest"] == "B" and words in doc["why"] and (b["look"], b["tune"]) == ("warm", COMBINED["tune"]), doc
        run("make_grade.py", "--reel-dir", folder, "--pick", "B")
        now = json.loads((folder / "grade.json").read_text(encoding="utf-8"))
        assert now["cube_sha"] == picked["cube_sha"], (folder.name, now["look"], picked["look"])
print("grade_choices_test PASS")
