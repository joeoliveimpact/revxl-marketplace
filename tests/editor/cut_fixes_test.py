#!/usr/bin/env python3
"""0.2.5 last fixes, cutting lane: kept ending, silence budget, Tweak Sends, take 2 only, render swap, carried
strikes and the old ear-pass sign-off.

usage: python tests/editor/cut_fixes_test.py <scratch-dir> [--case NAME]
Prints PASS/FAIL per check; exit 0 only when no checks fail.
"""
import argparse, array, contextlib, io, json, math, shlex, sys, tempfile, wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cut_words_test as t  # noqa: E402
import word_map  # noqa: E402

P, S, ck, read, write, run = t.P, t.S, t.ck, t.read, t.write, t.run
CASES = {}


def case(f):
    CASES[f.__name__] = f
    return f


def printed(p):
    return next(x for x in p.stdout.splitlines() if x.startswith("<editor python>"))


def struck_after(scratch, extra, unresolved=False):
    """"We did it." with a struck word after it; returns (reel, the run of selection_to_edl.py --ending 2)."""
    d = t.reel(scratch, [("We", .5, .7), ("did", .75, 1.0), ("it.", 1.05, 1.4), ("oops",) + extra], dur=4.5)
    if unresolved:
        import build_edit_map as bem
        em = read(d / "work/edit_map.json")
        em["words"][-1]["status"] = "unresolved"
        em["word_list_hash"] = bem.word_list_hash(bem.board_sequence(em))
        write(d / "work/edit_map.json", em)
    cfg = t.board(d, "We did it.\n")
    sel = t.send(d, cfg)
    line = cfg["lines"][0]
    j = str(sel["lines"][0]["pick"])
    sel["lines"][0]["rm"] = {j: [x["i"] for x in line["attempts"][int(j)]["words"] if x["w"].strip() == "oops"]}
    write(d / "cut-selection.json", sel)
    p = run(S / "selection_to_edl.py", [d / "cut-selection.json", d / "cut-board.config.json", "--ending", "2"], d)
    assert p.returncode == 0, p.stdout + p.stderr
    return d, p


@case
def ending_unresolved_struck(scratch):
    """C3: a struck last word the aligner could not place never plays in the kept ending."""
    d, p = struck_after(scratch, (2.0, 2.5), unresolved=True)
    end = t.gaps(d, printed(p))[-1][1]
    ck("ending: a struck unresolved word never comes back", end <= 2.0 + 1 / 30, (end, p.stdout))


@case
def ending_struck_overlap(scratch):
    """G1: a struck word starting just before the kept word ends is not the word the ending hangs on."""
    d, p = struck_after(scratch, (1.36, 1.9))
    end = read(d / "work/edl.json")[-1]["src_out"]
    ck("ending: a struck word overlapping the last word never comes back", end <= 1.4 + 1e-6, (end, p.stdout))
    ck("ending: and it says nothing is left to keep", "nothing more to keep after 'it.'" in p.stdout
       and "--ending" not in printed(p) and not (d / "work/ending.json").exists(), p.stdout)


def tone(path, dur, quiet):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes(array.array("h", (0 if any(a <= i / 16000 < b for a, b in quiet) else int(8000 * math.sin(i / 5))
                                        for i in range(int(dur * 16000)))).tobytes())


def budget(scratch, quiet, speed=1.0, ending="kept"):
    """A 10 s cut: source 10 s on, its ending the last 2 s of it, `quiet` in cut seconds."""
    d = Path(tempfile.mkdtemp(prefix="budget-", dir=scratch))
    (d / "work/renders").mkdir(parents=True)
    cut = d / "work/renders/master.wav"
    tone(cut, 10, quiet)
    a, b = 300, 300 + round(300 * speed)
    write(d / "work/cuts.json", dict(fps=30, speed=speed, segments=[dict(src_in_f=a, src_out_f=b, out_in_f=0, out_out_f=300)]))
    write(d / "work/probe.json", dict(calibration=dict(gap_db=-45.0)))
    if ending == "kept":
        write(d / "work/ending.json", {"from": round(b / 30 - 2 * speed - .05, 3), "to": round(b / 30, 3)})
    elif ending == "stale":   # a later cut dropped that part of the recording
        write(d / "work/ending.json", {"from": b / 30 + 3, "to": b / 30 + 5})
    return run(S / "silence_budget.py", [cut, "--probe", d / "work/probe.json"], d)


@case
def silence_ending(scratch):
    """C13: the ending kept on purpose is not dead air; silence anywhere else still counts."""
    for speed in (1.0, 1.25, 0.8):
        p = budget(scratch, [(8, 10)], speed)
        ck("budget %sx: a kept ending passes" % speed, p.returncode == 0, p.stdout + p.stderr)
        p = budget(scratch, [(3, 4.1), (8, 10)], speed)   # 1.1 s of 8 is 14%; of all 10 it would be 11%
        ck("budget %sx: too much silence elsewhere still fails" % speed, p.returncode == 1, p.stdout + p.stderr)
    for ending in ("stale", None):
        p = budget(scratch, [(8, 10)], ending=ending)
        ck("budget: %s ending record counts the silence" % (ending or "no"), p.returncode == 1, p.stdout + p.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scratch")
    ap.add_argument("--case")
    a = ap.parse_args()
    Path(a.scratch).mkdir(parents=True, exist_ok=True)
    for name, f in CASES.items():
        if not a.case or name == a.case:
            try:
                f(Path(a.scratch).resolve())
            except Exception:
                import traceback; ck(name + " ran", False, traceback.format_exc()[-900:])
    print("%d failed" % len(t.fails))
    sys.exit(1 if t.fails else 0)


if __name__ == "__main__":
    main()
