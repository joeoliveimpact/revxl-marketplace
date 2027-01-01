#!/usr/bin/env python3
"""Build cut-board.config.json for the Cut Board.

    <editor python> -X utf8 -I make_board.py --script <script.md> --take 1:<reel>/work/edit_map.json:<reel>/work/tx.16k.wav \
        [--take 2:...] --shots <shots.json> --reel <reel> -o <reel folder>

Inputs : the teleprompter script (one line per spoken unit), one or more takes (an edit map from build_edit_map.py
         and the 16 kHz mono wav it was built on), a shots vocabulary.
Output : <o>/cut-board.config.json - every script line with every attempt found in every take, the default pick,
         sub-retakes inside an attempt (a repeated phrase: the last one is kept), reworded retakes inside an
         attempt for review (never struck: the client keeps the first, the second or both), and the legal boundary set
         (silence islands). Each take records its wav and edit map as paths relative to the reel folder (<o>), which
         the board loads from /videos/<reel>/<path>.
Default pick: the main take is the take holding the most lines (a tie goes to the higher take). Each line takes its
         attempt in the main take, the last one unless the saved style (<state>/styles/default.json,
         {"cut": {"default_attempt": "first"}}) says first. A line with no attempt in the main take starts dropped and
         flagged "not in take N", so the default never mixes takes.
Pause after commas: the board's starting value is editor.config.json cuts.beat_ms (else 300 ms), clamped to 200-400.

Line anchors are the first two sentences of each script line matched fuzzily against the letters-only word
stream, so a misheard name still anchors.
"""
import argparse, difflib, json, os, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "_shared"))
import runtime as rt  # noqa: E402
import saved_style  # noqa: E402
import word_endings  # noqa: E402
from cut_timing import GUARD_MS, pause_default as style_pause_default  # noqa: E402
from win_encoding import ensure_utf8_output  # noqa: E402

# islands(), the board sequence and the word-list hash have one home: build_edit_map.py in this folder (H-R16)
sys.path.insert(0, str(HERE))
from build_edit_map import audio_sha256, board_hash, board_sequence, validate, wav_duration  # noqa: E402
# the reworded-retake finder has one home: repeat_check.loose(), next to this file. Its folder goes on the path
# again here so this import never leans on the build_edit_map block above.
sys.path.append(str(HERE))
import repeat_check  # noqa: E402

LET = re.compile(r"[^a-z0-9]+")
BEAT_MS = 300
ALIGN_MIN_SCORE = 0.6
CLEAR = 0.115      # s kept before the next sound: boundary_audit.py's 0.08 s reach plus the frame a cut end rounds up to
TAIL_TOL = 0.06   # an aligned word may overlap the pause after it by this much (build_edit_map.OVERLAP_TOL)


def letters(s):
    return LET.sub("", s.lower())


def repeat_warns(lines):
    """Warn on contained default reads and repeats across neighboring default reads."""
    warns = {}
    for lid, words in lines:
        if len(words) < 3:
            continue
        for other, longer in lines:
            if other != lid and any(longer[i:i + len(words)] == words
                                    for i in range(len(longer) - len(words) + 1)):
                warns[lid] = other
                break
    for (earlier, first), (later, second) in zip(lines, lines[1:]):
        if not first or not second or later in warns:
            continue
        joined = [dict(w=w, n=repeat_check.norm(w), s=k, e=k + 0.5, id=k)
                  for k, w in enumerate(first + second)]
        if any(h["first"] < len(first) <= h["second"] for h in repeat_check.find(joined)):
            warns[later] = earlier
    return warns


def script_lines(path):
    body = Path(path).read_text(encoding="utf-8").split("\n---\n")[-1]
    out = []
    for ln in body.splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#"):
            continue
        ln = re.sub(r"^\(OPTIONAL SPOKEN HOOK\)\s*", "", ln)
        sents = re.split(r"(?<=[.?!])\s+", ln)
        anchor = " ".join(sents[:2]) if len(sents) > 1 else " ".join(ln.split()[:5])
        out.append(dict(id=f"L{len(out)+1:02d}", text=ln, anchor=anchor, label=sents[0].rstrip(".")))
    return out


def find_anchors(anchor, words, ratio=0.85):
    """Every place `anchor` occurs in the word stream: list of (first_word_idx, score).
    [vocal]/[breath] tokens are skipped so they cannot pollute the letters stream."""
    tgt = letters(anchor)
    m = len(tgt)
    # every sentence of the anchor must be present on its own: a half-match that scores high on the whole but
    # lacks one of the anchor's sentences is a different line
    parts = [letters(x) for x in re.split(r"(?<=[.?!])\s+", anchor) if len(letters(x)) >= 3]
    chars, owner = [], []
    for i, w in enumerate(words):
        if w["word"].startswith("["):
            continue
        for c in letters(w["word"]):
            chars.append(c); owner.append(i)
    s = "".join(chars)
    starts = sorted({k for k in range(len(owner)) if k == 0 or owner[k] != owner[k - 1]})
    hits = []
    for start in starts:
        best = 0.0
        for L in (m - 2, m, m + 2):
            if L <= 0 or start + L > len(s):
                continue
            best = max(best, difflib.SequenceMatcher(None, tgt, s[start:start + L]).ratio())
        if best >= ratio:
            win = s[start:start + m + 2]
            if all(max(difflib.SequenceMatcher(None, pt, win[k:k + len(pt) + 1]).ratio()
                       for k in range(0, max(1, len(win) - len(pt) + 2))) >= 0.75 for pt in parts):
                hits.append((start, best))
    keep = []
    for st, sc in hits:
        if keep and st - keep[-1][0] < m:
            if sc > keep[-1][1]:
                keep[-1] = (st, sc)
        else:
            keep.append((st, sc))
    return [(owner[st], round(sc, 3)) for st, sc in keep]


def _aligned_words(lines, words):
    """Transcript word indexes matched to each script line by the full token alignment."""
    idx = [i for i, w in enumerate(words) if not _is_event(w) and letters(w["word"])]
    tx = [letters(words[i]["word"]) for i in idx]
    sc, owner = [], []
    for k, ln in enumerate(lines):
        for word in ln["text"].split():
            if letters(word):
                sc.append(letters(word)); owner.append(k)
    matched = [[] for _ in lines]
    for block in difflib.SequenceMatcher(None, tx, sc, autojunk=False).get_matching_blocks():
        for offset in range(block.size):
            matched[owner[block.b + offset]].append(idx[block.a + offset])
    return matched


def aligned_starts(lines, words):
    """Place matched lines between sentence starts; a wholly unmatched line has no region."""
    matched = _aligned_words(lines, words)
    active = [k for k, indexes in enumerate(matched) if indexes]
    sentences, previous = [], ""
    for i, word in enumerate(words):
        if _is_event(word):
            continue
        if previous.rstrip().endswith((".", "?", "!")):
            sentences.append(i)
        previous = word["word"]
    bounds = [0]
    for left, right in zip(active, active[1:]):
        last, first = matched[left][-1], matched[right][0]
        # the LAST sentence start before the line's first matched word: a whole ad-lib sentence between two lines is
        # left out of this line's start, so spoken_only() can list it on its own
        bounds.append(max((i for i in sentences if last < i <= first), default=first))
    bounds.append(len(words))
    placed = {}
    for pos, k in enumerate(active):
        ln = lines[k]
        region = [i for i in range(bounds[pos], bounds[pos + 1]) if not _is_event(words[i])]
        text = " ".join(words[i]["word"] for i in region)
        score = round(difflib.SequenceMatcher(None, letters(ln["text"]), letters(text)).ratio(), 3)
        if region and score >= ALIGN_MIN_SCORE:
            placed[ln["id"]] = (region[0], score)
    return placed


def _read_words(lines, words, anchors, shared):
    """Word indexes said as part of a longer line's read: runs of two or more words matching the line from its
    anchor, with at least one that is no one-word line's word (shared). Shared words alone are not a read of it."""
    real = [i for i, w in enumerate(words) if not _is_event(w) and letters(w["word"])]
    toks = {ln["id"]: [t for w in ln["text"].split() if (t := letters(w))] for ln in lines}
    out = set()
    for k, (wi, lid, _) in enumerate(anchors):
        nxt = anchors[k + 1][0] if k + 1 < len(anchors) else len(words)
        seg = [i for i in real if wi <= i < nxt][:len(toks[lid]) + 3]
        for block in difflib.SequenceMatcher(None, toks[lid], [letters(words[i]["word"]) for i in seg],
                                             autojunk=False).get_matching_blocks():
            if block.size > 1 and not shared.issuperset(toks[lid][block.a:block.a + block.size]):
                out.update(seg[block.b:block.b + block.size])
    return out


def take_anchors(lines, words):
    """Keep fuzzy anchors, then fill only lines missing from this take by alignment.
    A one-word line ("Pro.") matches every time the word is said, so it gives up the places that are inside a
    longer line's read, and keeps every other one (retakes, with or without chatter between them)."""
    solo = {ln["id"]: t[0] for ln in lines if len(t := [x for w in ln["text"].split() if (x := letters(w))]) == 1}
    anc = sorted((wi, ln["id"], sc) for ln in lines for wi, sc in find_anchors(ln["anchor"], words))
    if solo:
        first = {}
        for wi, lid, sc in anc:
            if lid not in solo:
                first.setdefault(wi, (wi, lid, sc))
        read = _read_words([ln for ln in lines if ln["id"] not in solo], words, list(first.values()),
                           set(solo.values()))
        for lid, tok in solo.items():
            own = [a for a in anc if a[1] == lid and a[0] not in read]
            # the word itself where it was heard; only when it never was, a near match ("Pros")
            keep = [a for a in own if letters(words[a[0]]["word"]) == tok] or own
            anc = [a for a in anc if a[1] != lid or a in keep]
    order = {ln["id"]: k for k, ln in enumerate(lines)}
    dedup, after = {}, -1   # after: script position of the last longer line read so far
    for wi, lid, sc in anc:
        best = dedup.get(wi)
        # two one-word lines with the same word: the one that comes next in the script takes the place
        later = (best and lid in solo and best[0] in solo and order[best[0]] < after < order[lid]
                 and sum(v[0] == best[0] for v in dedup.values()) > 1)   # never its only place
        if best is None or sc > best[1] or later:
            dedup[wi] = (lid, sc)
        if lid not in solo:
            after = order[lid]
    found = {lid for lid, _ in dedup.values()}
    placed = aligned_starts(lines, words)
    for ln in lines:
        if ln["id"] not in found and ln["id"] in placed:
            wi, sc = placed[ln["id"]]
            if wi not in dedup:
                dedup[wi] = (ln["id"], sc)
    return [(wi, lid, sc) for wi, (lid, sc) in sorted(dedup.items())]


def spoken_only(lines, words, anchors):
    """Unmatched sentences of at least three words with no anchor, inside the script's spoken span (after the first
    script anchor, before the last one: a script that covers only part of a long take lists nothing outside it):
    [(word_index, text)]."""
    script = [ln for ln in lines if not ln.get("spoken_only")]
    matched = {i for group in _aligned_words(script, words) for i in group}
    starts = {wi for wi, _, _ in anchors}
    if len(starts) < 2:
        return []
    lo, hi = min(starts), max(starts)
    # a sentence that says an earlier one again in other words is a reworded retake: the board flags it inside that
    # line's attempt (review_hits), so it is not a new line
    W = [dict(w=w["word"], n=repeat_check.norm(w["word"]), s=w["start"], e=w["end"], id=k)
         for k, w in enumerate(words) if not _is_event(w)]
    W = [w for w in W if w["n"]]
    retake = {W[h["second"] + j]["id"] for h in repeat_check.loose(W, repeat_check.find(W)) for j in range(h["m"])}
    sentences, run = [], []
    for i, word in enumerate(words):
        if _is_event(word):
            continue
        run.append(i)
        if word["word"].rstrip().endswith((".", "?", "!")):
            sentences.append(run); run = []
    if run:
        sentences.append(run)
    return [(sentence[0], " ".join(words[i]["word"].strip() for i in sentence))
            for sentence in sentences if lo < sentence[0] < hi and len(sentence) >= 3
            and not matched.intersection(sentence) and not retake.intersection(sentence)
            and not starts.intersection(sentence)]


def add_spoken_lines(lines, takes):
    """Insert spoken-only lines and anchors before the existing attempt-building loop. Only from the take holding the
    most script lines (a tie goes to the higher take, as the main take): one sentence never shows up once per take."""
    if not takes:
        return
    n = max(takes, key=lambda t: (len({lid for _, lid, _ in takes[t]["anchors"]}), int(t)))
    count = 0
    for _, tk in [(n, takes[n])]:
        for wi, text in spoken_only(lines, tk["words"], tk["anchors"]):
            count += 1
            lid = f"S{count:02d}"
            earlier = [other for start, other, _ in tk["anchors"] if start < wi]
            at = next(i + 1 for i, ln in enumerate(lines) if ln["id"] == earlier[-1]) if earlier else 0
            lines.insert(at, dict(id=lid, text=text, label=text.rstrip("."), anchor=text, spoken_only=True))
            tk["anchors"].append((wi, lid, 0.0))
            tk["anchors"].sort()


def sub_retakes(words, lo, hi, n=4, within=12.0):
    """A phrase of >= n words said twice inside one attempt within `within` seconds: the speaker
    stumbled and read it again. Drop from the FIRST read's start to the LAST read's start,
    keeping the last. Returns [[drop_from_idx, drop_to_idx_exclusive], ...]."""
    idx = [i for i in range(lo, hi) if not words[i]["word"].startswith("[")]
    toks = [letters(words[i]["word"]) for i in idx]
    first, out, run, head = {}, [], None, None
    for k in range(len(toks) - n + 1):
        key = " ".join(toks[k:k + n])
        if key in first:
            j = first[key]
            # a repeat longer than n words matches again one word further on: that is the same stumble, and
            # counting it again struck words out of the read being kept
            same = run is not None and run[1] == k - 1 and j < head
            run = (j, k)
            if not same:
                head = k
                if words[idx[k]]["start"] - words[idx[j]]["start"] <= within:
                    out.append([idx[j], idx[k]])
        first[key] = k
    merged = []
    for a0, b0 in sorted(out):
        if merged and a0 <= merged[-1][1]:  # overlapping stumbles are one region
            merged[-1][1] = max(merged[-1][1], b0)
        else:
            merged.append([a0, b0])
    return merged


def said_tokens(words, lo, hi):
    """[(board index, letters)] for the real words in [lo, hi)."""
    return [(i, t) for i in range(lo, hi) if not _is_event(words[i]) and (t := letters(words[i]["word"]))]


def merge_restarts(anchors, text, words, lid):
    """A read that broke off and restarted mid-line is ONE attempt, not two: the words before the restart point were
    only said once, so picking the later read alone lost them. Returns (anchors without the restart anchors,
    {kept anchor's word index: [[drop_from, drop_to), ...]} of the broken-off words to strike)."""
    script = [t for w in text.split() if (t := letters(w))]
    out, drops = [], {}
    for k, (wi, lid2, sc) in enumerate(anchors):
        prev = len(out) - 1
        if lid2 == lid and prev >= 0 and out[prev][1] == lid:
            hi = anchors[k + 1][0] if k + 1 < len(anchors) else len(words)
            first, again = said_tokens(words, out[prev][0], wi), [t for _, t in said_tokens(words, wi, hi)]
            p = next((p for p in range(1, len(script) - 1) if again[:2] == script[p:p + 2]), None)
            # the first read opens the line and stops short of its end; the second starts p words in
            if (p and len(first) >= p and [t for _, t in first[:p]] == script[:p]
                    and [t for _, t in first[-2:]] != script[-2:]):
                if len(first) > p:
                    drops.setdefault(out[prev][0], []).append([first[p][0], wi])
                continue
        out.append((wi, lid2, sc))
    return out, drops


def review_hits(words, lo, hi):
    """Reworded retakes inside one attempt: repeat_check's loose() (tier "review") over the attempt's own words, as
    [{first: [board i...], second: [board i...], why}]. Never struck by default: the client picks on the board.
    A pair that spans two attempts or two lines is not looked for here; picking the attempt settles it."""
    W = [dict(w=words[k]["word"], n=repeat_check.norm(words[k]["word"]), s=words[k]["start"], e=words[k]["end"],
              id=words[k]["id"]) for k in range(lo, hi) if not words[k]["word"].startswith("[")]
    W = [w for w in W if w["n"]]
    at = {words[k]["id"]: k for k in range(lo, hi)}   # loose() indexes its own filtered list: back to board i by word id
    out = []
    for h in repeat_check.loose(W, repeat_check.find(W)):   # a pair the strict finder already joins is not flagged
        spans = [(at[W[h["first"]]["id"]], at[W[h["first"] + h["n"] - 1]["id"]]),
                 (at[W[h["second"]]["id"]], at[W[h["second"] + h["m"] - 1]["id"]])]
        first, second = ([k for k in range(a, b + 1) if not words[k]["word"].startswith("[")] for a, b in spans)
        out.append(dict(first=first, second=second,
                        why=f"The second sentence says the first one again in other words "
                            f"({round(h['jaccard'] * 100)}% of the main words match)."))
    return out


def gap_island(isl, lo_t, hi_t, which="last"):
    """A silence island lying between two word starts (lo_t, hi_t): the one nearest the
    boundary word - last (closest before it) for an in-point, first (closest after it) for an
    out-point. Anything beyond it is the between-lines gap, not part of the read."""
    # the island must BEGIN after lo_t: an island that merely overlaps lo_t started before the
    # word on that side and is the pause before it, not after it (that chopped a sentence-final word)
    c = [x for x in isl if x[0] >= lo_t and x[0] < hi_t]
    return (c[-1] if which == "last" else c[0]) if c else None


def _is_event(w):
    return str(w.get("word", "")).strip().startswith("[")


def _prev_word_start(words, i):
    """Start of the nearest real WORD before i. Vocal events ([vocal], [breath]) are not neighbours:
    an event right after a word is usually that word's own fricative tail or release, and using its
    start as the out-point cut the final "s" off a word."""
    for k in range(i - 1, -1, -1):
        if not _is_event(words[k]):
            return words[k]["start"]
    return -1.0


def _next_word_start(words, j, duration):
    for k in range(j + 1, len(words)):
        if not _is_event(words[k]):
            return words[k]["start"]
    return duration


def in_point(words, i, isl):
    """A cut before word i never lands inside an earlier word (a struck word is never put back, and a kept word's tail is never clipped; H-S17W2-2)."""
    prev = _prev_word_start(words, i)
    x = gap_island(isl, prev, words[i]["start"] + 0.02)
    value = (round(x[1] - min(0.15, (x[1] - x[0]) / 2), 3) if x
             else round(max(0.0, words[i]["start"] - 0.05), 3))
    floor = max((w["end"] for w in words[:i] if not _is_event(w)), default=None)
    if floor is not None and floor < words[i]["end"]:
        value = max(value, round(floor, 3))
    return value, x


def out_point(words, j, isl, duration):
    """Boundary just after word j: inside the island between word j and word j+1, never before word j ends.
    The island has to follow the word's END: a transcriber start that runs early puts the pause BEFORE the word
    after its start, and cutting there dropped the word. A short island leaves less after the word, so the cut never
    ends against the click or breath behind it."""
    nxt = _next_word_start(words, j, duration)
    end = min(words[j]["end"], duration)
    x = gap_island(isl, max(words[j]["start"], end - TAIL_TOL), nxt, "first")
    if x:
        return round(max(end, x[0] + min(0.12, max(0.0, min((x[1] - x[0]) / 2, x[1] - x[0] - CLEAR)))), 3), x
    return round(max(end, nxt - 0.05), 3), None


def reel_rel(path, reel_dir):
    """The path relative to the reel folder (the board loads it from /videos/<reel>/<path>); it must be inside."""
    p, top = os.path.realpath(path), os.path.realpath(reel_dir)
    try:
        inside = os.path.commonpath([os.path.normcase(p), os.path.normcase(top)]) == os.path.normcase(top)
    except ValueError:  # another drive
        inside = False
    if not inside or os.path.normcase(p) == os.path.normcase(top):
        raise SystemExit(f"{path} is not inside the reel folder {reel_dir}; the board can only load the reel's own files")
    return Path(os.path.relpath(p, top)).as_posix()


def default_attempt(reel=None):
    """The saved-style rule cut.default_attempt ("last" or "first"), else "last"."""
    try:
        st = saved_style.load(reel)
        v = (st.get("cut") or {}).get("default_attempt")
    except (OSError, ValueError, AttributeError):
        v = None
    return v if v in ("last", "first") else "last"


def pause_default(reel=None):
    """The active style's pause between lines, else the existing 150 ms default."""
    return style_pause_default(saved_style._get(saved_style.load(reel), "cut.pause_ms"))


def beat_default():
    cuts = rt.read_config().get("cuts")
    ms = cuts.get("beat_ms") if isinstance(cuts, dict) else None
    if not isinstance(ms, (int, float)) or isinstance(ms, bool):
        return BEAT_MS
    if not 200 <= ms <= 400:
        print(f"cuts.beat_ms {ms} clamped to {min(400, max(200, ms))} (200-400)")
    return int(round(min(400, max(200, ms))))


def main():
    ensure_utf8_output()
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", required=True)
    ap.add_argument("--take", action="append", required=True,
                    help="N:editmap.json:wav (editmap = build_edit_map.py output: words, events, silences, duration, hash)")
    ap.add_argument("--shots", required=True, help="shots.json: {vocab:[...], default:'...'}")
    ap.add_argument("--reel", required=True)
    ap.add_argument("-o", "--out", required=True, help="the reel folder: cut-board.config.json is written here")
    a = ap.parse_args()

    out = Path(a.out)
    lines = script_lines(a.script)
    takes = {}
    for spec in a.take:
        # N:map.json:wav, parsed on the ".json:" seam so Windows drive letters survive
        mt = re.fullmatch(r"(\d+):(.+?\.json):(.+)", spec)
        if not mt:
            raise SystemExit(f"--take {spec!r}: expected N:editmap.json:wav")
        n, em, wav = mt.groups()
        d = json.loads(Path(em).read_text(encoding="utf-8"))
        if "events" not in d:
            raise SystemExit(f"{em} is not an edit map (no events[]); build one with build_edit_map.py first")
        errs = validate(d)   # the shared validator also re-derives word_list_hash from the words/events
        if errs:
            raise SystemExit(f"{em} is not a valid edit map:\n  " + "\n  ".join(errs[:10]))
        if audio_sha256(wav) != d["audio_sha256"]:
            raise SystemExit(f"{wav} is not the audio {em} was built on (PCM sample data differs)")
        wd = round(wav_duration(wav), 3)   # duration from the verified WAV header, never trusted from the map
        if abs(wd - d["duration"]) > 0.001:
            raise SystemExit(f"{em} says duration {d['duration']} s but {wav} is {wd} s; rebuild the map")
        pauses = [[x["start"], x["end"]] for x in d["silences"]]   # as recorded: gaps.py finds a pause by where it starts
        said = {w["id"]: w["end"] for w in d["words"] if "heard_end" in w}
        d = word_endings.cut_view(d)   # lines and pauses are cut after each word's soft ending
        words = board_sequence(d)   # words by cut anchor with events interleaved: every index below refers to this list
        h = d["word_list_hash"]
        isl = [[x["start"], x["end"]] for x in d["silences"]]
        takes[n] = dict(n=int(n), pauses=pauses, said=said, wav=reel_rel(wav, out), edit_map=reel_rel(em, out), words=words, islands=isl,
                        word_list_hash=h,
                        audio_sha256=d["audio_sha256"],   # into board_hash: a re-recorded take invalidates rulings
                        calibration=d["calibration"], duration=wd)

    # each take plays its own wav: two different recordings at one path would play the same audio
    seen = {}
    for tk in takes.values():
        if seen.setdefault(tk["wav"], tk["audio_sha256"]) != tk["audio_sha256"]:
            raise SystemExit(f"two different recordings are both at {tk['wav']}; rename one before building the board")

    # anchors per take: (word_idx, line_id, score), sorted by position
    for tk in takes.values():
        tk["anchors"] = take_anchors(lines, tk["words"])
    add_spoken_lines(lines, takes)

    for ln in lines:
        ln["attempts"] = []
        min_words = min(3, sum(not w.startswith("[") for w in ln["text"].split()))
        for tn, tk in sorted(takes.items(), key=lambda kv: int(kv[0])):
            words, isl = tk["words"], tk["islands"]
            anc, restart = merge_restarts(tk["anchors"], ln["text"], words, ln["id"])
            for k, (wi, lid, sc) in enumerate(anc):
                if lid != ln["id"]:
                    continue
                hi = anc[k + 1][0] if k + 1 < len(anc) else len(words)
                if sum(not w["word"].startswith("[") for w in words[wi:hi]) < min_words:
                    continue
                # drop trailing [vocal]/[breath] tokens from the attempt body
                while hi - 1 > wi and words[hi - 1]["word"].startswith("["):
                    hi -= 1
                s_in, isl_in = in_point(words, wi, isl)
                s_out, isl_out = out_point(words, hi - 1, isl, tk["duration"])
                # per-word snapped in-points (where a cut before that word would land) and the
                # internal silences >= 250 ms - the only places a cut or a pause ruling can go
                wl = [dict(i=k, w=words[k]["word"].strip(), s=words[k]["start"],
                           cin=in_point(words, k, isl)[0], snapped=in_point(words, k, isl)[1] is not None)
                      for k in range(wi, hi) if not words[k]["word"].startswith("[")]
                sil = []
                for x in tk["pauses"]:
                    if x[0] <= s_in or x[1] >= s_out or x[1] - x[0] < 0.25:
                        continue
                    # spoken word the pause follows; +0.15 s tolerance for late word starts, and the word has
                    # ended by then (an early start never makes a pause "follow" the word still to come)
                    after = max((k for k in range(wi, hi) if not words[k]["word"].startswith("[")
                                 and words[k]["start"] < x[0] + 0.15
                                 and tk["said"].get(words[k]["id"], words[k]["end"]) - TAIL_TOL <= x[0]),
                                default=None)
                    if after is not None:
                        sil.append(dict(a=x[0], b=x[1], after=after))
                        if words[after]["id"] in tk["said"]:   # the least it can be: room for the word's soft ending (gaps.py)
                            sil[-1]["min"] = round(max(0.0, words[after]["end"] - x[0]) + 2 * GUARD_MS / 1000, 3)
                drops = []
                for x, y in sorted(sub_retakes(words, wi, hi) + restart.get(wi, [])):
                    if drops and x <= drops[-1][1]:
                        drops[-1][1] = max(drops[-1][1], y)
                    else:
                        drops.append([x, y])
                ln["attempts"].append(dict(
                    words=wl, silences=sil,
                    take=int(tn), attempt=sum(1 for x in ln["attempts"] if x["take"] == int(tn)) + 1,
                    word_from=wi, word_to=hi, src_in=s_in, src_out=s_out,
                    snapped=[isl_in is not None, isl_out is not None], score=sc,
                    text=" ".join(w["word"].strip() for w in words[wi:hi] if not w["word"].startswith("[")),
                    sub_retakes=[dict(drop_from=x, drop_to=y,
                                      text=" ".join(w["word"].strip() for w in words[x:y]),
                                      src_from=in_point(words, x, isl)[0],
                                      src_to=in_point(words, y, isl)[0] if y < len(words) else out_point(words, y - 1, isl, tk["duration"])[0])
                                 for x, y in drops],
                    review=review_hits(words, wi, hi)))

    # the default ruling never mixes takes: the main take holds the most lines, a tie goes to the higher take
    held = {int(n): sum(1 for ln in lines if any(x["take"] == int(n) for x in ln["attempts"])) for n in takes}
    main_take = max(held, key=lambda n: (held[n], n))
    which = default_attempt(out)
    for ln in lines:
        js = [j for j, x in enumerate(ln["attempts"]) if x["take"] == main_take]
        ln["default"] = (js[-1] if which == "last" else js[0]) if js else None
        if not js and ln["attempts"]:
            ln["flag"] = f"not in take {main_take}"

    defaults = [(ln["id"], [n for w in ln["attempts"][ln["default"]]["words"]
                             if (n := repeat_check.norm(w["w"]))] if ln["default"] is not None else [])
                for ln in lines]
    warns = repeat_warns(defaults)
    for ln, (_, chosen) in zip(lines, defaults):
        first = next((t for w in ln["text"].split() if (t := letters(w))), "")
        if chosen and letters(chosen[0]) != first and any(
                a["words"] and letters(a["words"][0]["w"]) == first for a in ln["attempts"]):
            ln["warn"] = (f"The chosen take starts without '{ln['text'].split()[0]}'; another take of this line has it. "
                          "Check before you Send.")
    for ln in lines:
        if ln["id"] in warns:
            ln["warn"] = f"Line {warns[ln['id']]} already says this; keep one (drop this line or strike it there)."

    shots = json.loads(Path(a.shots).read_text(encoding="utf-8"))
    cfg = dict(reel=a.reel, rule=f"{which} attempt wins, take {main_take}", main_take=main_take,
               gap_presets=[["Tight", 0], ["150", 150], ["250", 250], ["500", 500], ["Breathe", 800], ["As spoken", None]],
               gap_default_ms=pause_default(out), beat_ms=beat_default(), speed_options=[1.0, 1.1, 1.15, 1.2], speed_default=1.0,
               shots=shots, lines=lines,
               takes={n: {k: v for k, v in t.items() if k not in ("anchors", "pauses", "said")} for n, t in takes.items()})
    if cfg["gap_default_ms"] not in [ms for _, ms in cfg["gap_presets"]]:
        index = next(i for i, (_, ms) in enumerate(cfg["gap_presets"])
                     if ms is None or ms > cfg["gap_default_ms"])
        cfg["gap_presets"].insert(index, [str(round(cfg["gap_default_ms"])), cfg["gap_default_ms"]])
    # what a ruling indexes: word lists, attempts, silences. attempts[].review is not in it: the keep choice is
    # stored as rm word indices, which the word lists already cover
    cfg["board_hash"] = board_hash(cfg)
    out.mkdir(parents=True, exist_ok=True)
    (out / "cut-board.config.json").write_text(json.dumps(cfg, indent=1), encoding="utf-8")
    miss = [ln["id"] for ln in lines if not ln["attempts"]]
    print(f"lines {len(lines)} · takes {len(takes)} · main take {main_take} · attempts "
          f"{sum(len(l['attempts']) for l in lines)} · unmatched {miss or 'none'}")
    for ln in lines:
        print(f"  {ln['id']} {ln['label'][:22]:22s} " + " | ".join(
            f"T{x['take']}#{x['attempt']} {x['src_in']:.2f}-{x['src_out']:.2f}" + ("*" if x["sub_retakes"] else "")
            for x in ln["attempts"]) + (f"  ({ln['flag']}: starts dropped)" if ln.get("flag") else ""))


if __name__ == "__main__":
    main()
