"""Faces and cards must sit where Instagram's buttons don't: x 60-960, y 220-1470 on 1080x1920.

PHASE = "pre": it judges the boxes the preview and the final are built from (the margins live in
reel-canvas-build/scripts/ig-safe-zones.py). Three boxes per beat: a face box that doesn't fill the
width (pip), the speaker's eyes-to-mouth band after zooms and layouts, and a measured overlay card.
Also warns when the pip box sits over a full-screen reel graphic (it moved in 0.2.5, so an older one may be covered).
Full-width footage and backgrounds are never flagged. Warnings only: the face box is an estimate.
"""
import json
import sys
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "reel-canvas-build/scripts"))
import compose  # noqa: E402
import placer  # noqa: E402

PHASE = "pre"


def outside(box, footage=False):
    """box is corners [x0, y0, x1, y1] on the 1080x1920 grid. footage: a camera panel, fine at full width."""
    x0, y0, x1, y1 = box
    return (not compose._ig.full_bleed(x1 - x0, y1 - y0)
            and not (footage and x1 - x0 >= 1080 * .95)
            and bool(compose._ig.violations("", x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2, 1080, 1920)))


def run(ctx):
    reel = Path(ctx["reel_dir"])
    beats = ctx.get("beats")
    if not beats:
        return []
    try:
        face = placer.load_ctx(reel)
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError):
        face = None  # layout_check and anchor_check already report missing face inputs
    entries = compose.read_scene_boxes(reel / "work/scene-boxes.json")
    rows = []
    for number, beat in enumerate(beats, 1):
        def warn(check, msg):
            rows.append(dict(check=check, level="warn", msg=msg, where=f"beat {number}",
                             at=float(beat["start_f"] / Fraction(ctx.get("fps") or 25))))
        x, y, w, h = compose.layout(beat["layout"], 1)["box"]
        if outside((x, y, x + w, y + h), footage=True):
            warn("face-box-outside", f"Your face box on beat {number} sits under Instagram's buttons.")
        elif face and face["median_box"] is not None:
            band = placer.face_band(placer.visible_head_box_at(face, beat["start_f"], beat["end_f"] - 1))
            # ponytail: the measured box is shoulder-wide, so sideways only its centre is judged.
            if band and (band[1] < placer.SAFE[1] or band[3] > placer.SAFE[3]
                         or not placer.SAFE[0] <= (band[0] + band[2]) / 2 <= placer.SAFE[2]):
                warn("face-outside-safe-zone",
                     f"Your eyes or mouth go under Instagram's buttons on beat {number}; "
                     "lower the zoom or change the layout.")
        scene = beat.get("scene")
        if beat["layout"] == "pip" and scene and scene["id"].startswith("reel-"):
            try:
                spec = json.loads((compose.scene_check.scene_dir(scene["id"], reel) / "scene.json")
                                  .read_text(encoding="utf-8"))
            except (OSError, ValueError):
                spec = {}  # a missing scene stops the render on its own
            if spec.get("kind") == "world" and spec.get("area") == "full":
                warn("face-box-over-graphic",
                     f"Your small face box on beat {number} sits over the graphic at the top right (x {x}-{x + w}, "
                     f"y {y}-{y + h}), lower than before. Check the preview; rebuild the graphic if it covers anything.")
        entry = compose.matching_scene_box(entries, beat["id"], scene) if scene else None
        if entry and entry["box"] is not None and outside(entry["box"]) and not compose.scene_behind(beat, reel):
            warn("card-outside-safe-zone", f"The card on beat {number} reaches under Instagram's buttons.")
    return rows
