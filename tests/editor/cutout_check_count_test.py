#!/usr/bin/env python3
"""The cutout check never says "flagged nothing" after comparing only part of the clip (C20). Synthetic clips;
needs the editor's ffmpeg, no GPU, no model.
usage: <editor python> -X utf8 -I tests/editor/cutout_check_count_test.py"""
import contextlib, io, subprocess, sys, tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parents[2] / "plugins" / "editor-superengine"
sys.path[:0] = [str(PLUGIN / "skills" / d) for d in ("reel-canvas-build/scripts", "_shared")]
import cutout  # noqa: E402
import runtime  # noqa: E402

fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)


def make(path, source, *args):
    subprocess.run([runtime.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", source, *args, str(path)],
                   check=True, env=runtime.python_env(), timeout=120)


def check(src, mov):
    with contextlib.redirect_stdout(io.StringIO()) as said:
        found = cutout.report_check(src, mov)
    return found, said.getvalue()


with tempfile.TemporaryDirectory() as d:
    src, whole, short = Path(d) / "cam.mp4", Path(d) / "whole.mov", Path(d) / "short.mov"
    make(src, "testsrc=s=216x384:r=30:d=2", "-pix_fmt", "yuv420p")
    alpha = ["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le"]
    make(whole, "color=c=white:s=216x384:r=30:d=2", *alpha)
    make(short, "color=c=white:s=216x384:r=30:d=0.5", *alpha)
    found, said = check(src, whole)
    ck("a whole cutout is checked", found == [] and "flagged nothing" in said, said)
    found, said = check(src, short)
    ck("15 of 60 frames is not a clean check", found is None and "flagged nothing" not in said and "15 of 60" in said, said)

print("cutout_check_count " + ("ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
