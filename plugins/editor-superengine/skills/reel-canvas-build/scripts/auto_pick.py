"""Claude's pick for every line of the reel, up to three others, a plain reason, and a picture of each.

  auto_pick.py --reel-dir videos/<reel> [--level low|medium|high] [--no-pictures]      (level: medium)
Exit 0 done, 1 stopped (the plain line says why), 2 bad or missing input. Suggest mode only: it never Sends.

Reads beat-map.state.json, the cut, and optionally work/line-jobs.json, which Claude writes:
  {"b_001": "hook", "b_004": {"job": "list", "card": ["Slow pages", "No prices"]}}
"job" is one of catalog/options.json's jobs; "card" is the wording for a card, made only of words said on that
line (a list for points). A line without an entry gets a job from simple rules.
Writes work/auto-pick.json, the picks into beat-map.state.json (only on lines the user hasn't changed) and one
picture per choice under work/previews/pick/. Code decides what is offered: the level, the editing style, a number
only when it's said, nothing under Instagram's buttons or over the face. Same inputs give the same picks.

A picture is the render's own page (compose.main_html, with its zoom, layout, captions and scene) with stills
where the videos go, so there is no second renderer.
"""
import argparse
import contextlib
import copy
import hashlib
import io
import json
import math
import os
import re
import subprocess
import sys
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[1] / "_shared" / "checks"))
sys.path.insert(0, str(HERE.parents[1] / "reel-captions" / "scripts"))
import compose  # noqa: E402  (also puts _shared and the plugin's scripts on the path)
import placer  # noqa: E402
import styles  # noqa: E402
import captions  # noqa: E402
import beat_schema  # noqa: E402
import make_beat_map as mbm  # noqa: E402
import scene_fill  # noqa: E402
import scene_check  # noqa: E402
import safe_zone_check  # noqa: E402
import footage_check  # noqa: E402
import saved_style  # noqa: E402
import fps as fpsmod  # noqa: E402
import runtime as rt  # noqa: E402
from win_encoding import ensure_utf8_output  # noqa: E402

CATALOG = HERE.parent / "catalog" / "options.json"
JOBS_IN, OUT, PREVIEWS = "work/line-jobs.json", "work/auto-pick.json", "work/previews"
LEVELS = ("low", "medium", "high")
GRAPHIC = ("card", "layout", "clip")  # kinds that put something beside or over the speaker
# Which lines get the graphics first when there are more than the level allows.
PRIORITY = ("show", "cta", "list", "number", "hook", "contrast", "question", "emphasis")
# Where a card may sit (y from, y to), per layout: Instagram's safe box, cut to the layout's card area.
REGIONS = {"full": (220, 1470), "split": (220, 960), "stack": (858, 1470), "pip": (220, 1470), "overlay": (1280, 1470)}
MOVE_KEYS = ("push", "ken_burns", "reframe", "word_punches", "ratchet")
# Space kept between a card and the face or the caption: just over what compose's own face check allows.
GAP = placer.CAPTION_PAD + 2
# Words a number's short label stops before (or starts after).
BREAKS = frozenset("and or but so because since when that who which last next this every in on at for to with "
                   "of by from then than".split())
# ... and a marked word is not stretched into these.
STOPS = BREAKS | frozenset("i you it they we he she me them is are was".split())


class Fail(Exception):
    """One plain line for the user."""


def say(line):
    print(line, flush=True)


def _sha(*parts):
    h = hashlib.sha1()
    for part in parts:
        h.update(part if isinstance(part, bytes) else str(part).encode("utf-8"))
    return h.hexdigest()[:16]


# ---- words ---------------------------------------------------------------------------------------------------
def _trim(text):
    return text.strip().strip(",.;:—–-\"'“” ").strip()


def _clauses(text):
    return [c for c in (_trim(c) for c in re.split(r"[,;:?!—]|\.(?:\s|$)", text)) if c]


def _points(text, card):
    """The points of a line that lists things, else None."""
    if isinstance(card, list):
        return card[:3]
    head, colon, body = text.partition(":")
    body = body if colon else head
    parts = [p for p in (_trim(p) for p in re.split(r",\s*(?:and\s+)?|\s+and\s+", body)) if p]
    if len(parts) < (2 if colon else 3) or any(len(p) > 34 or len(p.split()) > 6 for p in parts):
        return None
    return parts[:3]


def _keyword(text):
    m = re.search(r"\bcomment\s+[\"'“]?([A-Za-z0-9]{2,16})", text, re.I)
    return m.group(1).upper() if m and m.group(1).lower() not in ("below", "and", "the", "your", "if", "what") else None


def _phrase(tokens, marked, limit):
    """The first marked words, stretched to at least two so a label never reads as a stray word."""
    if not marked:
        return None
    a = b = min(marked)
    while b + 1 in marked:
        b += 1

    def ends(i):
        return tokens[i].endswith((".", ",", "?", "!", ";", ":"))

    if a == b:
        while (b + 1 < len(tokens) and not ends(b) and b - a < 3 and _trim(tokens[b + 1]).lower() not in STOPS
               and len(" ".join(tokens[a:b + 2])) <= limit):
            b += 1
    if a == b and a and not ends(a - 1):
        a -= 1
    text = _trim(" ".join(tokens[a:b + 1]))
    return text[0].upper() + text[1:] if b > a and len(text) <= limit else None


def _key_words(line, limit=32):
    """A few words worth putting on screen: Claude's wording, else a whole clause, else the marked words."""
    if isinstance(line["card"], str) and len(line["card"]) <= limit:
        return line["card"]
    if _keyword(line["text"]):
        return "Comment " + _keyword(line["text"])
    clauses = [c for c in _clauses(line["text"]) if len(c) <= limit and len(c.split()) > 1]
    if line["marks"]:
        marked = _trim(line["tokens"][min(line["marks"])])
        return next((c for c in clauses if marked in c), None) or _phrase(line["tokens"], line["marks"], limit)
    return clauses[-1] if clauses else None


def _headline(line, limit=40):
    if isinstance(line["card"], str) and len(line["card"]) <= limit:
        return line["card"]
    for text in (_trim(line["text"]), *_clauses(line["text"])[:1]):
        if len(text) <= limit and len(text.split()) > 1:
            return text
    return None


def _number(line, value):
    """(value, as written, short label) for the number said on this line, else None."""
    heard = scene_check.numbers(line["text"])
    if not heard:
        return None
    if not (isinstance(value, (int, float)) and scene_check.said(value, heard)):
        value = heard[0][0]
    value = int(value) if float(value).is_integer() else value
    for m in scene_check.NUM.finditer(line["text"]):
        if scene_check.said(value, scene_check.numbers(m.group(0))):
            break
    else:
        return None
    before, after = line["text"][:m.start()], line["text"][m.end():]
    prefix = "$" if before.endswith("$") else ""
    percent = re.match(r"\s*(%|percent\b)", after, re.I)
    after = after[percent.end():] if percent else after
    label = []
    for word in _trim(after).split():
        if word.lower() in BREAKS or len(" ".join(label + [word])) > 30:
            break
        label.append(word)
        if word.endswith((".", ",", "?", "!")):
            break
    if not label:  # the number ends the line: what was said just before it
        for word in reversed(_trim(before[:len(before) - len(prefix)]).split()):
            if word.lower() in BREAKS or word.endswith((".", ",")) or len(" ".join([word] + label)) > 30:
                break
            label.insert(0, word)
    label = line["card"] if isinstance(line["card"], str) and len(line["card"]) <= 30 else _trim(" ".join(label))
    return value, prefix + m.group(0) + ("%" if percent else ""), label


def _fill(kind, sid, line, beat):
    """(scene, value) from this line's own words, or None when they don't suit that card."""
    value, params = beat.get("value"), {}
    if kind == "headline":
        title = _headline(line)
        slots = title and {"title": title}
    elif kind == "label":
        text = _key_words(line)
        slots = text and {"text": text}
    elif kind == "sentence":
        text = _trim(line["text"])
        slots = {"text": text} if 4 <= len(text.split()) and len(text) <= 80 else None
    elif kind == "comment":
        slots = _keyword(line["text"]) and {"keyword": _keyword(line["text"])}
    elif kind == "points":
        found = _points(line["text"], line["card"])
        # No title: the line already says it, and the shorter card fits under a face.
        slots = found and {"title": "", **{f"item{i + 1}": found[i] if i < len(found) else "" for i in range(3)}}
    else:
        found = _number(line, value)
        if not found:
            return None
        value, written, label = found
        if sid == "counter":
            slots = {"label": label}
            params = {"value": value, **({"prefix": "$"} if written.startswith("$") else {}),
                      **({"suffix": "%"} if written.endswith("%") else {}),
                      **({} if isinstance(value, int) else {"decimals": 1})}
        else:
            slots = {"stat": written, "label": label} if len(written) <= 8 else None
    if not slots:
        return None
    return {"id": sid, "slots": slots, "params": params}, value


def _rule_job(index, line):
    text, marks = line["text"].lower(), set(line["marks"].values())
    if index == 0:
        return "hook"
    if "cta" in marks or re.search(r"\bcomment\b|\bfollow\b|link in|\bdm me\b|\bsave this\b|\bshare this\b", text):
        return "cta"
    if _points(line["text"], None):
        return "list"
    if scene_check.numbers(text):
        return "number"
    if re.search(r"\b(look at|watch this|here'?s|here is|this is what|on (the|my|this) screen|see this)\b", text):
        return "show"
    if "?" in text:
        return "question"
    if re.search(r"\b(but|instead|versus|vs)\b|\b(don'?t|not)\b.*,", text):
        return "contrast"
    return "emphasis" if "emph" in marks else "plain"


def _said_only(card, text):
    """Claude's wording may only use words this line says."""
    have = set(beat_schema._norm(text).split())
    items = card if isinstance(card, list) else [card]
    return bool(items) and all(isinstance(c, str) and c.strip() and set(beat_schema._norm(c).split()) <= have
                               for c in items)


# ---- the reel ------------------------------------------------------------------------------------------------
def load(reel):
    if not reel.is_dir():
        raise Fail(f"There's no reel folder at {reel}; point --reel-dir at videos/<reel>.")
    doc = mbm._read_json(reel / mbm.OUT_NAME, "beat map", "build the beat map first")
    words = beat_schema.load_words(reel / beat_schema.DEFAULT_WORDS)
    data = mbm._read_json(reel / beat_schema.DEFAULT_WORDS, "word list", "transcribe the cut again")
    beat_schema.validate_beat_map(doc, words)
    cuts = mbm._read_json(reel / "work/cuts.json", "cut list", "make the cut again")
    fps, total = mbm._total_frames(cuts, reel / "work/cuts.json")
    mbm._check_fresh(data, cuts, fps, total)
    master = reel / "work/renders" / f"master-{('%.2fx' % cuts['speed']).replace('.', '')}.mp4"
    if not master.is_file():
        raise Fail("The cut video is missing; make the cut first.")
    rate = fpsmod.as_fraction(fpsmod.resolve_fps(master))
    stat = master.stat()
    segs = [(s["out_in_f"], s["out_out_f"]) for s in cuts["segments"]]
    return {"reel": reel, "doc": doc, "words": words, "items": data["words"], "master": master, "rate": rate,
            "total": total, "segs": segs, "stamp": f"{stat.st_size}-{stat.st_mtime_ns}",
            "starts": [w.get("start") for w in data["words"]]}


def lines_of(R, asked):
    """One entry per line: a beat that isn't an extra card lying over another one."""
    beats = R["doc"]["beats"]

    def over(a, b):
        return a["start_f"] < b["end_f"] and b["start_f"] < a["end_f"]

    extra = [b for b in beats if b["layout"] == "overlay" and any(
        o is not b and o["layout"] != "overlay" and over(o, b) for o in beats)]
    lines = []
    for beat in beats:
        if beat in extra:
            continue
        w0, w1 = beat["speech_anchor"]["w0"], beat["speech_anchor"]["w1"]
        line = {"beat": beat, "id": beat["id"], "w0": w0, "tokens": [w.strip() for w in R["words"][w0:w1 + 1]],
                "marks": {m["w"] - w0: m["mark"] for m in R["doc"]["word_marks"] if w0 <= m["w"] <= w1},
                "card": None, "carded": any(over(beat, e) for e in extra), "n": len(lines)}
        line["text"] = " ".join(line["tokens"])
        entry = asked.get(beat["id"])
        entry = {"job": entry} if isinstance(entry, str) else entry if isinstance(entry, dict) else {}
        if entry.get("card") is not None:
            if _said_only(entry["card"], line["text"]):
                line["card"] = entry["card"]
            else:
                say(f"note: line {line['n'] + 1}'s card wording uses words you don't say, so the line's own are used.")
        if entry.get("job") in R["catalog"]["jobs"]:
            line["job"], line["job_source"] = entry["job"], "claude"
        else:
            line["job"], line["job_source"] = _rule_job(line["n"], line), "rule"
        lines.append(line)
    return lines


def clips_of(R):
    """The user's added clips: (ledger row, path inside the reel, frames, fit)."""
    reel, out = R["reel"], []
    try:
        found = footage_check.resolve_rows(reel, footage_check.rows(reel))
    except (OSError, ValueError, KeyError):
        return out
    for row, path in found:
        try:
            if row.get("role") != "broll":
                continue
            rel = Path(path).resolve().relative_to(reel.resolve()).as_posix()
            size = next(s for s in compose.streams(path) if s.get("codec_type") == "video")
            tall = "height" not in size or size["height"] > size["width"]
            out.append((row, rel, fpsmod.frame_count(path), "cover" if tall else "blur-fill"))
        except (OSError, ValueError, KeyError, StopIteration):
            continue
    return out


def edit_style(R, previous):
    """(the reel's editing style without Claude's moves, may moves be added, is it the user's own)."""
    current = R["doc"].get("edit_style")
    ours = previous.get("reel", {}).get("edit_style")

    def norm(es):
        try:
            return styles.check_style(es, "reel", len(R["words"]))
        except styles.Stop:
            return es

    if isinstance(current, dict) and not (previous.get("wrote_style") and norm(current) == norm(ours)):
        base, theirs = current, True
    elif isinstance(current, dict):
        base = dict(current, moves={k: v for k, v in (current.get("moves") or {}).items() if k not in MOVE_KEYS})
        theirs = False
    else:
        saved = saved_style.load(R["reel"])
        saved = saved.get("edit_style") if isinstance(saved, dict) else None
        base, theirs = copy.deepcopy(saved), isinstance(saved, dict)
        if not theirs:
            base = {"style": R["catalog"]["default_edit_style"]}
    if base.get("style") not in styles.STYLES:
        base = {"style": R["catalog"]["default_edit_style"]}
    moves = base.get("moves") or {}
    return base, not any(moves.get(k) for k in MOVE_KEYS), theirs


def with_moves(base, camera):
    """base plus Claude's camera moves ([{"move", "segments"|"word"}])."""
    es = copy.deepcopy(base)
    if not camera:
        return es
    moves = es.setdefault("moves", {}) or {}
    es["moves"] = moves
    segs = sorted({s for c in camera if c["move"] == "push" for s in c["segments"]})
    picks = sorted({c["word"] for c in camera if c["move"] == "word_punch"})
    if segs:
        moves["push"] = {"segments": segs, "to": styles.PUSH_TO}
    if picks:
        moves["word_punches"] = {"preset": "dramatic", "shape": "eased", "picks": picks}
    return es


# ---- what a line could show ----------------------------------------------------------------------------------
def candidate(R, line, option):
    """This option on this line, from words and files alone; None when it can't be offered."""
    beat = line["beat"]
    kind, sid = option["kind"], option.get("scene")
    if LEVELS.index(option["level"]) > LEVELS.index(R["level"]):
        return None
    if option.get("edit_style") not in (None, R["es"]["style"]):
        return None
    if line["n"] == 0 and not option.get("opens") or line["n"] and option.get("first_only"):
        return None
    if kind in GRAPHIC and line["carded"]:
        return None
    captions_on = R["captions"]["style"] != "none" and not R["captions"]["echo_suppression"]
    if option.get("fill") == "sentence" and captions_on:
        return None  # the captions already show every word of it
    cand = {"option": option, "camera": None, "beat": dict(
        copy.deepcopy(beat), layout=option.get("layout", "full"), scene=None, broll=None, transition=None)}
    if option.get("move"):
        if not R["movable"]:
            return None
        if option["move"] == "push":
            # A push restarts at each cut: the line's cuts must be its own (words start a little after a cut).
            inside = [i for i, (a, e) in enumerate(R["segs"]) if beat["start_f"] <= (a + e) / 2 < beat["end_f"]]
            slack = round(R["rate"] / 2)
            if not inside or (abs(R["segs"][inside[0]][0] - beat["start_f"]) > slack
                              or abs(R["segs"][inside[-1]][1] - beat["end_f"]) > slack):
                return None
            cand["camera"] = {"move": "push", "segments": inside}
        else:
            word = next((line["w0"] + i for i, m in sorted(line["marks"].items()) if m == "emph"), None)
            if word is None or not isinstance(R["starts"][word], (int, float)):
                return None
            cand["camera"] = {"move": "word_punch", "word": word}
    if sid:
        filled = _fill(option["fill"], sid, line, beat)
        if not filled:
            return None
        scene, value = filled
        spec = R["specs"].setdefault(sid, json.loads(
            (scene_check.scene_dir(sid) / "scene.json").read_text(encoding="utf-8")))
        seconds = (beat["end_f"] - beat["start_f"]) / R["rate"]
        if not spec["dur"][0] <= seconds <= spec["dur"][1]:
            return None
        cand["beat"].update(scene=scene, value=value)
        if scene_check.fill_problems(sid, cand["beat"], words=line["tokens"]):
            return None
    if kind == "clip":
        frames = beat["end_f"] - beat["start_f"]
        clip = next(((row, rel, fit) for row, rel, have, fit in R["clips"]
                     if have >= frames and row["id"] not in R["used_clips"]
                     and not (row.get("origin") == "ai" and scene_check.numbers(line["text"]))), None)
        if clip is None:
            return None
        row, rel, fit = clip
        cand["beat"]["broll"] = {"src": rel, "in": 0, "out": frames, "fit": fit, "ledger_id": row["id"]}
    return cand


# ---- still pictures (one browser per batch) ------------------------------------------------------------------
def snap(R, jobs, label):
    """jobs: [{html, sid, seconds, out, ...}] -> the outs that were made."""
    if not jobs:
        return set()
    work = R["tmp"] / "jobs.json"
    work.write_bytes(json.dumps(jobs).encode("utf-8"))
    puppeteer = rt.state_dir() / "hyperframes/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
    proc = subprocess.Popen([str(rt.tool("node")), str(HERE / "seek_snapshot.cjs"), "--shots", str(puppeteer),
                             str(rt.tool("chrome")), str(work)], env=rt.hyperframes_env(), stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    timer = threading.Timer(120 + 20 * len(jobs), proc.kill)
    timer.start()
    made, done = set(), 0
    try:
        for row in proc.stdout:
            m = re.match(r"shot (\d+) (ok|fail)", row)
            if not m:
                continue
            done += 1
            if m.group(2) == "ok":
                made.add(jobs[int(m.group(1))]["out"])
            if label:
                say(f"{label}: {done} of {len(jobs)}")
        proc.wait()
    finally:
        timer.cancel()
    return made


def card_job(R, cand, params, seconds):
    """(png path, snapshot job or None) for a scene drawn alone on a clear background."""
    beat = cand["beat"]
    sid, frames = beat["scene"]["id"], beat["end_f"] - beat["start_f"]
    folder = scene_check.scene_dir(sid, R["reel"])  # the user's own lines may hold a scene built for this reel
    page = (folder / "scene.html").read_text(encoding="utf-8")
    declared = R["specs"][sid].get("params", {})
    brand, _ = compose.brand_params({"params": declared}, page, params, R["brand"])
    variables = {**{k: v["default"] for k, v in declared.items()}, **brand, **beat["scene"]["slots"]}
    if beat["start_f"] == 0 and "entrance" in declared:
        variables["entrance"] = "none"  # compose.plan does the same: the opening scene is complete at frame 0
    png = R["out"] / "cards" / (_sha(page, json.dumps(variables, sort_keys=True), frames, seconds) + ".png")
    if png.is_file():
        return png, None
    proj = R["tmp"] / f"scene-{sid}-{frames}"
    if not proj.is_dir():
        compose.scene_project(proj, dict(beat, scene=dict(beat["scene"], params=brand)), R["rate"], R["reel"])
    return png, {"html": str(proj / "index.html"), "sid": sid, "seconds": seconds, "out": str(png),
                 "variables": variables}


def card_box(png):
    """The visible pixels' box; None when nothing shows or it can't be measured (the card is then not offered)."""
    note = png.with_suffix(".json")
    if not note.is_file():
        try:
            box = compose.measure_scene_box(png, rt.python_env())
        except compose.Stop:
            return None
        note.write_text(json.dumps(box), encoding="utf-8")
    return json.loads(note.read_text(encoding="utf-8"))


def draw_cards(R, pairs, label=None):
    """pairs: [(cand, params)] -> sets cand["png"] and cand["box"] (None when it couldn't be drawn)."""
    jobs, wanted = {}, []
    for cand, params in pairs:
        frames = cand["beat"]["end_f"] - cand["beat"]["start_f"]
        length = float(frames / R["rate"])
        # Settled: after the entrance and any count-up, before a card leaves. The first line is seen at frame 0.
        seconds = 0 if cand["beat"]["start_f"] == 0 else round(min(max(1.8, length * 0.75), length - 0.4), 3)
        png, job = card_job(R, cand, params, seconds)
        wanted.append((cand, png))
        if job:
            jobs[str(png)] = job
    snap(R, list(jobs.values()), label)
    for cand, png in wanted:
        cand["png"] = png
        cand["box"] = card_box(png) if png.is_file() else None


# ---- is it safe to offer -------------------------------------------------------------------------------------
def look(R, line, cand):
    """The reel as it would be drawn with this choice: its zoom/layout track, face box and caption at one frame."""
    beat = cand["beat"]
    es = with_moves(R["es"], [cand["camera"]] if cand["camera"] else [])
    beats = [beat if b["id"] == beat["id"] else b for b in R["doc"]["beats"]]
    bm = dict(R["doc"], beats=beats, edit_style=es)
    plan = {"bm": bm, "words": R["words"], "starts": R["starts"], "rate": R["rate"], "segs": R["segs"],
            "starts_f": [a for a, _ in R["segs"]], "total": R["total"], "anchors": R["anchors"]}
    keys, tweens, _ = styles.build(plan, styles.check_style(es, "reel", len(R["words"])))
    track = {"fps": float(R["rate"]), "total_f": R["total"], "style": es, "keys": keys, "tweens": tweens}
    ctx = placer.load_ctx(R["reel"], track=track, send=bm)
    start, end = beat["start_f"], beat["end_f"]
    move = (cand["camera"] or {}).get("move")
    frame = 0 if start == 0 else start + int((end - start) * 0.6)
    if move == "push" and start:
        frame = end - 2
    elif move == "word_punch":
        frame = max(start, min(end - 1, round((R["starts"][cand["camera"]["word"]] + 0.15) * R["rate"])))
    hooks = []
    text = " ".join(beat["speech_anchor"]["text"].split())
    if start == 0 and beat["scene"] is None and beat["broll"] is None and len(text) <= compose.HOOK_MAX_CHARS:
        hooks = [compose.plain_hook(text, beat, R["rate"], R["items"], R["total"])]
    scene = beat["scene"]
    if scene and scene["id"] in ("hf-hook-title", "hf-callout") and cand.get("box"):
        shown = compose.placement_hooks({"hooks": [], "beats": [dict(beat, scene=dict(scene, params=cand["params"]))],
                                         "scene_boxes": {beat["id"]: {"box": cand["box"]}}})
        placer.set_hook_stills(ctx, shown)
    doc = captions.plan(R["reel"], fps=float(R["rate"]), _style=R["captions"], render_beats=beats, bm=bm)
    with contextlib.redirect_stdout(io.StringIO()):
        compose.hook_captions(doc, hooks)
    chunk = next((c for c in doc["chunks"] if c["start_f"] <= frame < c["end_f"]), None)
    if chunk is None:
        chunk = next((c for c in doc["chunks"] if start <= c["start_f"] < end), None)
    if chunk is not None:
        if move != "word_punch" or not chunk["start_f"] <= frame < chunk["end_f"]:
            frame = min(max(frame, chunk["start_f"] + 9), chunk["end_f"] - 1, end - 1)
        chunk = dict(chunk, i=0)
        if doc["style"]["style"] != "none":
            chunk["box"] = placer.place(ctx, chunk["start_f"], chunk["end_f"] - 1,
                                        captions.band_h(captions.STYLES[doc["style"]["style"]]))
    doc["chunks"] = [chunk] if chunk and chunk.get("box") else []
    cand.update(ctx=ctx, track=track, frame=frame, hooks=hooks, captions=doc)


def face_band(R, cand):
    """(the face on screen at this frame, was any of it cut off by the layout), or (None, False)."""
    ctx, frame = cand["ctx"], cand["frame"]
    if ctx["median_box"] is None:
        return None, False
    scale, origin, layout = (placer._options(ctx, p, frame)[0] for p in ("scale", "origin", "layout"))
    segment = next(i for i, (a, e) in enumerate(R["segs"]) if a <= frame < e)
    source = placer.face_band(ctx["boxes"].get(segment) or ctx["median_box"])
    band = placer._map(source, layout, scale, origin)
    want = (source[3] - source[1]) * max(layout[2] / placer.WIDTH, layout[3] / placer.HEIGHT) * scale
    return band, band is None or band[3] - band[1] < 0.95 * want


def free_spans(region, blocked):
    spans = [region]
    for lo, hi in blocked:
        spans = [part for a, b in spans for part in ((a, min(b, lo)), (max(a, hi), b)) if part[1] > part[0]]
    return spans


def blockers(R, cand):
    band, _ = face_band(R, cand)
    out = [(c["box"][1] - GAP, c["box"][3] + GAP) for c in cand["captions"]["chunks"]]
    if cand["beat"]["layout"] == "pip":  # the small face window paints above the card
        _, y, _, h = compose.layout("pip", 1)["box"]
        out.append((y - GAP, y + h + GAP))
    elif band:
        out.append((band[1] - GAP, band[3] + GAP))
    return out, band


def card_dy(box, layout, blocked, band):
    """How far to move the card so it is inside the safe area and clear; None when it can't be."""
    height = box[3] - box[1]
    spans = [s for s in free_spans(REGIONS[layout], blocked) if s[1] - s[0] >= height]
    if not spans:
        return None
    if layout in ("full", "overlay"):
        if any(a <= box[1] and box[3] <= b for a, b in spans):
            return 0
        below = [s for s in spans if band and s[0] >= band[3]]
        top = below[0][0] if below else spans[0][1] - height
    else:
        a, b = max(spans, key=lambda s: s[1] - s[0])
        top = a + (b - a - height) / 2
    return round(top - box[1])


def settle(R, line, cand):
    """Place the card and check the whole picture; False = don't offer it."""
    look(R, line, cand)
    band, cut_off = face_band(R, cand)
    kind = cand["option"]["kind"]
    if kind not in ("you", "clip") and band is not None:
        if (cut_off or band[1] < placer.SAFE[1] or band[3] > placer.SAFE[3]
                or not placer.SAFE[0] <= (band[0] + band[2]) / 2 <= placer.SAFE[2]):
            return False  # their eyes or mouth would be cut off or under Instagram's buttons
    if cand["beat"]["scene"] is None:
        return True
    box = cand.get("box")
    if not box or band is None:
        return False
    if cand["beat"]["scene"]["id"] in ("hf-hook-title", "hf-callout"):
        if placer.hits(box, band):
            return False
    else:
        blocked, _ = blockers(R, cand)
        dy = card_dy(box, cand["beat"]["layout"], blocked, band)
        if dy is None or not -1400 <= dy <= 1400:
            return False
        cand["dy"] = dy
        box = [box[0], box[1] + dy, box[2], box[3] + dy]
    return not safe_zone_check.outside(box)


def candidates(R, lines):
    """{line id: {option id: candidate}} of everything that can safely be offered, in preference order."""
    catalog = R["catalog"]
    options = {o["id"]: o for o in catalog["options"]}
    every = {}
    for line in lines:
        order = dict.fromkeys(catalog["jobs"][line["job"]]["prefer"] + catalog["fallbacks"])
        found = {i: candidate(R, line, options[i]) for i in order}
        every[line["id"]] = {i: c for i, c in found.items()
                             if c and (R["anchors"] is not None or not c["beat"]["scene"])}
    carded = [(line, c) for line in lines for c in every[line["id"]].values() if c["beat"]["scene"]]
    # The two cards with their own face-safe size take it from compose's placement rules; the rest move by dy.
    for line, cand in carded:
        cand["params"] = dict(cand["beat"]["scene"]["params"])
        sid = cand["beat"]["scene"]["id"]
        if sid in ("hf-hook-title", "hf-callout"):
            look(R, line, cand)
            place = compose.hook_title_placement if sid == "hf-hook-title" else compose.callout_placement
            placed, _ = place(cand["ctx"], cand["beat"])
            cand["params"].update(placed or {})
            cand["no_room"] = placed is None
    draw_cards(R, [(c, c["params"]) for _, c in carded], "Trying cards on your video")
    for line in lines:
        keep = {}
        for option_id, cand in every[line["id"]].items():
            try:
                ok = not cand.get("no_room") and settle(R, line, cand)
            except (placer.NoRoom, captions.Stop, styles.Stop, ValueError):
                ok = False
            if ok:
                keep[option_id] = cand
            elif cand["beat"]["scene"] and cand["png"] and not cand["png"].is_file():
                say(f"Couldn't make the picture for line {line['n'] + 1}, \"{cand['option']['name']}\", "
                    "so it isn't offered.")
        every[line["id"]] = keep
    # Cards that moved are drawn again where they will really sit (compose takes the same dy).
    moved = [c for found in every.values() for c in found.values() if c.get("dy")]
    for cand in moved:
        cand["beat"]["scene"]["params"]["dy"] = cand["params"]["dy"] = cand["dy"]
    draw_cards(R, [(c, c["params"]) for c in moved])
    for found in every.values():
        for option_id in [i for i, c in found.items() if c.get("dy") and (
                not c["box"] or safe_zone_check.outside(c["box"]))]:
            del found[option_id]
    return every


# ---- the picks -----------------------------------------------------------------------------------------------
def choose(lines, safe, mine, share, resting):
    """{line id: option id} for the lines that are Claude's. mine: {line id: (option id, kind)} the user's own.
    safe: {line id: {option id: kind}} in preference order. resting: options that may follow themselves."""
    cap = math.floor(share * len(lines) + 1e-9)
    third = max(1, len(lines) // 3)
    slots = cap - sum(kind in GRAPHIC for _, kind in mine.values())
    graphic = set()

    def rank(line):  # by job; among numbers, a percentage or a price first
        job = PRIORITY.index(line["job"]) if line["job"] in PRIORITY else len(PRIORITY)
        return job, not re.search(r"[%$]|\bpercent\b", line.get("text", ""))

    for line in sorted(lines, key=rank):
        if slots > 0 and line["id"] not in mine and line["job"] != "plain" and any(
                k in GRAPHIC for k in safe[line["id"]].values()):
            graphic.add(line["id"])
            slots -= 1
    picks, used, previous = {}, {}, None
    for i, line in enumerate(lines):
        lid = line["id"]
        if lid in mine:
            previous = mine[lid][0]
            continue
        after = lines[i + 1]["id"] if i + 1 < len(lines) else None
        avoid = {previous, mine[after][0] if after in mine else None} - resting

        def first(wanted):
            return next((o for o, k in safe[lid].items() if (k in GRAPHIC) == wanted and o not in avoid
                         and (o == "just-me" or used.get(o, 0) < third)), None)

        pick = (first(True) if lid in graphic else None) or first(False) or "just-me"
        picks[lid] = previous = pick
        used[pick] = used.get(pick, 0) + 1
    return picks


def alternatives(safe, pick):
    """Up to three other choices: just you first, then different kinds, then the rest."""
    others = [o for o in safe if o != pick]
    out = ["just-me"] if "just-me" in others else []
    seen = {safe.get(pick), *(safe[o] for o in out)}
    for option in others:
        if len(out) < 3 and option not in out and safe[option] not in seen:
            out.append(option)
            seen.add(safe[option])
    return (out + [o for o in others if o not in out])[:3]


def matching(options, beat):
    """The catalog option a user's own line looks like, else None."""
    sid = (beat.get("scene") or {}).get("id")
    for option in options.values():
        if beat.get("broll"):
            if option["kind"] == "clip":
                return option
        elif sid == option.get("scene") and beat["layout"] == option.get("layout", "full") and not option.get("move"):
            return option
    return None


# ---- the pictures --------------------------------------------------------------------------------------------
def page_for(R, line, cand):
    """compose's own page for this choice, with stills where the videos go: (html, {media name: how to make it})."""
    beat, frame = cand["beat"], cand["frame"]
    media = {f"face-{frame}-{_sha(R['stamp'])}.jpg": ("face", frame)}
    face = next(iter(media))
    shown = beat
    scene_files = []
    if beat["scene"]:
        shown = dict(beat, scene=dict(beat["scene"], params=cand["params"]))
        scene_files = [(shown, "card")]
    inp = {"rate": R["rate"], "total": R["total"], "reel_dir": R["reel"], "beats": [shown], "under": [],
           "hook_f": cand["hooks"][0]["end_f"] if cand["hooks"] else 0, "hook_text": None, "hooks": cand["hooks"],
           "captions": cand["captions"], "track": cand["track"],
           "cut_frames": [a for a, _ in R["segs"][1:]]}
    html = compose.main_html(inp, *compose.TIERS["master"], scene_files)
    html = html.replace('src="media/aroll.mp4"', f'src="media/{face}"')
    if beat["scene"]:
        media[cand["png"].name] = ("copy", cand["png"])
        html = html.replace('src="media/card.mov"', f'src="media/{cand["png"].name}"')
    if beat["broll"]:
        clip = beat["broll"]
        source = compose.masked_broll(R["reel"], {"bm": R["doc"]}, beat)
        at = clip["in"] + min(frame - beat["start_f"], clip["out"] - clip["in"] - 1)
        name = f"clip-{_sha(source, source.stat().st_mtime_ns, at)}.jpg"
        media[name] = ("clip", source, float(at / R["rate"]))
        html = re.sub(r'src="media/broll-[^"]*\.mp4"', f'src="media/{name}"', html)
    html = re.sub(r"<video ([^>]*)></video>", r"<img \1>", html).replace(".band video", ".band img")
    return html, media


def pictures(R, chosen):
    """chosen: [(line, option id, candidate)] -> {(line id, option id): path inside the reel, or None}."""
    ffmpeg = str(rt.tool("ffmpeg"))
    out, todo, media = {}, [], {}
    for line, option_id, cand in chosen:
        try:
            html, needs = page_for(R, line, cand)
        except (compose.Stop, OSError, ValueError, KeyError) as error:
            say(f"Couldn't make the picture for line {line['n'] + 1}, \"{cand['option']['name']}\": {error}")
            out[line["id"], option_id] = None
            continue
        path = R["out"] / "pick" / f"{line['id']}-{option_id}-{_sha(html)}.jpg"
        out[line["id"], option_id] = path.relative_to(R["reel"]).as_posix()
        if not path.is_file():
            todo.append((line, option_id, cand, path, html))
            media.update(needs)
    def draw():
        proj = R["tmp"] / "page"
        (proj / "media").mkdir(parents=True)
        (proj / "vendor").mkdir()
        compose.shutil.copy2(compose.P / "runtime/gsap/gsap.min.js", proj / "vendor/gsap.min.js")
        compose.shutil.copytree(compose.P / "runtime/fonts", proj / "fonts")
        faces = {how[1]: name for name, how in media.items() if how[0] == "face"}
        if faces:  # one decode of the cut for every frame wanted
            frames = sorted(faces)
            subprocess.run([ffmpeg, "-v", "error", "-nostdin", "-i", str(R["master"]), "-vf",
                            "select='" + "+".join(f"eq(n,{f})" for f in frames) + "'", "-vsync", "0",
                            "-frames:v", str(len(frames)), "-q:v", "3", str(proj / "media" / "seq-%d.jpg")],
                           check=True, timeout=600, env=rt.python_env())
            for i, frame in enumerate(frames, 1):
                os.replace(proj / "media" / f"seq-{i}.jpg", proj / "media" / faces[frame])
        for name, how in media.items():
            if how[0] == "copy":
                compose.link_or_copy(how[1], proj / "media" / name)
            elif how[0] == "clip":
                subprocess.run([ffmpeg, "-v", "error", "-nostdin", "-ss", f"{how[2]:.3f}", "-i", str(how[1]),
                                "-frames:v", "1", "-q:v", "3", str(proj / "media" / name)],
                               check=True, timeout=120, env=rt.python_env())
        jobs = []
        for i, (_, _, cand, path, html) in enumerate(todo):
            (proj / f"page-{i}.html").write_bytes(html.encode("utf-8"))
            jobs.append({"html": str(proj / f"page-{i}.html"), "sid": "main", "out": str(path),
                         "seconds": float(cand["frame"] / R["rate"]) + 0.001, "scale": 0.5})  # 540x960, phone size
        return snap(R, jobs, "Making pictures")

    if todo:
        try:
            made = draw()
        except (OSError, subprocess.SubprocessError):  # no frame from the video: every new picture is missing
            made = set()
        for line, option_id, cand, path, _ in todo:
            if str(path) not in made:
                say(f"Couldn't make the picture for line {line['n'] + 1}, \"{cand['option']['name']}\".")
                out[line["id"], option_id] = None
    say(f"Made {sum(1 for t in todo if t[3].is_file())} new pictures; "
        f"{sum(1 for v in out.values() if v) - sum(1 for t in todo if t[3].is_file())} were already made.")
    return out


# ---- run -----------------------------------------------------------------------------------------------------
def find_face(R):
    """The face step's samples (run it when missing or older than the cut); None when there's no face."""
    path = R["reel"] / styles.ANCHORS
    if not path.is_file() or path.stat().st_mtime_ns < R["master"].stat().st_mtime_ns:
        say("Finding your face in the video (once per cut)...")
        subprocess.run([sys.executable, "-X", "utf8", "-I", str(HERE / "face_crop.py"), "anchors",
                        "--reel-dir", str(R["reel"])], timeout=1800)
    try:
        anchors = styles.load_anchors(R["reel"], R["segs"])
    except styles.Stop:
        anchors = None
    if not anchors or not any(anchors.values()):
        say("note: your face couldn't be found, so nothing is offered that could cover it.")
        return None
    return anchors


def entry(line, option_id, option, beat, camera, preview, box):
    return {"option": option_id, "name": option["name"], "description": option["line"], "kind": option["kind"],
            "layout": beat["layout"], "value": beat["value"], "scene": beat["scene"], "broll": beat["broll"],
            "camera": camera, "transition": None, "preview": preview, "card_box": box,
            "problem": None if preview else "There is no picture for this one yet."}


YOURS = {"id": "yours", "name": "Your choice", "line": "What you set for this line.", "kind": "you"}


def run(reel, level, want_pictures=True):
    R = load(Path(reel).resolve())
    R["catalog"] = json.loads(CATALOG.read_text(encoding="utf-8"))
    catalog, doc, reel = R["catalog"], R["doc"], R["reel"]
    options = {o["id"]: o for o in catalog["options"]}
    original = copy.deepcopy(doc)
    previous = mbm._read_json(reel / OUT, "picks file", "delete it") if (reel / OUT).is_file() else {}
    asked = mbm._read_json(reel / JOBS_IN, "line jobs file", "write it again") if (reel / JOBS_IN).is_file() else {}
    lines = lines_of(R, asked if isinstance(asked, dict) else {})
    proposed = doc["proposed"]
    owned = {x["id"] for x in lines if doc["sent_at"] or x["id"] in doc["notes"]
             or beat_schema.users_choice(x["beat"], proposed.get(x["id"]))}
    R["level"] = level
    R["es"], R["movable"], theirs = edit_style(R, previous)
    R["out"], R["tmp"] = reel / PREVIEWS, reel / PREVIEWS / "tmp"
    result = {"schema": 1, "level": level, "style_id": saved_style.active_name(reel),
              "catalog_version": catalog["version"], "nothing_to_pick": level == "low",
              "reel": {"caption": None, "colour": None, "edit_style": R["es"]}, "wrote_style": False, "beats": []}

    if level == "low":  # a plain talking video: nothing to choose per line
        for line in lines:
            beat = line["beat"]
            if line["id"] not in owned:
                beat.update(layout="full", scene=None, broll=None)
                propose(proposed, line, options["just-me"], beat, [], catalog)
            option = matching(options, beat) or YOURS
            result["beats"].append(record(line, catalog, line["id"] in owned, entry(
                line, option["id"], option, beat, None, None, None), []))
        finish(R, original, result)
        say("✓ At Low there's nothing to pick: your face and your words, start to finish.")
        return 0

    for folder in ("pick", "cards", "tmp"):
        (R["out"] / folder).mkdir(parents=True, exist_ok=True)
    R["anchors"] = find_face(R)
    R["brand"], R["specs"], R["clips"] = compose.saved_brand(reel), {}, clips_of(R)
    R["used_clips"] = {x["beat"]["broll"]["ledger_id"] for x in lines if x["id"] in owned and x["beat"]["broll"]}
    try:
        R["captions"], _ = captions.pick_style(reel, doc, remember=False)
        R["captions"] = captions.check_style(R["captions"], reel=reel)
        result["reel"]["caption"] = R["captions"]["style"]
    except captions.Stop:
        R["captions"] = captions.check_style({"style": "clean"}, reel=reel)

    try:
        safe = candidates(R, lines)
        for line in lines:  # "just you" is always there, whatever else was refused
            if "just-me" not in safe[line["id"]]:
                cand = candidate(R, line, options["just-me"])
                look(R, line, cand)
                safe[line["id"]]["just-me"] = cand
        mine, yours = {}, {}
        for line in lines:
            if line["id"] in owned:
                beat = line["beat"]
                option = matching(options, beat) or YOURS
                cand = {"option": option, "beat": copy.deepcopy(beat), "camera": next(
                    (b["pick"]["camera"] for b in previous.get("beats", []) if b["beat_id"] == line["id"]), None)}
                if beat["scene"]:
                    R["specs"].setdefault(beat["scene"]["id"], json.loads((scene_check.scene_dir(
                        beat["scene"]["id"], reel) / "scene.json").read_text(encoding="utf-8")))
                    cand["params"] = dict(beat["scene"].get("params", {}))
                try:
                    if beat["scene"]:
                        draw_cards(R, [(cand, cand["params"])])
                        if cand["box"] is None:
                            raise ValueError("their card could not be drawn")
                    look(R, line, cand)
                except (compose.Stop, placer.NoRoom, captions.Stop, styles.Stop, ValueError, OSError):
                    cand = dict(cand, frame=None)
                mine[line["id"]] = (option["id"], option["kind"])
                yours[line["id"]] = cand
        share = catalog["graphics_share"][level]
        resting = set() if R["es"]["style"] == "punch-in" else {"just-me"}
        # offer_only: a choice the user can take, never Claude's own pick (today's board would spread a word punch
        # to every stressed word when it next saves).
        picks = choose(lines, {k: {o: c["option"]["kind"] for o, c in v.items() if not c["option"].get("offer_only")}
                               for k, v in safe.items()}, mine, share, resting)
        # A clip is used once: the first line that took it keeps it.
        taken = set()
        for line in lines:
            cand = safe[line["id"]].get(picks.get(line["id"]))
            if cand and cand["beat"]["broll"]:
                if cand["beat"]["broll"]["ledger_id"] in taken:
                    picks[line["id"]] = "just-me"
                taken.add(cand["beat"]["broll"]["ledger_id"])

        chosen, rows = [], {}
        for line in lines:
            lid, found = line["id"], safe[line["id"]]
            if lid in owned:
                first = yours[lid]
                head = (first["option"]["id"], first)
                others = {o: c["option"]["kind"] for o, c in found.items() if o != first["option"]["id"]}
                alts = alternatives(others, None)
            else:
                head = (picks[lid], found[picks[lid]])
                alts = alternatives({o: c["option"]["kind"] for o, c in found.items()}, picks[lid])
            rows[lid] = [head, *((a, found[a]) for a in alts)]
            chosen += [(line, o, c) for o, c in rows[lid] if c.get("frame") is not None]
        made = pictures(R, chosen) if want_pictures else {}
    finally:
        compose.remove_tree(R["tmp"])

    for line in lines:
        lid = line["id"]
        shown = [entry(line, o, c["option"], c["beat"], c["camera"], made.get((lid, o)), c.get("box"))
                 for o, c in rows[lid]]
        if lid not in owned:
            _, cand = rows[lid][0]
            line["beat"].update({k: cand["beat"][k] for k in beat_schema.PICK_KEYS})
            propose(proposed, line, cand["option"], line["beat"], [o for o, _ in rows[lid][1:]], catalog)
        result["beats"].append(record(line, catalog, lid in owned, shown[0], shown[1:]))

    camera = [b["pick"]["camera"] for b in result["beats"] if b["pick"]["camera"] and (
        not b["user"] or not theirs)]
    es = with_moves(R["es"], camera)
    result["reel"]["edit_style"] = es
    # Their own choice is only touched to add a camera move; a saved style needs nothing written without one.
    if camera or not theirs:
        if any(x["id"] not in owned for x in lines):
            doc["edit_style"], result["wrote_style"] = es, True
    finish(R, original, result)
    say(f"✓ Picks ready for {len(lines)} lines"
        + (f"; {len(owned)} are yours and were left as they are." if owned else "."))
    return 0


def propose(proposed, line, option, beat, alts, catalog):
    proposed[line["id"]] = {"layout": beat["layout"], "value": beat["value"], "shows": option["line"],
                            "why": catalog["jobs"][line["job"]]["why"], "job": line["job"],
                            "pick": {k: copy.deepcopy(beat[k]) for k in beat_schema.PICK_KEYS}, "alts": alts}


def record(line, catalog, user, pick, alts):
    job = catalog["jobs"][line["job"]]
    return {"beat_id": line["id"], "line": line["text"], "job": line["job"], "job_label": job["label"],
            "job_source": line["job_source"], "user": user,
            "why": "You chose this one." if user else job["why"], "pick": pick, "alts": alts}


def finish(R, original, result):
    doc, reel = R["doc"], R["reel"]
    if doc != original:
        beat_schema.validate_beat_map(doc, R["words"])
        (reel / mbm.OUT_NAME).write_bytes((json.dumps(doc, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    try:  # today's board offers a card only when this list has it
        scene_fill.write_catalog(reel, doc["beats"], R["words"], doc["fps"])
    except Exception:
        say("note: the board's card list couldn't be refreshed; the picks are fine.")
    (reel / OUT).write_bytes((json.dumps(result, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))


def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="Pick what's on screen for every line, with a picture of each choice.")
    ap.add_argument("--reel-dir", required=True)
    ap.add_argument("--level", choices=LEVELS, default="medium")
    ap.add_argument("--no-pictures", action="store_true", help="picks only")
    a = ap.parse_args(argv)
    try:
        return run(a.reel_dir, a.level, not a.no_pictures)
    except (Fail, mbm.Fail) as e:
        say(f"✗ {e}")
        return 1
    except beat_schema.SchemaError as e:
        for p in e.problems:
            say(f"✗ {p}")
        return 2
    except (compose.Stop, captions.Stop, styles.Stop) as e:
        for p in e.lines:
            say(str(p))
        return e.code


if __name__ == "__main__":
    sys.exit(main())
