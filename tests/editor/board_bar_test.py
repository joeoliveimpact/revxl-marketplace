"""Every board's shared top and bottom, in a real browser at four widths.

Run: <editor python> -X utf8 -I tests/editor/board_bar_test.py [--only cut-board,trials] [--shots <folder>]
Uses controls_test's synthetic reel, the real board server and the shared heavy_lock. EDITOR_SE_HOME is read only.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from unittest.mock import patch

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from controls_test import prepare
from hub_test import Blocked, HEAVY, Proof, need, read, write

# board: (step on the strip, its name there)
BOARDS = {"cut-board": (2, "Cut"), "tweak-board": (3, "Listen"), "grade-board": (4, "Colour"),
          "sketches": (5, "What's on screen"), "look-picker": (5, "What's on screen"),
          "motion-review": (5, "What's on screen"), "cover-picker": (7, "Finish"), "trials": (7, "Finish")}


def extra(p):
    d = p.videos / "reel-01"
    for name in ("start.png", "loop.mp4"):
        (d / "motion/review").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(p.clip, d / "motion/review/loop.mp4")
    p.run([p.tools["ffmpeg"], "-v", "error", "-y", "-i", p.clip, "-frames:v", "1", d / "motion/review/start.png"])
    write(d / "motion/review/review.json", {"schema": 1, "cards": [{
        "scene": "reel-three", "beat": "b_001", "title": "Big number", "built": "A big three counts up", "start_s": 0,
        "end_s": 2, "start": "motion/review/start.png", "loop": "motion/review/loop.mp4", "state": "new",
        "checks": "passed"}]})
    # one card of each pair gets much longer words, so wrapping is really exercised
    sketches = read(d / "sketches.state.json")
    sketches["directions"][0]["why"] = "fast cuts, big words and a picture that moves on almost every line you say"
    write(d / "sketches.state.json", sketches)
    report = read(d / "trials/trials-report.json")
    report["versions"][0]["description"] = "Hook title: a much longer set of opening words that has to wrap onto lines"
    (d / "trials/t2").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(p.clip, d / "trials/t2/trial.mp4")
    report["versions"].append({"id": "t2", "change": "grade", "description": "Colour look: warm",
                               "file": "trials/t2/trial.mp4"})
    write(d / "trials/trials-report.json", report)
    cfg = read(d / "tweak-board.config.json")
    cfg["cuts_sha256"] = hashlib.sha256((d / "work/cuts.json").read_bytes()).hexdigest()
    cfg["listen"] = "LISTEN FOR THESE - the automated gates cannot hear them\n\n  any beat change that now runs together"
    write(d / "tweak-board.config.json", cfg)
    # a long line title and a long warning, as on a real reel
    cut = read(d / "cut-board.config.json")
    cut["lines"][0]["label"] = "You hear everyone saying it, but no one is talking about why it is different"
    cut["lines"][0]["warn"] = "Line L02 already says this; keep one (drop this line or strike it there)."
    write(d / "cut-board.config.json", cut)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=",".join(BOARDS))
    ap.add_argument("--shots")
    a = ap.parse_args()
    boards = {name: BOARDS[name] for name in a.only.split(",")}
    shots = Path(a.shots).resolve() if a.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    p = None
    with tempfile.TemporaryDirectory(prefix="editor-bar-") as tmp:
        try:
            p = Proof(Path(tmp))
            with patch.dict(os.environ, p.env):
                prepare(p)
                extra(p)
                p.refresh()
                p.start()
                job = p.scratch / "bar.json"
                write(job, {"base": p.base, "boards": boards, "userDataDir": str(p.scratch / "profile-bar"),
                            "reel": str(p.videos / "reel-01"), "shots": str(shots) if shots else None})
                result = p.run([sys.executable, "-X", "utf8", "-I", HEAVY, "--wait", "60", "--min-gb", "3", "--",
                                p.tools["node"], HERE / "board_bar_click.js", p.pup, p.tools["chrome"], job],
                               timeout=600, check=False)
                if result.returncode in (75, 76):
                    raise Blocked(f"heavy_lock denied: {result.returncode}")
                need(result.stdout.strip(), "no answer from the browser: " + result.stderr[-800:])
                out = json.loads(result.stdout.strip().splitlines()[-1])
                for line in out["lines"]:
                    print(line)
                bad = sum(line.startswith("FAIL") for line in out["lines"])
                need(result.returncode == 0, result.stderr[-800:])
                print(f"\n{len(out['lines']) - bad} passed, {bad} failed")
                return 1 if bad else 0
        except Blocked as error:
            print(f"UNPROVEN: {error}")
            return 75
        finally:
            if p:
                p.close()


if __name__ == "__main__":
    sys.exit(main())
