#!/usr/bin/env python3
"""The approved grade survives being asked about colour again, and a refused save (C7). A synthetic 2 s clip with a
skin-coloured box; needs the editor's ffmpeg, no GPU, no model.
usage: <editor python> -X utf8 -I tests/editor/grade_keep_test.py"""
import contextlib, hashlib, io, json, shutil, subprocess, sys, tempfile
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

    # "A a bit warmer" / "cooler" is a change, so it is not filed as "No change" (round 2, G8c)
    for temp, name in (("0.1", "A bit warmer"), ("-0.1", "A bit cooler")):
        rc, out = script("make_grade.py", "--reel-dir", reel, "--pick", "A", "--temp", temp)
        look = load(reel / "grade.json")["look"]
        ck('"A a bit %s" is saved under its own name' % name[6:], rc == 0 and look.get("name") == name, look)

    # a damaged grade.json does not stop a pick (round 2, G8b)
    (reel / "grade.json").write_bytes(b'{"look":')
    rc, out = script("make_grade.py", "--reel-dir", reel, "--pick", "A")
    ck("a pick over a damaged grade.json saves", rc == 0 and "Traceback" not in out and cube_ok(reel), out[-300:])

    (reel / "grade.json").write_bytes(b'{"look":')
    rc, out = script(*measure)
    ck("a damaged grade.json is measured afresh", rc == 0 and load(reel / "grade.json")["look"]["id"] == "none", out[-400:])

# ---- a re-cut with other recordings: the saved grade no longer fits (round 2, X new 6) ---------------------------------
def cut(reel, *ids, raws=None):
    """work/cuts.json playing these recordings (none named = one plain recording)."""
    doc = dict(fps=10, speed=1.0, segments=[dict(take=n, src_in_f=0, src_out_f=20) for n in ids] or
               [dict(src_in_f=0, src_out_f=20)])
    if ids:
        doc["takes"] = {str(n): dict(raw=str((raws or {}).get(n, "raw/%d.mp4" % n))) for n in ids}
    (reel / "work").mkdir(parents=True, exist_ok=True)
    (reel / "work" / "cuts.json").write_text(json.dumps(doc), encoding="utf-8")
    # the recordings behind it: the colour pictures are taken from these, through the probe
    source = reel / "work" / "renders" / "master-100x.mp4"
    source = source if source.is_file() else reel / "raw" / "1.mp4"
    for take in (doc.get("takes") or {}).values():
        if not (reel / take["raw"]).is_file():
            (reel / take["raw"]).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, reel / take["raw"])
    (reel / "work" / "probe.json").write_text(json.dumps({"input": str(source), "video": {}}), encoding="utf-8")


def clip(path, bright=0.0):
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([rt.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x202830:s=180x320:d=2:r=10",
                    "-vf", "drawbox=x=50:y=60:w=80:h=110:color=0xC08868:t=fill,eq=brightness=%s" % bright,
                    "-pix_fmt", "yuv420p", str(path)], check=True)


def matched(reel, *ids, look="warm"):
    cfg = load(reel / "grade" / "grade-config.json")
    takes = [dict(range=[0, 2], measured=cfg["measured"], correction={"exposure": 0.05 * i}) for i in range(len(ids))]
    doc, problems = bg.write_grade(reel, takes, {"id": look, "strength": 0.5}, take_ids=list(ids))
    assert doc, problems


with tempfile.TemporaryDirectory() as td:
    reel = Path(td) / "videos" / "r"
    video = reel / "work" / "renders" / "master-100x.mp4"
    clip(video)
    measure = ("make_grade.py", "--reel", "r", "--video", video, "--reel-dir", reel)
    script(*measure)

    def after(was, now):
        """Approve a grade for `was`, re-cut to `now`, measure. -> (grade.json, printed)"""
        cut(reel, *was)
        (reel / "grade.json").unlink()
        script(*measure)
        if was:
            matched(reel, *was)
        else:
            script(*measure, "--look", "warm")
        cut(reel, *now)
        rc, out = script(*measure)
        return load(reel / "grade.json"), out

    for name, was, now in (("2 recordings -> 1", (1, 2), ()), ("1 recording -> 2", (), (1, 2)),
                           ("recordings 1+2 -> 1+3", (1, 2), (1, 3))):
        g, out = after(was, now)
        ck(name + ": colour starts fresh and says so", g["look"]["id"] == "none" and isinstance(g["takes"], list)
           and "different recordings" in out, (g["look"], list(g["takes"]) if isinstance(g["takes"], dict) else "one", out[-200:]))
    g, out = after((1, 2), (1, 2))
    ck("the same recordings keep the grade", g["look"]["id"] == "warm" and sorted(g["takes"]) == ["1", "2"], out[-200:])
    g, out = after((), (2,))
    ck("one recording, whatever its number, keeps the grade", g["look"]["id"] == "warm", out[-200:])

    # two recordings whose match was refused: the pick is saved without them, and it was made on this very cut
    cut(reel, 1, 2)
    (reel / "grade.json").unlink()
    script(*measure)
    script(*measure, "--look", "warm")
    rc, out = script(*measure)
    ck("asking again keeps a colour picked on this cut without a match", rc == 0
       and load(reel / "grade.json")["look"]["id"] == "warm", out[-300:])

    # 2 -> 1, then the Grade Board and the chat pick
    after((1, 2), ())
    cfg = load(reel / "grade" / "grade-config.json")
    (reel / "grade-selection.json").write_text(json.dumps(dict(math_version=cfg["math_version"], correction={},
                                                              look={"id": "warm", "strength": 0.5})), encoding="utf-8")
    rc, out = script("grade_from_selection.py", "--reel-dir", reel)
    ck("after 2 -> 1 the Grade Board's Send is taken", rc == 0, out[-300:])
    cut(reel, 1, 2)
    matched(reel, 1, 2)
    cut(reel)   # re-cut, and a letter picked without measuring again
    script("looks_sheet.py", "--reel-dir", reel, "--choices")
    rc, out = script("make_grade.py", "--reel-dir", reel, "--pick", "B")
    ck("a pick never carries a match for recordings the cut no longer has", rc == 0
       and isinstance(load(reel / "grade.json")["takes"], list), (rc, out[-300:]))

# ---- matching again must not move an approved match to another reference (round 2, X15) ---------------------------------
with tempfile.TemporaryDirectory() as td:
    reel = Path(td) / "videos" / "r"
    for n, bright in ((1, 0.0), (2, 0.07), (3, 0.03)):
        clip(reel / "raw" / ("%d.mp4" % n), bright)
    cut(reel, 1, 2)
    again = ("grade_match.py", "--from-cuts", reel)
    rc, out = script(*again, "--ref", "2")
    ck("a match made with recording 2 as the reference", rc == 0, out[-400:])
    approved = (reel / "grade.json").read_bytes()
    rc, out = script(*again)
    ck("matching again without --ref keeps it and says so", rc == 0 and "already matched" in out
       and (reel / "grade.json").read_bytes() == approved, (rc, out[-300:]))
    rc, out = script(*again, "--ref", "1")
    ck("--ref matches again", rc == 0 and (reel / "grade.json").read_bytes() != approved, out[-300:])
    rc, out = script(*again, "--look", "warm")
    ck("--look matches again", rc == 0 and load(reel / "grade.json")["look"]["id"] == "warm", out[-300:])
    cut(reel, 1, 3)
    rc, out = script(*again)
    ck("other recordings are matched again", rc == 0 and sorted(load(reel / "grade.json")["takes"]) == ["1", "3"], out[-300:])
    cut(reel, 1, 3, raws={3: "raw/2.mp4"})
    rc, out = script(*again)
    ck("a recording swapped for another file is matched again", rc == 0 and "already matched" not in out, out[-300:])

# ---- two different pictures of the same menu have two ids (round 2, X17) ------------------------------------------------
with tempfile.TemporaryDirectory() as td:
    reel = Path(td) / "videos" / "r"
    video = reel / "work" / "renders" / "master-100x.mp4"
    seen = []
    for bright in (0.0, 0.0, 0.008):   # the same footage twice, then other footage that offers the same choices
        clip(video, bright)
        script("make_grade.py", "--reel", "r", "--video", video, "--reel-dir", reel)
        script("looks_sheet.py", "--reel-dir", reel, "--choices")
        doc = load(reel / "grade" / "choices.json")
        seen.append((doc["choices"], doc["sheet"], (reel / "grade" / "choices.jpg").read_bytes()))
    ck("(the three menus are the same, the third picture is not)", seen[0][0] == seen[1][0] == seen[2][0]
       and seen[0][2] != seen[2][2], [s[0] for s in seen])
    ck("the same picture keeps its id", seen[0][1] == seen[1][1], (seen[0][1], seen[1][1]))
    ck("another picture gets another id", seen[0][1] != seen[2][1], (seen[0][1], seen[2][1]))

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

    # the reel's biggest face (the `skin` passed in) is recording 2's; recording 1's own skin clips under "Brighter"
    pale = dict(one, measured=dict(skin_rgb=[0.92, 0.62, 0.52]))
    one = pale
    code, said, wrote = save("pale", dict(pale), brighter)
    ck("the reference recording is checked on its own skin, not the reel's biggest face", code == 1 and not wrote, (code, said))

# ---- the skill's own steps -------------------------------------------------------------------------------------------
skill = (PLUGIN / "skills" / "reel-grade" / "SKILL.md").read_text(encoding="utf-8")
row = next(line for line in skill.splitlines() if line.startswith('| "none" or "A" |'))
ck("pick A still renders when the recordings were just matched", "1b" in row, row)

print("grade_keep " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
