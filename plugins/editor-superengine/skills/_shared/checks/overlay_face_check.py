"""Judge every overlay card's measured visible pixels against the protected face."""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "reel-canvas-build/scripts"))
import compose
import placer
from check import PLACEMENT_NOT_JUDGED

PHASE = "pre"


def run(ctx):
    reel = Path(ctx["reel_dir"])
    beats = ctx.get("beats")
    if beats is None:
        try:
            beats = json.loads((reel / "beat-map-selection.json").read_text(encoding="utf-8")).get("beats", [])
        except FileNotFoundError:
            return []
    entries = compose.read_scene_boxes(reel / "work/scene-boxes.json")
    rows, unjudged, face = [], False, None
    for number, beat in enumerate(beats, 1):
        scene = beat.get("scene")
        if not scene:
            continue
        spec = json.loads((compose.scene_check.scene_dir(scene["id"], reel) / "scene.json").read_text(encoding="utf-8"))
        if spec["kind"] == "world":
            if beat.get("cover_face") is True:
                rows.append(dict(check="world-face-exempt", level="pass",
                    msg=f"The {compose.scene_title(scene['id'], reel)} scene on beat {beat['id']} is exempt from the face check: you chose to hide yourself.",
                    where=f"beat {number}"))
                continue
            x, y, w, h = compose.world_area(spec["area"])
            face_layout = compose.layout(beat["layout"], 1)
            fx, fy, fw, fh = face_layout["box"]
            # PiP deliberately paints the face above the world, so overlapping geometry is visible.
            if (face_layout["z"] < compose.Z_SCENE and x < fx + fw and x + w > fx
                    and y < fy + fh and y + h > fy):
                rows.append(dict(check="world-on-face", level="block",
                    msg=compose.world_area_problem(beat, spec, reel), where=f"beat {number}",
                    at=float(beat["start_f"] / (ctx.get("fps") or 25))))
            continue
        # A full-screen look paints the whole frame and puts you in a window above it, so nothing covers you.
        if spec["kind"] != "overlay" or compose.window_name(beat, reel):
            continue
        # 3d-head-band owns every 3D card, even with a measured box: one block per card.
        if spec.get("category") == "3d":
            continue
        entry = compose.matching_scene_box(entries, beat["id"], scene)
        if entry is None or entry.get("kind") != "overlay":
            unjudged = True
            continue
        if entry["box"] is None:
            # Transparent renders and explicit omissions are clear only after hash validation.
            continue
        if not (reel / compose.styles.ANCHORS).is_file():
            continue
        if face is None:
            face = dict(placer.load_ctx(reel), beats=beats)
        head = placer.visible_head_box_at(face, beat["start_f"], beat["end_f"] - 1)
        if head is not None and placer.hits(entry["box"], placer.face_band(head), placer.CAPTION_PAD):
            advice = f'On the Beat Map, open beat {number} and press "Remove scene", or pick another card'
            reset_param = "dy"  # The Beat Map labels editable controls with param.name.
            if (scene.get("params") or {}).get(reset_param, 0) != 0:
                advice += (f', or set "{reset_param}" back to 0 on that beat '
                           'so the card can be moved for you')
            rows.append(dict(check="card-on-face", level="block",
                msg=f"The {compose.scene_title(scene['id'], reel)} card covers your eyes or mouth on beat {number}.",
                advice=advice + ".",
                where=f"beat {number}", at=float(beat["start_f"] / (ctx.get("fps") or face["fps"]))))
    if unjudged:
        rows.append(dict(check="placement-not-judged", level="block", msg=PLACEMENT_NOT_JUDGED,
                         advice="Make the preview again, then OK it.", where="work/scene-boxes.json"))
    return rows
