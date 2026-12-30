"""Show, then (only with --clear) delete, the render cache behind a reel.

  render_cache.py --reel-dir videos/<reel>            the sizes, nothing deleted
  render_cache.py --reel-dir videos/<reel> --clear    delete exactly what was listed

Three folders, all rebuilt when needed: the reel's leftover work/render-tmp, and two that every reel shares:
the undo history HyperFrames keeps of the editor's throwaway render projects, and the video frames it pulled.
Finals, previews, the cut and everything else stay. It waits for a running render to finish first, and leaves
anything written in the last 5 minutes or held open.
"""
import argparse
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "_shared"))
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
from heavy_job import heavy_job, HeavyJobError  # noqa: E402


def caches(reel):
    uid = os.getuid() if hasattr(os, "getuid") else "u"
    return [
        ("this reel's leftover render files", reel / "work/render-tmp"),
        ("render history, shared by all reels", rt.state_dir() / "hyperframes-home/.cache/hyperframes/history"),
        ("extracted video frames, shared by all reels",
         Path(tempfile.gettempdir()) / f"hyperframes-extract-cache-{uid}"),
    ]


def linked(path, base=None):
    """A link or junction anywhere below base (the reel, the editor's folder, temp) leads outside the cache."""
    base = base or path.parent
    return path.exists() and os.path.normcase(os.path.realpath(path)) != os.path.normcase(
        os.path.join(os.path.realpath(base), path.relative_to(base)))


def size(path):
    total = 0
    for root, _, files in os.walk(path):  # does not follow linked folders
        for name in files:
            try:
                total += os.lstat(os.path.join(root, name)).st_size
            except OSError:
                pass
    return total


RECENT_S = 300


def recent(path):
    """Written in the last 5 minutes, folders included (a job's scratch folder is made before its first frame)."""
    newest = 0
    names = [path]
    for folder, _, files in os.walk(path):
        names += [folder, *(os.path.join(folder, f) for f in files)]
    for name in names:
        try:
            newest = max(newest, os.lstat(name).st_mtime)
        except OSError:
            pass
    return time.time() - newest < RECENT_S


def remove(path):
    """Delete a folder or file unless it is in use. Windows refuses to rename a folder with an open file in it,
    so the rename is the test: nothing is deleted from a folder a job is holding."""
    try:
        aside = path.with_name(path.name + ".clearing")
        path.rename(aside)
    except OSError:
        return False
    shutil.rmtree(aside, ignore_errors=True) if aside.is_dir() else aside.unlink(missing_ok=True)
    return True


def gb(n):
    return f"{n / 2**30:.2f} GB"


def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--reel-dir", type=Path, required=True)
    ap.add_argument("--clear", action="store_true", help="delete what the list shows")
    a = ap.parse_args(argv)
    reel = a.reel_dir.resolve()
    if not (reel / "work").is_dir():
        print("That is not a reel folder (it has no work folder).")
        return 2
    try:
        with heavy_job("Clear the render cache", min_ram_gb=0, min_disk_gb=0):
            total = freed = 0
            for label, path in caches(reel):
                if not path.is_dir():
                    continue
                if linked(path, next(b for b in (reel, rt.state_dir(), Path(tempfile.gettempdir()))
                                    if path.is_relative_to(b))):
                    print(f"Left alone ({label}): {path} is a link to somewhere else.")
                    continue
                before = size(path)
                total += before
                print(f"{gb(before):>10}  {label}: {path}")
                if not a.clear:
                    continue
                if path == reel / "work/render-tmp":
                    # one unit: the cutout takes no lock, and writes its result to work/matte while it runs
                    units = [path]
                    busy = recent(path) or (reel / "work/matte").is_dir() and recent(reel / "work/matte")
                else:
                    units, busy = list(path.iterdir()), False  # shared folders: entry by entry
                kept = 0
                for unit in units:
                    if linked(unit):
                        continue
                    was = size(unit) if unit.is_dir() else unit.stat().st_size
                    if busy or recent(unit) or not remove(unit):
                        kept += 1
                    else:
                        freed += was
                if kept:
                    print(f"            Left alone: {kept} item(s) here were written in the last "
                          f"{RECENT_S // 60} minutes or are in use. Try again when nothing is rendering.")
            print(f"Freed {gb(freed)}." if a.clear else
                  f"{gb(total)} in total. Nothing was deleted; run again with --clear to delete these.")
    except HeavyJobError as error:
        print(str(error))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
