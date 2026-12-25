"""The render cache command lists first, deletes only the three cache folders, and never a final.

Runs on made-up folders: its own EDITOR_SE_HOME and temp folder, so no real cache is touched.
"""
import contextlib
import io
import os
import sys
import tempfile
import time
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills/reel-canvas-build/scripts"

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    os.environ["EDITOR_SE_HOME"] = str(root / "home")
    sys.path.insert(0, str(SCRIPTS))
    import render_cache
    (root / "temp").mkdir()
    tempfile.tempdir = str(root / "temp")
    reel = root / "videos/reel"
    cached = [p / "a.bin" for _, p in render_cache.caches(reel)]
    kept = [reel / "renders/reel Master - 12.25.26.mp4", reel / "work/renders/master-1.mp4",
            reel / "work/cuts.json", root / "home/styles/default.json", root / "temp/other.txt"]
    for path in cached + kept:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * 1000)

    def run(*extra):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            assert render_cache.main(["--reel-dir", str(reel), *extra]) == 0, out.getvalue()
        return out.getvalue()

    def age():  # as if written an hour ago
        then = time.time() - 3600
        for folder, _, files in os.walk(root):
            for name in [folder, *(os.path.join(folder, f) for f in files)]:
                os.utime(name, (then, then))

    age()
    assert "Nothing was deleted" in run() and all(p.is_file() for p in cached + kept)
    assert "Freed" in run("--clear")
    assert not any(p.exists() for p in cached), cached
    assert all(p.is_file() for p in kept), kept

    # a cutout writes here and takes no lock: something just written is left alone
    frame = reel / "work/render-tmp/cutout-x/frames/0001.png"
    frame.parent.mkdir(parents=True)
    frame.write_bytes(b"x")
    assert "Left alone" in run("--clear") and frame.is_file(), "a running job's frames were deleted"
    age()
    if os.name == "nt":  # an open file means a job is using the folder
        with open(frame, "rb"):
            assert "Left alone" in run("--clear") and frame.is_file()
    assert "Freed" in run("--clear") and not frame.exists()

    # reel/work pointing at another reel's work must not be cleared through
    other = root / "videos/other/work/render-tmp/keep.bin"
    other.parent.mkdir(parents=True)
    other.write_bytes(b"x")
    second = root / "videos/second"
    second.mkdir()
    link = second / "work"
    if os.name == "nt":
        import _winapi
        _winapi.CreateJunction(str(other.parents[1]), str(link))
    else:
        link.symlink_to(other.parents[1], target_is_directory=True)
    age()
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        render_cache.main(["--reel-dir", str(second), "--clear"])
    link.rmdir() if os.name == "nt" else link.unlink()  # remove the link before the temp folder goes
    assert other.is_file(), out.getvalue()
    tempfile.tempdir = None
print("render_cache_test PASS")
