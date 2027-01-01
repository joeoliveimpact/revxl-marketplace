#!/usr/bin/env python3
"""How the person cutout feeds RVM: the size its first stage reads, the run-up before the first frame, and the cache
name. A stub stands in for the model (no GPU, no weights); needs torch and the editor's ffmpeg.

At 512 px on the short side, a speaker's shirt between the forearms went see-through on 408 of 665 real frames; at 405
it was 4, and 0 with the run-up.
usage: <editor python> -X utf8 -I tests/editor/cutout_stage_test.py"""
import hashlib
import subprocess
import sys
import tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
sys.path[:0] = [str(PLUGIN / "skills" / d) for d in ("reel-canvas-build/scripts", "_shared")]
import cutout  # noqa: E402
import fps  # noqa: E402
import runtime  # noqa: E402

runtime.torch_dlls_first()
import torch  # noqa: E402

fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)


def matte(td, w, h, frames=3):
    """rvm() on a small made-up clip with a stub model -> (calls as (ratio, had memory, picture), frames written)."""
    src, out, calls = td / f"{w}x{h}.mp4", td / f"{w}x{h}.mov", []
    subprocess.run([runtime.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=s={w}x{h}:r=30",
                    "-frames:v", str(frames), "-pix_fmt", "yuv420p", str(src)], check=True, env=runtime.python_env(),
                   timeout=120)

    def model(x, *rec, downsample_ratio):
        calls.append((downsample_ratio, rec[0] is not None, float(x.sum())))
        return (x, torch.ones_like(x[:, :1]), 1, 1, 1, 1)

    cutout.rvm(model, "cpu", src, out, (w, h), "30", td)
    return calls, fps.frame_count(out)


with tempfile.TemporaryDirectory() as d:
    td = Path(d)
    calls, written = matte(td, 1080, 1920)
    side = calls[0][0] * 1080
    ck("a 1080x1920 frame is read at 405 px on the short side", abs(side - 405) < .5, side)
    ck("the first frame is run eight times first, to settle the model's memory",
       len(calls) == 11 and not calls[0][1] and all(c[1] for c in calls[1:]) and len({c[2] for c in calls[:9]}) == 1
       and calls[9][2] != calls[8][2], [(c[1], round(c[2])) for c in calls])
    ck("the run-up is not written: one frame out for each frame in", written == 3, written)
    calls, written = matte(td, 216, 384)
    ck("a small clip is never blown up", calls[0][0] == 1, calls[0][0])

    master = td / "work" / "renders" / "master-100x.mp4"
    master.parent.mkdir(parents=True)
    master.write_bytes(b"a cut")
    st = master.stat()
    before = hashlib.sha256(f"|{st.st_size}|{st.st_mtime_ns}".encode("utf-8")).hexdigest()[:12]
    ck("a cutout cached under the old setting is not used again", cutout.master_id(master) != before, before)

print("cutout_stage " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
