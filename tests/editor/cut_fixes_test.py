#!/usr/bin/env python3
"""0.2.5 last fixes, cutting lane: kept ending, silence budget, Tweak Sends, take 2 only, render swap, carried
strikes and the old ear-pass sign-off.

usage: python tests/editor/cut_fixes_test.py <scratch-dir> [--case NAME]
Prints PASS/FAIL per check; exit 0 only when no checks fail.
"""
import argparse, array, contextlib, io, json, math, os, shlex, subprocess, sys, tempfile, wave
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


def on_cut(scratch, marks, speed=None):
    """A reel cut at 1x with one Tweak Send on it: (reel, the run of tweaks_to_edl.py, cuts.json before)."""
    d = t.reel(scratch, t.said("We did it today.", .5))
    t.send(d, t.board(d, "We did it today.\n"))
    t.cut(d)
    before = (d / "work/cuts.json").read_bytes()
    cuts, em = read(d / "work/cuts.json"), read(d / "work/edit_map.json")
    words = word_map.build(cuts, em, word_map.read_edl(d / "work/edl.json"))["words"]
    write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
        dict(id=w["id"], w=w["word"], t=round(w["out_start"], 3)) for w in words]))
    sel = dict(version="v1", marks=marks(words))
    if speed:
        sel["speed"] = speed
    write(d / "tweak-selection.json", sel)
    return d, run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d), before


@case
def nothing_to_cut(scratch):
    """Marks that only brush words are not refused: nothing to cut, and the user is asked (F2)."""
    d, p, before = on_cut(scratch, lambda words: [
        dict(type="cut", a=round(words[1]["out_start"] + .01, 3), b=round(words[1]["out_start"] + .06, 3))])
    ck("nothing to cut: not refused", p.returncode == 0, p.stdout + p.stderr)
    ck("nothing to cut: says so, naming the word", "Nothing to cut" in p.stdout and "'did'" in p.stdout, p.stdout)
    q = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work", "--as-is"], d)
    if q.returncode == 0:
        t.gaps(d, printed(q))
    ck("nothing to cut: after the yes, cuts.json is unchanged and no word is recorded as cut", q.returncode == 0
       and (d / "work/cuts.json").read_bytes() == before and not (d / "work/tweak-cuts.json").exists(),
       q.stdout + q.stderr)


@case
def speed_only(scratch):
    """C11: only a Send with no marks AND the same speed is the sign-off."""
    for speed, label in ((None, "no speed sent"), (1.0, "same speed")):
        d, p, _ = on_cut(scratch, lambda words: [], speed)
        ck("sign-off: %s" % label, "This is the sign-off" in p.stdout, p.stdout + p.stderr)
    d, p, _ = on_cut(scratch, lambda words: [], 1.15)
    ck("speed change: not the sign-off, render it", "not the sign-off" in p.stdout and "render" in p.stdout
       and "This is the sign-off" not in p.stdout, p.stdout + p.stderr)
    d, p, _ = on_cut(scratch, lambda words: [dict(type="cut", a=0.0, b=round(words[0]["out_end"], 3))])
    ck("sign-off: never said of a Send that cuts", "This is the sign-off" not in p.stdout, p.stdout + p.stderr)


@case
def take_two_only(scratch):
    """C2: every pick from take 2 prints the takes.py command, and that command cuts take 2."""
    d = t.reel(scratch, [("We", .5, .7), ("tested", .75, 1.1), ("it.", 1.15, 1.4)])
    second = t.reel(scratch, [("We", 3.0, 3.2), ("tested", 3.25, 3.6), ("it.", 3.65, 3.9)])
    (second / "work").rename(d / "work/take2")
    for sub in ("work", "work/take2"):
        write(d / sub / "probe.json", dict(read(d / "work/probe.json"), fps=dict(measured_fps=30.0)))
    (d / "script.md").write_text("We tested it.\n", encoding="utf-8")
    takes = []
    for n, sub in ((1, "work"), (2, "work/take2")):
        takes += ["--take", "%d:%s:%s" % (n, d / sub / "edit_map.json", d / sub / "tx.16k.wav")]
    p = run(S / "make_board.py", ["--script", d / "script.md", *takes, "--shots", d / "shots.json",
                                  "--reel", "syn", "-o", d], d)
    assert p.returncode == 0, p.stdout + p.stderr
    cfg = read(d / "cut-board.config.json")
    sel = t.send(d, cfg)
    for ln, l in zip(cfg["lines"], sel["lines"]):
        l["pick"] = next(j for j, a in enumerate(ln["attempts"]) if a["take"] == 2)
    write(d / "cut-selection.json", sel)
    p = run(S / "selection_to_edl.py", [d / "cut-selection.json", d / "cut-board.config.json"], d)
    assert p.returncode == 0, p.stdout + p.stderr
    line = printed(p)
    ck("take 2 only: prints takes.py for take 2", 'takes.py"' in line and '--take "2:' in line and "--words" not in line, line)
    if 'takes.py"' in line:
        q = run(S / "takes.py", shlex.split(line.split('takes.py"', 1)[1]), d)
        cuts = read(d / "work/cuts.json") if q.returncode == 0 else {}
        ck("take 2 only: the cut names take 2", q.returncode == 0 and set(cuts.get("takes", {})) == {"2"}
           and all(s["take"] == 2 and s["src_in_f"] >= 80 for s in cuts["segments"]), (q.stderr, cuts))


@case
def render_swap(scratch):
    """C6: a render that fails, is cancelled or comes out short leaves the last good master alone."""
    import render
    d = Path(tempfile.mkdtemp(prefix="render-", dir=scratch))
    work = d / "work"
    write(work / "probe.json", dict(fps_flag="-fps_mode"))
    write(work / "cuts.json", dict(fps=30, speed=1.0, segments=[dict(src_in_f=0, src_out_f=30, out_in_f=0, out_out_f=30)]))
    renders = work / "renders"
    renders.mkdir()
    master, scrub = renders / "master-100x.mp4", renders / "scrub-100x.mp4"
    real = (render.subprocess.Popen, render.count_frames)
    render.FFMPEG, render.find_tools, render.gpu.h264 = "ffmpeg", lambda: None, lambda *a: []
    render.sample_rate = lambda *a: 48000
    render.probe_out = lambda p: dict(format=dict(duration="1"), streams=[{}])
    render.review_page.write = lambda *a: "page"
    seen = []

    def go(fail=None, frames=30):
        """One render; `fail` names the output ffmpeg dies on ("cancel": the user stops it)."""
        def popen(cmd, **kw):
            out = Path(cmd[-1])
            seen.append((sorted(p.name for p in renders.glob("master-*.mp4")), sorted(p.name for p in renders.glob("*.mp4"))))
            out.write_bytes(b"NEW")
            if fail == "cancel":
                raise KeyboardInterrupt
            return real[0]([sys.executable, "-c", "raise SystemExit(%d)" % bool(fail and fail in out.name)], **kw)
        render.subprocess.Popen, render.count_frames = popen, lambda p: frames
        sys.argv = ["render.py", str(work), "raw.mp4", "--master", "--scrub"]
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                render.main()
            return "ok"
        except (SystemExit, KeyboardInterrupt) as e:
            return type(e).__name__
        finally:
            render.subprocess.Popen = real[0]

    def fresh():
        master.write_bytes(b"GOOD"); scrub.write_bytes(b"GOOD")
        seen.clear()

    for label, kw in (("a failed encode", dict(fail="master")), ("a failed scrub copy", dict(fail="scrub")),
                      ("a cancelled render", dict(fail="cancel")), ("a short render", dict(frames=29))):
        fresh()
        (renders / "master-115x.mp4.partial").write_bytes(b"left by a killed render")
        got = go(**kw)
        ck("render: %s leaves the good files" % label, got != "ok" and master.read_bytes() == b"GOOD"
           and scrub.read_bytes() == b"GOOD", (got, master.read_bytes(), scrub.read_bytes()))
        ck("render: %s leaves only the older leftover, no new partial" % label, sorted(p.name for p in renders.iterdir())
           == ["master-100x.mp4", "master-115x.mp4.partial", "scrub-100x.mp4"], [p.name for p in renders.iterdir()])
        ck("render: %s: no reader sees a half file as a cut" % label,
           seen and all(a == ["master-100x.mp4"] and b == ["master-100x.mp4", "scrub-100x.mp4"] for a, b in seen), seen)
    fresh()
    kept = renders / "master-100x.mp4.partial"   # a finished render an earlier swap could not put in place
    kept.write_bytes(b"FINISHED")
    go(fail="master")
    ck("render: a finished partial outlives a later render that fails",
       kept.is_file() and kept.read_bytes() == b"FINISHED", sorted(p.name for p in renders.iterdir()))
    fresh()
    got = go()
    ck("render: a good render replaces both", got == "ok" and master.read_bytes() == b"NEW" and scrub.read_bytes() == b"NEW"
       and len(list(renders.glob("*.mp4"))) == 2, (got, list(renders.iterdir())))
    fresh()
    with open(master, "rb"):   # the Tweak Board is playing it
        got = go()
    ck("render: a master that is being played is still replaced", got == "ok" and master.read_bytes() == b"NEW"
       and len(list(renders.glob("*.mp4"))) == 2, (got, master.read_bytes(), list(renders.iterdir())))


@case
def carried_strike(scratch):
    """C4: a carried Send never strikes a different word than the one the user struck."""
    def build(texts):
        d = t.reel(scratch, [(w, .5 + .45 * i, .85 + .45 * i) for i, w in enumerate(texts.split())])
        return d, t.board(d, texts + "\n")

    def port(old, new, strike):
        do, co = build(old)
        sel = t.send(do, co)
        sel["lines"][0]["rm"] = {"0": [strike]} if strike is not None else {}
        write(do / "cut-selection.json", sel)
        dn, _ = build(new)
        p = run(S / "port_selection.py", [do / "cut-selection.json", do / "cut-board.config.json",
                                           dn / "cut-board.config.json", "-o", dn / "out.json"], dn)
        return p, dn / "out.json"

    p, out = port("we never ship on friday.", "we will never ship friday.", 1)
    ck("carry: the words moved, so it refuses and writes nothing", p.returncode != 0 and not out.exists()
       and "press Send" in p.stderr, p.stdout + p.stderr)
    p, out = port("we never ship on friday.", "we never ship on monday.", None)
    ck("carry: one different word refuses too", p.returncode != 0 and not out.exists(), p.stdout + p.stderr)
    p, out = port("we never ship on friday.", "we never ship on friday.", 1)
    ck("carry: the same words are carried", p.returncode == 0 and read(out)["lines"][0]["rm"] == {"0": [1]},
       p.stdout + p.stderr)
    # a struck word of another take than the picked one
    do, co = build("we ship it.")
    sel = t.send(do, co)
    att = co["lines"][0]["attempts"][0]
    co["lines"][0]["attempts"].append(json.loads(json.dumps(att)))
    write(do / "cut-board.config.json", co)
    sel["lines"][0].update(pick=0, rm={"1": [1]})
    write(do / "cut-selection.json", sel)
    cn = json.loads(json.dumps(co))
    cn["takes"]["2"] = json.loads(json.dumps(cn["takes"]["1"]))
    cn["takes"]["2"]["words"][1]["word"] = "drop"
    cn["lines"][0]["attempts"][1]["take"] = 2
    co["takes"]["2"] = json.loads(json.dumps(co["takes"]["1"]))
    co["lines"][0]["attempts"][1]["take"] = 2
    write(do / "cut-board.config.json", co)
    write(do / "new.json", cn)
    p = run(S / "port_selection.py", [do / "cut-selection.json", do / "cut-board.config.json", do / "new.json",
                                      "-o", do / "out.json"], do)
    ck("carry: a struck word that now reads differently refuses", p.returncode != 0 and not (do / "out.json").exists(),
       p.stdout + p.stderr)


@case
def recut_sign_off(scratch):
    """C12: a new cut sets the old ear-pass Send aside."""
    d = t.reel(scratch, t.said("We did it.", .5))
    t.send(d, t.board(d, "We did it.\n"))
    write(d / "tweak-selection.json", dict(version="v1", marks=[]))
    old = (d / "tweak-selection.json").read_bytes()
    t.cut(d)
    ck("re-cut: the old Tweak Send no longer counts", not (d / "tweak-selection.json").exists())
    ck("re-cut: it is kept aside", (d / "tweak-selection.json.prev").is_file()
       and (d / "tweak-selection.json.prev").read_bytes() == old)
    write(d / "tweak-selection.json", dict(version="v2", marks=[]))
    write(d / "cut-selection.json", dict(lines=[]))   # a Send that makes no cut touches nothing
    p = run(S / "selection_to_edl.py", [d / "cut-selection.json", d / "cut-board.config.json"], d)
    ck("re-cut: a refused Cut Send leaves the Tweak Send", p.returncode != 0 and (d / "tweak-selection.json").is_file())


@case
def silence_trim_keeps_word(scratch):
    """A mark in the pause before a word never drops it, even when the cut's last frame ends 0.3 ms inside it."""
    import gaps
    d = t.reel(scratch, [("We", .5, .9), ("and", 1.265, 1.567), ("we", 1.567, 1.958)])
    em = read(d / "work/edit_map.json")
    cin = gaps.board_cuts(em)["w_0001"]
    f0 = int(cin * 30)
    segs = [dict(src_in_f=12, src_out_f=30, out_in_f=0, out_out_f=18),
            dict(src_in_f=f0, src_out_f=47, out_in_f=18, out_out_f=18 + 47 - f0)]   # 47 / 30 = 1.566667
    edl = [dict(src_in=.4, src_out=1.0), dict(src_in=cin, src_out=1.567)]
    cuts = dict(fps=30, speed=1.0, segments=segs)
    write(d / "work/cuts.json", cuts)
    write(d / "work/edl.json", edl)
    write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
        dict(id=w["id"], w=w["word"], t=round(w["out_start"], 3)) for w in word_map.build(cuts, em, edl)["words"]]))
    to = .6 + (cin + .02 - f0 / 30)   # the pause before "and", past its board cut time
    write(d / "tweak-selection.json", dict(version="v1", marks=[dict(type="cut", a=.59, b=round(to, 3))]))
    p = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d)
    assert p.returncode == 0, p.stdout + p.stderr
    spans = t.gaps(d, printed(p))
    ck("trim: the word after the trimmed pause still plays", any(a <= 1.266 and b >= 1.566 for a, b in spans),
       (cin, spans, p.stdout))


@case
def everything_cut(scratch):
    """Marks over every word: a plain refusal, never a broken gap step."""
    d, p, _ = on_cut(scratch, lambda words: [dict(type="cut", a=0.0, b=round(words[-1]["out_end"], 3))])
    ck("everything cut: refused in plain words", p.returncode == 3 and "every word" in p.stderr
       and len(p.stderr.strip().splitlines()) == 1, p.stdout + p.stderr)


@case
def locked_swap(scratch):
    """The write-in-place fallback: never without room, never losing the finished copy."""
    import render
    rt = render.rt
    real = (rt.os.replace, rt.shutil.copyfile, rt.shutil.disk_usage, rt.time.sleep)
    d = Path(tempfile.mkdtemp(prefix="swap-", dir=scratch))
    part, out = d / "master-100x.mp4.partial", d / "master-100x.mp4"

    def locked(*a):
        raise PermissionError("open in a player")

    def half(src, dst):
        Path(dst).write_bytes(b"NE")
        raise OSError(28, "No space left")

    def go(copy=real[1], free=10 ** 9):
        part.write_bytes(b"NEW-RENDER"); out.write_bytes(b"GOOD")
        rt.os.replace, rt.shutil.copyfile, rt.time.sleep = locked, copy, lambda s: None
        rt.shutil.disk_usage = lambda p: real[2](p)._replace(free=free)
        try:
            with contextlib.redirect_stderr(io.StringIO()):
                rt.promote(part, out)
            return "ok"
        except (OSError, SystemExit) as e:
            return str(e)
        finally:
            rt.os.replace, rt.shutil.copyfile, rt.shutil.disk_usage, rt.time.sleep = real

    got = go(free=3)
    ck("swap: no room for the copy, the old master is not touched", got != "ok" and out.read_bytes() == b"GOOD"
       and part.read_bytes() == b"NEW-RENDER" and part.name in got, (got, out.read_bytes(), part.exists()))
    got = go(copy=half)
    ck("swap: a copy cut short keeps the finished file and names it", got != "ok" and part.is_file()
       and part.name in got, (got, part.exists()))
    got = go(copy=lambda a, b: Path(b).write_bytes(b"NE"))
    ck("swap: a copy that comes out short is not taken as done", got != "ok" and part.is_file(), (got, part.exists()))
    got = go()
    ck("swap: a whole copy removes the finished file", got == "ok" and out.read_bytes() == b"NEW-RENDER"
       and not part.exists(), (got, part.exists()))


@case
def two_brushes(scratch):
    """Two marks that each only brush a very short word never take it, however close they come."""
    words = [("Look", .3, .7), ("here", .75, .99), ("a", 1.0, 1.04), ("new", 1.05, 1.5), ("day.", 1.55, 2.0)]
    for label, marks, gone in (
            ("5 ms each side, 30 ms apart", [(.6, .805), (.835, 1.36)], {"here", "new"}),
            ("the two halves of it", [(.6, .822), (.828, 1.36)], {"here", "a", "new"})):
        lost, spans = t.tweak(scratch, words, [(.2, 2.2)], marks)   # cut time is source time - 0.2
        ck("brush: %s" % label, set(lost) == gone, (lost, spans))


@case
def marks_never_sign_off(scratch):
    """X3, G3: a Send with marks that takes nothing out says so and has the user asked; it is never the sign-off."""
    for label, start, length in (("a mark under a frame", .1, .02), ("a brush of two frames", .01, .07),
                                 ("a mark too small to register", .1, .002)):
        d, p, before = on_cut(scratch, lambda words: [dict(type="cut", a=round(words[1]["out_start"] + start, 3),
                                                           b=round(words[1]["out_start"] + start + length, 3))])
        lines = p.stdout.strip().splitlines()
        ck("%s: says nothing was cut" % label, p.returncode == 0 and "Nothing to cut" in p.stdout,
           p.stdout + p.stderr)
        ck("%s: never calls it the sign-off" % label, "This is the sign-off" not in p.stdout, p.stdout)
        ck("%s: ends by asking the user" % label, lines and "ask" in lines[-1] and "user" in lines[-1], lines[-1:])
        ck("%s: writes no command until the yes" % label, not any(x.startswith("<editor python>") for x in lines), p.stdout)
    d, p, _ = on_cut(scratch, lambda words: [dict(type="note", a=.5, text="nice")])
    ck("a note is not the sign-off either", "This is the sign-off" not in p.stdout, p.stdout)


@case
def split_ending(scratch):
    """X2, G7: whatever is left of the kept ending at the end of the cut stays out of the count, in any pieces."""
    def split(speed, quiet, spans, ending=(20.0, 26.0)):
        """A cut of `spans` (source seconds) at `speed`, silent in `quiet` (cut seconds)."""
        d = Path(tempfile.mkdtemp(prefix="split-", dir=scratch))
        (d / "work/renders").mkdir(parents=True)
        segs, src = [], 0
        for a, b in spans:
            f0, f1 = round(a * 30), round(b * 30)
            segs.append(dict(src_in_f=f0, src_out_f=f1, out_in_f=round(src / speed), out_out_f=round((src + f1 - f0) / speed)))
            src += f1 - f0
        total = segs[-1]["out_out_f"] / 30
        tone(d / "work/renders/master.wav", total, quiet)
        write(d / "work/cuts.json", dict(fps=30, speed=speed, segments=segs))
        write(d / "work/probe.json", dict(calibration=dict(gap_db=-45.0)))
        write(d / "work/ending.json", {"from": ending[0], "to": ending[1], "take": 1})
        return run(S / "silence_budget.py", [d / "work/renders/master.wav", "--probe", d / "work/probe.json"], d)

    for speed in (1.0, 1.25):
        def at(t):
            return t / speed
        # 8 s of talk, then the ending 20-26 s with its middle marked away: 2 s + 2 s left
        spans = [(0, 8), (20.0, 22.0), (24.0, 26.0)]
        p = split(speed, [(at(8), at(12))], spans)
        ck("split %sx: an ending cut in two stays out of the count" % speed, p.returncode == 0, p.stdout + p.stderr)
        p = split(speed, [(at(3), at(5)), (at(8), at(12))], spans)
        ck("split %sx: silence before it still fails" % speed, p.returncode == 1, p.stdout + p.stderr)
        # the last word cut: the reel ends on the silent part of the ending only
        p = split(speed, [(at(8), at(10))], [(0, 8), (22.0, 24.0)])
        ck("split %sx: the last word cut, its ending still counts as kept" % speed, p.returncode == 0, p.stdout + p.stderr)
    p = split(1.0, [(8, 10)], [(0, 8), (28.0, 30.0)])
    ck("split: a last piece outside the ending is counted", p.returncode == 1, p.stdout + p.stderr)


@case
def wrong_old_board(scratch):
    """X7: a Send is carried only from the board it was made on."""
    def build(texts):
        d = t.reel(scratch, [(w, .5 + .45 * i, .85 + .45 * i) for i, w in enumerate(texts.split())])
        return d, t.board(d, texts + "\n")

    def port(sel, old):
        write(one / "cut-selection.json", sel)
        out = one / "out.json"
        out.unlink(missing_ok=True)
        p = run(S / "port_selection.py", [one / "cut-selection.json", old / "cut-board.config.json",
                                           three / "cut-board.config.json", "-o", out], one)
        return p, out.exists()

    one, first = build("we never ship on friday.")
    two, _ = build("we will never ship friday.")
    three, _ = build("we will never ship friday.")
    sel = t.send(one, first)
    sel["lines"][0]["rm"] = {"0": [1]}                       # "never" on board 1, "will" on board 2
    p, wrote = port(sel, two)
    ck("old board: a Send from another board is refused and writes nothing", p.returncode != 0 and not wrote
       and "press Send" in p.stderr and "Traceback" not in p.stderr, p.stdout + p.stderr)
    for key in ("board_hash", "word_list_hash"):
        p, wrote = port({k: v for k, v in sel.items() if k != key}, two)
        ck("old board: the other fingerprint alone (no %s) still refuses" % key, p.returncode != 0 and not wrote,
           p.stdout + p.stderr)
    p, wrote = port({k: v for k, v in sel.items() if k not in ("board_hash", "word_list_hash")}, two)
    ck("old board: a Send with no fingerprints is carried as before", p.returncode == 0 and wrote, p.stdout + p.stderr)


@case
def stale_master(scratch):
    """X new 1: a master left from the cut before (its re-render cancelled or failed) is never taken for this cut."""
    import render
    sys.path.insert(0, str(P / "skills/reel-sound-pass/scripts"))
    sys.path.insert(0, str(P / "skills/reel-canvas-build/scripts"))
    import _media, compose
    line = "the video on disk is from the cut before this one; render it again"
    d, p, _ = on_cut(scratch, lambda words: [])          # a sign-off Send, its gap step still to run
    work, master = d / "work", d / "work/renders/master-100x.mp4"
    frames = read(work / "cuts.json")["segments"][-1]["out_out_f"]
    real = render.subprocess.Popen
    render.FFMPEG, render.find_tools, render.gpu.h264 = "ffmpeg", lambda: None, lambda *a: []
    render.sample_rate, render.review_page.write = lambda *a: 48000, lambda *a: "page"
    render.probe_out, render.count_frames = lambda p: dict(format=dict(duration="1"), streams=[{}]), lambda p: frames

    def popen(cmd, **kw):
        Path(cmd[-1]).write_bytes(b"VIDEO")
        return real([sys.executable, "-c", "pass"], **kw)
    render.subprocess.Popen, sys.argv = popen, ["render.py", str(work), "raw.mp4", "--master"]
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            render.main()
    finally:
        render.subprocess.Popen = real

    write(d / "beat-map-selection.json", dict(fps=30, beats=[]))
    write(work / "tx-cut.json", dict(words=[]))
    compose.beat_schema.load_words = lambda p: []
    compose.beat_schema.validate_beat_map = lambda *a: None
    compose.beat_schema.DEFAULT_WORDS = "work/tx-cut.json"
    compose.check_reel_scenes = lambda *a: None

    def readers():
        """What each of the three says about the master."""
        got = {}
        q = run(S / "make_tweaks.py", ["--cut", master, "--work", work, "--config", d / "cut-board.config.json",
                                       "--take", "1", "--version", "v2", "-o", d], d)
        got["make_tweaks"] = q.stdout + q.stderr
        _media.frame_count = lambda p: frames
        for name, f in (("sound", lambda: _media.cut_picture(d)), ("compose", lambda: compose.load_inputs(d))):
            try:
                f()
                got[name] = "ok"
            except Exception as e:
                got[name] = " ".join(getattr(e, "lines", None) or map(str, e.args))
        return got

    t.gaps(d, printed(p))
    ck("stale: a no-mark sign-off leaves the master current", not any(line in v for v in readers().values()), readers())
    cuts = read(work / "cuts.json")
    cuts["segments"][0]["src_in_f"] += 1
    cuts["segments"][0]["src_out_f"] += 1
    write(work / "cuts.json", cuts)                      # a re-cut, same length, and no render after it
    got = readers()
    for name in got:
        ck("stale: %s stops on the master of the cut before" % name, line in got[name]
           and "Traceback" not in got[name], got[name][-300:])
    for stamp in master.parent.glob("*.cut"):
        stamp.unlink()
    ck("stale: a master with no record (0.2.4) is used as before", not any(line in v for v in readers().values()),
       readers())


@case
def old_master_recorded(scratch):
    """F1: a master made before 0.2.5 gets the record of the cut about to be replaced, so a failed re-render shows."""
    import runtime as rt
    d = t.reel(scratch, t.said("We did it today.", .5))
    t.send(d, t.board(d, "We did it today.\n"))
    t.cut(d)
    renders = d / "work/renders"
    renders.mkdir()
    old = read(d / "work/cuts.json")
    for name in ("master-100x.mp4", "master-115x.mp4"):
        (renders / name).write_bytes(b"0.2.4")
    (renders / "master-115x.cut").write_text("kept", encoding="utf-8")   # a record is never overwritten

    def gaps(edl):
        write(d / "work/edl.json", edl)
        return run(S / "gaps.py", [d / "work", "--edl", d / "work/edl.json"], d)

    edl = read(d / "work/edl.json")
    assert gaps(edl).returncode == 0   # this call's own cut, then the same one written again
    old = read(d / "work/cuts.json")
    (renders / "master-100x.cut").unlink(missing_ok=True)
    assert gaps(edl).returncode == 0
    ck("old master: rewriting the same cut records nothing", read(d / "work/cuts.json") == old
       and not (renders / "master-100x.cut").exists(), sorted(x.name for x in renders.iterdir()))
    assert gaps([dict(edl[0], src_out=edl[0]["src_out"] - .4)] + edl[1:]).returncode == 0
    new = read(d / "work/cuts.json")
    ck("old master: a re-cut records the cut it was made from, so it now reads as old",
       rt.cut_fingerprint(new) != rt.cut_fingerprint(old) and rt.stale_cut(renders / "master-100x.mp4", new)
       and not rt.stale_cut(renders / "master-100x.mp4", old), sorted(x.name for x in renders.iterdir()))
    ck("old master: an existing record is left alone", (renders / "master-115x.cut").read_text(encoding="utf-8") == "kept")


@case
def old_master_recorded_takes(scratch):
    """F1 on the several-recordings path, which writes work/cuts.json itself."""
    import runtime as rt
    d = t.reel(scratch, [("We", .5, .7), ("tested", .75, 1.1), ("it.", 1.15, 1.4)])
    write(d / "work/probe.json", dict(read(d / "work/probe.json"), fps=dict(measured_fps=30.0)))
    renders = d / "work/renders"
    renders.mkdir()
    old = dict(fps=30, speed=1.0, segments=[dict(src_in_f=0, src_out_f=12, out_in_f=0, out_out_f=12)])
    write(d / "work/cuts.json", old)
    (renders / "master-100x.mp4").write_bytes(b"0.2.4")
    write(d / "work/edl.json", [dict(src_in=.45, src_out=1.45, take=1)])
    p = run(S / "takes.py", [d / "work", "--edl", d / "work/edl.json", "--take", "1:%s:%s" % (d / "work", d / "work/edit_map.json")], d)
    ck("old master, takes.py: the re-cut records the old cut", p.returncode == 0
       and rt.stale_cut(renders / "master-100x.mp4", read(d / "work/cuts.json"))
       and not rt.stale_cut(renders / "master-100x.mp4", old), (p.stderr, sorted(x.name for x in renders.iterdir())))


EAR_JS = """
const fs = require('node:fs'), path = require('node:path'), {pathToFileURL} = require('node:url')
const [reel, src, out] = process.argv.slice(1)
fs.writeFileSync(out, require('node:module').stripTypeScriptTypes(fs.readFileSync(src, 'utf8')))
import(pathToFileURL(out).href).then(L => {
  const list = dir => L.ok(!fs.existsSync(dir) ? [] : fs.readdirSync(dir, {withFileTypes: true}).filter(e => e.isFile())
    .map(e => { const s = fs.statSync(path.join(dir, e.name)); return {name: e.name, kind: 'file', size: s.size, mtimeMs: s.mtimeMs} }))
  const r = {name: 'r', json: {}, probe: {}, lists: {root: list(reel), raw: list(path.join(reel, 'raw')),
    work: list(path.join(reel, 'work')), renders: list(path.join(reel, 'renders')), sound: list(path.join(reel, 'sound'))}}
  console.log(L.isDone(L.PARTS.find(s => s.name === 'Listen').rule, r))
})
"""


def ear_done(d):
    """The hub's own rule (hooks/mod/logic.ts): is the ear pass done for this reel?"""
    p = subprocess.run(["node", "-e", EAR_JS, str(d), str(P / "hooks/mod/logic.ts"), str(d / "logic.mjs")],
                       capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stderr
    return p.stdout.strip().splitlines()[-1] == "true"


@case
def ask_first(scratch):
    """F2: a Send whose marks cut nothing writes nothing, so the ear pass stays open until the user says yes."""
    d, p, before = on_cut(scratch, lambda words: [
        dict(type="cut", a=round(words[1]["out_start"] + .01, 3), b=round(words[1]["out_start"] + .06, 3)),
        dict(type="note", a=.5, text="nice")])
    edl = (d / "work/edl.json").read_bytes()
    ck("ask first: says nothing was cut and asks, naming --as-is", p.returncode == 0
       and "Nothing to cut" in p.stdout and "--as-is" in p.stdout and "nice" in p.stdout, p.stdout + p.stderr)
    ck("ask first: no command, no new edl", not any(x.startswith("<editor python>") for x in p.stdout.splitlines())
       and (d / "work/edl.json").read_bytes() == edl and not (d / "work/tweak-cuts.json").exists(), p.stdout)
    ck("ask first: the ear pass is not done", not ear_done(d))
    q = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work", "--as-is"], d)
    ck("ask first: --as-is signs off", q.returncode == 0 and "This is the sign-off" in q.stdout, q.stdout + q.stderr)
    if q.returncode == 0:
        t.gaps(d, printed(q))
        ck("ask first: the cut is unchanged and the ear pass is done", (d / "work/cuts.json").read_bytes() == before
           and ear_done(d), read(d / "work/cuts.json"))
    d, p, _ = on_cut(scratch, lambda words: [
        dict(type="cut", a=round(words[1]["out_start"] + .01, 3), b=round(words[1]["out_start"] + .06, 3))], 1.15)
    q = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work", "--as-is"], d)
    ck("ask first: with a new speed, --as-is renders it and is not the sign-off", "--speed 1.15" in q.stdout
       and "not the sign-off" in q.stdout and "This is the sign-off" not in q.stdout, q.stdout + q.stderr)
    # the user sends new marks while Claude is asking; their yes was to keeping the cut, not to these
    d, p, _ = on_cut(scratch, lambda words: [
        dict(type="cut", a=round(words[1]["out_start"] + .01, 3), b=round(words[1]["out_start"] + .06, 3))])
    edl, sent = (d / "work/edl.json").read_bytes(), read(d / "tweak-selection.json")
    word = read(d / "tweak-board.config.json")["words"][1]
    sent["marks"] = [dict(type="cut", a=round(word["t"] - .01, 3), b=round(word["t"] + 1.0, 3))]
    (d / "tweak-selection.json").write_text(json.dumps(sent), encoding="utf-8")
    q = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work", "--as-is"], d)
    ck("ask first: --as-is never applies newer marks that do cut", q.returncode == 3 and "Ask which they want" in q.stderr
       and (d / "work/edl.json").read_bytes() == edl and not (d / "work/tweak-cuts.json").exists(), q.stdout + q.stderr)


@case
def other_speed_kept(scratch):
    """F3: a good render clears only the leftovers of the files it replaced, never another speed's finished one."""
    import render
    d = Path(tempfile.mkdtemp(prefix="leftover-", dir=scratch))
    work, renders = d / "work", d / "work/renders"
    write(work / "probe.json", dict(fps_flag="-fps_mode"))
    write(work / "cuts.json", dict(fps=30, speed=1.0, segments=[dict(src_in_f=0, src_out_f=30, out_in_f=0, out_out_f=30)]))
    renders.mkdir()
    for name in ("master-115x.mp4.77.partial", "master-100x.mp4.88.partial", "scrub-100x.mp4.88.partial"):
        (renders / name).write_bytes(b"FINISHED")
    stub_render(render, work, 30)
    left = sorted(x.name for x in renders.glob("*.partial"))
    ck("other speed: its finished copy is kept, this speed's leftovers go", left == ["master-115x.mp4.77.partial"], left)


def stub_render(render, work, frames, *more):
    """render.py --master --scrub with a stand-in ffmpeg that writes its output. Returns what it printed."""
    real = render.subprocess.Popen
    render.FFMPEG, render.find_tools, render.gpu.h264 = "ffmpeg", lambda: None, lambda *a: []
    render.sample_rate, render.review_page.write = lambda *a: 48000, lambda *a: "page"
    render.probe_out, render.count_frames = lambda p: dict(format=dict(duration="1"), streams=[{}]), lambda p: frames

    def popen(cmd, **kw):
        Path(cmd[-1]).write_bytes(b"VIDEO")
        return real([sys.executable, "-c", "pass"], **kw)
    out = io.StringIO()
    render.subprocess.Popen, sys.argv = popen, ["render.py", str(work), "raw.mp4", "--master", "--scrub", *map(str, more)]
    try:
        with contextlib.redirect_stdout(out):
            render.main()
    finally:
        render.subprocess.Popen = real
    return out.getvalue()


@case
def grade_for_other_recordings(scratch):
    """F4: a grade picked for other recordings is not burned in, and colour is offered again."""
    import hashlib, render
    render.footage_guard = lambda *a: None
    said = "colour was picked for other recordings, so it comes again after the Listen step"

    def go(cut_takes, grade_takes, picked_on_this_cut=False):
        reel = Path(tempfile.mkdtemp(prefix="regrade-", dir=scratch))
        work = reel / "work"
        cube = reel / "look.cube"
        cube.write_bytes(b"cube")
        entry = dict(cube="look.cube", cube_sha=hashlib.sha256(b"cube").hexdigest())
        write(reel / "grade.json", dict(entry, **(dict(takes={n: entry for n in grade_takes}) if grade_takes else {})))
        write(reel / "grade-choice.json", dict(choice="B"))
        segs = [dict(src_in_f=30 * i, src_out_f=30 * i + 30, out_in_f=30 * i, out_out_f=30 * i + 30, take=int(n))
                for i, n in enumerate(cut_takes or ["1"])]
        cuts = dict(fps=30, speed=1.0, segments=segs)
        if cut_takes:
            cuts["takes"] = {n: dict(raw="raw%s.mp4" % n, work="work/take%s" % n) for n in cut_takes}
        for n in cut_takes or []:
            write(work / ("take%s" % n) / "probe.json", dict(fps_flag="-fps_mode"))
        write(work / "probe.json", dict(fps_flag="-fps_mode"))
        write(work / "cuts.json", cuts)
        cut_at = (work / "cuts.json").stat().st_mtime + (5 if picked_on_this_cut else -5)
        os.utime(reel / "grade.json", (cut_at, cut_at))
        text = stub_render(render, work, 30 * len(segs), "--grade", reel / "grade.json")
        graph = (work / "_graph-master-100x.txt").read_text(encoding="utf-8")
        return said in text, "lut3d" in graph, (reel / "grade-choice.json").exists(), text

    for label, cut_takes, grade_takes, fits in (
            ("recordings 1+3, grade for 1+2", ["1", "3"], ["1", "2"], False),
            ("one recording, grade for 1+2", None, ["1", "2"], False),
            ("recordings 1+2, grade for one", ["1", "2"], None, False),
            ("the same recordings", ["1", "2"], ["1", "2"], True),
            ("one recording, its grade", None, None, True)):
        told, burned, choice, text = go(cut_takes, grade_takes)
        ck("grade, %s: %s" % (label, "burned in" if fits else "left out, colour offered again"),
           (told, burned, choice) == (not fits, fits, fits), (told, burned, choice, text))
    # the match between recordings was refused, so the pick was saved without them: asked for again it would never end
    told, burned, choice, text = go(["1", "2"], None, picked_on_this_cut=True)
    ck("grade, picked on this very cut without a match: burned in, not asked for again", (told, burned, choice) ==
       (False, True, True), (told, burned, choice, text))


@case
def board_on_old_master(scratch):
    """F6: the Sound Board is not built on the sound of the cut before."""
    from unittest.mock import patch
    sys.path.insert(0, str(P / "skills/reel-sound-pass/scripts"))
    import new_board, runtime as rt
    root = Path(tempfile.mkdtemp(prefix="oldsound-", dir=scratch))
    reel = root / "videos/test"
    (reel / "work/renders").mkdir(parents=True)
    (reel / "work/renders/master-100x.mp4").write_bytes(b"fixture")
    cuts = dict(fps=30, speed=1.0, segments=[dict(src_in_f=0, src_out_f=90, out_in_f=0, out_out_f=90)])
    write(reel / "work/cuts.json", cuts)
    write(reel / "config.json", dict(picture_url="work/renders/master-100x.mp4"))

    def build():
        out = io.StringIO()
        with patch.object(new_board, "workspace", return_value=(root / "editor", root / "videos")), \
             patch.object(new_board, "probe", return_value={"dur": 3, "fps": 30}), \
             patch.object(new_board.measure_sfx, "measure_dir", return_value={"hits": [], "beds": []}), \
             patch.object(new_board.make_waveforms, "make"), \
             patch.object(new_board, "decode", side_effect=RuntimeError("No audio")), \
             patch.object(new_board.music_fit, "speech_spans", return_value=[]), contextlib.redirect_stdout(out):
            return new_board.main(["--reel", "test", "--bed-gain", "-18"]), out.getvalue()

    (reel / "work/renders/master-100x.cut").write_text("another cut", encoding="utf-8")
    code, out = build()
    ck("sound board: a master from the cut before stops it, in plain words", code != 0 and rt.STALE_CUT in out
       and "cues" not in read(reel / "config.json"), (code, out))
    (reel / "work/renders/master-100x.cut").write_text(rt.cut_fingerprint(cuts), encoding="utf-8")
    code, out = build()
    ck("sound board: a current master builds it", code == 0 and "cues" in read(reel / "config.json"), (code, out))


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
