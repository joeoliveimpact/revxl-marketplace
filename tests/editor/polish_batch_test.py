"""EDITSPR-203: lint noise (F23), caption band folders (F2), micro-burst timing (F3), readback name (F6), card text
cut (F18).

Run with the editor's Python and EDITOR_SE_HOME set.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

SKILLS = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills"
for sub in ("_shared", "reel-canvas-build/scripts", "style-decoder/scripts"):
    sys.path.insert(0, str(SKILLS / sub))
import compose  # noqa: E402
import saved_style  # noqa: E402
import styleframes  # noqa: E402
import scene_fill  # noqa: E402

# F18
words = "Claude just quietly dropped this amazing Google feature for the rest of us.".split()
assert scene_fill.phrase_end(words, 0, 5) == 4, "must not end on 'this'"
assert scene_fill.phrase_end("Save this, then try the next one".split(), 0, 4) == 2
# an early comma or full stop must not leave a fragment
for line, fit in (("Okay so, the three things that really matter for your first reel", 8),
                  ("I did. Then everything about how we book clients changed overnight", 8)):
    assert scene_fill.phrase_end(line.split(), 0, fit) == fit, line

# F23
lint = json.dumps(dict(errorCount=0, findings=[
    dict(severity="warning", message="350 lines", code="composition_file_too_large"),
    dict(severity="warning", message="keep me", code="other")]))
with patch.object(compose, "run", lambda *a, **k: (0, lint, "")), patch.object(compose, "kill_warm", lambda: None), \
        patch.object(compose.rt, "hyperframes_cmd", lambda *a: []), patch.object(compose.rt, "hyperframes_env", dict):
    ok, lines = compose.lint_or_stop(Path("."))
assert ok and lines == ["warning: the composition: keep me [other]"], lines

# F6
assert "Decoded style: Joe Lately (from your style decoder)" in saved_style.readback({"style_id": "joe-lately"})

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    video = root / "source.mp4"
    ffmpeg = styleframes.stylespec.tool("ffmpeg")
    # 30 fps, each frame a flat grey that says its own number
    subprocess.run([ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", "color=black:s=720x1280:r=30:d=2,"
                    "geq=lum='N*4':cb=128:cr=128", "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv420p", video], check=True)
    with patch.object(styleframes, "video_of", lambda *a: (str(video), 2.0)), \
            patch.object(styleframes, "src_dir", lambda *a: str(root)):
        styleframes.pass_captions("s", "src-01", 12, 24)
        first = (root / "captions/timebase.json").read_text(encoding="utf-8")
        styleframes.pass_captions("s", "src-01", 66, 82)
        assert (root / "captions/timebase.json").read_text(encoding="utf-8") == first, "the first band was replaced"
        assert (root / "captions_66-82/cap_001.jpg").is_file()

        (root / "measure-request.json").write_text(json.dumps(dict(microbursts=[
            dict(t=0.6, window_s=0.5, fps=12, label="pop")])), encoding="utf-8")
        styleframes.pass_measure("s", "src-01")

    def level(path):
        raw = subprocess.run([ffmpeg, "-v", "error", "-i", path, "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-"],
                             capture_output=True, check=True).stdout
        return raw[0]

    bursts = sorted((root / "frames").glob("mb_pop_*.png"))
    values = [level(p) for p in bursts]
    assert len(values) == 6, values
    # the window opens at 0.5 s (source frame 15); picture k must be the frame at k/12 s, not half a slot later
    subprocess.run([ffmpeg, "-v", "error", "-y", "-i", video, "-vf", "select='eq(n\\,15)+eq(n\\,18)',scale=720:-2",
                    "-vsync", "0", root / "want%d.png"], check=True)
    assert [values[0], values[1]] == [level(root / "want1.png"), level(root / "want2.png")], values
print("polish_batch_test PASS")
