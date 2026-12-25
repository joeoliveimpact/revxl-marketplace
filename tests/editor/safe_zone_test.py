"""EDITSPR-214: one safe-zone check (x 60-960, y 220-1470) for pages, faces and cards, plus the punch-in line.

Run with the editor's Python and EDITOR_SE_HOME set; the page part needs the installed Chrome.
"""
import contextlib
import io
import json
import sys
import tempfile
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills"
for sub in ("_shared", "_shared/checks", "reel-canvas-build/scripts"):
    sys.path.insert(0, str(SKILLS / sub))
import compose  # noqa: E402
import motion_review  # noqa: E402
import runtime as rt  # noqa: E402
import safe_zone_check  # noqa: E402

PAGE = """<!doctype html><html><head></head><body style="margin:0;width:1080px;height:1920px">
<style>div,img{position:absolute}</style>
<img id="footage" style="left:0;top:0;width:1080px;height:1920px">
<img id="logo" style="left:900px;top:500px;width:150px;height:150px">
<div data-k="face" style="left:648px;top:28px;width:312px;height:555px"></div>
<div style="left:100px;top:600px;font-size:60px">Inside</div>
<img id="edge" data-bleed="peeks on purpose" style="left:1000px;top:900px;width:200px;height:200px">
</body></html>"""

with tempfile.TemporaryDirectory() as tmp:
    reel = Path(tmp)
    page = reel / "comp.html"
    page.write_text(PAGE, encoding="utf-8")
    count, bad = compose._ig.check_page(page, rt.tool("chrome"))
    text = "\n".join(bad)
    assert len(bad) == 2 and "'logo'" in text and "'face'" in text, (count, bad)
    assert not list(reel.glob("_safe_*")), "the working copy must be removed"

    # text that only enters later: never "clean" on the first frame alone
    late = reel / "late.html"
    late.write_text("<html><head><style>@keyframes in{from{opacity:0}to{opacity:1}}"
                    "div{position:absolute;left:100px;top:100px;opacity:0;animation:in .5s 1s forwards}</style></head>"
                    "<body style='margin:0'><div>Late and too high</div></body></html>", encoding="utf-8")
    count, bad = compose._ig.check_page(late, rt.tool("chrome"), None)
    assert len(bad) == 1 and "Late and too high" in bad[0], (count, bad)
    late.write_text("<html><head></head><body><img style='width:1080px;height:1920px'></body></html>", encoding="utf-8")
    count, bad = compose._ig.check_page(late, rt.tool("chrome"), None)
    assert bad and bad[0].startswith("not measured"), (count, bad)

    # full-width face panels are footage; a picture clipped by its card is judged by what shows
    late.write_text("<html><head></head><body style='margin:0'>"
                    "<div data-k='face' style='position:absolute;left:0;top:960px;width:1080px;height:960px'></div>"
                    "<div style='position:absolute;left:100px;top:300px;width:800px;height:600px;overflow:hidden'>"
                    "<img style='position:absolute;left:-70px;top:0;width:1020px;height:800px'></div></body></html>",
                    encoding="utf-8")
    count, bad = compose._ig.check_page(late, rt.tool("chrome"), None)
    assert bad == [] and count == 2, (count, bad)

    svg = reel / "f.svg"  # attribute order must not matter
    svg.write_text('<svg viewBox="0 0 1080 1920"><rect data-k="face" x="740" y="28" width="312" height="555"/>'
                   '<rect data-k="face" x="0" y="960" width="1080" height="960"/></svg>', encoding="utf-8")
    boxes = compose._ig.from_svg(svg, False)
    assert [(b[1], b[2]) for b in boxes] == [(740, 28)], boxes

    # the small face box moved: a full-screen reel graphic built around the old spot gets a warning
    (reel / "motion/reel-b002-old").mkdir(parents=True)
    (reel / "motion/reel-b002-old/scene.json").write_text(json.dumps(dict(kind="world", area="full")), encoding="utf-8")
    old = dict(id="b_002", start_f=0, end_f=30, layout="pip", scene=dict(id="reel-b002-old"))
    rows = safe_zone_check.run(dict(reel_dir=reel, beats=[old], fps=30))
    assert [r["check"] for r in rows] == ["face-box-over-graphic"], rows

    pip = compose.layout("pip", 1)["box"]
    assert pip == [648, 220, 312, 555], pip
    for name in ("pip", "stack", "split", "full"):
        x, y, w, h = compose.layout(name, 1)["box"]
        assert not safe_zone_check.outside((x, y, x + w, y + h), footage=True), name
    assert safe_zone_check.outside((738, 28, 1050, 583))  # the old pip box
    assert not safe_zone_check.outside((0, 0, 1080, 844), footage=True)  # full-width footage
    # a card that only spans one dimension is not full bleed
    for card in ([0, 1500, 1080, 1900], [0, 0, 1080, 200], [1000, 0, 1080, 1920]):
        assert safe_zone_check.outside(card), card
    assert not safe_zone_check.outside([0, 0, 1080, 1920])

    scene = dict(id="hf-counter")
    (reel / "work").mkdir()
    compose.write_scene_boxes(reel / "work/scene-boxes.json", {"b_001": dict(
        scene="hf-counter", fill=compose.scene_fill_hash(scene), box=[20, 100, 500, 400], kind="overlay")})
    beat = dict(id="b_001", start_f=0, end_f=30, layout="full", scene=scene)
    rows = safe_zone_check.run(dict(reel_dir=reel, beats=[beat], fps=30))
    assert [(r["check"], r["level"]) for r in rows] == [("card-outside-safe-zone", "warn")], rows

    (reel / "beat-map-selection.json").write_text(json.dumps({"beats": []}), encoding="utf-8")
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        assert motion_review.style(reel, "punch-in") == 0
    assert "punch-in" in out.getvalue(), "the style command must say what it saved"
    assert json.loads((reel / "beat-map-selection.json").read_text(encoding="utf-8"))["edit_style"] == {"style": "punch-in"}
print("safe_zone_test PASS")
