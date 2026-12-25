#!/usr/bin/env python3
"""A recut must not leave the Beat Map on the old cut's word times. usage: <editor python> -X utf8 -I tests/editor/stale_words_test.py"""
import contextlib, io, json, sys, tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
for d in ("reel-canvas-build/scripts", "reel-first-cuts/scripts", "_shared"):
    sys.path.insert(0, str(PLUGIN / "skills" / d))
import make_beat_map as mbm  # noqa: E402
import transcribe_words as tw  # noqa: E402


def cuts(a, b):
    return {"fps": 30, "speed": 1.0, "segments": [{"src_in_f": a, "src_out_f": b, "out_in_f": 0, "out_out_f": b - a}]}


with tempfile.TemporaryDirectory() as tmp:
    reel = Path(tmp) / "videos" / "demo"
    (reel / "work" / "renders").mkdir(parents=True)
    words, cutf = reel / "work" / "edit_map.cut.json", reel / "work" / "cuts.json"
    plan = reel / "work" / "plan.json"
    plan.write_text(json.dumps({"beats": [{"w0": 0, "w1": 0, "layout": "full"}]}), encoding="utf-8")

    def build(extra):
        words.write_text(json.dumps(dict(extra, words=[{"word": "Hi", "start": 0.1, "end": 0.4}])), encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = mbm.main(["--reel-dir", str(reel), "--plan", str(plan)])
        (reel / mbm.OUT_NAME).unlink(missing_ok=True)
        return code, out.getvalue()

    # transcribe_words stamps the cut a rendered master was made from
    cutf.write_text(json.dumps(cuts(0, 120)), encoding="utf-8")
    words.write_text(json.dumps({"duration": 4.0, "words": []}), encoding="utf-8")
    tw.stamp_cut(reel / "work" / "renders" / "master-100x.mp4", words)
    stamped = json.loads(words.read_text(encoding="utf-8"))
    assert stamped.get("cut_sha256"), stamped
    assert build(stamped)[0] == 0
    # same length, other footage: only the fingerprint can tell
    cutf.write_text(json.dumps(cuts(60, 180)), encoding="utf-8")
    code, said = build(stamped)
    assert code == 1 and "older cut" in said, (code, said)
    # a map from before the stamp: the length gives it away; a matching or length-less one still builds
    cutf.write_text(json.dumps(cuts(0, 150)), encoding="utf-8")
    code, said = build({"duration": 4.0})
    assert code == 1 and "older cut" in said, (code, said)
    assert build({"duration": 5.02})[0] == 0 and build({})[0] == 0
    # a raw recording (not a render) is never stamped
    words.write_text(json.dumps({"duration": 5.0, "words": []}), encoding="utf-8")
    tw.stamp_cut(reel / "raw.mp4", words)
    assert "cut_sha256" not in words.read_text(encoding="utf-8")
print("stale_words ok")
