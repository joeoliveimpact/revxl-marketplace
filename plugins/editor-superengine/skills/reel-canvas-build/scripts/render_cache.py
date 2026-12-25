"""Show, then (only with --clear) delete, the render cache behind a reel.

  render_cache.py --reel-dir videos/<reel>            the sizes, nothing deleted
  render_cache.py --reel-dir videos/<reel> --clear    delete exactly what was listed

Three folders, all rebuilt when needed: the reel's leftover work/render-tmp, and two that every reel shares:
the undo history HyperFrames keeps of the editor's throwaway render projects, and the video frames it pulled.
Finals, previews, the cut and everything else stay. It waits for a running render to finish first.
"""
import argparse
import os
import shutil
import sys
import tempfile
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


def linked(path):
    """A link or junction: deleting through it would delete something outside the cache."""
    return path.exists() and os.path.normcase(os.path.realpath(path)) != os.path.normcase(
        os.path.join(os.path.realpath(path.parent), path.name))


def size(path):
    total = 0
    for root, _, files in os.walk(path):  # does not follow linked folders
        for name in files:
            try:
                total += os.lstat(os.path.join(root, name)).st_size
            except OSError:
                pass
    return total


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
                if linked(path):
                    print(f"Left alone ({label}): {path} is a link to somewhere else.")
                    continue
                before = size(path)
                total += before
                print(f"{gb(before):>10}  {label}: {path}")
                if a.clear:
                    shutil.rmtree(path, ignore_errors=True)  # a file still in use is kept
                    freed += before - size(path)
            print(f"Freed {gb(freed)}." if a.clear else
                  f"{gb(total)} in total. Nothing was deleted; run again with --clear to delete these.")
    except HeavyJobError as error:
        print(str(error))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
