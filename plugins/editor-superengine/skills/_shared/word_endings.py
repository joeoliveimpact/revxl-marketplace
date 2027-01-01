#!/usr/bin/env python3
"""Where a spoken word stops being heard, and whether a cut keeps it.

    python word_endings.py <work dir>      exit 1 names every word whose ending the cut clips (work/cuts.json)

A word aligner's end time leaves out the soft last part of a word ("Instagram.", "more."): measured on a raw voice, it
trails up to 0.2 s further, under the level the cut tools call silence. build_edit_map.py writes it into the word map as
heard_end, beside `end`, which every other script reads unchanged. Only what places a cut uses it: make_board.py and
gaps.py through cut_view(), tweaks_to_edl.py for a word a mark takes out. render.py runs this check before it makes
anything; auphonic.py puts back the endings the clean-up thins. Levels are relative to the voice and the room in the same recording.
"""
import json, sys
from pathlib import Path

import numpy as np

HOP = 0.010          # s per envelope window, the same as probe.py's envelope.json
UNDER = 32.0         # dB under the voice: an ending is over once it is this soft ...
OVER_ROOM = 5.0      # ... or this close to the room noise
RISE = 5.0           # dB: a rise like this after a dip is a breath or the next sound, not the ending
LONGEST = 0.30       # s: the most an ending is followed for, so a noisy room never eats a pause
PAUSE = 0.12         # s before the next word: any closer and the word has no ending of its own
TOLERANCE = 0.015    # s: less than this is not heard


def smooth(db):
    """A 10 ms dB envelope, evened over 30 ms."""
    p = 10 ** (np.maximum(np.asarray(db, float), -120.0) / 10)
    return 10 * np.log10(np.convolve(p, np.ones(3) / 3, "same") + 1e-12)


def envelope(x, sr):
    """The smoothed 10 ms envelope of mono samples."""
    hop = int(round(sr * HOP))
    n = len(x) // hop
    return smooth(10 * np.log10((np.asarray(x[:n * hop], float).reshape(n, hop) ** 2).mean(1) + 1e-12))


def quiet_level(e):
    """(voice level, the level under which an ending is over), from the recording itself."""
    live = e[e > -90]                 # digital silence (a muted opening) says nothing about the room ...
    if not len(live):
        return -120.0, -120.0
    voice = float(np.percentile(live[live > -60], 80)) if (live > -60).any() else float(live.max())
    dead = e <= -90
    gated = (np.diff(np.concatenate([[0], dead.astype(int)])) == 1).sum() >= 3 and dead.sum() > (e < voice - 18).sum() / 2
    room = -90.0 if gated else float(np.percentile(live, 5))   # ... but in most pauses it is a noise gate
    return voice, max(voice - UNDER, min(room + OVER_ROOM, voice - 20.0))


def masked(levels):
    """True when the room is so close to the voice (within 25 dB) that soft endings can't be told from it."""
    return levels[1] >= levels[0] - 20.0


def audible_end(e, end, nxt, levels=None):
    """The time (s) the word aligned to stop at `end` can last be heard. Never before `end`, never past `nxt`, the next
    word's start. `levels` is quiet_level(e), passed in when many words are measured."""
    levels = levels or quiet_level(e)
    if nxt - end < PAUSE or masked(levels):
        return end
    voice, over = levels
    first = max(0, int(end / HOP) - 4)
    last = min(len(e), int(min(nxt - 0.02, end + LONGEST) / HOP))
    low, at = None, first
    for k in range(first, last):
        if e[k] < over:
            return max(end, min((k + 1) * HOP, nxt))
        if k > first + 4 and e[k] < voice - 18 and (low is None or e[k] < low):
            low, at = e[k], k
        elif low is not None and e[k] > low + RISE and k - at >= 4:
            break
    return max(end, min((at + 1 if low is not None else last) * HOP, nxt))


def hear(words, e, stop):
    """Give each word that trails past its `end` a heard_end: where it can last be heard (`stop`: the recording's end)."""
    levels = quiet_level(e)
    for k, w in enumerate(words):
        end = round(audible_end(e, w["end"], words[k + 1]["start"] if k + 1 < len(words) else stop, levels), 3)
        if end > w["end"] + 0.03:         # less is the 30 ms evening of the envelope, not an ending; a cut's guard covers it
            w["heard_end"] = end


def cut_view(em):
    """A copy of the word map for placing cuts: a word ends where it is last heard, and the silence after it starts there.
    said_end keeps the word's own end, for the rules about pauses in the speech."""
    words, silences = [dict(w) for w in em["words"]], [dict(s) for s in em.get("silences", [])]
    for w in words:
        if "heard_end" not in w:
            continue
        w["said_end"], w["end"] = w["end"], w["heard_end"]
        for s in silences:
            if w["start"] < s["start"] < w["end"]:
                s["start"] = min(w["end"], s["end"])
    return dict(em, words=words, silences=[s for s in silences if s["end"] - s["start"] >= 0.06])


def _takes(work, cuts):
    """[(the take's work folder, its segments)]: one for a normal cut, one per recording for a joined one."""
    if not cuts.get("takes"):
        return [(work, cuts["segments"])]
    return [(work.resolve().parent / t["work"], [s for s in cuts["segments"] if str(s.get("take", 1)) == n])
            for n, t in cuts["takes"].items()]


def short_endings(work):
    """[{word, at_s, short_ms, end_f}] for every kept word whose ending work/cuts.json clips; [] when there is no word map."""
    work = Path(work)
    cuts = json.loads((work / "cuts.json").read_text(encoding="utf-8"))
    out = []
    for folder, segments in _takes(work, cuts):
        if not ((folder / "edit_map.json").is_file() and (folder / "envelope.json").is_file()):
            continue
        em = json.loads((folder / "edit_map.json").read_text(encoding="utf-8"))
        words = [w for w in em["words"] if w.get("status") != "unresolved"]
        heard = em.get("audible_ends")       # the map rules when it has them: a second reading could differ by a hair
        e = smooth(json.loads((folder / "envelope.json").read_text(encoding="utf-8"))["db"])
        levels = quiet_level(e)
        for s in segments:
            a, b = s["src_in_f"] / cuts["fps"], s["src_out_f"] / cuts["fps"]
            inside = [i for i, w in enumerate(words) if a < (w["start"] + w["end"]) / 2 < b]
            if not inside:
                continue
            i = inside[-1]
            nxt = words[i + 1]["start"] if i + 1 < len(words) else len(e) * HOP
            # the frame the next word starts in belongs to that word
            said = words[i]["end"]
            end = words[i].get("heard_end", said) if heard else audible_end(e, said, nxt, levels)
            short = min(end, nxt - 1 / cuts["fps"]) - b
            if short > TOLERANCE and nxt - said >= PAUSE:
                out.append({"word": words[i]["word"].strip(), "at_s": round(b, 2), "short_ms": round(short * 1000),
                            "end_f": s["src_out_f"]})
    return out


def main():
    hits = short_endings(sys.argv[1])
    for h in hits:
        print("'%s' is cut %d ms before it ends (recording time %.2f s)" % (h["word"], h["short_ms"], h["at_s"]))
    if not hits:
        print("every word ending is kept")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
