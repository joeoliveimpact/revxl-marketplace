#!/usr/bin/env python3
"""The cut never loses a word: synthetic takes through make_board -> selection_to_edl -> gaps.py.

usage: python tests/editor/cut_words_test.py <scratch-dir> [--case NAME]
Prints PASS/FAIL per check; exit 0 only when no checks fail.
"""
import argparse, array, json, math, re, shlex, subprocess, sys, tempfile, wave
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
P = REPO / "plugins/editor-superengine"
S = P / "skills/reel-first-cuts/scripts"
sys.path.insert(0, str(P / "skills/_shared"))
sys.path.insert(0, str(S))
import build_edit_map as bem  # noqa: E402

fails, CASES = [], {}


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)


def case(f):
    CASES[f.__name__] = f
    return f


def read(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def write(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(json.dumps(obj, indent=1).encode("utf-8"))


def run(script, args, d):
    return subprocess.run([sys.executable, "-X", "utf8", "-I", str(script), *map(str, args)], cwd=d,
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)


def reel(scratch, words, silences=None, dur=None):
    """A reel folder for words [(text, start, end[, transcriber start])]: speech is loud inside [start, end]."""
    d = Path(tempfile.mkdtemp(prefix="words-", dir=scratch))
    (d / "work").mkdir()
    dur = dur or words[-1][2] + 0.5
    loud = lambda t: any(a <= t < b for _, a, b, *_ in words)
    with wave.open(str(d / "work/tx.16k.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes(array.array("h", (int(8000 * math.sin(i / 5)) if loud(i / 16000) else 0
                                        for i in range(int(dur * 16000)))).tobytes())
    W = [dict(id="w_%04d" % i, word=x[0], start=x[1], end=x[2], parakeet_start=x[3] if len(x) > 3 else x[1],
              status="aligned") for i, x in enumerate(words)]
    if silences is None:
        silences = bem.islands(str(d / "work/tx.16k.wav"), -48.0)
    em = dict(version=1, duration=round(dur, 3), calibration={"threshold_db": -48.0},
              audio_sha256=bem.audio_sha256(str(d / "work/tx.16k.wav")), words=W, events=[],
              silences=[dict(id="s_%04d" % i, start=a, end=b) for i, (a, b) in enumerate(silences)])
    em["word_list_hash"] = bem.word_list_hash(bem.board_sequence(em))
    write(d / "work/edit_map.json", em)
    write(d / "work/probe.json", dict(out_rate=30, input="raw.mp4",
                                      calibration=dict(speech_db=-40.0, gap_db=-45.0, speech_run_windows=4)))
    write(d / "work/envelope.json", dict(win_s=0.01, db=[-20.0 if loud(k * 0.01 + 0.005) else -70.0
                                                         for k in range(int(dur * 100))]))
    write(d / "shots.json", dict(vocab=["face"], default="face"))
    return d


def board(d, script):
    (d / "script.md").write_text(script, encoding="utf-8")
    p = run(S / "make_board.py", ["--script", d / "script.md", "--take",
                                  "1:%s:%s" % (d / "work/edit_map.json", d / "work/tx.16k.wav"),
                                  "--shots", d / "shots.json", "--reel", "syn", "-o", d], d)
    assert p.returncode == 0, p.stdout + p.stderr
    return read(d / "cut-board.config.json")


def send(d, cfg):
    """The page's untouched Send: default picks, the repeated phrases it seeds as struck."""
    lines = []
    for ln in cfg["lines"]:
        rm = {str(j): [w["i"] for w in a["words"] if any(r["drop_from"] <= w["i"] < r["drop_to"] for r in a["sub_retakes"])]
              for j, a in enumerate(ln["attempts"])}
        lines.append(dict(id=ln["id"], pick=ln["default"], drop=ln["default"] is None, rm=rm, sil={}, gap_after=None))
    sel = dict(lines=lines, gap_default_ms=150, speed=1.0, board_hash=cfg["board_hash"],
               word_list_hash={n: t["word_list_hash"] for n, t in cfg["takes"].items()})
    write(d / "cut-selection.json", sel)
    return sel


def cut(d, *extra):
    """selection_to_edl.py, then the gaps.py command it prints. Returns the kept source spans in seconds."""
    p = run(S / "selection_to_edl.py", [d / "cut-selection.json", d / "cut-board.config.json", *extra], d)
    assert p.returncode == 0, p.stdout + p.stderr
    line = next(x for x in p.stdout.splitlines() if x.startswith("<editor python>"))
    return gaps(d, line)


def gaps(d, line):
    args = shlex.split(line.split("gaps.py\"", 1)[1])
    p = run(S / "gaps.py", args, d)
    assert p.returncode == 0, p.stdout + p.stderr
    c = read(d / "work/cuts.json")
    return [(s["src_in_f"] / c["fps"], s["src_out_f"] / c["fps"]) for s in c["segments"]]


def sent_words(d):
    """Every word the Send keeps: the picked attempt's words that are not struck, as edit-map words."""
    cfg, sel, em = read(d / "cut-board.config.json"), read(d / "cut-selection.json"), read(d / "work/edit_map.json")
    ids = []
    for ln, l in zip(cfg["lines"], sel["lines"]):
        if l["pick"] is None or l["drop"]:
            continue
        att = ln["attempts"][l["pick"]]
        rm = set(l["rm"].get(str(l["pick"]), []))
        ids += [cfg["takes"][str(att["take"])]["words"][w["i"]]["id"] for w in att["words"] if w["i"] not in rm]
    by = {w["id"]: w for w in em["words"]}
    return [by[i] for i in ids]


def lost(words, spans):
    """The words not wholly inside one kept span."""
    return [w["word"] for w in words if not any(a - 0.001 <= w["start"] and w["end"] <= b + 0.001 for a, b in spans)]


@case
def last_word(scratch):
    """The transcriber starts the last word early, so the pause before it sits 'after its start'."""
    w = [("We", .5, .7), ("tested", .75, 1.1), ("it", 1.15, 1.3), ("all", 1.35, 1.6), ("today.", 2.5, 2.9, 1.58)]
    d = reel(scratch, w)
    cfg = board(d, "We tested it all today.\n")
    a = cfg["lines"][0]["attempts"][0]
    ck("last word: the board's own span holds it", a["src_out"] >= 2.9, (a["src_out"], a["silences"]))
    send(d, cfg)
    spans = cut(d)
    ck("last word: every sent word survives gaps", not lost(sent_words(d), spans), (lost(sent_words(d), spans), spans))
    # a board built before the fix: a span that stops in the pause before the last word
    a.update(src_out=2.14, silences=[dict(a=1.6, b=2.5, after=a["words"][-1]["i"])])
    cfg["board_hash"] = bem.board_hash(cfg)
    write(d / "cut-board.config.json", cfg)
    send(d, cfg)
    spans = cut(d)
    ck("last word: an older board's Send keeps it too", not lost(sent_words(d), spans), (lost(sent_words(d), spans), spans))


@case
def tweak_join(scratch):
    """A mark across a join that reaches into the next piece's first word: never cut it without saying so."""
    w = [("Look", .3, .7), ("here.", .75, 1.2), ("Anthropic's", 3.0, 3.8), ("new.", 3.85, 4.2)]
    d = reel(scratch, w)
    em = read(d / "work/edit_map.json")
    edl = [dict(src_in=.2, src_out=1.4), dict(src_in=2.8, src_out=4.4)]
    cuts = dict(fps=30, speed=1.0, segments=[dict(src_in_f=6, src_out_f=42, out_in_f=0, out_out_f=36),
                                             dict(src_in_f=84, src_out_f=132, out_in_f=36, out_out_f=84)])
    cut_t = {"w_0000": .1, "w_0001": .55, "w_0002": 1.4, "w_0003": 2.25}

    def mark(a, b):
        write(d / "work/cuts.json", cuts)
        write(d / "work/edl.json", edl)
        write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
            dict(id=x["id"], w=x["word"], t=cut_t[x["id"]]) for x in em["words"]]))
        write(d / "tweak-selection.json", dict(version="v1", marks=[dict(type="cut", a=a, b=b)]))
        return run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d)

    p = mark(1.1, 1.6)          # 0.2 s into "Anthropic's", a quarter of it
    ck("tweak: a mark reaching into an unmarked word keeps it and says so",
       p.returncode == 0 and "Kept 'Anthropic's': your mark only touched part of it" in p.stdout, (p.stdout, p.stderr))
    spans = gaps(d, next(x for x in p.stdout.splitlines() if x.startswith("<editor python>")))
    ck("tweak: and it survives gaps whole", not lost(em["words"], spans), (lost(em["words"], spans), spans))
    p = mark(1.1, 1.42)         # a hair past its start: trim the mark to the word
    ck("tweak: a hair over the word is trimmed to it", p.returncode == 0, p.stderr)
    spans = gaps(d, next(x for x in p.stdout.splitlines() if x.startswith("<editor python>")))
    ck("tweak: the unmarked word survives gaps", not lost(em["words"], spans), (lost(em["words"], spans), spans))
    p = mark(1.1, 2.1)          # nearly all of it: the user marked it, so it goes
    ck("tweak: a word the mark covers is still cut", p.returncode == 0, p.stderr)
    spans = gaps(d, next(x for x in p.stdout.splitlines() if x.startswith("<editor python>")))
    ck("tweak: the marked word is gone", [x for x in lost(em["words"], spans)] == ["Anthropic's"],
       (lost(em["words"], spans), spans))


def said(text, at, step=.35):
    return [(w, round(at + k * step, 2), round(at + k * step + .3, 2)) for k, w in enumerate(text.split())]


@case
def restart(scratch):
    """"Hook, three openings, eat / three openings, each ..." : the first word is only said before the restart."""
    line = "Hook, three openings, each with the line, the text, and the visual."
    w = said("Hook, three openings, eat three openings, each with the line, the text,", .5) + said(line.split(" ", 1)[1], 6.0)
    d = reel(scratch, w)
    cfg = board(d, line + "\n")
    send(d, cfg)
    got = " ".join(x["word"] for x in sent_words(d))
    ck("restart: the Send says the whole line once", got == line, (got, [a["text"] for a in cfg["lines"][0]["attempts"]]))
    spans = cut(d)
    ck("restart: every sent word survives gaps", not lost(sent_words(d), spans), (lost(sent_words(d), spans), spans))

    full = "So here is the thing you need to know today."
    w = said(full, .5) + said(full.split(" ", 1)[1], 5.0)
    d = reel(scratch, w)
    cfg = board(d, full + "\n")
    ln = cfg["lines"][0]
    ck("restart: two whole takes stay two takes", len(ln["attempts"]) == 2, [a["text"] for a in ln["attempts"]])
    ck("restart: the board says the chosen take lost the first word", "So" in ln.get("warn", ""), ln.get("warn"))


@case
def long_stumble(scratch):
    """A stumble that repeats more than four words strikes the first read only."""
    once = "we ship the whole edit to your phone tonight."
    w = said("So today " + once.rsplit(" ", 2)[0], .5) + said(once, 4.5)
    d = reel(scratch, w)
    cfg = board(d, "So today " + once + "\n")
    send(d, cfg)
    got = " ".join(x["word"] for x in sent_words(d))
    ck("stumble: the kept read is whole", got.endswith("we ship the whole edit to your phone tonight."),
       (got, [(a["text"], a["sub_retakes"]) for a in cfg["lines"][0]["attempts"]]))


@case
def word_decay(scratch):
    """A cut end 17 ms past a frame must not be floored back into the word's tail."""
    import gaps as g
    c = g.snap_cuts([[1.0, 2.85 - .01]], 30, words=[dict(start=2.4, end=2.82)])["segments"][0]
    ck("decay: the end frame covers the whole kept span", c["src_out_f"] / 30 >= 2.84, c)
    c = g.snap_cuts([[1.0, 2.84]], 30, words=[dict(start=2.4, end=2.82), dict(start=2.85, end=3.0)])["segments"][0]
    ck("decay: rounding out never pulls in the next word", c["src_out_f"] / 30 <= 2.85, c)


@case
def short_beat(scratch):
    """A pause a float hair over the beat cap leaves a 20 ms deletion with no word in it: no crash."""
    import gaps as g
    words = [("Wait,", 3.6, 3.87), ("then.", 4.19, 4.6)]
    env = g.Env([-20.0 if any(a <= (k + .5) * .01 < b for _, a, b in words) else -70.0 for k in range(500)], .01,
                dict(speech_db=-40.0, speech_run_windows=4))
    env.silences = lambda a, b, m: [(387 * .01, 419 * .01)]   # float: just over 0.320 s, trims 0.0200
    dels, log = g.plan([dict(src_in=3.55, src_out=4.65)], env,
                       dict(internal=.15, join=.15, beat_join=.32, lead=.08, tail=.1, min_gap=.1), .03, .5, [],
                       words=[dict(word=w, start=a, end=b) for w, a, b in words], beat=.3)
    ck("short beat: no crash, at most a 20 ms trim", all(b - a <= .021 for a, b in dels[0]), dels)


@case
def kept_ending(scratch):
    """Only a kept ending lifts the tail trim: a pause ruling touching the last piece does not."""
    import gaps as g
    env = g.Env([-20.0 if 100 <= k < 200 else -70.0 for k in range(500)], .01, dict(speech_db=-40.0, speech_run_windows=4))
    caps = dict(internal=.15, join=.15, beat_join=.32, lead=.08, tail=.1, min_gap=.1)
    as_spoken = [(3.7, 4.05, 9.0)]   # the Cut Board's pause ruling after the last line
    for protect, ending, cut_from in (([], None, 2.1), (as_spoken, None, 2.1), ([], (1.95, 3.5), 3.5)):
        dels, _ = g.plan([dict(src_in=.95, src_out=4.0)], env, caps, .03, .5, protect, ending=ending)
        tail = [a for a, b in dels[0] if b == 4.0]
        ck("ending kept: tail trimmed from %.1f" % cut_from, len(tail) == 1 and abs(tail[0] - cut_from) < .02, dels)


@case
def changed_line(scratch):
    """A script line changed after the picks were made: say which line, never crash."""
    w = said("We open with this.", .5) + said("We open with this.", 3.0) + said("Then we close.", 6.0)
    d = reel(scratch, w)
    cfg = board(d, "We open with this.\nThen we close.\n")
    send(d, cfg)
    (d / "old-config.json").write_bytes((d / "cut-board.config.json").read_bytes())
    board(d, "Something nobody said here at all.\nThen we close.\n")
    p = run(S / "port_selection.py", [d / "cut-selection.json", d / "old-config.json", d / "cut-board.config.json",
                                      "-o", d / "new-selection.json"], d)
    ck("changed line: port names the line", p.returncode == 1 and "L01" in p.stderr and "Traceback" not in p.stderr,
       (p.returncode, p.stderr[-600:]))
    p = run(S / "selection_to_edl.py", [d / "cut-selection.json", d / "cut-board.config.json"], d)
    ck("changed line: the old picks are refused in plain words", p.returncode != 0 and "L01" in p.stderr
       and "out of range" not in p.stderr, (p.returncode, p.stderr[-600:]))


@case
def one_word_line(scratch):
    """A line that is one word ("Pro.") takes its own place in the script, not every time the word is said."""
    a, b = "Use the pro plan for the big jobs.", "Then ship it to the pro team."
    w = said(a, .5) + said("Pro.", 4.0) + said(b, 5.5)
    d = reel(scratch, w)
    cfg = board(d, "%s\nPro.\n%s\n" % (a, b))
    got = {ln["id"]: [x["text"] for x in ln["attempts"]] for ln in cfg["lines"]}
    ck("one word: its own line only", got == {"L01": [a], "L02": ["Pro."], "L03": [b]}, got)


@case
def join_message(scratch):
    """boundary_audit only says the user made a cut where the user struck a word."""
    d = reel(scratch, said("We open here.", .5) + said("Then we close.", 3.0))
    cfg = board(d, "We open here.\nThen we close.\n")
    sel = send(d, cfg)
    write(d / "work/segments.json", [[.45, 1.3], [2.95, 4.2]])   # the first cut ends inside "here."
    write(d / "work/edl.json", [dict(src_in=.45, src_out=1.3, line="L01", take=1),
                                dict(src_in=2.95, src_out=4.2, line="L02", take=1)])
    p = run(S / "boundary_audit.py", [d / "work", d / "work/edit_map.json"], d)
    ck("join: nobody struck anything, so it is not the user's cut",
       p.returncode == 1 and "you cut nothing there" in p.stdout and "the user made" not in p.stdout, p.stdout)
    sel["lines"][0]["rm"] = {str(sel["lines"][0]["pick"]): [cfg["lines"][0]["attempts"][0]["words"][-1]["i"]]}
    write(d / "cut-selection.json", sel)
    p = run(S / "boundary_audit.py", [d / "work", d / "work/edit_map.json"], d)
    ck("join: a struck word beside the edge is still the user's cut", "a cut the user made" in p.stdout, p.stdout)


def chunks(*parts):
    """Words for the sentences one after another, half a second apart."""
    out = []
    for text in parts:
        out += said(text, out[-1][2] + .5 if out else .5)
    return out


@case
def one_word_orders(scratch):
    """A one-word line before, after and between lines holding its word, with retakes and chatter: the Send says
    every script line once, and each line gets its own attempt."""
    holds = dict(inside="Use the pro plan for big jobs.", starts="Pro tip number one for you.",
                 ends="Then ship it like a pro.", free="This tool is completely free.")
    reads = dict(once=["Pro."], twice=["Pro.", "Pro."], chatter=["Pro.", "no wait sorry", "Pro."])
    bad, n = [], 0
    for before, after in (("inside", "ends"), (None, "starts"), ("ends", None), ("ends", "starts"), ("starts", "inside"),
                          ("free", "starts")):
        word = "Free." if before == "free" else "Pro."
        for name, take in reads.items():
            take = [word if x == "Pro." else x for x in take]
            pre, post = ([holds[before]] if before else []), ([holds[after]] if after else [])
            script = pre + [word] + post
            d = reel(scratch, chunks(*(pre + take + post)))
            cfg = board(d, "\n".join(script) + "\n")
            send(d, cfg)
            got = " ".join(x["word"] for x in sent_words(d))
            alone = [a["text"] for ln in cfg["lines"] if ln["text"] == word for a in ln["attempts"]]
            n += 1
            if (got != " ".join(script) or len(alone) != name.count("once") + 2 * (name != "once")
                    or not all(ln["attempts"] for ln in cfg["lines"]) or len(cfg["lines"]) != len(script)):
                bad.append((before, after, name, got, [(ln["id"], [a["text"] for a in ln["attempts"]])
                                                       for ln in cfg["lines"]]))
    ck("one word: %d orders say every line once" % n, not bad, (len(bad), bad[:3]))
    d = reel(scratch, chunks(holds["inside"], holds["starts"]))
    cfg = board(d, "%s\nPro.\n%s\n" % (holds["inside"], holds["starts"]))
    got = {ln["id"]: len(ln["attempts"]) for ln in cfg["lines"]}
    ck("one word: a line nobody said is shown as not found", got == {"L01": 1, "L02": 0, "L03": 1}, got)


@case
def one_frame_over(scratch):
    """A recording that stops right after the last word: the rounded-out end asks for one frame it lacks."""
    import render, runtime as rt
    d = Path(tempfile.mkdtemp(prefix="over-", dir=scratch))
    ff, raw, out = rt.tool("ffmpeg"), d / "raw.mp4", d / "cut.mp4"
    subprocess.run([ff, "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=30", "-f", "lavfi", "-i",
                    "sine=sample_rate=48000", "-t", "1", "-pix_fmt", "yuv420p", str(raw)], check=True, timeout=60)
    for speed, total in ((1.0, 31), (1.15, 27)):
        g = d / "graph.txt"
        g.write_text(render.build_graph(dict(fps=30, speed=speed, segments=[
            dict(src_in_f=0, src_out_f=31, out_in_f=0, out_out_f=total)]), 48000, "null"), encoding="utf-8")
        subprocess.run([ff, "-y", "-v", "error", "-i", str(raw), "-filter_complex_script", str(g), "-map", "[v]",
                        "-map", "[a]", str(out)], check=True, timeout=60)
        n = render.count_frames(out)
        ck("one frame over: speed %s renders every frame the cut lists" % speed, n == total, (n, total))


@case
def tweak_both_ends(scratch):
    """A mark starting inside a word is judged like one ending in it, and touching marks count together."""
    w = [("Look", .3, .7), ("here.", .75, 1.25), ("Then", 3.0, 3.4), ("go.", 3.45, 3.9)]
    d = reel(scratch, w)
    em = read(d / "work/edit_map.json")
    edl = [dict(src_in=.2, src_out=1.4), dict(src_in=2.8, src_out=4.2)]
    cuts = dict(fps=30, speed=1.0, segments=[dict(src_in_f=6, src_out_f=42, out_in_f=0, out_out_f=36),
                                             dict(src_in_f=84, src_out_f=126, out_in_f=36, out_out_f=78)])
    cut_t = {"w_0000": .1, "w_0001": .55, "w_0002": 1.4, "w_0003": 1.85}

    def mark(*spans):
        write(d / "work/cuts.json", cuts)
        write(d / "work/edl.json", edl)
        write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
            dict(id=x["id"], w=x["word"], t=cut_t[x["id"]]) for x in em["words"]]))
        write(d / "tweak-selection.json", dict(version="v1", marks=[dict(type="cut", a=a, b=b) for a, b in spans]))
        p = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d)
        line = next((x for x in p.stdout.splitlines() if x.startswith("<editor python>")), None)
        return p, lost(em["words"], gaps(d, line)) if line else None

    p, gone = mark((.65, 1.2))   # "here." is 0.55-1.05 in the cut: the mark covers 80% of it
    ck("tweak start: a word mostly covered is cut", p.returncode == 0 and gone == ["here."],
       (p.returncode, gone, p.stderr))
    p, gone = mark((.90, 1.04))  # only its tail: nothing else under the mark
    ck("tweak: marks that would cut nothing at all say so and carry on", p.returncode == 0 and gone == []
       and "Nothing to cut, carried on" in p.stdout and "'here.'" in p.stdout, (p.returncode, gone, p.stdout, p.stderr))
    p, gone = mark((.90, 1.35))  # its last 30% plus the pause after it
    ck("tweak start: a word barely covered is kept, the rest is cut", p.returncode == 0 and gone == []
       and "Kept 'here.'" in p.stdout, (p.returncode, gone, p.stdout))
    p, gone = mark((1.04, 1.2))  # a hair of its end
    ck("tweak start: a hair over the end leaves the word", p.returncode == 0 and gone == [], (p.returncode, gone))
    p, gone = mark((.55, .75), (.75, 1.1))
    ck("tweak: two touching marks that cover a word cut it", p.returncode == 0 and gone == ["here."],
       (p.returncode, gone, p.stderr))


@case
def ending_from_the_board(scratch):
    """A wink after the last word, kept from the board's own Send all the way to cuts.json."""
    w = said("That is all.", .5)   # "all." ends at 1.5
    d = reel(scratch, w, dur=4.5)
    send(d, board(d, "That is all.\n"))
    end = cut(d, "--ending", "2")[-1][1]
    ck("ending: two seconds after the last word are kept", 3.45 <= end <= 3.6, end)
    end = cut(d, "--ending", "30")[-1][1]
    ck("ending: never past the recording", 4.4 <= end <= 4.5 + 1 / 30, end)
    ck("ending: without it the tail is trimmed", cut(d)[-1][1] < 2.0, cut(d))
    d = reel(scratch, w + said("oh", 2.4), dur=4.5)
    cfg = board(d, "That is all.\n")
    sel = send(d, cfg)
    j = str(sel["lines"][0]["pick"])
    sel["lines"][0]["rm"] = {j: [x["i"] for x in cfg["lines"][0]["attempts"][0]["words"] if x["w"] == "oh"]}
    write(d / "cut-selection.json", sel)
    end = cut(d, "--ending", "2")[-1][1]
    ck("ending: a struck word after it never comes back", end <= 2.4 + 1 / 30, end)


@case
def three_reads(scratch):
    """Full read, a broken one, full read: the last one is kept whole."""
    import make_board as mb
    line = ["w%d" % i for i in range(8)]
    toks = line + line[:7] + line
    drop = {i for a, b in mb.sub_retakes([dict(word=t, start=i * .35) for i, t in enumerate(toks)], 0, len(toks))
            for i in range(a, b)}
    kept = [t for i, t in enumerate(toks) if i not in drop]
    ck("three reads: the line stays whole", kept == line, kept)


@case
def one_word_said(scratch):
    """A one-word line that was said always has a take, whatever longer lines share its word."""
    free = ["Free.", "Grab it today.", "It is free. Grab a seat."]
    for name, script, parts, solo in (
            ("unsaid line starts with it", ["Pro tip.", "Pro."], ["Pro."], "Pro."),
            ("unsaid line ends with it", ["Free.", "Get it free.", "I saved 3 hours every week."],
             ["Free.", "I saved 3 hours every week."], "Free."),
            ("a later line says it the same way", free, free, "Free."),
            ("unsaid line, retake and chatter", ["Done.", "Get it done.", "We tested it all today."],
             ["Done.", "Done.", "no wait sorry", "We tested it all today."], "Done."),
            ("two shared words", ["Go.", "Now.", "Go now.", "Get it now."], ["Go.", "Now.", "get it now."], "Go."),
            ("the same one-word line twice", ["Go.", "Do this.", "Go."], ["Go.", "Do this.", "Go."], "Go.")):
        d = reel(scratch, chunks(*parts))
        cfg = board(d, "\n".join(script) + "\n")
        got = [(ln["text"], [a["text"] for a in ln["attempts"]]) for ln in cfg["lines"]]
        mine = [ln["attempts"] for ln in cfg["lines"] if ln["text"] == solo]
        ck("one word said, %s: it has a take" % name,
           all(x and x[-1]["text"].split()[0] == solo for x in mine), got)


@case
def ending_after_tweak(scratch):
    """A Tweak round on the last line leaves the kept ending on."""
    import word_map
    d = reel(scratch, said("So that is all.", .5), dur=4.5)   # "all." ends at 1.85
    send(d, board(d, "So that is all.\n"))
    before = cut(d, "--ending", "2")
    em, cuts = read(d / "work/edit_map.json"), read(d / "work/cuts.json")
    words = word_map.build(cuts, em, word_map.read_edl(d / "work/edl.json"))["words"]
    write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
        dict(id=w["id"], w=w["word"], t=round(w["out_start"], 3)) for w in words]))
    so = next(w for w in words if w["word"] == "So")
    write(d / "tweak-selection.json", dict(version="v1", marks=[dict(type="cut", a=0.0, b=round(so["out_end"], 3))]))
    p = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d)
    assert p.returncode == 0, p.stdout + p.stderr
    after = gaps(d, next(x for x in p.stdout.splitlines() if x.startswith("<editor python>")))
    ck("ending: a Tweak round keeps it", abs(after[-1][1] - before[-1][1]) < .04 and after[0][0] > before[0][0],
       (before, after))


@case
def no_mark_rounds(scratch):
    """Five Tweak Sends with no marks in a row: cuts.json never moves."""
    import word_map
    lines = ["We open here now.", "Then we go on, and on.", "Here is the third one.", "And a fourth line now.",
             "Then we close it."]
    words_ = []
    for k, text in enumerate(lines):   # uneven gaps, so the cut ends land on every kind of frame
        words_ += said(text, round(words_[-1][2] + .5 + .033 * (k + 1), 3) if words_ else .5)
    d = reel(scratch, words_)
    send(d, board(d, "\n".join(lines) + "\n"))
    cut(d)
    first = (d / "work/cuts.json").read_bytes()
    seen = []
    for n in range(5):
        cuts, em = read(d / "work/cuts.json"), read(d / "work/edit_map.json")
        words = word_map.build(cuts, em, word_map.read_edl(d / "work/edl.json"))["words"]
        write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
            dict(id=w["id"], w=w["word"], t=round(w["out_start"], 3)) for w in words]))
        write(d / "tweak-selection.json", dict(version="v1", marks=[]))
        p = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d)
        assert p.returncode == 0, p.stdout + p.stderr
        gaps(d, next(x for x in p.stdout.splitlines() if x.startswith("<editor python>")))
        seen.append((d / "work/cuts.json").read_bytes() == first)
    was = [(x["src_in_f"], x["src_out_f"]) for x in json.loads(first)["segments"]]
    now = [(x["src_in_f"], x["src_out_f"]) for x in read(d / "work/cuts.json")["segments"]]
    ck("rounds: the cut has an end on a frame a 6-decimal time rounds above", any(b % 3 == 2 for _, b in was), was)
    ck("rounds: five Sends with no marks leave cuts.json identical", all(seen), (seen, was, now))


@case
def held_frames(scratch):
    """A held piece of an earlier cut comes back on its own frames, even with a word lying across its edge."""
    d = reel(scratch, [("Now", .3, .7), ("more.", 1.98, 2.4)])
    for end, label in ((2.0, "a word across the edge"), (1.98, "the Tweak step's inward trim")):
        write(d / "work/edl.json", [dict(src_in=.2, src_out=end)])
        spans = gaps(d, '<editor python> -X utf8 -I "gaps.py" "%s" --edl "%s" --words "%s" --hold 0.200000:2.000000'
                     % ((d / "work").as_posix(), (d / "work/edl.json").as_posix(), (d / "work/edit_map.json").as_posix()))
        ck("held: %s leaves the frames alone" % label, spans == [(.2, 2.0)], spans)


def tweak(scratch, words, spans_in, marks):
    """One Tweak Send on a hand-made cut: kept source spans in, marks in cut time; returns the words gone."""
    d = reel(scratch, words)
    em = read(d / "work/edit_map.json")
    segs, out = [], 0
    for a, b in spans_in:
        f0, f1 = round(a * 30), round(b * 30)
        segs.append(dict(src_in_f=f0, src_out_f=f1, out_in_f=out, out_out_f=out + f1 - f0))
        out += f1 - f0
    cuts = dict(fps=30, speed=1.0, segments=segs)
    edl = [dict(src_in=a, src_out=b) for a, b in spans_in]
    write(d / "work/cuts.json", cuts)
    write(d / "work/edl.json", edl)
    import word_map
    write(d / "tweak-board.config.json", dict(version="v1", edit_map="work/edit_map.json", words=[
        dict(id=w["id"], w=w["word"], t=round(w["out_start"], 3)) for w in word_map.build(cuts, em, edl)["words"]]))
    write(d / "tweak-selection.json", dict(version="v1", marks=[dict(type="cut", a=a, b=b) for a, b in marks]))
    p = run(S / "tweaks_to_edl.py", [d / "tweak-selection.json", d / "work"], d)
    assert p.returncode == 0, p.stdout + p.stderr
    kept = gaps(d, next(x for x in p.stdout.splitlines() if x.startswith("<editor python>")))
    return lost(em["words"], kept), kept


@case
def tiny_word_between_marks(scratch):
    """Two marks a frame apart with a whole short word between them: the word was not marked."""
    w = [("Look", .3, .7), ("a", .74, .77), ("here.", .81, 1.3), ("Now.", 2.0, 2.4)]
    gone, kept = tweak(scratch, w, [(.2, 2.6)], [(.05, .54), (.57, 1.1)])   # source .25-.74 and .77-1.3
    ck("tiny: the word between the marks stays", gone == ["Look", "here."], (gone, kept))


@case
def overlapped_word(scratch):
    """The word before overlaps the marked one (it is not in the cut): the marked word still goes whole."""
    w = [("We", .3, .7), ("to", 1.0, 2.05), ("go", 1.45, 2.0), ("now.", 2.4, 2.8)]
    gone, kept = tweak(scratch, w, [(.2, .8), (1.4, 3.0)], [(.68, 1.3)])   # source 1.48-2.1
    ck("overlap: the marked word leaves no part playing", "go" in gone
       and not any(a < 1.95 and b > 1.45 + 1 / 30 for a, b in kept), (gone, kept))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scratch")
    ap.add_argument("--case")
    a = ap.parse_args()
    Path(a.scratch).mkdir(parents=True, exist_ok=True)
    for name, f in CASES.items():
        if not a.case or name == a.case:
            try:
                f(Path(a.scratch))
            except Exception as e:
                import traceback; ck(name + " ran", False, traceback.format_exc()[-900:])
    print("%d failed" % len(fails))
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
