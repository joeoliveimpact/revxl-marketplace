#!/usr/bin/env python3
"""The approved grade survives being asked about colour again, and a refused save (C7). A synthetic 2 s clip with a
skin-coloured box; needs the editor's ffmpeg, no GPU, no model.
usage: <editor python> -X utf8 -I tests/editor/grade_keep_test.py"""
import contextlib, hashlib, io, json, subprocess, sys, tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
RG = PLUGIN / "skills" / "reel-grade" / "scripts"
sys.path[:0] = [str(RG), str(PLUGIN / "skills" / "_shared")]
import bake_grade as bg  # noqa: E402
import looks_sheet as ls  # noqa: E402
import make_grade as mg  # noqa: E402
import runtime as rt  # noqa: E402

fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)


def script(name, *args):
    p = subprocess.run([sys.executable, "-B", "-X", "utf8", "-I", str(RG / name), *map(str, args)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300)
    return p.returncode, p.stdout + p.stderr


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def cube_ok(reel):
    g = load(reel / "grade.json")
    return hashlib.sha256((reel / g["cube"]).read_bytes()).hexdigest() == g["cube_sha"]


with tempfile.TemporaryDirectory() as td:
    reel = Path(td) / "videos" / "r"
    video = reel / "work" / "renders" / "master-100x.mp4"
    video.parent.mkdir(parents=True)
    subprocess.run([rt.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x202830:s=180x320:d=2:r=10",
                    "-vf", "drawbox=x=50:y=60:w=80:h=110:color=0xC08868:t=fill", "-pix_fmt", "yuv420p", str(video)],
                   check=True)
    measure = ("make_grade.py", "--reel", "r", "--video", video, "--reel-dir", reel)

    rc, out = script(*measure)
    ck("a first measure writes the untouched grade", rc == 0 and load(reel / "grade.json")["look"]["id"] == "none", out[-400:])
    rc, out = script(*measure, "--look", "warm")
    ck("a named look is still saved", rc == 0 and load(reel / "grade.json")["look"]["id"] == "warm", out[-400:])
    approved = (reel / "grade.json").read_bytes()

    rc, out = script(*measure)
    ck("measuring again keeps the approved grade", rc == 0 and (reel / "grade.json").read_bytes() == approved and cube_ok(reel),
       load(reel / "grade.json")["look"])

    cfg = load(reel / "grade" / "grade-config.json")
    take = dict(range=[0, 2], measured=cfg["measured"], correction={})
    doc, problems = bg.write_grade(reel, [take], {"id": "punchy", "strength": 1.0}, guard=lambda i, c: "refused")
    ck("a refused save leaves the approved grade working", doc is None and problems == ["refused"]
       and (reel / "grade.json").read_bytes() == approved and cube_ok(reel), "the cube no longer matches grade.json")
    ck("... and leaves no half-made files", sorted(p.name for p in (reel / "grade").iterdir() if p.name.startswith(".")) == []
       and not list(reel.glob("*.tmp")), list((reel / "grade").iterdir()))

    # the answer names the picture it is for (C14)
    rc, out = script("looks_sheet.py", "--reel-dir", reel, "--choices")
    sheet = load(reel / "grade" / "choices.json").get("sheet", "")
    ck("the colour picture's message carries its id", rc == 0 and len(sheet) == 4 and sheet in out.split("MESSAGE:")[-1], out[-400:])
    before = (reel / "grade.json").read_bytes()
    rc, out = script("make_grade.py", "--reel-dir", reel, "--pick", "A", "--sheet", "0000")
    ck("a letter for an older picture is refused and changes nothing", rc == 1 and "older colour picture" in out
       and (reel / "grade.json").read_bytes() == before, (rc, out[-400:]))
    rc, out = script("make_grade.py", "--reel-dir", reel, "--pick", "A", "--sheet", sheet or "none")
    ck("a letter for the latest picture is taken", rc == 0, out[-400:])

    (reel / "grade.json").write_bytes(b'{"look":')
    rc, out = script(*measure)
    ck("a damaged grade.json is measured afresh", rc == 0 and load(reel / "grade.json")["look"]["id"] == "none", out[-400:])

# ---- a neighbouring reel with a cut-off grade.json (G12a) ----------------------------------------------------------
with tempfile.TemporaryDirectory() as td:
    for name, text in (("mine", None), ("good", '{"look": {"id": "warm", "strength": 0.5}}'), ("torn", '{"look":')):
        folder = Path(td) / "videos" / name
        (folder / "raw").mkdir(parents=True)
        (folder / "raw" / "take.mp4").write_bytes(b"same recording")
        if text:
            (folder / "grade.json").write_text(text, encoding="utf-8")   # written last, so it is the newest
    try:
        got = ls.preferred_look(Path(td) / "videos" / "mine")
    except ValueError as e:
        got = "crash: %s" % e
    ck("a neighbour grade.json that doesn't parse is skipped", got[:2] == ("warm", 0.5), got)

# ---- a pick is checked on every matched recording, not only the first ------------------------------------------------
with tempfile.TemporaryDirectory() as td:
    skin = [0.66, 0.47, 0.37]
    one = dict(range=[0, 2], measured=dict(skin_rgb=skin), correction={})
    # a match grade_match accepts (5.5 degrees) that "Brighter" then clips: 21 degrees and under half the colour
    two = dict(range=[0, 2], measured=dict(skin_rgb=[0.801, 0.529, 0.46]),
               correction=dict(exposure=0.445, temp=0.242, tint=0.028, sat=-0.355))
    brighter = {"id": "none", "strength": 1.0, "tune": dict(ls.BRIGHT["tune"]), "name": "Brighter"}

    def save(name, second, look):
        reel = Path(td) / name
        reel.mkdir()
        with contextlib.redirect_stdout(io.StringIO()) as said:
            code = mg.save_grade(reel, [one, second], look, skin, 0, [1, 2])
        return code, said.getvalue(), (reel / "grade.json").is_file()

    code, said, wrote = save("bad", two, brighter)
    ck("a pick that breaks recording 2's skin is refused", code == 1 and not wrote and "Recording 2" in said, (code, said))
    code, said, wrote = save("same", dict(one), brighter)
    ck("the same pick on two alike recordings saves", code == 0 and wrote, said)

# ---- the skill's own steps -------------------------------------------------------------------------------------------
skill = (PLUGIN / "skills" / "reel-grade" / "SKILL.md").read_text(encoding="utf-8")
row = next(line for line in skill.splitlines() if line.startswith('| "none" or "A" |'))
ck("pick A still renders when the recordings were just matched", "1b" in row, row)

print("grade_keep " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
