#!/usr/bin/env python3
"""Clipped word endings (Joe, 12.31.26: "every last word is cut off"): the cut points, the stop before a render, and the
voice Auphonic sends back. Made-up speech with planted soft endings, shaped like the "Instagram." that was clipped: each
line's last word drops just under the level the cut tools call silence, then trails softly for 240 ms past the time the
word aligner gives it. No real voice, no network, no paid job.

usage: EDITOR_SE_HOME=<installed state> <state python> -X utf8 -I tests/editor/word_endings_test.py <scratch-dir> [--case NAME]
Cases: measure (where a word can still be heard), cut (word map -> Cut Board -> gaps.py keep every ending and still
tighten the pauses), click (a mouth click right after an ending), gate (a clipped ending stops render.py before anything is made), old-reel (a reel started before this fix), tweak (a marked last word),
takes (several recordings), voice (auphonic.py puts the real
endings back, same timing). Each runs well under a minute. Prints PASS/FAIL per check; exit 0 = every check passed.
"""
import argparse, contextlib, importlib.util, io, json, shutil, sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cut_safety_test as cs  # noqa: E402  (PY, run(), ff(), fresh())

SKILLS = HERE.parents[1] / "plugins" / "editor-superengine" / "skills"
SR, TAIL = 48000, 0.24
LINES = ["Alpha bravo charlie.", "Delta echo foxtrot.", "Golf hotel india.", "Juliet kilo lima."]
fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)))
    if not ok:
        fails.append(name)
    return ok


def word_file(d, words):
    """The reel's work/word_map.json and cuts.json, for a cut that is the whole recording at normal speed."""
    import hashlib
    cuts = d / "work" / "cuts.json"
    cuts.write_text(json.dumps(dict(fps=30, speed=1.0, segments=[])), encoding="utf-8")
    (d / "work" / "word_map.json").write_text(json.dumps(dict(
        cuts="work/cuts.json", cuts_sha256=hashlib.sha256(cuts.read_bytes()).hexdigest(),
        words=[dict(word=w["word"], out_start=w["start"], out_end=w["end"]) for w in words])), encoding="utf-8")


def endings():
    spec = importlib.util.spec_from_file_location("word_endings", SKILLS / "_shared" / "word_endings.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def db(x):
    return 10 ** (np.asarray(x) / 20)


def speech(room_db=-58.0, breath=False, click=False, pause=1.2):
    """(samples, words): 4 lines of 3 words, 1.2 s apart. A word is a -20 dB hum; a line's last word then trails from
    -44 to -47 dB over TAIL s, which the aligner's end time leaves out."""
    rng = np.random.default_rng(3)
    n = int(12.0 * SR)
    t = np.arange(n) / SR
    level, words, at = np.zeros(n), [], 0.8
    for line in LINES:
        for k, word in enumerate(line.split()):
            a, b = at, at + 0.36
            level[int(a * SR):int(b * SR)] = db(-20)
            if k == 2:
                i, j = int(b * SR), int((b + TAIL) * SR)
                level[i:j] = db(np.linspace(-44, -47, j - i))
                if breath:
                    level[int((b + 0.45) * SR):int((b + 0.75) * SR)] = db(-42)
                if click:
                    level[int((b + TAIL + 0.13) * SR):int((b + TAIL + 0.18) * SR)] = db(-28)
            words.append(dict(word=" " + word, start=round(a, 3), end=round(b, 3)))
            at = b + (pause if k == 2 else 0.05)
    hum = np.sqrt(2) * (np.sin(2 * np.pi * 180 * t) + np.sin(2 * np.pi * 1300 * t)) / np.sqrt(2)
    return (level * hum + rng.normal(0, db(room_db), n)).astype(np.float32), words


def last_words(words):
    return words[2::3]


def wav(path, x, sr):
    import subprocess
    subprocess.run([str(cs.rt.tool("ffmpeg")), "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    "-ar", str(sr), "-c:a", "pcm_s16le", str(path)], input=np.asarray(x, np.float32).tobytes(), check=True)


def case_measure(S, a):
    M = endings()
    x, words = speech()
    e = M.envelope(x, SR)
    got = [M.audible_end(e, w["end"], words[3 * k + 3]["start"] if k < 3 else 12.0) - w["end"]
           for k, w in enumerate(last_words(words))]
    ck("a soft ending is followed until it is lost in the room noise (planted 0.24 s)",
       all(0.22 <= g <= TAIL + 0.03 for g in got), got)
    x, words = speech(breath=True)
    e = M.envelope(x, SR)
    got = [M.audible_end(e, w["end"], words[3 * k + 3]["start"] if k < 3 else 12.0) - w["end"]
           for k, w in enumerate(last_words(words))]
    ck("the breath 0.45 s after the word is not taken for its ending", all(0.22 <= g <= TAIL + 0.03 for g in got), got)
    x, words = speech(room_db=-38.0)
    e = M.envelope(x, SR)
    got = [M.audible_end(e, w["end"], words[3 * k + 3]["start"] if k < 3 else 12.0) - w["end"]
           for k, w in enumerate(last_words(words))]
    ck("in a noisy room (18 dB under the voice) the ending never runs on through the pause", all(0 <= g <= 0.3 for g in got), got)


    x, words = speech()
    gate = np.zeros(len(x))                                     # a hard noise gate: nothing at all between the lines
    for w in words:
        gate[int(w["start"] * SR):int((w["end"] + (TAIL if w in last_words(words) else 0.06)) * SR)] = 1
    e = M.envelope(x * gate, SR)
    got = [M.audible_end(e, w["end"], words[3 * k + 3]["start"] if k < 3 else 12.0) - w["end"]
           for k, w in enumerate(last_words(words))]
    ck("a hard-gated recording (digital silence in the pauses) is not taken for a noisy room",
       all(0.2 <= g <= TAIL + 0.03 for g in got), got)
    x, words = speech(room_db=-38.0)
    for t0 in (0.0, 2.4, 4.8, 7.2):                             # a muted opening and a few dropouts say nothing about the room
        x[int(t0 * SR):int((t0 + (0.7 if t0 == 0 else 0.1)) * SR)] = 0
    e = M.envelope(x, SR)
    ck("a noisy room with a muted opening and dropouts is still a noisy room", M.masked(M.quiet_level(e)), M.quiet_level(e))


def reel(S, name, **kind):
    """A reel folder up to the Cut Board's inputs, by the plugin's own scripts. (folder, samples, words)."""
    d = cs.fresh(S, name)
    w = d / "work"
    x, words = speech(**kind)
    wav(d / "voice.wav", x, SR)
    wav(w / "tx.16k.wav", x, 16000)
    cs.ff("-f", "lavfi", "-i", "color=c=0x336699:s=180x320:r=30:d=12", "-i", d / "voice.wav", "-map", "0:v", "-map", "1:a",
          "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", d / "RAW.mp4")
    (w / "tx.json").write_text(json.dumps({"words": words}), encoding="utf-8")
    dur = len(x) / SR
    (w / "aligned.json").write_text(json.dumps({"meta": {"duration": dur}, "words": [
        dict(id="w_%04d" % i, kind="word", word=q["word"], start=q["start"], end=q["end"], parakeet_start=q["start"],
             parakeet_end=q["end"], status="aligned", score_min=-0.1) for i, q in enumerate(words)]}), encoding="utf-8")
    (d / "script.md").write_text("\n".join(LINES), encoding="utf-8")
    (d / "shots.json").write_text('{"vocab": ["talking head"], "default": "talking head"}', encoding="utf-8")
    for step in (("probe.py", d / "RAW.mp4", "-o", w), ("vocal_truth.py", w / "tx.16k.wav", w / "tx.json", w / "vocal_truth.json"),
                 ("build_edit_map.py", w / "tx.16k.wav", w / "aligned.json", w / "vocal_truth.json", w / "edit_map.json"),
                 ("make_board.py", "--script", d / "script.md", "--take", "1:%s:%s" % (w / "edit_map.json", w / "tx.16k.wav"),
                  "--shots", d / "shots.json", "--reel", name, "-o", d)):
        p = cs.run(*step)
        if p.returncode:
            raise RuntimeError("%s: %s" % (step[0], (p.stdout + p.stderr)[-600:]))
    return d, x, words


def picks(d):
    cfg = json.loads((d / "cut-board.config.json").read_text(encoding="utf-8"))
    return [ln["attempts"][ln["default"]] for ln in cfg["lines"]]


def gaps(d, spans, *extra):
    edl = d / "work" / "edl.json"
    edl.write_text(json.dumps([dict(src_in=s, src_out=t) for s, t in spans]), encoding="utf-8")
    p = cs.run("gaps.py", d / "work", "--edl", edl, "--words", d / "work" / "edit_map.json", *extra)
    if p.returncode:
        raise RuntimeError("gaps.py: " + (p.stdout + p.stderr)[-600:])
    c = json.loads((d / "work" / "cuts.json").read_text(encoding="utf-8"))
    return [(s["src_in_f"] / c["fps"], s["src_out_f"] / c["fps"]) for s in c["segments"]]


def short(words, pieces):
    """ms each line's last word is cut short by, measured on what was planted: TAIL s past the aligned end."""
    out = []
    for w in last_words(words):
        end = next((b for a, b in pieces if a <= w["start"] + 0.05 and b >= w["start"] + 0.2), 0.0)
        out.append(round(max(0.0, w["end"] + TAIL - end) * 1000))
    return out


def case_cut(S, a):
    d, x, words = reel(S, "endings-cut")
    board = [(p["src_in"], p["src_out"]) for p in picks(d)]
    ck("the Cut Board's lines play every last word to its end", max(short(words, board)) <= 15, short(words, board))
    pieces = gaps(d, board)
    ck("gaps.py on the board's lines keeps every last word to its end", max(short(words, pieces)) <= 15, short(words, pieces))
    pieces = gaps(d, [(0.7, 11.9)])
    ck("gaps.py on the whole take keeps every last word to its end", max(short(words, pieces)) <= 15, short(words, pieces))
    kept = [b0 - w["end"] + (n["start"] - a1) for w, n, (_, b0), (a1, _) in
            zip(last_words(words), words[3::3], pieces, pieces[1:])]
    ck("the 1.2 s pauses are tightened to the 0.3 s after a full stop, or what the soft ending needs",
       len(pieces) >= 4 and all(0.3 <= k <= TAIL + 0.14 + 2 / 30 for k in kept), (pieces, kept))
    em = json.loads((d / "work" / "edit_map.json").read_text(encoding="utf-8"))
    ck("every word keeps its own end for the captions, marks and checks; the soft ending sits beside it as heard_end",
       [w["end"] for w in em["words"]] == [w["end"] for w in words]
       and [i for i, w in enumerate(em["words"]) if "heard_end" in w] == [2, 5, 8, 11], em["words"][:3])
    plan = (d / "work" / "gap-plan.txt").read_text(encoding="utf-8")
    ck("'Pause after commas' still sees the word before each pause", all("BEAT kept" in ln for ln in plan.splitlines() if "BEAT" in ln)
       and all("after '%s'" % w["word"].strip() in plan for w in last_words(words)[:3]), plan[-1500:])


def case_pause(S, a):
    """A pause is as long as the slider says, with the soft ending playing inside it; it grows only when the ending needs room."""
    d, x, words = reel(S, "endings-pause")
    for want in (0.2, 0.3, 0.4):
        pieces = gaps(d, [(0.7, 11.9)], "--beat", str(want))
        kept = [b0 - w["end"] + (n["start"] - a1) for w, n, (_, b0), (a1, _) in
                zip(last_words(words), words[3::3], pieces, pieces[1:])]
        least = max(want, TAIL + 0.14)                           # 0.07 s clear on both sides of the cut
        ck("the slider at %.1f s: the whole pause is %.2f s, soft ending included" % (want, least),
           len(kept) == 3 and all(least - 0.02 <= k <= least + 2 / 30 for k in kept), [round(k, 2) for k in kept])
    d, x, words = reel(S, "endings-chips", pause=0.45)
    (d / "script.md").write_text(" ".join(t.rstrip(".") for t in LINES) + ".", encoding="utf-8")   # one line: the pauses are inside it
    p = cs.run("make_board.py", "--script", d / "script.md", "--take", "1:%s:%s" % (d / "work/edit_map.json", d / "work/tx.16k.wav"),
               "--shots", d / "shots.json", "--reel", "endings-chips", "-o", d)
    sil = picks(d)[0]["silences"]
    ck("a 0.45 s pause inside a line can still be set on the Cut Board when a soft ending fills part of it", len(sil) == 3
       and all(0 <= s["a"] - w["end"] < 0.12 for s, w in zip(sil, last_words(words))), (p.stderr[-200:], sil))
    ck("the board knows the least each pause can be, so it plays what gaps.py cuts", len(sil) == 3
       and all(abs(s["a"] + s["min"] - w["end"] - TAIL - 0.14) < 0.04 for s, w in zip(sil, last_words(words))), sil)
    html = (SKILLS / "reel-first-cuts/boards/cut-board/index.html").read_text(encoding="utf-8")
    fn = next(ln for ln in html.splitlines() if ln.startswith("function silKept"))
    p = cs.sh([cs.rt.tool("node"), "-e", "const S={gap_default_ms:150};%s;const v={a:1,b:2,min:0.38};console.log([silKept({},0,0,v),"
               "silKept({sil:{0:{0:500}}},0,0,v),silKept({},0,0,{a:1,b:2}),silKept({},0,0,{a:1,b:1.2,min:0.38}).toFixed(2)].join())" % fn])
    ck("the board plays the least, the picked length, an ordinary pause and a short one as they are cut",
       p.stdout.strip() == "0.38,0.5,0.15,0.20", p.stdout + p.stderr)


def case_shorts(S, a):
    """A Short cut out of a long recording keeps its last word's soft ending."""
    c = cs.module("clip_cut.py")
    c.duration = lambda _: 60.0
    words = c.adapt({"words": [dict(word="one", start=1.0, end=1.4), dict(word="two.", start=1.5, end=1.9, heard_end=2.2)]})
    args = argparse.Namespace(video="v", also=None, pad=0.15, out=str(S / "no-such-folder"))
    t1 = c.preflight(args, words, [{"from": 0, "to": 1}])[0][3]
    ck("a Short ends after the last word's soft ending, plus its padding", abs(t1 - 2.35) < 1e-6, t1)


def case_click(S, a):
    """A mouth click 0.13 s after the ending: the longer line must not end against it, or the boundary audit stops the reel."""
    d, x, words = reel(S, "endings-click", click=True)
    pieces = gaps(d, [(p["src_in"], p["src_out"]) for p in picks(d)])
    ck("a click just after the ending: every last word is kept to its end", max(short(words, pieces)) <= 15, short(words, pieces))
    p = cs.run("boundary_audit.py", d / "work", d / "work" / "edit_map.json")
    ck("a click just after the ending: the boundary audit passes", p.returncode == 0, p.stdout[-600:])


def set_cuts(d, pieces):
    c = json.loads((d / "work" / "cuts.json").read_text(encoding="utf-8"))
    segs, S = [], 0
    for a, b in pieces:
        f0, f1 = round(a * c["fps"]), round(b * c["fps"])
        segs.append(dict(src_in_f=f0, src_out_f=f1, out_in_f=S, out_out_f=S + f1 - f0))
        S += f1 - f0
    c["segments"] = segs
    (d / "work" / "cuts.json").write_text(json.dumps(c), encoding="utf-8")


def case_gate(S, a):
    d, x, words = reel(S, "endings-gate")
    w = d / "work"
    good = gaps(d, [(p["src_in"], p["src_out"]) for p in picks(d)])
    M = endings()
    ck("a cut that keeps its endings passes", M.short_endings(w) == [], M.short_endings(w))
    clipped = [(s, words[3 * k + 2]["end"] + 0.03) if k == 1 else (s, e) for k, (s, e) in enumerate(good)]
    set_cuts(d, clipped)
    hits = M.short_endings(w)
    ck("one clipped ending is found and named", len(hits) == 1 and hits[0]["word"] == "foxtrot." and hits[0]["short_ms"] > 100, hits)
    for f in (w / "renders").glob("*") if (w / "renders").exists() else ():
        f.unlink()
    p = cs.run("render.py", w, d / "RAW.mp4", "--scrub")
    left = [f.name for f in (w / "renders").glob("*")] if (w / "renders").exists() else []
    ck("render.py stops on it before anything is made, and names the word",
       p.returncode == 2 and "foxtrot." in p.stderr and not left, (p.returncode, p.stderr[-400:], left))
    p = cs.run("render.py", w, d / "RAW.mp4", "--scrub", "--endings-ok")
    ck("--endings-ok (the user heard it and wants it) renders", p.returncode == 0 and list((w / "renders").glob("scrub-*.mp4")),
       (p.returncode, p.stderr[-400:]))
    # the cut lands 0.08 s into a word the user struck: that word is not blamed for being cut
    set_cuts(d, [(s, words[4]["start"] + 0.08) if k == 1 else (s, e) for k, (s, e) in enumerate(good)])
    ck("a struck word after the cut is not reported as clipped", M.short_endings(w) == [], M.short_endings(w))
    # the map and the check may read a breath differently by a hair: then the map rules, or nothing could clear the stop
    em = json.loads((w / "edit_map.json").read_text(encoding="utf-8"))
    em["words"][5]["heard_end"] = round(words[5]["end"] + 0.10, 3)
    (w / "edit_map.json").write_text(json.dumps(em), encoding="utf-8")
    set_cuts(d, [(s, words[5]["end"] + 0.12) if k == 1 else (s, e) for k, (s, e) in enumerate(good)])
    ck("a cut clear of the ending the word map holds is never stopped", M.short_endings(w) == [], M.short_endings(w))
    old = dict(em, words=[{k: v for k, v in q.items() if k != "heard_end"} for q in em["words"]])
    old.pop("audible_ends", None)
    (w / "edit_map.json").write_text(json.dumps(old), encoding="utf-8")
    ck("a word map from before this fix is measured, and its clipped ending is found", [h["word"] for h in M.short_endings(w)] == ["foxtrot."],
       M.short_endings(w))
    (w / "edit_map.json").rename(w / "edit_map.away.json")
    set_cuts(d, clipped)
    ck("with no word map there is nothing to check (the no-board path still renders)", M.short_endings(w) == [], "")


def gated(x, words, gain):
    """What Auphonic did to the take: louder, room noise gone, and each line's soft ending gated away in 60 ms."""
    keep = np.zeros(len(x))
    for w in words:
        i, j = int(w["start"] * SR), int(w["end"] * SR)
        keep[i:j] = 1
    for w in last_words(words):
        j, k = int(w["end"] * SR), int((w["end"] + 0.06) * SR)
        keep[j:k] = db(np.linspace(0, -40, k - j))
    return (x * keep * gain).astype(np.float32)


def case_voice(S, a):
    sys.path.insert(0, str(SKILLS / "reel-sound-pass" / "scripts"))
    import auphonic, cost_ask
    from _media import decode, write_wav
    d = cs.fresh(S, "endings-voice")
    x, words = speech()
    voice, saved, out = d / "voice.wav", d / "work" / "auphonic-saved.wav", d / "voice-cleaned.wav"
    write_wav(voice, np.stack([x, x], 1))
    g = gated(x, words, 1.6)
    write_wav(saved, np.stack([g, g], 1))
    led = auphonic.ledger(d)
    key = cost_ask.job_key(auphonic.SERVICE, voice, auphonic.SETTINGS)
    cost_ask.record(led, key, service=auphonic.SERVICE, status="done", job_id="saved", result=str(saved.resolve()),
                    result_sha256=cost_ask.file_sha256(saved))

    def refuse(*_):
        raise AssertionError("Auphonic was called")
    auphonic.send = refuse                                      # a saved result only: never a paid run
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        rc = auphonic.main(["run", str(voice), "--out", str(out), "--reel-dir", str(d), "--yes"])
    ck("the saved Auphonic result is reused, nothing is paid", rc == 0 and "no charge" in said.getvalue(), said.getvalue())
    y = decode(out)[:, 0]
    M = endings()
    lvl = lambda s, t0, t1: 20 * np.log10(np.sqrt((s[int(t0 * SR):int(t1 * SR)] ** 2).mean()) + 1e-9)
    thin = [lvl(x * 1.6, w["end"] + 0.06, w["end"] + 0.16) - lvl(y, w["end"] + 0.06, w["end"] + 0.16) for w in last_words(words)]
    ck("every line's soft ending is back at the voice's level (within 3 dB)", max(thin) <= 3, [round(v, 1) for v in thin])
    ck("the timing is unchanged: same length", len(y) == len(x), (len(y), len(x)))
    still = np.concatenate([y[int((w["start"] + .02) * SR):int((w["end"] - .14) * SR)] - g[int((w["start"] + .02) * SR):int((w["end"] - .14) * SR)]
                            for w in words])
    ck("the timing is unchanged: the words themselves are Auphonic's, sample for sample", np.abs(still).max() < 1e-4, np.abs(still).max())
    hush = [lvl(y, w["end"] + 0.40, w["end"] + 0.9) for w in last_words(words)[:3]]
    ck("the room noise Auphonic removed is not brought back into the pauses", max(hush) < -75, hush)
    ck("it says so in one plain line", "ending" in said.getvalue().lower(), said.getvalue())

    # a noisy room hides soft endings anyway: putting the recording back there would add a puff of hiss after every line
    loud, lw = speech(room_db=-38.0)
    c2 = gated(loud, lw, 1.6)
    y2, back = auphonic.restore_endings(np.stack([loud, loud], 1), np.stack([c2, c2], 1), [(w["start"], w["end"]) for w in lw])
    ck("in a noisy room nothing is put back, so no hiss is added", back == 0 and np.abs(y2[:, 0] - c2).max() < 1e-6, back)
    spans = [(w["start"], w["end"]) for w in words]
    spans[2] = (spans[2][0], spans[2][1] + 0.9)                 # a word time that runs over the next word's start
    spans[3] = (spans[2][0] + 0.52, spans[3][1])
    y3, _ = auphonic.restore_endings(np.stack([x, x], 1), np.stack([g, g], 1), spans)
    ck("word times that overlap badly do no harm", y3.shape[0] == len(x))

    # a final "t": the hum stops, 80 ms of nothing, then a soft 50 ms burst. By level alone that is a breath
    burst = x.copy()
    for w in last_words(words):
        i, j, k = (int((w["end"] + v) * SR) for v in (0.0, 0.08, 0.13))
        burst[i:int((w["end"] + TAIL) * SR)] *= db(-30)
        burst[j:k] = x[int((w["end"] - 0.05) * SR):int((w["end"] - 0.05) * SR) + k - j] * db(-23)
    spoken = [dict(w, end=w["end"] + 0.13) if i % 3 == 2 else w for i, w in enumerate(words)]
    write_wav(voice, np.stack([burst, burst], 1))
    g = gated(burst, words, 1.6)
    write_wav(saved, np.stack([g, g], 1))
    cost_ask.record(led, cost_ask.job_key(auphonic.SERVICE, voice, auphonic.SETTINGS), service=auphonic.SERVICE, status="done",
                    job_id="saved", result=str(saved.resolve()), result_sha256=cost_ask.file_sha256(saved))
    word_file(d, spoken)
    with contextlib.redirect_stdout(said):
        rc = auphonic.main(["run", str(voice), "--out", str(out), "--reel-dir", str(d), "--yes"])
    y = decode(out)[:, 0]
    thin = [lvl(burst * 1.6, w["end"] + 0.085, w["end"] + 0.125) - lvl(y, w["end"] + 0.085, w["end"] + 0.125) for w in last_words(words)]
    ck("with the reel's word times, a final 't' after a short silence is back too (within 3 dB)", rc == 0 and max(thin) <= 3,
       [round(float(v), 1) for v in thin])


def old_map(d, words):
    """The word map as the versions before this fix wrote it: the aligner's own ends."""
    p = d / "work" / "edit_map.json"
    em = json.loads(p.read_text(encoding="utf-8"))
    for q in em["words"]:
        q.pop("heard_end", None)
    em.pop("audible_ends", None)
    p.write_text(json.dumps(em), encoding="utf-8")


def case_old_reel(S, a):
    """A reel started before this fix: a cut the user already heard is never stopped or changed, and any other one is
    put right by the pause step alone (no new transcript, no new Send)."""
    d, x, words = reel(S, "endings-old")
    w, M = d / "work", endings()
    lines = [(p["src_in"], p["src_out"]) for p in picks(d)]
    good = gaps(d, lines)
    old_map(d, words)
    clipped = [(s, words[3 * k + 2]["end"] + 0.07) for k, (s, e) in enumerate(good)]
    set_cuts(d, clipped)
    ck("old reel: the clipped endings are found on its old word map", len(M.short_endings(w)) == 4, M.short_endings(w))
    p = cs.run("render.py", w, d / "RAW.mp4", "--master")
    ck("old reel: a cut nobody has rendered yet stops, and the line names the pause step, not a new transcript",
       p.returncode == 2 and "gaps.py" in p.stderr and "transcribe" not in p.stderr and "selection_to_edl" in p.stderr, p.stderr[-500:])
    pieces = gaps(d, [(s, words[3 * k + 2]["end"] + 0.07) for k, (s, _) in enumerate(lines)])
    ck("old reel: running the pause step again puts every ending back, old word map and all", max(short(words, pieces)) <= 15
       and M.short_endings(w) == [], (short(words, pieces), M.short_endings(w)))

    # the same clipped cut, rendered and heard before the update: the colour bake renders it again, unchanged
    set_cuts(d, clipped)
    cs.run("render.py", w, d / "RAW.mp4", "--master", "--endings-ok")
    before = (w / "cuts.json").read_bytes()
    p = cs.run("render.py", w, d / "RAW.mp4", "--master")
    ck("signed-off reel: the cut the user already heard renders again without a stop (colour bake)",
       p.returncode == 0 and (w / "cuts.json").read_bytes() == before, (p.returncode, p.stderr[-400:]))

    # a Tweak round holds the pieces nobody touched: they stay as heard, and the output says so
    c = json.loads((w / "cuts.json").read_text(encoding="utf-8"))
    held = [(s["src_in_f"] / c["fps"], s["src_out_f"] / c["fps"]) for s in c["segments"]]
    pieces = gaps(d, held[:3], "--hold", ",".join("%.6f:%.6f" % h for h in held[:3]))
    p = cs.run("render.py", w, d / "RAW.mp4", "--master")
    ck("Tweak round: pieces held from a cut the user heard are not stopped or moved", p.returncode == 0
       and all(abs(a0 - b0) < 1e-3 and abs(a1 - b1) < 1e-3 for (a0, a1), (b0, b1) in zip(pieces, held)), (p.returncode, p.stderr[-400:], pieces, held))
    ck("Tweak round: the output names the short endings it kept, and how to lengthen them",
       "charlie." in p.stdout and "--hold" in p.stdout, p.stdout[-500:])


def case_tweak(S, a):
    """Marking a line's last word on the Tweak Board takes its soft ending out with it, and a mark is judged on the word itself."""
    d, x, words = reel(S, "endings-tweak")
    w = d / "work"
    gaps(d, [(p["src_in"], p["src_out"]) for p in picks(d)])
    p = cs.run("render.py", w, d / "RAW.mp4", "--master")
    master = next((w / "renders").glob("master-*.mp4"))
    p = cs.run("make_tweaks.py", "--cut", master, "--work", w, "--config", d / "cut-board.config.json", "--take", "1",
               "--version", "v1", "-o", d)
    cfg = json.loads((d / "tweak-board.config.json").read_text(encoding="utf-8"))
    t = next(q["t"] for q in cfg["words"] if q["w"].strip() == "foxtrot.")
    (d / "tweak-selection.json").write_text(json.dumps(dict(reel=cfg["reel"], version="v1", speed=1.0, silences=[], marks=[
        dict(id=1, type="cut", a=round(t - 0.02, 3), b=round(t + 0.22, 3))])), encoding="utf-8")   # 61% of the spoken word
    p = cs.run("tweaks_to_edl.py", d / "tweak-selection.json", w)
    edl = json.loads((w / "edl.json").read_text(encoding="utf-8"))
    start, end = words[5]["start"], words[5]["end"] + TAIL
    left = [round(min(c["src_out"], end) - max(c["src_in"], start), 3) for c in edl if c["src_in"] < end and c["src_out"] > start]
    ck("a mark over most of the spoken word takes the whole word out, soft ending and all", p.returncode == 0
       and not any(v > 0.04 for v in left), (p.returncode, p.stdout[-300:], p.stderr[-300:], left, edl))


def case_takes(S, a):
    """Several recordings: pieces held from a cut the user heard are known to render.py here too, and an old list never lingers."""
    d, x, words = reel(S, "endings-takes")
    w, M = d / "work", endings()
    good = gaps(d, [(p["src_in"], p["src_out"]) for p in picks(d)])
    cut = [[s, round((words[3 * k + 2]["end"] + 0.07) * 30) / 30] for k, (s, _) in enumerate(good)]
    edl = w / "edl.json"
    edl.write_text(json.dumps([dict(src_in=s, src_out=t, take=1) for s, t in cut]), encoding="utf-8")
    take = ["takes.py", w, "--edl", edl, "--take", "1:%s:%s" % (w, w / "edit_map.json")]
    p = cs.run(*take, "--hold", ",".join("%.6f:%.6f" % tuple(c) for c in cut))
    cuts = json.loads((w / "cuts.json").read_text(encoding="utf-8"))
    heard = json.loads((w / "heard.json").read_text(encoding="utf-8"))
    ck("several recordings: the held pieces are on render.py's list", p.returncode == 0 and len(M.short_endings(w)) == 4
       and [h[1] for h in heard] == [s["src_out_f"] for s in cuts["segments"]], (p.stderr[-300:], heard, M.short_endings(w)))
    p = cs.run(*take)
    ck("several recordings: with nothing held the list is empty and every ending has room", p.returncode == 0
       and json.loads((w / "heard.json").read_text(encoding="utf-8")) == [] and M.short_endings(w) == [], M.short_endings(w))


CASES = {"measure": case_measure, "cut": case_cut, "pause": case_pause, "shorts": case_shorts, "click": case_click, "gate": case_gate, "old-reel": case_old_reel, "tweak": case_tweak, "takes": case_takes, "voice": case_voice}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scratch")
    ap.add_argument("--case", choices=list(CASES))
    a = ap.parse_args()
    S = Path(a.scratch).resolve()
    S.mkdir(parents=True, exist_ok=True)
    for name in ([a.case] if a.case else CASES):
        print("--- " + name)
        try:
            CASES[name](S, a)
        except Exception as e:  # one broken case never hides the others
            ck("%s ran to its end" % name, False, "%s: %s" % (type(e).__name__, str(e)[-500:]))
    print("all passed" if not fails else "%d FAILED" % len(fails))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
