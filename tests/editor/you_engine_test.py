#!/usr/bin/env python3
"""The `you` beat key, placed footage, behind graphics and picture slots: the rules, without rendering.

usage: <editor python> -X utf8 -I tests/editor/you_engine_test.py
Prints PASS/FAIL per check; exit 0 only if all pass. No tools or models: synthetic reel folders only.
"""
import importlib.util
import json
import subprocess
import sys
import tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
SCRIPTS = PLUGIN / "skills" / "reel-canvas-build" / "scripts"
FIXTURES = Path(__file__).resolve().parent / "fixtures" / "you"
for d in (PLUGIN / "scripts", PLUGIN / "skills" / "_shared", PLUGIN / "skills" / "_shared" / "checks", SCRIPTS):
    sys.path.insert(0, str(d))
fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""))
    if not ok:
        fails.append(name)


def has(problems, text):
    return any(text in p for p in problems)


import beat_schema  # noqa: E402
import compose  # noqa: E402
import cutout  # noqa: E402
import footage_check  # noqa: E402
import placer  # noqa: E402
import scene_check  # noqa: E402

CLIP = {"src": "broll/ingested/own.mp4", "in": 0, "out": 30, "fit": "cover", "ledger_id": "f01"}
BEAT = {"id": "b_001", "start_f": 30, "end_f": 60, "speech_anchor": {"text": "go", "w0": 0, "w1": 0},
        "layout": "full", "value": None, "scene": None, "broll": None, "transition": None}


def beat(**k):
    return dict(BEAT, **k)


def schema():
    ok = lambda **k: beat_schema.beat_problems(beat(**k))  # noqa: E731
    ck("old beat without you is unchanged", ok() == [] and ok(broll=CLIP) == [])
    for you in ("front", "box", "below", "hidden"):
        ck(f"you {you} on footage", ok(you=you, broll=CLIP) == [], ok(you=you, broll=CLIP))
    ck("unknown you", has(ok(you="side", broll=CLIP), "front, box, below, hidden".split(",")[0]))
    ck("below without footage", has(ok(you="below", scene={"id": "x", "slots": {}}), "needs footage"))
    ck("front with nothing behind", has(ok(you="front"), "nothing behind you"))
    ck("hidden with nothing over you", has(ok(you="hidden"), "nothing covers you"))
    ck("you needs the full layout", has(ok(you="front", broll=CLIP, layout="pip"), "full layout"))
    ck("you with a window stage", has(ok(you="front", scene={"id": "x", "slots": {}, "params": {"stage": "dark"}}),
                                      "already puts you in a window"))
    fade = {"type": "fade", "edge": "in", "dur_frames": 4}
    ck("you with a moving transition", has(ok(you="front", broll=CLIP, transition=fade), "take the transition off"))
    for place in ("full", "top", "card"):
        ck(f"footage place {place}", ok(broll=dict(CLIP, place=place)) == [])
    ck("unknown place", has(ok(broll=dict(CLIP, place="side")), "full, top or card"))
    ck("below with a card", has(ok(you="below", broll=dict(CLIP, place="card")), "across the top"))
    ck("changing only you counts as the user's choice",
       beat_schema.users_choice(beat(broll=CLIP, you="front"),
                                {"pick": {k: beat(broll=CLIP)[k] for k in beat_schema.PICK_KEYS}}))
    ck("no you anywhere: not the user's choice",
       not beat_schema.users_choice(beat(broll=CLIP), {"pick": {k: beat(broll=CLIP)[k]
                                                                for k in beat_schema.PICK_KEYS}}))


def reel(root, you_beats=(), tall=(0.226, 0.156)):
    """A reel folder with face anchors, a footage ledger with one picture, and the fixture reel scenes."""
    (root / "work/renders").mkdir(parents=True)
    y, top = tall
    (root / "work/anchors.json").write_text(json.dumps({"schema": 1, "fps": 30, "segments": [{"seg": 0, "samples": [
        {"f": f, "x": 0.41, "y": y, "box": [0.09, top, 0.85, 0.59]} for f in (40, 50)]}]}), encoding="utf-8")
    (root / "broll").mkdir()
    (root / "broll/photo.png").write_bytes(b"\x89PNG\r\n\x1a\nnot really")
    footage_check.add(root, root / "broll/photo.png", role="broll", origin="own", licence="own")
    if (FIXTURES / "motion").is_dir():
        import shutil
        shutil.copytree(FIXTURES / "motion", root / "motion")
    return root


def geometry(tmp):
    for name, tall in (("tight close-up", (0.30, 0.10)), ("wide desk", (0.47, 0.42)), ("usual", (0.226, 0.156))):
        r = reel(tmp / name.replace(" ", "-"), tall=tall)
        face = compose.you_face(beat(you="front", broll=CLIP), r)
        for you in ("front", "box", "below"):
            g = compose.you_place(you, face)
            x0, y0, x1, y1 = g["head"]
            x, y, w, h = g["frame"]
            ck(f"{name} {you}: head and chin inside the safe area",
               60 <= x0 < x1 <= 960 and 220 <= y0 < y1 <= 1470, g["head"])
            if you == "box":
                wx, wy, ww, wh = g["window"]
                ck(f"{name} box: head breaks out of the top, chin inside, window covered",
                   y0 < wy < y1 <= wy + wh and x <= wx and x + w >= wx + ww and y <= wy and y + h >= wy + wh,
                   (g["head"], g["window"], g["frame"]))
            if you == "below":
                ck(f"{name} below: the head overlaps the footage's edge", y0 < compose.TOP_H < y1, g["head"])
    try:
        compose.you_face(beat(you="front", broll=CLIP), tmp / "nowhere")
        ck("no face anchors stops plainly", False)
    except compose.Stop as e:
        ck("no face anchors stops plainly", "face step" in e.lines[0], e.lines)


def rules(tmp):
    r = reel(tmp / "rules")
    stock = lambda **k: compose.you_problem(k.pop("b"), k, r)  # noqa: E731
    over = {"kind": "overlay"}
    full = {"kind": "takeover"}
    behind = dict(over, layer="behind")
    b = beat(you="front", scene={"id": "x", "slots": {}})
    ck("front, small graphic, no footage: nothing behind", "nothing behind you" in (stock(b=b, **behind) or ""))
    ck("front, full graphic in front: covers you", "covers the whole screen" in (stock(b=b, **full) or ""))
    ck("front, full graphic behind: fine", stock(b=b, **dict(full, layer="behind")) is None)
    ck("hidden, small graphic, no footage: not covered",
       "nothing covers you" in (stock(b=dict(b, you="hidden"), **over) or ""))
    ck("hidden, full graphic: fine", stock(b=dict(b, you="hidden"), **full) is None)
    ck("front, small graphic in front of footage: fine", stock(b=dict(b, broll=CLIP), **over) is None)


def covers(tmp):
    clip_beat = beat(broll=CLIP)
    ck("footage without you still counts as cover",
       compose.picture_covers([clip_beat], 30, opaque_only=True) == [(30, 60, "B-roll")])
    ck("footage with you in front does not hide the face",
       compose.picture_covers([dict(clip_beat, you="front")], 30, opaque_only=True) == [])
    ck("hand-off still treats it as covered",
       compose.picture_covers([dict(clip_beat, you="front")], 30) == [(30, 60, "your cutout")]
       or (30, 60, "your cutout") in compose.picture_covers([dict(clip_beat, you="front")], 30))
    ck("hidden stays a cover", compose.picture_covers([dict(clip_beat, you="hidden")], 30, opaque_only=True)
       == [(30, 60, "B-roll")])


def placing(tmp):
    r = reel(tmp / "placing")
    b = beat(you="front", broll=CLIP)
    head = compose.you_place("front", compose.you_face(b, r))["head"]
    ctx = {"reel_dir": r, "median_box": (100, 300, 900, 1100), "segments": [(0, 90)], "boxes": {},
           "track": {"keys": [{"f": 0, "layout": "full"}], "tweens": [], "total_f": 90},
           "layouts": {"full": (0, 0, 1080, 1920)}, "world_slots": [], "beats": [b],
           "you_slots": [(30, 60, head)], "fps": 30, "broll_bands": {}}
    got = placer.head_box_at(ctx, 30, 59)
    ck("placer uses the cutout's head on a you line", all(abs(a - c) < 0.01 for a, c in zip(got, head)), got)
    ck("placer keeps the camera head elsewhere", placer.head_box_at(ctx, 0, 29) == (100, 300, 900, 1100))
    ck("the speaker is not hidden on a you line", not placer.speaker_hidden(ctx, 30, 59))
    ck("the speaker is on screen on a you line", placer.speaker_spans(ctx, 30, 59) == [(30, 59)])
    # A big word said in a graphic is not covered by the caption of the same words.
    lines = [beat(scene={"id": "big-word", "slots": {}}), beat(id="b_002", start_f=60, end_f=90,
                                                                scene={"id": "photo-stack", "slots": {}})]
    boxes = {"b_001": {"box": [100, 1300, 960, 1600], "kind": "overlay"},
             "b_002": {"box": [0, 0, 1080, 1920], "kind": "takeover"}}
    found = compose.graphic_obstacles([(x, "n") for x in lines], boxes)
    ck("a word graphic keeps captions off it, a whole-picture one does not", found == [(30, 60, [100, 1300, 960, 1600])],
       str(found))
    clear = dict(ctx, stills=[], notes=[], fallbacks=[], hooks=[], beats=[], you_slots=[], graphics=found)
    got = placer.place(clear, 30, 59)
    ck("the caption moves off the word", not placer.hits(got, found[0][2]), str(got))
    ck("and only while the word is up", placer.place(clear, 60, 89) == placer.place(dict(clear, graphics=[]), 60, 89))


def whole_frame(tmp):
    """A kept picture that fills the screen has no see-through pixels, and still measures (or its still is lost)."""
    import runtime as rt
    from PIL import Image
    full, card = tmp / "full.png", tmp / "card.png"
    Image.new("RGB", (1080, 1920), "navy").save(full)
    clear = Image.new("RGBA", (1080, 1920), (0, 0, 0, 0))
    clear.paste((255, 255, 255, 255), (100, 300, 500, 700))
    clear.save(card)
    ck("a picture that fills the screen measures as the whole frame",
       list(compose.measure_scene_box(full, rt.python_env())) == [0, 0, 1080, 1920])
    ck("a card still measures as itself", list(compose.measure_scene_box(card, rt.python_env())) == [100, 300, 500, 700])


def pictures(tmp):
    r = reel(tmp / "pictures")
    path, row = scene_check.picture_file(r, "broll/photo.png")
    ck("a logged picture resolves", path == (r / "broll/photo.png").resolve() and row["id"].startswith("f"))
    for value, text in (("../outside.png", "inside the reel"), ("C:/x.png", "inside the reel"),
                        ("broll/missing.png", "missing")):
        try:
            scene_check.picture_file(r, value)
            ck(f"picture {value} refused", False)
        except ValueError as e:
            ck(f"picture {value} refused", text in str(e), str(e))
    (r / "broll/other.png").write_bytes(b"other")
    try:
        scene_check.picture_file(r, "broll/other.png")
        ck("unlogged picture refused", False)
    except ValueError as e:
        ck("unlogged picture refused", "footage list" in str(e), str(e))
    (r / "broll/photo.png").write_bytes(b"changed")
    try:
        scene_check.picture_file(r, "broll/photo.png")
        ck("changed picture refused", False)
    except ValueError as e:
        ck("changed picture refused", "changed" in str(e), str(e))
    ck("image param: empty or a plain path", scene_check.value_problem("p", {"type": "image"}, "") is None
       and scene_check.value_problem("p", {"type": "image"}, "broll/a.png") is None
       and scene_check.value_problem("p", {"type": "image"}, "../a.png") is not None
       and scene_check.value_problem("p", {"type": "image"}, 3) is not None)
    for sid in ("reel-test-word", "reel-test-photo"):
        probs = scene_check.scene_problems(FIXTURES / "motion" / sid)
        ck(f"fixture {sid} passes the scene check", probs == [], probs)


def cache(tmp):
    r = reel(tmp / "cache")
    master = r / "work/renders/master-100x.mp4"
    master.write_bytes(b"first cut")
    cuts = {"fps": 30, "speed": 1.0, "segments": []}
    a = cutout.span_key(master, 30, 60)
    ck("the same cut and frames reuse one cutout", a == cutout.span_key(master, 30, 60))
    ck("other frames: another cutout", a != cutout.span_key(master, 30, 61))
    master.with_suffix(".cut").write_text("abc", encoding="utf-8")
    b = cutout.span_key(master, 30, 60)
    ck("a new cut record: another cutout", a != b)
    master.write_bytes(b"second cut, longer")
    ck("a re-made master: another cutout", b != cutout.span_key(master, 30, 60))
    del cuts


def skip(tmp):
    import render_skip
    r = reel(tmp / 'skip')
    send = r / 'beat-map-selection.json'
    send.write_text(json.dumps({'beats': [beat(broll=CLIP)]}), encoding='utf-8')
    before = render_skip.fingerprint(r, 'preview', None, 'all')
    send.write_text(json.dumps({'beats': [beat(broll=CLIP, you='front')]}), encoding='utf-8')
    ck('a changed you renders again', before != render_skip.fingerprint(r, 'preview', None, 'all'))


def looks(tmp):
    """The stock looks with a `back` setting: "place" paints the whole frame, "clear" covers nothing."""
    shipped, real = PLUGIN / 'scenes', scene_check.SCENES
    scene_check.SCENES = tmp / 'looks'
    try:
        specs = {}
        for sid in ('stamp', 'drop-callout', 'ring-point', 'price-tag', 'rising-bars', 'big-word', 'split-reveal'):
            path = shipped / sid / 'scene.json'
            text = (path.read_bytes() if path.is_file() else subprocess.run(
                ['git', '-C', str(PLUGIN), 'show', f'editor-superengine/026-scenes:plugins/editor-superengine/scenes/{sid}/scene.json'],
                capture_output=True, check=True).stdout).decode('utf-8')
            (scene_check.SCENES / sid).mkdir(parents=True)
            (scene_check.SCENES / sid / 'scene.json').write_text(text, encoding='utf-8')
            specs[sid] = json.loads(text)
        r = reel(tmp / 'looks-reel')
        line = lambda sid, you=None, broll=None, **params: dict(
            beat(scene={'id': sid, 'slots': {}, 'params': params}, broll=broll), **({'you': you} if you else {}))
        covered = lambda b: compose.picture_covers([b], 30, opaque_only=True, reel=r)
        why = lambda b: compose.you_problem(b, specs[b['scene']['id']], r)
        for sid in ('stamp', 'drop-callout', 'ring-point', 'price-tag'):
            ck(f'{sid} place: hidden is fine with no footage', why(line(sid, 'hidden', back='place')) is None,
               why(line(sid, 'hidden', back='place')))
            ck(f'{sid} place: covers the speaker', covered(line(sid, back='place')) == [(30, 60, 'full-frame scenes')],
               covered(line(sid, back='place')))
            ck(f'{sid} clear: hidden without footage refused', 'nothing covers you' in (why(line(sid, 'hidden')) or ''))
            ck(f'{sid} clear: covers nothing', covered(line(sid)) == [], covered(line(sid)))
            ck(f'{sid} place: in front of you it would cover you',
               'covers the whole screen' in (why(line(sid, 'front', CLIP, back='place')) or ''))
        for sid in ('rising-bars', 'big-word'):  # takeover by kind, their own place by default
            ck(f'{sid}: its place covers by default', covered(line(sid)) == [(30, 60, 'full-frame scenes')])
            ck(f'{sid} clear: covers nothing', covered(line(sid, back='clear')) == [], covered(line(sid, back='clear')))
            ck(f'{sid} clear: hidden without footage refused',
               'nothing covers you' in (why(line(sid, 'hidden', back='clear')) or ''))
            ck(f'{sid} clear: front needs footage', 'nothing behind you' in (why(line(sid, 'front', back='clear')) or ''))
            ck(f'{sid}: front stands in its place', why(line(sid, 'front')) is None)
        ck('a full screen look without the setting still covers', covered(line('split-reveal'))
           == [(30, 60, 'full-frame scenes')])
    finally:
        scene_check.SCENES = real


def size(tmp):
    """front and below show a desk shot about its own size, body running off the bottom (the approved stills)."""
    shots = {"desk A": (0.41, 0.146, 0.212, 0.555), "desk B": (0.41, 0.156, 0.226, 0.590),
             "tight close-up": (0.45, 0.06, 0.19, 0.80), "far shot": (0.47, 0.42, 0.455, 0.60)}
    for name, (x, top, y, bottom) in shots.items():
        r = tmp / ("size-" + name.replace(" ", "-"))
        (r / "work").mkdir(parents=True)
        (r / "work/anchors.json").write_text(json.dumps({"schema": 1, "fps": 30, "segments": [{"seg": 0, "samples": [
            {"f": 40, "x": x, "y": y, "box": [0.09, top, 0.85, bottom]}]}]}), encoding="utf-8")
        face = compose.you_face(beat(you="front", broll=CLIP), r)
        for you in ("front", "below"):
            g = compose.you_place(you, face)
            x0, y0, x1, y1 = g["head"]
            fx, fy, fw, fh = g["frame"]
            what = (g["head"], g["frame"], g.get("foot"))
            ck(f"{name} {you}: head and chin safe, chin 1340 or above", 60 <= x0 < x1 <= 960 and 220 <= y0 and y1 <= 1340.5, what)
            if you == "front":
                ck(f"{name} front: the graphic's room (220 to 760) stays clear", y0 >= 760, what)
            else:
                ck(f"{name} below: the head overlaps the footage's edge", y0 < compose.TOP_H < y1, what)
            if name != "far shot":
                ck(f"{name} {you}: the body runs off the bottom (into the dark shade)", g.get("foot", 0) >= .95 * 1920, what)
                ck(f"{name} {you}: a head as big as the stills (440 to 560)", 439 <= y1 - y0 <= 561, what)
            if name.startswith("desk"):
                ck(f"{name} {you}: about its own size, covering the screen's sides",
                   0.95 <= fw / 1080 <= 1.15 and fx <= 0.5 and fx + fw >= 1079.5, what)


def captions_fit(tmp):
    """Captions stay under the chin: every caption look's band fits between the chin and the safe bottom."""
    sys.path.insert(0, str(PLUGIN / "skills/reel-captions/scripts"))
    import captions
    face = (0.41, 0.146, 0.253, 0.692)
    for you in ("front", "below"):
        head = compose.you_place(you, face)["head"]
        for name, spec in captions.STYLES.items():
            top = placer.SAFE[3] - captions.band_h(spec)
            ck(f"{you}: {name} captions fit under the chin", head[3] + placer.CAPTION_PAD <= top, (head[3], top))


def fill(tmp):
    """A still used behind the user fills the frame: cover when little is lost, else a blurred copy, never black."""
    import runtime as rt
    spec = importlib.util.spec_from_file_location("broll_ingest", PLUGIN / "skills/reel-broll/scripts/broll_ingest.py")
    ingest = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ingest)
    ffmpeg = str(rt.tool("ffmpeg"))
    run = lambda *a: subprocess.run([ffmpeg, "-v", "error", "-y", *a], capture_output=True, check=True,
                                    env=rt.python_env()).stdout
    r = tmp / "fill"
    (r / "work").mkdir(parents=True)
    (r / "broll").mkdir()
    run("-f", "lavfi", "-i", "color=c=gray:s=320x568:d=1:r=30", "-pix_fmt", "yuv420p", str(r / "RAW.mp4"))
    (r / "work/probe.json").write_text(json.dumps({"input": "RAW.mp4"}), encoding="utf-8")
    (r / "work/cuts.json").write_text(json.dumps({"fps": 30, "speed": 1.0, "segments": [
        {"src_in_f": 0, "src_out_f": 30, "out_in_f": 0, "out_out_f": 30}]}), encoding="utf-8")
    for name, shape, color in (("square", "900x900", "c86432"), ("wide", "1600x900", "3264c8"),
                               ("tall", "900x1200", "64c832"), ("phone", "1080x1900", "c8c832")):
        run("-f", "lavfi", "-i", f"color=c=0x{color}:s={shape}", "-frames:v", "1", str(r / f"broll/{name}.png"))
    ingest.ingest(r)
    for name, shape in (("square", "fill"), ("wide", "fill"), ("tall", "cover"), ("phone", "cover")):
        clip = r / f"broll/ingested/{name}.mp4"
        gray = run("-i", str(clip), "-frames:v", "1", "-vf", "scale=108:192,format=gray", "-f", "rawvideo", "-")
        edges = gray[:108] + gray[-108:] + gray[::108] + gray[107::108]
        ck(f"{name} photo: no black bars", len(gray) == 108 * 192 and min(edges) > 40, min(edges, default=None))
        ck(f"{name} photo: the ingest says how it was fitted", any(
            c.get("name") == f"{name}.png" and c.get("framing") == shape
            for c in json.loads((r / "broll/clips.json").read_text(encoding="utf-8"))["clips"]))
    ck("a wide clip behind the user is filled, not cropped to a sliver",
       compose.back_fit(dict(beat(you="front", broll=CLIP)), (1920, 1080)) == "blur-fill")
    ck("a near tall clip behind the user still covers",
       compose.back_fit(dict(beat(you="front", broll=CLIP)), (1080, 1350)) == "cover")
    ck("a wide clip on a line without you renders as before",
       compose.back_fit(beat(broll=CLIP), (1920, 1080)) == "cover")


def made_by(tmp):
    """A picture or clip another tool made: no Higgsfield job, the file's own hash stands for the request."""
    import hashlib
    import runtime as rt
    script = PLUGIN / "skills/reel-broll/scripts/broll_ingest.py"
    r = tmp / "made"
    (r / "work").mkdir(parents=True)
    ffmpeg = str(rt.tool("ffmpeg"))
    run = lambda *a: subprocess.run([ffmpeg, "-v", "error", "-y", *a], check=True, env=rt.python_env())
    run("-f", "lavfi", "-i", "color=c=gray:s=320x568:d=1:r=30", "-pix_fmt", "yuv420p", str(r / "RAW.mp4"))
    (r / "work/probe.json").write_text(json.dumps({"input": "RAW.mp4"}), encoding="utf-8")
    (r / "work/cuts.json").write_text(json.dumps({"fps": 30, "speed": 1.0, "segments": [
        {"src_in_f": 0, "src_out_f": 30, "out_in_f": 0, "out_out_f": 30}]}), encoding="utf-8")
    picture = tmp / "from-another-tool.png"
    run("-f", "lavfi", "-i", "color=c=0x6a4a8a:s=1080x1920", "-frames:v", "1", str(picture))
    py = lambda *a: subprocess.run([sys.executable, "-X", "utf8", "-I", str(script), str(r), *a],
                                   capture_output=True, text=True, encoding="utf-8", timeout=600)
    done = py("--ai", str(picture), "--made-by", "midjourney")
    sha = hashlib.sha256(picture.read_bytes()).hexdigest()
    ck("another tool's picture is added with no job or request", done.returncode == 0, done.stdout + done.stderr)
    rows = footage_check.rows(r)
    ai = [x for x in rows if x["origin"] == "ai"]
    ck("its rows say AI, name the tool and carry an id from the file",
       len(ai) == 2 and {x["licence"] for x in ai} == {"ai: midjourney"}
       and {x.get("job_id") for x in ai} == {f"midjourney-{sha[:12]}"}, rows)
    ck("the file's hash names the prepared clip", (r / f"broll/ingested/ai-{sha}.mp4").is_file())
    again = py("--reuse", str(picture))
    ck("the same file is reused", again.returncode == 0 and "reuse:" in again.stdout, again.stdout + again.stderr)
    both = py("--ai", str(picture), "--made-by", "midjourney", "--job-id", "x")
    ck("a job id and a made-by tool together are refused", both.returncode == 1, both.stdout)
    bare = py("--ai", str(picture), "--made-by", " ")
    ck("an empty tool name is refused", bare.returncode == 1, bare.stdout)
    # Put in the broll folder and scanned first, it is listed as their own: adding it as AI must not leave it so.
    other = r / "broll/handed-over.png"
    other.parent.mkdir(exist_ok=True)
    run("-f", "lavfi", "-i", "color=c=0x228866:s=1080x1920", "-frames:v", "1", str(other))
    py()
    late = py("--ai", str(other), "--made-by", "midjourney")
    ck("a file already listed as theirs is refused in plain words", late.returncode == 1
       and "already listed as their own" in late.stdout, late.stdout + late.stderr)

    # Some AI tools leave a lighter strip along a picture's edge: the outermost 1% of an AI picture is never shown,
    # in its clip or in a graphic's picture slot. A user's own picture keeps every pixel.
    from PIL import Image
    edged = "color=c=0x224466:s=1080x1920,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=10"
    strip = tmp / "with-a-strip.png"
    run("-f", "lavfi", "-i", edged, "-frames:v", "1", str(strip))
    run("-f", "lavfi", "-i", edged.replace("224466", "662244"), "-frames:v", "1", str(r / "broll/own-edged.png"))
    py("--ai", str(strip), "--made-by", "midjourney")
    py()

    def rim(path):
        """The darkest of the four edges' middle pixels, of a picture or a clip's first frame."""
        png = tmp / "rim.png"
        run("-i", str(path), "-frames:v", "1", str(png))
        with Image.open(png) as im:
            g = im.convert("L")
            w, h = g.size
            return [g.getpixel(at) for at in ((w // 2, 0), (w // 2, h - 1), (0, h // 2), (w - 1, h // 2))]

    listed = {c["name"]: c for c in json.loads((r / "broll/clips.json").read_text(encoding="utf-8"))["clips"]}
    made, mine = listed["with-a-strip.png"], listed["own-edged.png"]
    ck("an AI picture's clip never shows its outermost edge", max(rim(r / made["src"])) < 128, rim(r / made["src"]))
    ck("nor does the AI picture itself, placed in a graphic", max(rim(r / made["picture"])) < 128,
       rim(r / made["picture"]))
    ck("a user's own picture is not trimmed", min(rim(r / mine["src"])) > 200 and min(rim(r / mine["picture"])) > 200,
       (rim(r / mine["src"]), rim(r / mine["picture"])))


def proof(tmp):
    """An AI picture is never proof: not in a before and after, not with a review (nor a number)."""
    r = tmp / "proof"
    (r / "broll/ingested").mkdir(parents=True)
    (r / "work").mkdir()
    for name, origin in (("ai.mp4", "ai"), ("own.mp4", "own"), ("ai.png", "ai"), ("own.png", "own")):
        (r / "broll/ingested" / name).write_bytes(name.encode())
        footage_check.add(r, r / "broll/ingested" / name, role="broll", origin=origin, licence=origin,
                          job_id="job-1" if origin == "ai" else None)
    ids = {Path(x["path"]).name: x["id"] for x in footage_check.rows(r)}
    clip = lambda name: {"src": "broll/ingested/" + name, "in": 0, "out": 30, "fit": "cover", "ledger_id": ids[name]}
    line = lambda sid=None, broll=None, **params: beat(start_f=90, end_f=120, broll=broll,
                                                        scene=sid and {"id": sid, "slots": {}, "params": params})
    needs = lambda need: (r / "work/auto-pick.json").write_text(
        json.dumps({"beats": [{"beat_id": "b_001", "need": need}]}), encoding="utf-8")

    def blocked(b):
        real, compose.fpsmod.frame_count = compose.fpsmod.frame_count, lambda *a: 30
        try:
            compose.broll_plan({"reel_dir": r, "rate": 30, "total": 300, "cut_frames": [], "beats": [b]})
            return ""
        except compose.Stop as e:
            return str(e)
        finally:
            compose.fpsmod.frame_count = real

    pairs, review = "A before and after has to be your real photos", "A review has to be your real pictures"
    ck("an AI clip under a before and after is blocked", pairs in blocked(line("split-reveal", clip("ai.mp4"))))
    ck("an AI clip under a review card is blocked", review in blocked(line("review-card", clip("ai.mp4"))))
    ck("an AI clip on an ordinary line is fine", blocked(line(broll=clip("ai.mp4"))) == "")
    needs("before-after")
    ck("an AI clip on a line planned as before and after is blocked", pairs in blocked(line(broll=clip("ai.mp4"))))
    ck("your own clip there is fine", blocked(line(broll=clip("own.mp4"))) == "")
    needs("review")
    ck("an AI clip on a line planned as a review is blocked", review in blocked(line(broll=clip("ai.mp4"))))
    (r / "work/auto-pick.json").unlink()
    two = lambda name: line("split-reveal", before="broll/ingested/own.png", after="broll/ingested/" + name)
    said = compose.ai_picture_problems([two("ai.png")], r)
    ck("an AI picture inside a before and after is blocked", said and pairs in said[0], said)
    ck("two of your own pictures are fine", compose.ai_picture_problems([two("own.png")], r) == [])
    needs("review")
    said = compose.ai_picture_problems([line("photo-stack", photo1="broll/ingested/ai.png")], r)
    ck("an AI picture in any graphic on a review line is blocked", said and review in said[0], said)
    (r / "work/auto-pick.json").unlink()

    number = "A line with a number needs your real pictures"
    says = lambda text, **k: dict(line(**k), speech_anchor={"text": text, "w0": 0, "w1": len(text.split()) - 1})  # noqa: E731
    for text in ("We serve 12 towns.", "It costs $49.", "Sales went up 38 percent.", "We are in 2000 homes."):
        ck(f"an AI clip behind a said number is blocked: {text}", number in blocked(says(text, broll=clip("ai.mp4"))),
           blocked(says(text, broll=clip("ai.mp4"))))
    said = compose.ai_picture_problems([says("We serve 12 towns.", sid="glow-word", image="x")], r)
    said = compose.ai_picture_problems([says("It costs $49.", sid="photo-stack", photo1="broll/ingested/ai.png")], r)
    ck("an AI picture in a graphic on a said number is blocked", said and number in said[0], said)
    for text in ("One thing before we start.", "Give me a second.", "Just the two of us.", "We opened in 2019.",
                 "Back in 2019, we had one van.", "We answer 24/7.", "Our 1st shop."):
        ck(f"an ordinary line keeps its AI clip: {text}", blocked(says(text, broll=clip("ai.mp4"))) == "",
           blocked(says(text, broll=clip("ai.mp4"))))
    for text in ("Sales went up forty percent.", "It costs two hundred dollars.", "Save five bucks today.",
                 "You get ten times more calls.", "We took fifty bookings.", "We have a hundred clients.",
                 "Twenty-five families trust us.", "Thousands of people ask.", "We made a million dollars.",
                 "We are one hundred percent sold out of forty seats.", "A hundred percent of clients come back.",
                 "We refund a hundred percent.", "You get one hundred percent back.",
                 "Yes, a hundred percent of clients come back.", "Yes, a hundred percent refund."):
        ck(f"a spelled-out number keeps AI off: {text}", number in blocked(says(text, broll=clip("ai.mp4"))),
           blocked(says(text, broll=clip("ai.mp4"))))
    for text in ("That's the one thing.", "It's just two of us.", "Wait a second.", "I have a million things to do.",
                 "Our first client.", "Most are in their twenties.", "Forget the nine to five.", "Thanks a million.",
                 "I'm one hundred percent sure.", "I've said it a thousand times.", "We're open twenty four seven.",
                 "We started in nineteen ninety.", "Since twenty fifteen we bake here.", "It's one time only.",
                 "In 2020 things changed.", "In 2024 customers started calling.", "Since 2019 friends have asked me.",
                 "In 2022 leads dried up.", "In 2020 sales doubled.", "I agree a hundred percent.",
                 "A hundred percent, we do that.", "Yes, one hundred percent.", "We are a hundred percent behind you."):
        ck(f"an incidental number word keeps the AI clip: {text}", blocked(says(text, broll=clip("ai.mp4"))) == "",
           blocked(says(text, broll=clip("ai.mp4"))))
    ck("your own clip behind a number is fine", blocked(says("We serve 12 towns.", broll=clip("own.mp4"))) == "")
    (r / "work/line-jobs.json").write_text(json.dumps({"b_001": {"need": "review"}}), encoding="utf-8")
    ck("a review Claude marked after the picks is checked as one", review in blocked(line(broll=clip("ai.mp4"))))
    (r / "work/line-jobs.json").unlink()

    # The board keeps the same rule in its own words: the two must agree.
    import runtime as rt
    board = (SCRIPTS.parent / "boards/beat-map/index.html").read_text(encoding="utf-8")
    start = board.find("const NOT_A_CLAIM")
    js = board[start:board.find("\n", board.find("const saysNumber", start))] if start >= 0 else ""
    cases = ["We serve 12 towns.", "It costs $49.", "In 2019 sales doubled.", "One thing before we start.",
             "Just the two of us.", "We opened in 2019.", "Back in 2019, we had one van.", "We answer 24/7.",
             "Our 1st shop.", "Since 2020 this has been true.", "A 3D printer.", "Summer 2024 is booked.",
             "Forty percent off.", "Two hundred dollars.", "Ten times more.", "Fifty bookings.", "A hundred clients.",
             "Thousands of people.", "One thing.", "Two of us.", "A second.", "A million things to do.", "First.",
             "Their twenties.", "Nine to five.", "Thanks a million.", "One hundred percent sure.",
             "A thousand times.", "A hundred times more.", "Twenty four seven.", "In nineteen ninety.",
             "In twenty five minutes.", "Two hundred percent growth.",
             "A hundred percent of clients.",
             "We refund a hundred percent.", "I agree a hundred percent.", "A hundred percent, we do that.", "Agreed, one hundred percent.",
             "Yes, one hundred percent.", "Is it worth it? A hundred percent.", "A hundred percent behind you.",
             "Yes, a hundred percent refund.", "In 2020 things changed.", "In 2024 customers called.", "We are in 2000 homes.", "Since 2019 friends ask."]
    got = subprocess.run([str(rt.tool("node")), "-e", js + f"\nconsole.log(JSON.stringify({json.dumps(cases)}.map(saysNumber)))"],
                         capture_output=True, text=True).stdout if js else ""
    want = [compose.says_number(t) for t in cases] if hasattr(compose, "says_number") else None
    ck("the board and the render agree on what a number is", bool(got) and json.loads(got) == want, (got, want))


def private(tmp):
    """A private area hidden for part of a still's clip stays hidden on the picture; nothing outside the reel is read."""
    import broll_mask
    import runtime as rt
    from PIL import Image
    r = tmp / "private"
    (r / "broll/ingested").mkdir(parents=True)
    ffmpeg = str(rt.tool("ffmpeg"))
    png, still = r / "broll/shot.png", r / "broll/ingested/shot.mp4"
    Image.new("RGB", (1080, 1920), "white").save(png)
    subprocess.run([ffmpeg, "-v", "error", "-y", "-loop", "1", "-i", str(png), "-frames:v", "60", "-r", "30",
                    "-pix_fmt", "yuv420p", str(still)], check=True)
    footage_check.add(r, png, role="broll", origin="own", licence="own")
    row = footage_check.rows(r)[-1]
    listed = lambda src, **k: (r / "broll/clips.json").write_text(json.dumps({"clips": [  # noqa: E731
        dict({"ledger_id": "f09", "picture_id": row["id"], "src": src, "framing": "cover"}, **k)]}), encoding="utf-8")
    listed("broll/ingested/shot.mp4")
    (r / "beat-map.state.json").write_text(json.dumps({"broll_masks": {"f09": [
        {"x": .25, "y": .25, "w": .5, "h": .1, "kind": "fill", "from": 1, "to": 2}]}}), encoding="utf-8")
    shown = compose.picture_source(r, png, row)
    with Image.open(shown) as im:
        pixel = im.convert("L").getpixel((im.width // 2, round(im.height * .3)))
    ck("an area hidden from one second on is hidden on the picture from the start", pixel < 40, pixel)

    outside = tmp / "outside.mp4"
    outside.write_bytes(still.read_bytes())
    for src in ("../outside.mp4", str(outside)):
        listed(src)
        try:
            compose.picture_source(r, png, row)
            ck(f"a clip outside the reel is never read: {src[:14]}", False, "it was read")
        except compose.Stop:
            ck(f"a clip outside the reel is never read: {src[:14]}", True)
    seen, real = [], compose.cutout.frame_size
    compose.cutout.frame_size = lambda p: seen.append(Path(p).resolve()) or real(p)
    try:
        listed("broll/ingested/shot.mp4", ledger_id="f01", framing="fill", picture="../outside.mp4")
        compose.focus_move(r, {"you": "front", "broll": dict(CLIP, focus="bottom")})
    finally:
        compose.cutout.frame_size = real
    ck("nor measured for the move behind you", outside.resolve() not in seen, seen)


def focus(tmp):
    """The photo behind a front speaker slides and grows so its subject rests above the head."""
    import runtime as rt
    r = tmp / "focus"
    (r / "broll/ingested").mkdir(parents=True)
    ffmpeg = str(rt.tool("ffmpeg"))
    for name, shape in (("tall", "1080x1920"), ("wide", "1600x900")):
        for out in (f"broll/{name}.png", f"broll/ingested/{name}.mp4"):
            size = shape if out.endswith("png") else "1080x1920"
            subprocess.run([ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=gray:s={size}", "-frames:v", "1",
                            "-pix_fmt", "yuv420p", str(r / out)], check=True, env=rt.python_env())
    (r / "broll/clips.json").write_text(json.dumps({"fps": 30, "clips": [
        {"ledger_id": "f01", "framing": "cover", "picture": "broll/tall.png"},
        {"ledger_id": "f02", "framing": "fill", "picture": "broll/wide.png"}]}), encoding="utf-8")
    clip = lambda name, ident, **k: dict(src=f"broll/ingested/{name}.mp4", **{"in": 0, "out": 30},
                                         fit="cover", ledger_id=ident, **k)
    line = lambda where, name="tall", ident="f01", you="front": beat(you=you, broll=clip(
        name, ident, **({"focus": where} if where else {})))
    ok = lambda b: beat_schema.beat_problems(b)
    ck("focus is top, middle or bottom", ok(line("middle")) == [] and ok(line("bottom")) == []
       and has(ok(line("left")), "focus"), (ok(line("middle")), ok(line("left"))))
    move = lambda b: compose.focus_move(r, b)
    ck("no focus, or a subject already above the head, renders as before",
       move(line(None)) is None and move(line("top")) is None and move(line("middle", you="box")) is None)
    for where, zoom, shift in (("middle", 1, -576), ("bottom", 1.5, -1680)):
        ck(f"a {where} subject moves up to rest above the head", move(line(where)) == (zoom, shift), move(line(where)))
    zoom, shift = move(line("middle"))  # a subject filling the picture's middle half starts 30% down
    ck("a middle subject is never pushed partly off the top", .3 * 1920 * zoom + shift >= 0, (zoom, shift))
    got = move(line("middle", "wide", "f02"))
    ck("a wide photo is moved whole, never zoomed", got == (1, -510), got)
    face = (0.41, 0.146, 0.253, 0.692)

    def page(b):
        inp = dict(rate=30, total=60, beats=[dict(b, start_f=0, end_f=60)], under=[], hook_f=0, hooks=[],
                   captions=None, reel_dir=r, track={"keys": [], "tweens": [], "style": {}},
                   you={"b_001": {"name": "you-0", "media_start_f": 0, "place": compose.you_place("front", face)}})
        return compose.main_html(inp, 1080, 1920, [], layers="overlay")

    moved, plain = page(line("middle")), page(line(None))
    ck("the page moves that photo over a soft copy of itself",
       "translate(0px, -576px) scale(1)" in moved and "-back.mp4" in moved, moved[-1500:])
    ck("without focus the page has no move and no copy", "translate(0px" not in plain and "-back.mp4" not in plain)
    low = page(line("bottom"))
    ck("where the photo ends early it fades out, with no hard edge",
       "calc(100% - 200px)" in low and "calc(100% - 200px)" not in plain)


def recut(tmp):
    """A face file from another cut, even a newer one, is measured again: never a crash, never "no face"."""
    import auto_pick
    r = tmp / "recut"
    (r / "work").mkdir(parents=True)
    master = r / "work/master.mp4"
    master.write_bytes(b"x")
    face = lambda f: (r / "work/anchors.json").write_text(json.dumps({"segments": [{"seg": 0, "samples": [
        {"f": f, "x": .5, "y": .2}]}]}), encoding="utf-8")
    face(900)  # a sample outside the new cut's only segment
    ran, real = [], auto_pick.subprocess.run
    auto_pick.subprocess.run = lambda cmd, **k: (ran.append(cmd), face(10))
    try:
        got = auto_pick.find_face({"reel": r, "master": master, "segs": [(0, 90)]})
    finally:
        auto_pick.subprocess.run = real
    ck("a face file from another cut is measured again", len(ran) == 1 and got and got[0][0][0] == 10, (ran, got))


def on_you(tmp):
    """A small look laid straight on the speaker is told so, and then stays compact and moves as one piece."""
    declared = {"on_you": {"type": "boolean", "default": False}}
    scene = {"id": "stamp", "slots": {}, "params": {"back": "clear"}}
    for name, extra, want in (("on the speaker", {}, True), ("over footage", {"broll": CLIP}, False),
                              ("with you placed", {"you": "hidden", "broll": CLIP}, False)):
        got = compose.on_speaker(dict(beat(scene=scene), **extra), declared)
        ck(f"{name}: told it sits on the speaker = {want}", got["scene"]["params"].get("on_you", False) is want, got)
    ck("a look without the setting is left alone", compose.on_speaker(beat(scene=scene), {})["scene"] == scene)
    word = {"id": "big-word", "slots": {"word": "Time"}, "params": {"back": "clear", "spot": "low"}}
    spots = {"spot": {"type": "string", "default": "head"}}
    for you, want in (("front", "head"), ("box", "head"), ("hidden", "low")):
        got = compose.on_speaker(dict(beat(scene=word), you=you, broll=CLIP), spots)
        ck(f"a word set low, with you {you}: it stands at {want}", got["scene"]["params"]["spot"] == want, got)
    for sid in ("stamp", "ring-point", "price-tag", "drop-callout"):
        spec = json.loads((PLUGIN / "scenes" / sid / "scene.json").read_text(encoding="utf-8"))
        ck(f"{sid} takes the setting", spec["params"].get("on_you") and spec["params"]["on_you"]["default"] is False)


def light(tmp):
    """A strong red light on the speaker is eased on their skin, a normally lit face is left alone."""
    import numpy as np
    face = lambda rgb: cutout.skin_strength(np.tile(np.array(rgb, dtype=np.uint8), (30, 30, 1)))  # noqa: E731
    for name, rgb in (("light skin", (225, 170, 140)), ("tan skin", (170, 118, 92)), ("dark skin", (112, 74, 52)),
                      ("deep skin", (72, 47, 36))):
        ck(f"normal light, {name}: left alone", face(rgb) == 0, face(rgb))
    for name, rgb in (("light skin", (205, 92, 84)), ("tan skin", (150, 57, 46)), ("dark skin", (100, 36, 29))):
        ck(f"red light, {name}: full correction", face(rgb) == 1, face(rgb))
    ck("no skin to measure: left alone", face((60, 110, 200)) == 0)
    after = lambda rgb, s=1.0: cutout.relight(np.array(rgb, dtype=float), s)  # noqa: E731
    got = after((150, 57, 46))
    ck("the approved correction on cast skin", np.allclose(got, (142.5, 72.81, 51.2), atol=0.5), str(got))
    ck("blue shirt and grey untouched", np.allclose(after((110, 140, 190)), (110, 140, 190))
       and np.allclose(after((128, 128, 128)), (128, 128, 128)))
    red, lips = after((195, 30, 40)), after((150, 55, 66))
    ck("a red shirt stays red and lips keep their colour", red[0] - max(red[1:]) > 100 and lips[0] - lips[1] > 60,
       str((red, lips)))
    ck("no strength, no change", np.allclose(after((150, 57, 46), 0), (150, 57, 46)))
    ck("the reel's off switch", cutout.light_on(tmp) and not (
        (tmp / "light.json").write_text('{"fix": "off"}', encoding="utf-8") and cutout.light_on(tmp)))
    alpha = np.array([0.0, 0.15, 0.55, 0.95, 1.0])
    soft = cutout.tighten(alpha)
    ck("the matte's faint outer haze is pulled in, the solid cutout is not",
       soft[0] == 0 and soft[1] == 0 and soft[2] < 0.55 and soft[3] == 0.95 and soft[4] == 1.0, str(soft))


def light_paths(tmp):
    """The light correction loads from any folder name, with the real ffmpeg; a measure that fails says so."""
    import contextlib
    import io
    import subprocess
    from unittest.mock import patch
    for name in ("Joe's Reels", "a [new], one; O'Brien"):
        folder = tmp / name
        vf = "scale=in_color_matrix=bt709:in_range=tv," + cutout.light_filter(1.0, folder)
        got = subprocess.run([str(cutout.runtime.tool("ffmpeg")), "-v", "error", "-nostdin", "-f", "lavfi", "-i",
                              "color=c=0x963930:s=64x64:d=0.1,format=rgba", "-vf", vf, "-frames:v", "1",
                              "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=60)
        ck(f"light correction loads from a folder called {name}", got.returncode == 0 and got.stdout[1:2] > bytes([64]),
           got.stderr.decode("utf-8", "replace")[-300:])
    with patch.object(cutout, "frame_size", lambda v: (640, 360)), patch.object(cutout.fps, "probe_fps", lambda v: "30"), \
            contextlib.redirect_stdout(io.StringIO()) as said:
        got = cutout.line_light(tmp / "missing.mp4", 0, 30, (.5, .2, .3, 1.0))
    ck("a light measure that fails is said, not taken as normal light", got == 0 and "light" in said.getvalue(),
       (got, said.getvalue()))


    def no_torch():
        raise AssertionError("torch was loaded")
    try:
        with patch.object(cutout, "torch_ready", no_torch):
            said = cutout.estimate(3000)
    except AssertionError as error:
        said = str(error)
    ck("guessing how long a cutout takes loads no heavy library", said.startswith("about "), said)


def lands(tmp):
    """A graphic whose words aren't all said still lands early enough to be read."""
    import auto_pick
    spec = json.loads((PLUGIN / "scenes/stamp/scene.json").read_text(encoding="utf-8"))
    said = "not just copy and pasting crap".split()
    R = {"rate": 30, "items": {i: {"start": .1 + .2 * i, "end": .2 + .2 * i} for i in range(len(said))}}
    line = {"text": " ".join(said), "tokens": said, "w0": 0, "beat": beat(start_f=0, end_f=48), "word": "Not this",
            "card": None, "given": [], "idea_slots": {}, "marks": {}}
    t1 = lambda word: auto_pick._auto_fill(R, {"scene": "stamp"}, dict(line, word=word), line["beat"],  # noqa: E731
                                           spec)[0][0]["params"].get("t1")
    ck("part of the words said: it lands on the first of them", t1("Not this") == .1, t1("Not this"))
    ck("none of the words said: it still lands early", t1("Never") is not None and t1("Never") <= .6, t1("Never"))
    ck("all said: on the word, as before", t1("crap") == 1.1, t1("crap"))


def drift(tmp):
    """A still picture pushes in slowly; a real clip is left as filmed. It only ever grows, so no edge shows."""
    r = tmp / "drift"
    (r / "broll").mkdir(parents=True)
    (r / "broll/clips.json").write_text(json.dumps({"clips": [{"ledger_id": "f01", "still": True},
                                                             {"ledger_id": "f02"}]}), encoding="utf-8")
    lines = [beat(broll=CLIP), beat(id="b_002", start_f=60, end_f=90, broll=dict(CLIP, ledger_id="f02")),
             beat(id="b_003", start_f=90, end_f=150, broll=dict(CLIP, place="card"))]
    inp = {"rate": 30, "total": 150, "reel_dir": r, "beats": lines, "under": [], "hook_f": 0, "hook_text": None,
           "hooks": [], "captions": None, "track": {"keys": [], "tweens": [], "style": {}}, "cut_frames": []}
    page = compose.main_html(inp, 1080, 1920, [])
    ck("a still picture drifts in", 'tl.fromTo("#drift-0", { scale: 1 }, { scale: 1.' in page)
    ck("a still picture on a card drifts inside its frame", 'tl.fromTo("#drift-2"' in page)
    ck("a filmed clip does not", "drift-1" not in page)


def desk_light(tmp):
    """With a cutout eased, every shot of the speaker as filmed gets the same correction, at one strength."""
    import numpy as np
    from unittest.mock import patch
    import auto_pick
    r = reel(tmp / "desk")
    lines = [beat(id="a", start_f=0, end_f=10, you="front", broll=CLIP), beat(id="b", start_f=10, end_f=20),
             beat(id="c", start_f=20, end_f=30, you="box", broll=CLIP),
             beat(id="d", start_f=30, end_f=40, you="hidden", broll=CLIP),
             beat(id="e", start_f=40, end_f=50, you="below", broll=CLIP)]
    strength = lambda got: patch.object(cutout, "line_light", lambda m, a, z, face: got.get(a, 0.0))  # noqa: E731
    with strength({0: 0.4, 10: 1.0, 20: 0.9, 30: 1.0, 40: 0.0}):
        ck("one strength: the middle of the cutout lines that need it", compose.reel_light(r, "m", lines) == 0.9,
           compose.reel_light(r, "m", lines))
        ck("no line cuts you out: left as filmed", compose.reel_light(r, "m", [lines[1], lines[3]]) == 0)
        (r / "light.json").write_text('{"fix": "off"}', encoding="utf-8")
        ck("the off switch turns the whole reel's correction off", compose.reel_light(r, "m", lines) == 0)
        (r / "light.json").unlink()
    with strength({}):
        ck("ordinary light: left as filmed", compose.reel_light(r, "m", lines) == 0)

    master = r / "work/renders/master-100x.mp4"  # left half cast skin, right half a blue shirt
    ff = str(cutout.runtime.tool("ffmpeg"))
    subprocess.run([ff, "-v", "error", "-f", "lavfi", "-i", "color=c=0x963930:s=320x320:d=1:r=30,format=rgb24,"
                    "drawbox=x=160:w=160:h=320:color=0x6e8cbe:t=fill", "-vf", cutout.BT709_VF + ",format=yuv420p",
                    *cutout.TAGS, str(master)], check=True, timeout=120)
    was = master.read_bytes()
    ck("no strength: the camera picture is the cut itself", cutout.relit_camera(master, 0) == master)
    fixed = cutout.relit_camera(master, 1.0)
    px = lambda f: np.frombuffer(subprocess.run(  # noqa: E731
        [ff, "-v", "error", "-i", str(f), "-vf", "scale=in_color_matrix=bt709:in_range=tv", "-frames:v", "1",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True, timeout=120).stdout,
        np.uint8).reshape(320, 320, 3).astype(float)
    a, b = px(master), px(fixed)
    want = cutout.relight(a[160, 40], 1.0)
    ck("the camera picture gets the cutout's correction", np.allclose(b[160, 40], want, atol=4), (b[160, 40], want))
    ck("and nothing but skin colours moves", np.allclose(b[160, 280], a[160, 280], atol=3), (a[160, 280], b[160, 280]))
    ck("same length, the saved cut untouched, kept apart from the cuts",
       fixed != master and cutout.fps.frame_count(fixed) == 30 and master.read_bytes() == was
       and fixed.parent != master.parent, fixed)
    again = fixed.stat().st_mtime_ns
    ck("made once", cutout.relit_camera(master, 1.0) == fixed and fixed.stat().st_mtime_ns == again)
    subprocess.run([ff, "-v", "error", "-i", str(master), "-vf", "null" + auto_pick._eased(1.0, tmp / "lut"),
                    "-frames:v", "1", "-q:v", "3", str(tmp / "face.jpg")], check=True, timeout=120)
    from PIL import Image  # a browser reads a JPEG's colours this way too
    got = np.asarray(Image.open(tmp / "face.jpg").convert("RGB"), float)[160, 40]
    ck("the board's frame reads as the video's colour", np.allclose(got, want, atol=3), (got, want))

    def prepared(light):
        eased, linked = [], {}
        inp = {"master": master, "light": light}
        with patch.object(cutout, "span_files", lambda m, a, z: (Path("cut.mov"), Path("cam.mp4"), 7)), \
                patch.object(cutout, "relit", lambda m, mov, first, a, z, s: eased.append(s) or Path("eased.mov")), \
                patch.object(cutout, "relit_camera", lambda m, s: Path("eased.mp4")), \
                patch.object(compose, "link_or_copy", lambda a, z: linked.__setitem__(z.name, a.name)):
            compose.prepare_you(r, inp, lines, tmp / "proj")
        return eased, linked, inp["you"]["c"]
    eased, linked, box = prepared(0.9)
    ck("every cutout is eased at the reel's one strength", eased == [0.9] * 3, eased)
    ck("the box's window shows the corrected camera picture, on the line's own frames",
       linked.get("you-c-1-room.mp4") == "eased.mp4" and box["room_start_f"] == 20, (linked, box))
    eased, linked, box = prepared(0.0)
    ck("no correction: the cutout and the window are as before",
       eased == [] and linked.get("you-c-1-room.mp4") == "cam.mp4" and box["room_start_f"] == 7, (eased, linked, box))

    def still(**R):
        cand = {"beat": beat(), "frame": 40, "hooks": [], "captions": {}, "track": {}, "camera": None}
        with patch.object(auto_pick.compose, "main_html", lambda *a: '<video src="media/aroll.mp4"></video>'):
            return auto_pick.page_for(dict({"reel": r, "stamp": "s", "rate": 30, "total": 90, "segs": [(0, 90)]}, **R),
                                      {}, cand)
    plain, eased_ = still(), still(reel_light=0.9)
    ck("a desk still of a corrected reel is drawn from the corrected picture",
       list(eased_[1].values()) == [("face", 40, 0.9)] and eased_[0] != plain[0], eased_[1])
    ck("a desk still of any other reel is the same as before",
       list(plain[1]) == [f"face-40-{auto_pick._sha('s')}.jpg"], plain[1])
    def frames_picked(n):  # a long reel asks for hundreds of frames at once
        got = subprocess.run([ff, "-v", "error", "-f", "lavfi", "-i", "color=s=16x16:d=10:r=30", "-vf",
                              "select='" + auto_pick._picked(list(range(n))) + "'", "-f", "framecrc", "-"],
                             capture_output=True, text=True, timeout=120)
        return sum(not line.startswith("#") for line in got.stdout.splitlines()), got.stderr[-200:]
    ck("a long reel's pictures can all be asked for at once", frames_picked(240)[0] == 240, frames_picked(240))


def light_failures(tmp):
    """A failing light correction says something plain, never crashes, and leaves nothing half made behind."""
    import contextlib
    import io
    import subprocess
    from unittest.mock import patch
    face = (.5, .2, .3, 1.0)

    def measure(**broken):
        with contextlib.redirect_stdout(io.StringIO()) as said:
            try:
                with patch.multiple(cutout, **broken) if broken else contextlib.nullcontext():
                    return cutout.line_light(tmp / "missing.mp4", 0, 30, face), said.getvalue()
            except Exception as error:  # noqa: BLE001
                return type(error).__name__, str(error)

    def slow(*a, **k):
        raise subprocess.TimeoutExpired("ffmpeg", 600)
    for name, broken in (("a video that can't be read", {}), ("a measure that takes too long", {"frame_size": slow})):
        got, said = measure(**broken)
        ck(f"light: {name} is said, never a crash", got == 0 and "light" in said, (got, said))
    home = tmp / "cubes" / "work" / "renders"
    home.mkdir(parents=True)
    master = home / "master-100x.mp4"
    master.write_bytes(b"not a video")
    with patch.object(cutout.fps, "frame_count", lambda p: 30), contextlib.redirect_stdout(io.StringIO()):
        try:
            cutout.relit_camera(master, 1.0)
            said = ""
        except cutout.CutoutError as error:
            said = str(error)
    ck("light: a correction that fails says what it was and how to go on", "light on your face" in said
       and "as filmed" in said and "ffmpeg" not in said.split("(")[0], said)

    def broken_render(*a, **k):
        raise cutout.CutoutError(said or "x")
    with patch.object(compose, "render", broken_render), contextlib.redirect_stdout(io.StringIO()) as out_:
        try:
            code = compose.main(["preview", "--reel-dir", str(tmp)])
        except Exception as error:  # noqa: BLE001
            code = type(error).__name__
    ck("light: the video step ends on that plain line, not a crash", code == 1 and (said or "x") in out_.getvalue(),
       (code, out_.getvalue()))
    spans = home.parent / "matte" / "spans"
    spans.mkdir(parents=True, exist_ok=True)
    (spans / "light-100.cube").write_text("LUT", encoding="utf-8")
    (spans / "oldcut-0-9.mov").write_bytes(b"x")
    with patch.object(cutout.fps, "probe_fps", lambda p: "30"), patch.object(cutout.fps, "frame_count", lambda p: 9), \
            patch.object(cutout, "ffmpeg", lambda args, *a: Path(args[-1]).write_bytes(b"x")), \
            patch.object(cutout, "cutout", lambda *a, **k: None), contextlib.redirect_stdout(io.StringIO()):
        cutout.cut_spans(master, [(0, 9)])
    ck("light: a new cutout clears the old cut's pieces but keeps the colour table",
       (spans / "light-100.cube").is_file() and not (spans / "oldcut-0-9.mov").is_file(),
       [p.name for p in spans.iterdir()])
    half = tmp / "half"

    def stopped(path, text, *a, **k):
        path.write_bytes(text[:20].encode())
        raise OSError("disk full")
    with patch.object(Path, "write_text", stopped):
        try:
            cutout.light_filter(1.0, half)
        except OSError:
            pass
    ck("light: a half written colour table is never used", not (half / "light-100.cube").is_file())


def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for test in (lambda: schema(), lambda: geometry(tmp), lambda: rules(tmp), lambda: covers(tmp),
                     lambda: placing(tmp), lambda: whole_frame(tmp), lambda: pictures(tmp), lambda: cache(tmp), lambda: skip(tmp), lambda: looks(tmp), lambda: size(tmp), lambda: fill(tmp), lambda: captions_fit(tmp),
                     lambda: made_by(tmp), lambda: proof(tmp), lambda: private(tmp), lambda: focus(tmp), lambda: recut(tmp), lambda: on_you(tmp), lambda: light(tmp), lambda: lands(tmp), lambda: drift(tmp), lambda: light_paths(tmp), lambda: desk_light(tmp), lambda: light_failures(tmp)):
            try:
                test()
            except Exception as e:  # a missing function fails its group, not the whole run
                ck(f"group crashed: {type(e).__name__}: {e}", False)
    print(f"{len(fails)} failed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
