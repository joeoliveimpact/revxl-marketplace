"""Claude's pick for every line of the reel, up to three others, a plain reason, and a picture of each.

  auto_pick.py --reel-dir videos/<reel> [--level low|medium|high] [--no-pictures]      (level: medium)
  auto_pick.py --reel-dir videos/<reel> --check      what code can judge on the stills, and where they are
Exit 0 done, 1 stopped (the plain line says why), 2 bad or missing input, 3 --check found something.
Suggest mode only: it never Sends.

Reads beat-map.state.json, the cut, and optionally work/line-jobs.json, which Claude writes:
  {"b_001": "hook", "b_004": {"job": "list", "card": ["Slow pages", "No prices"], "need": "steps", "word": "prices",
                              "picture": "their price page", "graphic": "hanging-sign", "you": "front"}}
"job" is one of catalog/options.json's jobs and "need" one of its needs. "card" and "word" use only words said on
that line. "graphic" (any scene), "you", "place", "slots", "params" are Claude's own idea for the line; "files" names
the user's pictures for it, "given" holds numbers and prices the user gave and "quote" a customer's own words. All
optional. Words on screen are
Claude's: on a line with no card, word or graphic the rules only repeat a complete fact (a number with its label, a
real list, the comment word, a question, the whole first line) or leave just the user.
Writes work/auto-pick.json, the picks into beat-map.state.json (only on lines the user hasn't changed) and one
picture per choice under work/previews/pick/. Code only refuses what can't work: the level, the editing style, a
number or word that isn't said, nothing under Instagram's buttons or over the face, a graphic this editor doesn't
have. A look still waiting for the user's picture is shown with a stand-in and never built.
After a Send it reads the marks the board left in the notes: Keep and Drop lines stay, Change lines are picked again.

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
import cutout  # noqa: E402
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
NEW_KINDS = ("full", "behind", "footage")  # a graphic over the whole frame, behind the speaker, or their picture
GRAPHIC = ("card", "layout", "clip", *NEW_KINDS)  # kinds that put something beside or over the speaker
CUTOUT = ("front", "box", "below")  # where "you" need the speaker cut out of the background
IMAGES = (".png", ".jpg", ".jpeg", ".webp")
# The board's marks, kept at the start of a line's note: "[change] what to change\nthe user's other note".
TAG = re.compile(r"^\[(keep|change|drop)(?:=([a-z0-9_-]+))?\] ?")
# Words a graphic may show that aren't claims: the two labels of a before and after, and a verdict on a myth.
STRUCTURAL = frozenset({"before", "after"})
VERDICT = frozenset({"myth", "fact", "wrong", "true", "false", "nope", "not", "this"})
# A verdict that says "no" by itself may sit on a line that says no.
SHOWS_NO = frozenset({"wrong", "myth", "false", "nope", "no", "not this"})
# What one line's entry in line-jobs.json may hold.
ASKS = ("job", "need", "graphic", "you", "back", "place", "focus", "word", "picture", "files", "card", "slots",
        "params", "given", "quote")
ONE_OF = {"you": (*CUTOUT, "hidden"), "back": ("picture",), "place": ("top", "card"), "focus": beat_schema.FOCUS}
# Words that carry no point of their own: a big word made only of these says nothing.
GLUE = frozenset("""a an the and or but so to of in on at for with from by as if than that that's this these those it
    its it's is are was were be been being am i i'm i've me my mine we our us you you're your he she him her his they
    them their do does did done doing have has had get gets got getting go goes going went make makes made come comes
    came happen happens take takes put give say says said see just really very actually even only also too back again
    about without not no isn't don't doesn't can can't will would could should may might must there there's here what
    when who why how which some all any lot lots one thing things stuff way more most much many other another now then
    still yet ever never up down out off over into around""".split())
# A little word that limits or denies, next to a person, is the point of its line: "Just me", "Without you".
PEOPLE, LIMITS = frozenset("me you us them".split()), frozenset("without no not never only just".split())
CAMERA_IDEAS = ("move-in", "snap-closer")  # "graphic" values that ask for a camera move, not a graphic
# The older cards of words: a reel holds only a few of them.
OLD_CARDS = frozenset({"marker-words", "point-cards", "versus", "search-box", "big-number"})
CARD_ROOM = {"medium": 3, "high": 2}
# A line whose need is to prove something: it gets a graphic as early as numbers and lists do.
PROOF = ("money", "review", "before-after", "screen", "product")
# What a ready graphic's text box is for, read from its name (split-reveal's "left", price-tag's "price", ...).
ROLES = {"word": ("word", "big", "title", "headline", "stamp", "keyword"),
         "small": ("small", "kicker", "line", "sub", "eyebrow", "caption", "text", "words", "claim"),
         "unit": ("unit",),
         "number": ("number", "stat", "value", "price", "distance", "figure", "amount"),
         "label": ("label", "item", "step"), "quote": ("quote", "review"), "before": ("before", "left"),
         "after": ("after", "right")}
NUMBER_PARAMS = ("value", "price", "number", "amount", "percent", "miles", "rating", "stars")
# Never the word to comment: "drop it below", "comment if you want it".
NOT_A_WORD = frozenset("below and the your if what it that this them one yours something thoughts answer".split())
# The reason shown for "Just you" on a line whose job would have suited a graphic.
PLAIN_WHY = "Your face carries this one: a graphic on every line gets tiring."
# Which lines get the graphics first when there are more than the level allows.
PRIORITY = ("hook", "number", "list", "show", "cta", "contrast", "question", "emphasis")
# Where a card may sit (y from, y to), per layout: Instagram's safe box, cut to the layout's card area.
REGIONS = {"full": (220, 1470), "split": (220, 960), "stack": (858, 1470), "pip": (220, 1470), "overlay": (1280, 1470)}
MOVE_KEYS = ("push", "ken_burns", "reframe", "word_punches", "ratchet")
# Space kept between a card and the face or the caption: just over what compose's own face check allows.
GAP = placer.CAPTION_PAD + 2
# "Three things", "2 quick wins": the line counts what it lists, so its cards are numbered.
COUNTS = re.compile(r"\b(two|three|four|five|six|seven|[2-7])\s+(?:\w+\s+)?\w{3,}s\b", re.I)
# Words that tell nothing when a picture is matched to a line by its file name.
DULL = frozenset("a an the of to in on at for with and or but had has have just very really".split())
# Words a number's short label stops before (or starts after).
BREAKS = frozenset("and or but so because since when that who which last next this every in on at for to with "
                   "of by from then than".split())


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


def _ask(text):
    """(the verb, the word to comment, where the asking ends) of a "comment WORD" line or a "drop WORD in the
    comments" one, else None."""
    said = "[\"'“]?([A-Za-z0-9]{2,16})[\"'”]?"
    m = (re.search(r"\b(comment)\s+(?:the\s+word\s+)?" + said, text, re.I)
         or re.search(r"\b(drop|type|write|leave|put)\s+(?:the\s+word\s+)?" + said
                      + r"\s+(?:(?:down\s+)?in\s+the\s+comments|(?:down\s+)?below)\b", text, re.I))
    if not m or m.group(2).lower() in NOT_A_WORD:
        return None
    return m.group(1), m.group(2).upper(), m.end()


def _keyword(text):
    ask = _ask(text)
    return ask[1] if ask else None


def _headline(line, limit=44):
    """Claude's headline, else the whole line when it fits: never a piece of it."""
    if isinstance(line["card"], str) and len(line["card"]) <= limit:
        return line["card"]
    text = _trim(line["text"])
    return text if len(text) <= limit and len(text.split()) > 1 else None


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
    prefix = before[-1] if before.endswith(("$", "£", "€")) else ""
    written = re.sub(r"^(?:minus|negative)\s+", "-", m.group(0), flags=re.I)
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
    return value, prefix + written + ("%" if percent else ""), label


def _heard_at(R, line, text, end=False):
    """Seconds into the line when these words start (end: stop) being said; None when they can't be found."""
    want = beat_schema._norm(text).split()
    have = [beat_schema._norm(t) for t in line["tokens"]]
    for i in range(len(have)):
        if want and have[i:i + 1] == want[:1] and (len(want) == 1 or have[i + 1:i + 2] == want[1:2]):
            word = line["w0"] + (min(i + len(want), len(have)) - 1 if end else i)
            when = R["items"][word].get("end" if end else "start")
            if not isinstance(when, (int, float)):
                return None
            beat = line["beat"]
            length = float((beat["end_f"] - beat["start_f"]) / R["rate"])
            return round(min(max(0.0, when - float(beat["start_f"] / R["rate"])), max(0.0, length - 0.5)), 2)
    return None


def _fill(R, option, line, beat):
    """(scene, value) from this line's own words, or None when they don't suit that card."""
    kind, sid, value = option["fill"], option["scene"], beat.get("value")
    slots, said = None, []  # said: what is heard as each thing lands, for the t1, t2, t3 params
    if kind == "headline":
        title = _headline(line)
        if title:
            marked = [_trim(line["tokens"][i]) for i in sorted(line["marks"])]
            key = next((m for m in marked if m.lower() in title.lower().split()), title.split()[-1])
            slots = {"title": title, "key": key[:24]}
    elif kind == "number":
        found = _number(line, value)
        if found and (found[2] or line["wrote"]):  # a bare number with no label isn't a fact
            value, written, label = found
            if len(written) <= 8:
                slots = {"stat": written, "label": label}
                heard = next((t for t in line["tokens"] if scene_check.numbers(t)
                              and scene_check.said(value, scene_check.numbers(t))), None)
                said = [_heard_at(R, line, heard or written)]
    elif kind == "points":
        found = _points(line["text"], line["card"])
        if found and len(found) >= 2:
            head, colon, _ = line["text"].partition(":")
            title = _trim(head) if colon and len(_trim(head)) <= 24 else ""
            slots = {"title": title, **{f"item{i + 1}": found[i] if i < len(found) else "" for i in range(3)}}
            slots = {k: v[:1].upper() + v[1:] for k, v in slots.items()}
            said = [_heard_at(R, line, text) for text in found]
            if COUNTS.search(title or line["text"]):
                option = dict(option, params=dict(option.get("params", {}), badge="number"))
    elif kind == "versus":
        pair = line["card"] if isinstance(line["card"], list) and len(line["card"]) == 2 else None
        if pair:
            slots = {"no": pair[0], "yes": pair[1]}
            said = [_heard_at(R, line, text) for text in pair]
    elif kind == "search":
        asked = re.findall(r"[^.!?]*\?", line["text"])
        if asked:
            slots = {"question": asked[-1].strip()}
            said = [_heard_at(R, line, asked[-1], end=True)]
    elif kind == "words":
        text = line["card"] if isinstance(line["card"], str) else line["word"]
        if text and len(text) <= 32:
            slots = {"words": text}
            said = [_heard_at(R, line, text)]
    elif kind == "comment" and _ask(line["text"]):
        verb, word, end = _ask(line["text"])
        reward = _trim(re.sub(r"^\s*(?:and|then|so)\b", "", _trim(line["text"][end:]), flags=re.I))
        slots = {"ask": verb, "keyword": word, "reward": reward if len(reward) <= 44 else ""}
        said = [_heard_at(R, line, word)]
    if not slots:
        return None
    params = dict(option.get("params", {}))
    params.update({f"t{i + 1}": t for i, t in enumerate(said) if t is not None})
    return {"id": sid, "slots": slots, "params": params}, value


def _rule_job(index, line):
    text, marks = line["text"].lower(), set(line["marks"].values())
    if index == 0:
        return "hook"
    if "cta" in marks or _ask(text) or re.search(r"\bcomment\b|\bfollow\b|link in|\bdm me\b|\bsave this\b|\bshare this\b", text):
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


def _rule_need(line, catalog):
    """A sensible need for a line Claude wrote none for, else None."""
    text = line["text"].lower()
    heard = scene_check.numbers(text)
    rules = (("before-after", r"\bbefore\b.*\bafter\b|\bused to\b.*\bnow\b|\bbefore and after\b"),
             ("myth", r"\bmyth\b|\bnot true\b|\bthat'?s a lie\b|\bpeople think\b"),
             ("review", r"\breviews?\b|\bstars?\b|\btestimonial\b|\bsaid (it|this|that|to me)\b"),
             ("money", r"\$|\b(dollars?|percent|sales|profit|revenue|saved?|costs?|price|paid)\b|%"),
             ("how-it-works", r"\bhow (it|this|that) works\b|\bhere'?s how\b|\bon the inside\b"),
             ("steps", r"\bstep\b|\bfirst,|\bnext,|\bthen you\b"),
             ("story", r"\bwhen i (started|began)\b|\byears ago\b|\bback in\b|\bday one\b|\bsince (19|20)\d\d\b"),
             ("screen", r"\b(app|website|web page|booking page|screen|online|your phone)\b"),
             ("place", r"\b(miles?|near you|down the road|neighbou?rhood|down ?town|our shop|our street|yard)\b"))
    for need, pattern in rules:
        if need in catalog["needs"] and (need != "money" or heard) and re.search(pattern, text):
            return need
    return None


def read_note(note):
    """(mark, the look they asked to keep, what to change, their own note) from one line's note."""
    note = note if isinstance(note, str) else ""
    m = TAG.match(note)
    if not m:
        return None, None, "", note
    rest = note[m.end():]
    change, _, other = rest.partition("\n") if m.group(1) == "change" else ("", "", rest)
    return m.group(1), m.group(2), change.strip(), other


def negated(text, shown):
    """True when every time the line says one of these words it is saying no to it ("That's not an agent")."""
    wanted = beat_schema._norm(shown).split()
    if not wanted or " ".join(wanted) in SHOWS_NO or compose.says_no(shown):
        return False
    clauses = [beat_schema._norm(c).split() for c in compose.CLAUSE.split(text)]
    for key in [w for w in wanted if w not in GLUE] or wanted[:1]:
        said = [compose.under_no(words, i) for words in clauses for i, w in enumerate(words) if w == key]
        if said and all(said):
            return True
    return False


def word_problem(line, shown):
    """Why this can't be the big word on this line, or None."""
    words = beat_schema._norm(shown).split()
    if words and " ".join(words) not in SHOWS_NO and all(w in GLUE for w in words) and not (
            PEOPLE & set(words) and LIMITS & set(words)):
        return f'"{shown}" is only glue words; the big word should be the point of the line'
    if negated(line["text"], shown):
        return (f'the line says the opposite of "{shown}"; show the no (a stamp such as Wrong or Not this, or the '
                "word crossed out)")
    return None


def joined(text, one, two):
    """True when the line puts both things together ("work and personal"), so neither may be crossed out."""
    said = beat_schema._norm(text)
    if "both" in said.split():
        return True
    a, b = beat_schema._norm(one), beat_schema._norm(two)
    i, j = said.find(a), said.find(b)
    if i < 0 or j < 0:
        return False
    between = said[i + len(a):j] if i < j else said[j + len(b):i]
    return bool({"and", "plus"} & set(between.split()))


def truth_problem(line, texts, need):
    """A plain reason these words can't go on screen: only what the line says, or the user gave, is shown."""
    spoken = " ".join([line["text"], *line["given"], *line.get("quote", [])])
    heard = scene_check.numbers(spoken)
    no = need == "myth" or any(w in compose.NEGATORS or w.endswith("n't") for w in beat_schema._norm(spoken).split())
    words = set(beat_schema._norm(spoken).split()) | STRUCTURAL | (VERDICT if no else set())
    for text in texts:
        for value, _ in scene_check.numbers(text):
            if not scene_check.said(value, heard):
                return f"the number {value:g} isn't said on this line"
        for word in beat_schema._norm(scene_check.NUM.sub(" ", text)).split():
            if word not in words:
                return f'the word "{word}" isn\'t said on this line'
    return None


def _said_only(card, text):
    """Claude's wording may only use words this line says."""
    have = set(beat_schema._norm(text).split())
    items = card if isinstance(card, list) else [card]
    return bool(items) and all(isinstance(c, str) and c.strip() and set(beat_schema._norm(c).split()) <= have
                               for c in items)


# ---- the draft, the Send, and what was saved meanwhile -------------------------------------------------------
# The Send (compose.SEND) is what they approved: only it is built, and only its marks were asked for. The draft
# (beat-map.state.json) is what's on their board now; nothing in it counts as sent until a Send holds it.
def last_send(reel):
    path = reel / compose.SEND
    send = mbm._read_json(path, "Beat Map Send", "ask them to press Send again") if path.is_file() else None
    return send if isinstance(send, dict) and isinstance(send.get("beats"), list) else None


def sent_changes(doc, send, lines, notes):
    """The lines marked Change that they have actually sent: one edited since waits for its own Send. With no Send
    file, the draft's own sent_at speaks."""
    marked = [x for x in lines if notes[x["id"]][0] == "change"]
    if send is None:
        return {x["id"] for x in marked} if doc["sent_at"] else set()
    said_no = {bid: note for bid, note in (send.get("notes") or {}).items() if read_note(note)[0] == "change"}
    if doc["sent_at"] == send.get("sent_at"):   # the same round, so the same line ids
        return {x["id"] for x in marked if said_no.get(x["id"]) == doc["notes"][x["id"]]}
    words = {(beat_schema.said_key(b["speech_anchor"]["text"]), said_no[b["id"]])
             for b in send["beats"] if b.get("id") in said_no}
    return {x["id"] for x in marked   # the map was built again since
            if (beat_schema.said_key(x["text"]), doc["notes"][x["id"]]) in words}


def not_in_send(doc, send, lines):
    """Line numbers they changed after their last Send: the video is built from the Send, so these aren't in it."""
    if send is None or not doc["sent_at"]:
        return []
    there = {b.get("id"): b for b in send["beats"]}
    look = lambda b: [b.get(k) for k in ("layout", "value", "scene", "broll", "you")]  # noqa: E731
    return [x["n"] + 1 for x in lines if x["id"] in there and (
        doc["notes"].get(x["id"]) != (send.get("notes") or {}).get(x["id"])
        or look(x["beat"]) != look(there[x["id"]]))]


def set_aside(reel):
    """Stop the last Send counting, and keep it: nothing is built until they Send again."""
    send, n = reel / compose.SEND, 1
    if not send.is_file():
        return None
    kept = reel / (compose.SEND + ".prev")
    while kept.exists():
        n += 1
        kept = reel / f"{compose.SEND}.{n}.prev"
    os.replace(send, kept)
    return kept.name


def keep_theirs(reel, base, ours):
    """Anything they saved while this run was drawing stays; the rest of the redraw goes in beside it. Returns the
    draft to write and the lines where theirs replaced what was drawn."""
    disk = mbm._read_json(reel / mbm.OUT_NAME, "beat map", "build the beat map again")
    if disk == base:
        return ours, set()
    if disk.get("sent_at") != base.get("sent_at"):
        raise Fail("They pressed Send while I was drawing, so nothing was changed: run this again.")
    if [b.get("id") for b in disk.get("beats", [])] != [b["id"] for b in base["beats"]]:
        raise Fail("The Beat Map was made again while I was drawing, so nothing was changed: run this again.")
    out = copy.deepcopy(ours)
    marked = {bid for bid in {*base["notes"], *disk["notes"]} if disk["notes"].get(bid) != base["notes"].get(bid)}
    # A choice made meanwhile wins; so does Keep or Drop: they said yes to what they saw, not to the new drawing. A
    # card the page only slid up or down (dy) is no choice, so it doesn't stop a redraw.
    bare = lambda b: dict(b, scene=b.get("scene") and dict(b["scene"], params={  # noqa: E731
        k: v for k, v in b["scene"].get("params", {}).items() if k != "dy"}))
    out["beats"] = [now if mine == was or bare(now) != bare(was)
                    or was["id"] in marked and read_note(disk["notes"].get(was["id"]))[0] != "change" else mine
                    for was, now, mine in zip(base["beats"], disk["beats"], out["beats"])]
    theirs = {b["id"] for b, mine in zip(out["beats"], ours["beats"]) if b != mine}
    for bid in theirs:   # what Claude last put there is the look they were seeing, not the one they never saw
        if bid in base.get("proposed", {}):
            out["proposed"][bid] = base["proposed"][bid]
    for bid in marked:
        out["notes"].pop(bid, None)
        if bid in disk["notes"]:
            out["notes"][bid] = disk["notes"][bid]
    for key in {*base, *disk} - {"beats", "notes"}:
        if disk.get(key) != base.get(key):
            out.pop(key, None)
            if key in disk:
                out[key] = disk[key]
    return out, theirs


def camera_now(R, beat, before):
    """The zoom on a line of theirs as their board has it now; `before` (the last run's) when it has no say."""
    es = R["doc"].get("edit_style")
    if not isinstance(es, dict):
        return before
    moves = es.get("moves") or {}
    chosen = (moves.get("push") or {}).get("segments")
    own = [i for i, (a, e) in enumerate(R["segs"]) if beat["start_f"] <= (a + e) / 2 < beat["end_f"]
           and isinstance(chosen, list) and i in chosen]
    if own:
        return {"move": "push", "segments": own}
    w0, w1 = beat["speech_anchor"]["w0"], beat["speech_anchor"]["w1"]
    word = next((w for w in (moves.get("word_punches") or {}).get("picks") or [] if w0 <= w <= w1), None)
    return None if word is None else {"move": "word_punch", "word": word}


def looks(shot, camera):
    """What a choice shows, to tell a new one from the one they already had under the same name."""
    scene, clip = shot.get("scene") or {}, shot.get("broll") or {}
    return json.dumps([shot.get("layout"), shot.get("you"), scene.get("id"), scene.get("slots"),
                       {k: v for k, v in (scene.get("params") or {}).items() if k != "dy"},
                       [clip.get(k) for k in ("ledger_id", "in", "fit", "place", "focus")],
                       (camera or {}).get("move")], sort_keys=True)


# ---- the reel ------------------------------------------------------------------------------------------------
def load(reel):
    if not reel.is_dir():
        raise Fail(f"There's no reel folder at {reel}; point --reel-dir at videos/<reel>.")
    doc = mbm._read_json(reel / mbm.OUT_NAME, "beat map", "build the beat map first")
    words = beat_schema.load_words(reel / beat_schema.DEFAULT_WORDS)
    data = mbm._read_json(reel / beat_schema.DEFAULT_WORDS, "word list", "transcribe the cut again")
    cuts = mbm._read_json(reel / "work/cuts.json", "cut list", "make the cut again")
    fps, total = mbm._total_frames(cuts, reel / "work/cuts.json")
    mbm._check_fresh(data, cuts, fps, total)
    # Before the map's own check: after a word cut that one only says which words no longer match.
    try:
        recut = (doc["cut"] != beat_schema.cut_stamp(cuts) if "cut" in doc else
                 beat_schema.off_their_words(doc["beats"], data["words"], fps) or any(
                     beat_schema.said_key(b["speech_anchor"]["text"]) != beat_schema.said_key(" ".join(
                         words[b["speech_anchor"]["w0"]:b["speech_anchor"]["w1"] + 1])) for b in doc["beats"]))
    except (KeyError, TypeError, AttributeError):
        recut = False   # a broken map: the check below says what's wrong with it
    if recut:
        raise Fail("The cut changed after this Beat Map was made, so its lines would show the wrong moments; update the "
                   "Beat Map for the new cut first (make_beat_map.py --replace).")
    beat_schema.validate_beat_map(doc, words)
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
        line["request"] = entry
        if entry.get("card") is not None:
            if _said_only(entry["card"], line["text"]):
                line["card"] = entry["card"]
            else:
                say(f"note: line {line['n'] + 1}'s card wording uses words you don't say, so the line's own are used.")
        if entry.get("job") in R["catalog"]["jobs"]:
            line["job"], line["job_source"] = entry["job"], "claude"
        else:
            line["job"], line["job_source"] = _rule_job(line["n"], line), "rule"
        text_of = lambda key: entry[key].strip() if isinstance(entry.get(key), str) else ""  # noqa: E731
        listed = lambda key: [x for x in entry[key] if isinstance(x, str) and x.strip()] if isinstance(  # noqa: E731
            entry.get(key), list) else []
        quote = [text_of("quote")] if text_of("quote") else listed("quote")
        line.update(given=listed("given"), quote=quote, files=listed("files") if "files" in entry else None, picture=text_of("picture"), graphic=text_of("graphic"),
                    you=text_of("you") if text_of("you") in (*CUTOUT, "hidden") else "", place=text_of("place"),
                    back=text_of("back"), focus=text_of("focus") if text_of("focus") in beat_schema.FOCUS else "",
                    idea_slots=entry.get("slots") if isinstance(entry.get("slots"), dict) else {},
                    idea_params=entry.get("params") if isinstance(entry.get("params"), dict) else {}, word="")
        if not quote and (line["graphic"] == "review-card" or entry.get("need") == "review"):
            # An older plan wrote a customer's words in "given": ask, never guess which entry is theirs.
            for words in (g for g in line["given"] if len(STARS.sub(" ", g).split()) > 2):
                say(f'note: line {line["n"] + 1}: is "{words}" what a customer said? If so, put it under "quote"; '
                    'nothing in "given" is shown as a review.')
        line["move"] = line["graphic"] if line["graphic"] in CAMERA_IDEAS else ""
        if line["move"]:
            line["graphic"] = ""
        line["wrote"] = bool(line["graphic"] or line["card"] is not None or text_of("word"))  # Claude gave words
        if text_of("word"):
            if truth_problem(line, [text_of("word")], None):
                say(f"note: line {line['n'] + 1}'s big word isn't said there, so the line's own words are used.")
            else:
                line["word"] = text_of("word")
        need = text_of("need")
        if need and need not in R["catalog"]["needs"]:
            say(f"note: line {line['n'] + 1}'s need \"{need}\" isn't one of: {', '.join(R['catalog']['needs'])}.")
            need = ""
        line["asked"] = bool(need or line["graphic"]) and not line["move"]  # Claude thought this line through
        line["need"] = need or (_rule_need(line, R["catalog"]) if line["job"] not in ("hook", "cta") else None)
        lines.append(line)
    for stray in sorted(set(asked) - {x["id"] for x in lines}):
        aside = asked[stray] if stray.startswith("old:") else None   # set aside by make_beat_map at a new cut
        if isinstance(aside, dict):
            say(f"note: the picture idea written for \"{aside.get('line', '')}\" isn't used: those words changed with "
                f"the cut. Write it again under its new line in line-jobs.json, then take `{stray}` out.")
        else:
            say(f"note: line-jobs.json's `{stray}` isn't used: the reel has no line with that id.")
    return lines


def _tokens(text):
    dull = DULL | {"png", "jpg", "jpeg", "webp", "mp4", "mov", "img", "photo", "picture", "clip", "the", "video"}
    return {w for w in beat_schema._norm(re.sub(r"[_\-.]", " ", text)).split() if len(w) > 2 and w not in dull}


def match(line, items):
    """The user's pictures for this line, best first: the ones Claude named, else those whose file name shares a
    word with the line or with what would prove it. items: [(ledger row, path in the reel, ...)], "name" last."""
    if line["files"] is not None:  # Claude named them; an empty list means none of theirs fits
        named = [next((i for i in items if Path(f).name in (i[-1], Path(i[1]).name) or f == i[1]), None)
                 for f in line["files"]]
        return [i for i in named if i]
    want = _tokens(line["text"] + " " + line["picture"])
    found = [i for i in items if want & _tokens(i[-1])]
    order = lambda i: {"before": 0, "after": 2}.get(next(iter(_tokens(i[-1]) & {"before", "after"}), ""), 1)  # noqa: E731
    return sorted(found, key=lambda i: (order(i), -len(want & _tokens(i[-1]))))


def retired_of(reel):
    """Ledger ids of the pictures retired with broll_ingest --retire: the picks never see them again."""
    try:
        clips = json.loads((reel / "broll" / "clips.json").read_text(encoding="utf-8"))["clips"]
        return {c[k] for c in clips if c.get("retired") for k in ("ledger_id", "picture_id") if c.get(k)}
    except (OSError, ValueError, KeyError, TypeError):
        return set()


def photos_of(R):
    """The user's photos with a footage ledger row (broll_ingest lists every picture they add, and AI ones):
    (row, path inside the reel, name)."""
    reel, out = R["reel"], []
    try:  # an AI still is kept under its own name; the clip list remembers what it was saved as
        clips = json.loads((reel / "broll" / "clips.json").read_text(encoding="utf-8"))["clips"]
        names = {c["picture"]: c["name"] for c in clips if c.get("picture")}
    except (OSError, ValueError, KeyError, TypeError):
        names = {}
    gone = retired_of(reel)
    try:
        for row, path in footage_check.resolve_rows(reel, footage_check.rows(reel)):
            path = Path(path)
            if (row.get("role") == "broll" and row["id"] not in gone and path.suffix.lower() in IMAGES and path.is_file()
                    and footage_check.digest(path) == row["sha256"]):
                rel = path.resolve().relative_to(reel.resolve()).as_posix()
                out.append((row, rel, names.get(rel, path.name)))
    except (OSError, ValueError, KeyError):
        pass
    return out


def clips_of(R):
    """The user's added clips: (ledger row, path inside the reel, frames, fit, name)."""
    reel, out = R["reel"], []
    try:
        found = footage_check.resolve_rows(reel, footage_check.rows(reel))
    except (OSError, ValueError, KeyError):
        return out
    try:
        names = {c["ledger_id"]: c["name"] for c in json.loads(
            (reel / "broll" / "clips.json").read_text(encoding="utf-8"))["clips"]}
    except (OSError, ValueError, KeyError, TypeError):
        names = {}
    gone = retired_of(reel)
    for row, path in found:
        try:
            if row.get("role") != "broll" or row["id"] in gone or Path(path).suffix.lower() in IMAGES:
                continue
            rel = Path(path).resolve().relative_to(reel.resolve()).as_posix()
            size = next(s for s in compose.streams(path) if s.get("codec_type") == "video")
            tall = "height" not in size or size["height"] > size["width"]
            out.append((row, rel, fpsmod.frame_count(path), "cover" if tall else "blur-fill",
                        names.get(row["id"], Path(rel).name)))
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
def spec_of(R, sid):
    """A graphic's scene.json, or None when this editor doesn't have a working one (then it is just not offered)."""
    if sid not in R["specs"]:
        try:
            folder = scene_check.scene_dir(sid, R["reel"])
            R["specs"][sid] = None if scene_check.scene_problems(folder) else json.loads(
                (folder / "scene.json").read_text(encoding="utf-8"))
        except (ValueError, OSError):
            R["specs"][sid] = None
    return R["specs"][sid]


# A star rating as written: "4.8 stars", "4.8 out of 5 stars", "4.8-star"; never the 5 of "out of 5" or of "4.85".
STARS = re.compile(r"(?<![\d./])(\d(?:\.\d+)?)(?:\s*(?:/|out of)\s*(?:5|five))?[\s-]*stars?\b", re.I)


def _rating(texts):
    return next((float(m.group(1)) for m in map(STARS.search, texts) if m), None)


# What makes a number an amount of money: a sign, a money word after it, or "the price is" before it.
WEIGHS = re.compile(r"\b(?:lose|losing|lost|weigh\w*|gain\w*|drop\w*|lift\w*|body|fat)\b", re.I)


def _money_said(texts, given=()):
    """Every amount said or given as money, as scene_check.numbers gives them. A given item that is only a number, or
    names a price, is money too."""
    out = []
    for text in (*texts, *given):
        whole = text in given and re.search(r"^[\s\d.,]+$|\b(?:price[sd]?|costs?|fees?|rate)\b", text, re.I)
        for m in scene_check.NUM.finditer(text):
            before, after = text[:m.start()], text[m.end():]
            pounds = "" if WEIGHS.search(text) else "|pounds?"
            if (whole or re.search(r"[$£€]", m.group(0)) or before.endswith(("$", "£", "€"))
                    or re.match(rf"\s*(?:dollars?|bucks?|euros?|quid|cents?{pounds})\b", after, re.I)
                    or re.search(r"\b(?:price is|priced at|costs?(?: you)?)\s+(?:just |only )?$", before, re.I)
                    and not re.match(r"\s*(?:%|percent|hours?|minutes?|days?|weeks?|months?|years?)", after, re.I)
                    or re.search(r"\b(?:it's|is|just|only|for)\s+$", before, re.I)  # "it's 49 a month"
                    and re.match(r"\s+(?:a|per) (?:month|visit|session|night|head|person)\b", after, re.I)):
                out += scene_check.numbers(m.group(0))
    return out


def _money(line, written):
    return bool(re.search(r"[$£€]", written)) or bool(written) and any(
        scene_check.said(value, _money_said([line["text"]])) for value, _ in scene_check.numbers(written))


def _money_problem(line, slots):
    """A plain reason when an amount of money on screen was never one: "3 plans" is not "$3"."""
    heard = _money_said([line["text"]], line["given"])
    for name, text in slots.items():
        if name.startswith("quote"):
            continue  # the customer's own words, already checked against "quote"
        for m in scene_check.NUM.finditer(text):
            money = name == "price" or re.search(r"[$£€]", m.group(0)) or text[:m.start()].endswith(("$", "£", "€"))
            if money and not all(scene_check.said(value, heard) for value, _ in scene_check.numbers(m.group(0))):
                return f'no price is said on this line: {m.group(0)} is not given as money (put their price in "given")'
    return None


def _auto_fill(R, option, line, beat, spec):
    """((scene, value), None) for a ready graphic from this line's own words, or (None, a plain reason).
    Picture boxes are filled by candidate()."""
    heard = _number(line, beat.get("value"))
    value, written, label = heard if heard else (beat.get("value"), "", "")
    need_number = option.get("requires")
    if need_number == "number" and not heard:
        return None, "no number is said on this line"
    if need_number == "price" and not _money(line, written):
        own_price = option.get("idea") and isinstance(line["idea_slots"].get("price"), str)
        if not own_price and not re.search(r"\bprice\b", line["text"], re.I):
            return None, "no price is said on this line"
        written = ""  # "3 times" is never a price
    word = line["word"] or (line["card"] if isinstance(line["card"], str) else "") or (written if need_number else "")
    card = line["card"] if isinstance(line["card"], list) else None
    points = card or _points(line["text"], None) or []
    # A customer's words come only from their own mark, "quote": narration, a price or a fact is never a review.
    quotes = line.get("quote", [])
    slots, said = {}, []
    for name, slot in spec["slots"].items():
        m = re.match(r"(.*?)[_-]?(\d*)$", name.lower())
        base, index = m.group(1), int(m.group(2) or 0)
        role = next((r for r, names in ROLES.items() if base in names), None)
        room, text = slot["maxChars"], ""
        own = line["idea_slots"].get(name) if option.get("idea") else None  # Claude named this box itself
        if isinstance(own, str):
            text = own
        elif role == "word":
            text = word
        elif role == "unit":
            text = label.split()[0] if label else ""
        elif role == "number":
            text = written
        elif role == "label":
            text = (points[index - 1] if 0 < index <= len(points) else "") if index else (label or "")
        elif role == "quote":
            text = next((q for q in quotes if len(q) <= room), "")
        elif role in ("before", "after"):
            text = role.capitalize()
        if len(text) > room and not isinstance(own, str):  # their own wording is refused for length, not dropped
            text = ""
        if role == "quote" and not (text and any(beat_schema._norm(text) in beat_schema._norm(q) for q in quotes)):
            return None, 'it shows a customer\'s own words, and none are under "quote" for this line'
        if slot.get("required") and not text:
            return None, "it needs words this line doesn't say"
        slots[name] = text[:1].upper() + text[1:]
    if not any(slots.values()) and any(s.get("required") for s in spec["slots"].values()):
        return None, "it needs words this line doesn't say"
    for text in (written, *slots.values()):
        if text:
            when = _heard_at(R, line, text)
            said.append(_heard_at(R, line, text.split()[0]) if when is None else when)
    params = dict(option.get("params", {}))
    if "t1" in spec["params"] and (not said or said[0] is None):  # its words are never said: land early, to be read
        length = float((beat["end_f"] - beat["start_f"]) / R["rate"])
        params["t1"] = round(min(spec["params"]["t1"]["default"], .3 * length), 2)
    for name, p in spec["params"].items():
        if re.fullmatch(r"t[1-9]", name) and int(name[1]) <= len(said) and said[int(name[1]) - 1] is not None:
            params[name] = said[int(name[1]) - 1]
        elif name in NUMBER_PARAMS and p.get("type") == "number":
            given = _rating(line["given"])
            if name in ("rating", "stars"):
                params[name] = given or 0
            elif heard:
                params[name] = value
            elif p.get("default"):
                return None, "it shows a number and none is said on this line"
    if option["scene"] == "photo-stack":  # waiting for the first word left blank prints on the table, over a second long
        params["t1"] = 0
    return ({"id": option["scene"], "slots": slots, "params": params}, value), None


def _pictures(R, option, line, beat, spec, cand):
    """Put the user's pictures on this choice, or mark it as waiting for them. False = it can't be offered."""
    frames = beat["end_f"] - beat["start_f"]
    # An AI picture never sits behind a number, a price, a review or a before and after, as if it were proof.
    real = compose.real_only(cand["beat"], line["need"])
    proof = real or option.get("proof")
    if real:
        cand["real"] = real
    usable = lambda items: [i for i in items if not (proof and i[0].get("origin") == "ai")]  # noqa: E731
    cand["proof"] = bool(proof)
    boxes = [n for n, p in (spec or {}).get("params", {}).items() if p.get("type") == "image"]
    want = option.get("pictures", 0)
    found = usable(match(line, R["photos"]))[:len(boxes)]
    if want > len(boxes):
        return False  # this graphic has no room for the pictures its choice is about
    for name, item in zip(boxes, found):
        cand["beat"]["scene"]["params"][name] = item[1]
    if found:
        cand["ledger_id"] = found[0][0]["id"]
    if len(found) < want:
        cand["waiting"] = True
    params = cand["beat"]["scene"]["params"] if spec else {}
    declared = (spec or {}).get("params", {})
    for name in declared:  # what the graphic's own stand-in says belongs in an empty picture box
        if re.fullmatch(r"need\d?", name):
            params[name] = (("Your " + boxes[int(name[4]) - 1] + " picture") if len(name) == 5 and len(boxes) == 2
                            else "Add your picture")
    if option.get("back"):
        have = [c for c in usable(match(line, R["clips"])) if c[2] >= frames and c[0]["id"] not in R["used_clips"]]
        place = line["place"] if option.get("idea") and line["place"] else option.get("place")
        extra = {"place": place} if place and place != "full" else {}
        if have:
            row, rel, _, fit, _ = have[0]
            cand["beat"]["broll"] = {"src": rel, "in": 0, "out": frames, "fit": fit, "ledger_id": row["id"], **extra}
            cand["ledger_id"] = row["id"]
        elif option["back"] == "picture":
            # A stand-in for the still only: the beat that gets built stays "just you" until the picture is here.
            cand["waiting"] = True
            cand["beat"]["broll"] = {"src": "work/previews/stand-in.png", "in": 0, "out": frames, "fit": "cover",
                                     "ledger_id": "f00", **extra}
    if line["focus"] and cand["beat"]["broll"] and cand["beat"].get("you") == "front":
        cand["beat"]["broll"]["focus"] = line["focus"]
    if "back" in declared and "back" not in line["idea_params"]:  # its own backdrop, or clear over their footage
        # "place" paints the whole frame; over their footage, or as a card over you, the graphic stays clear.
        params["back"] = "clear" if cand["beat"]["broll"] or not cand["beat"].get("you") else "place"
    return True


def candidate(R, line, option, why=None):
    """This option on this line, from words and files alone; None when it can't be offered (why collects the
    plain reason)."""
    def no(reason):
        if why is not None:
            why.append(reason)
        return None

    beat = line["beat"]
    kind, sid, you = option["kind"], option.get("scene"), option.get("you")
    if LEVELS.index(option["level"]) > LEVELS.index(R["level"]):
        return no("this level leaves it out")
    if option.get("edit_style") not in (None, R["es"]["style"]):
        return no("it needs zooms between cuts")
    if line["n"] == 0 and not option.get("opens") or line["n"] and option.get("first_only"):
        return no("it isn't for this line")
    if kind in GRAPHIC and line["carded"]:
        return no("a card already lies over this line")
    if option.get("fill") in ("words", "versus", "auto") and not line["wrote"]:
        return no("it needs Claude's own words for this line")
    cand = {"option": option, "camera": None, "beat": dict(
        copy.deepcopy(beat), layout=option.get("layout", "full"), scene=None, broll=None, transition=None)}
    cand["beat"].pop("you", None)
    if you:
        cand["beat"]["you"] = you
    if option.get("move"):
        if not R["movable"]:
            return no("the zoom is already set")
        if option["move"] == "push":
            # A push restarts at each cut: the line's cuts must be its own (words start a little after a cut).
            inside = [i for i, (a, e) in enumerate(R["segs"]) if beat["start_f"] <= (a + e) / 2 < beat["end_f"]]
            slack = round(R["rate"] / 2)
            if not inside or (abs(R["segs"][inside[0]][0] - beat["start_f"]) > slack
                              or abs(R["segs"][inside[-1]][1] - beat["end_f"]) > slack):
                return no("this line shares a cut with the one next to it, and a slow zoom needs a cut of its own")
            cand["camera"] = {"move": "push", "segments": inside}
        else:
            word = next((line["w0"] + i for i, m in sorted(line["marks"].items(), key=lambda x: (x[1] != "emph", x[0]))
                         if m in ("emph", "key", "num")), None)
            if word is None or not isinstance(R["starts"][word], (int, float)):
                return no("no word to jump on")
            cand["camera"] = {"move": "word_punch", "word": word}
    spec = None
    if sid:
        spec = spec_of(R, sid)
        if spec is None:
            return no("that graphic isn't in this editor yet")
        if option["fill"] == "auto":
            filled, reason = _auto_fill(R, option, line, beat, spec)
        else:
            filled, reason = _fill(R, option, line, beat), "this line doesn't say what it needs"
        if not filled:
            return no(reason)
        scene, value = filled
        if option.get("idea"):
            scene["slots"].update({k: v for k, v in line["idea_slots"].items() if isinstance(v, str)})
            scene["params"].update(line["idea_params"])
        for key in {"rating", "stars"} & set(scene["params"]):  # only a rating the user said or gave
            if scene["params"][key] not in (_rating(line["given"]), _rating([line["text"]])):
                scene["params"][key] = _rating(line["given"]) or 0
        problem = _money_problem(line, {k: v for k, v in scene["slots"].items() if isinstance(v, str)})
        if problem:
            return no(problem)
        big = []
        if option["fill"] == "words":
            big = [scene["slots"]["words"]]
        elif option["fill"] == "versus":
            if joined(line["text"], scene["slots"]["no"], scene["slots"]["yes"]):
                return no("the line puts both of those together, so neither gets crossed out")
            big = [scene["slots"]["yes"]]
        elif option["fill"] == "auto":
            big = [v for k, v in scene["slots"].items() if v and re.sub(r"[_-]?\d*$", "", k.lower()) in ROLES["word"]]
            if any(len(v.split()) > 3 for v in big):
                return no("the big word is one to three words")
        problem = next(filter(None, (word_problem(line, v) for v in big)), None)
        if problem:
            return no(problem)
        # Words lifted off a line may not lose its "no": "We don't guarantee 50 bookings" is never "50 bookings".
        lifted = list(scene["slots"].values()) if option["fill"] in ("headline", "number", "points") else [
            v for k, v in scene["slots"].items() if re.sub(r"[_-]?\d*$", "", k.lower()) in ROLES["number"]]
        if compose.loses_the_no(line["text"], " ".join(v for v in lifted if v)):
            return no("the line doesn't claim that outright, and the graphic would drop the \"not\" or \"up to\"")
        seconds = (beat["end_f"] - beat["start_f"]) / R["rate"]
        if not spec["dur"][0] <= seconds <= spec["dur"][1]:
            return no("this line is too short or too long for it")
        cand["beat"].update(scene=scene, value=value)
        if option["fill"] == "auto":
            quiet = ("accent", "font", "stage", "card", "badge", "place")
            shown = [*scene["slots"].values(), *(v for k, v in scene["params"].items() if isinstance(v, str)
                     and k not in quiet and spec["params"].get(k, {}).get("type") == "string"
                     and "enum" not in spec["params"][k])]  # a setting picked from a list isn't shown as words
            shown += [str(v) for k, v in scene["params"].items() if k in NUMBER_PARAMS and v]
            reason = truth_problem(line, shown, line["need"])
            if reason:
                return no(reason)
    if not _pictures(R, option, line, beat, spec, cand):
        return no("that graphic has no place for a picture")
    if kind == "clip":
        frames = beat["end_f"] - beat["start_f"]
        free = [c for c in R["clips"] if c[2] >= frames and c[0]["id"] not in R["used_clips"]
                and not (c[0].get("origin") == "ai" and cand["proof"])]
        clip = next((c for c in match(line, R["clips"]) if c in free), None)  # only a clip that is about the line
        if clip is None:
            return no("there's no clip for it yet")
        row, rel, _, fit, _ = clip
        cand["beat"]["broll"] = {"src": rel, "in": 0, "out": frames, "fit": fit, "ledger_id": row["id"]}
        cand["ledger_id"] = row["id"]
    if sid and scene_check.fill_problems(sid, cand["beat"], words=line["tokens"], reel=R["reel"]):
        return no("this line's words don't fit it")
    if sid and you and hasattr(compose, "you_problem") and compose.you_problem(cand["beat"], spec, R["reel"]):
        return no("that graphic can't be shown with you placed that way")
    # The one validator has the last word: a build that doesn't know "you" or a picture's place offers neither.
    if (you or option.get("back")) and beat_schema.beat_problems(cand["beat"], fps=float(R["rate"])):
        return no("this editor can't place you that way yet")
    return cand


def idea_of(catalog, line):
    """Claude's own idea for this line as a choice: any graphic, what's behind it and where "you" are."""
    sid, you = line["graphic"], line["you"]
    like = next((o for o in catalog["options"] if o["id"] == sid), None)  # "clip-box": their picture alone
    if like:
        sid = like.get("scene")
    like = like or next((o for o in catalog["options"] if o.get("scene") == sid and (not you or o.get("you") == you)), None)
    like = like or next((o for o in catalog["options"] if o.get("scene") == sid), {})
    you = you or like.get("you", "")
    back = "picture" if line["back"] == "picture" or line["place"] else like.get("back")
    kind = ("behind" if you == "front" else "footage" if back == "picture" else "full" if you == "hidden"
            else "footage" if you else like.get("kind", "card"))
    stamp = _sha(sid, you, line["place"], back, json.dumps([line["idea_slots"], line["idea_params"]], sort_keys=True))
    out = dict(like, id="idea-" + stamp[:8], name=like.get("name", "Claude's idea"), kind=kind, level="medium",
               idea=True, opens=True, look=sid or like["id"],
               line=line["picture"] or like.get("line", "Claude's idea for this line."))
    if sid:
        out.update(scene=sid, fill=like.get("fill", "auto"))
    for key, value in (("you", you), ("back", back)):
        out.pop(key, None)
        if value:
            out[key] = value
    if back != like.get("back"):
        out.pop("ask", None)
    return out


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


def card_job(R, cand, params, seconds, still=False):
    """(png path, snapshot job or None) for a scene drawn alone on a clear background."""
    beat = cand["beat"]
    sid, frames = beat["scene"]["id"], beat["end_f"] - beat["start_f"]
    folder = scene_check.scene_dir(sid, R["reel"])  # the user's own lines may hold a scene built for this reel
    page = (folder / "scene.html").read_text(encoding="utf-8")
    declared = R["specs"][sid].get("params", {})
    brand, _ = compose.brand_params({"params": declared}, page, params, R["brand"])
    # the saved font's own weight and style, as compose.plan passes them: the family name alone draws a regular
    face = saved_style.font_choice(R["brand"]["font"])[0] if "font" in brand and "font" not in params else None
    # the render's own rule: straight on the speaker it is drawn compact, so measure and show that one
    brand = compose.on_speaker(dict(beat, scene=dict(beat["scene"], params=brand)), declared)["scene"]["params"]
    variables = {**{k: v["default"] for k, v in declared.items()}, **brand, **beat["scene"]["slots"]}
    if beat["start_f"] == 0 and "entrance" in declared:
        variables["entrance"] = "none"  # compose.plan does the same: the opening scene is complete at frame 0
    inside = ""
    if any(p.get("type") == "image" and variables.get(n) for n, p in declared.items()):
        # the render's own rules for a picture box (scene_project below copies the pictures next to the page)
        given = compose.scene_variables(beat, R["reel"])
        variables.update({n: given[n] for n, p in declared.items() if p.get("type") == "image" and n in given})
        # a picture with a hidden area is a different picture: the card drawn before it was hidden isn't reused
        inside = []
        for _, row in compose.scene_pictures(beat["scene"], R["reel"]).values():
            boxes = compose.picture_hidden(R["reel"], row)[1]
            inside.append([row["sha256"], boxes] if boxes else row["sha256"])
    # A full screen has no card to keep off your face: measuring it over time would only cost minutes.
    moves = not (still or cand.get("placed")) and (not full_screen(cand)
                                                   or bool(R.get("anchors") is not None and over_you(R, cand)))
    png = R["out"] / "cards" / (_sha("moving" if moves else "still", page, json.dumps(variables, sort_keys=True), inside, frames, seconds,
                                     *([json.dumps(face, sort_keys=True)] if face else [])) + ".png")
    if png.is_file():
        return png, None
    proj = R["tmp"] / f"scene-{sid}-{frames}-{_sha(inside, json.dumps(face, sort_keys=True))}"
    if not proj.is_dir():
        compose.scene_project(proj, dict(beat, scene=dict(beat["scene"], params=brand), _font_face=face),
                              R["rate"], R["reel"])
    last = float((frames - 1) / R["rate"])  # every tenth of a second it is on screen, and its last frame
    grid = [i / 10 for i in range(int(last * 10) + 1)] + [last]
    every = [float(f / R["rate"]) for f in range(frames)]  # the render measures every frame
    job = {"html": str(proj / "index.html"), "sid": sid, "seconds": seconds, "out": str(png), "variables": variables}
    for stale in png.parent.glob(png.stem + "-t*.png"):  # left by a capture that never finished
        stale.unlink()
    if moves:
        job.update(times=sorted({*grid, *every}), grid=grid, frames=str(png.with_name(png.stem + "-t%03d.png")))
    return png, job


def card_box(png):
    """[the visible pixels' box where the still shows it, the box over its whole time on screen (what the render's
    face check measures)]; [None, None] when nothing shows or it can't be measured (the card is then not offered)."""
    note = png.with_suffix(".json")
    if not note.is_file():
        moving = png.with_name(png.stem + "-t000.png").is_file()
        try:
            box = compose.measure_scene_box(png, rt.python_env())
            whole = compose.measure_scene_box(png.with_name(png.stem + "-t%03d.png"), rt.python_env()) if moving else box
        except compose.Stop:
            return [None, None]
        note.write_text(json.dumps([box, whole]), encoding="utf-8")
        for shot in png.parent.glob(png.stem + "-t*.png"):
            shot.unlink()
    return json.loads(note.read_text(encoding="utf-8"))


def rest_at(cand, length):
    """Seconds into a line when the card has landed and every word of it can be read."""
    params = cand["beat"]["scene"].get("params", {})
    if cand["option"].get("fill"):
        last = max([params[k] for k in ("t1", "t2", "t3") if k in params], default=0)
        return round(min(max(1.4, last + 1.1), max(0.0, length - 0.2)), 3)
    return round(min(max(1.8, length * 0.75), length - 0.4), 3)  # a card the user chose


def shown_cards(R, chosen):
    """A graphic keeps moving after it lands: draw each still's graphic at the very frame the still shows."""
    jobs, wanted = {}, []
    for _, _, cand in chosen:
        beat = cand["beat"]
        if beat["scene"] and cand.get("png"):
            seconds = float((cand["frame"] - beat["start_f"]) / R["rate"])
            png, job = card_job(R, cand, cand["params"], seconds, still=True)
            wanted.append((cand, png))
            if job:
                jobs[str(png)] = job
    snap(R, list(jobs.values()), None)
    for cand, png in wanted:
        cand["shot"] = png if png.is_file() else cand["png"]


def draw_cards(R, pairs, label=None):
    """pairs: [(cand, params)] -> sets cand["png"], cand["box"] and cand["whole"] (None when it couldn't be drawn)."""
    jobs, wanted = {}, []
    for cand, params in pairs:
        frames = cand["beat"]["end_f"] - cand["beat"]["start_f"]
        length = float(frames / R["rate"])
        seconds = rest_at(cand, length)
        png, job = card_job(R, cand, params, seconds)
        wanted.append((cand, png))
        if job:
            jobs[str(png)] = job
    snap(R, list(jobs.values()), label)
    for cand, png in wanted:
        cand["png"] = png
        cand["box"], cand["whole"] = card_box(png) if png.is_file() else [None, None]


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
    landed = start  # from here on the still's graphic is what the video shows
    if beat["scene"] is not None:
        frame = start + round(rest_at(cand, float((end - start) / R["rate"])) * R["rate"])
        landed = min(frame, end - 1)
    if move == "push":
        frame = end - 2
    elif move == "word_punch":
        frame = max(start, min(end - 1, round((R["starts"][cand["camera"]["word"]] + 0.15) * R["rate"])))
    hooks = []
    text = " ".join(beat["speech_anchor"]["text"].split())
    if start == 0 and beat["scene"] is None and beat["broll"] is None and len(text) <= compose.HOOK_MAX_CHARS:
        hooks = [compose.plain_hook(text, beat, R["rate"], R["items"], R["total"])]
    frame = max(frame, landed)
    # A still with closed eyes makes a good choice look broken: take the frame from the whole line.
    # Not the last half second (the pause there is where people blink, and the next cut's zoom can start).
    own = max(start, end - round(R["rate"] / 2))
    # Where the still would like to be; open eyes anywhere on the line come first.
    if move == "word_punch":
        lo, hi = frame, min(end - 1, frame + 4)
    elif move == "push":
        lo, hi = max(start, end - round(R["rate"] * 1.5)), max(start, end - round(R["rate"] * 0.4))
    else:
        lo, hi = start + 3, min(own, hooks[0]["end_f"] - 5) if hooks else own  # the opening shows the plain title
    if hooks:
        compose.clear_plain_hooks(hooks, ctx)  # the same move the render makes, so captions go below it
        placer.set_hook_stills(ctx, hooks)
    scene = beat["scene"]
    if scene and scene["id"] in ("hf-hook-title", "hf-callout") and cand.get("box"):
        shown = compose.placement_hooks({"hooks": [], "beats": [dict(beat, scene=dict(scene, params=cand["params"]))],
                                         "scene_boxes": {beat["id"]: {"box": cand["box"]}}})
        placer.set_hook_stills(ctx, shown)
    doc = captions.plan(R["reel"], fps=float(R["rate"]), _style=R["captions"], render_beats=beats, bm=bm)
    with contextlib.redirect_stdout(io.StringIO()):
        compose.hook_captions(doc, hooks)
    compose.quiet_captions(doc, beats, R["reel"], R["rate"])
    seen = eye_scores(R, beat) if R.get("anchors") else {}
    seen = {f: v for f, v in seen.items() if f >= landed}  # open eyes, but never before the graphic has landed
    if seen:
        spans = [(c["start_f"], c["end_f"]) for c in doc["chunks"] if start <= c["start_f"] < end]
        frame = open_frame(seen, lo, hi, frame, spans)
    chunk = next((c for c in doc["chunks"] if c["start_f"] <= frame < c["end_f"]), None)
    if chunk is None and not hooks:  # an opening still says the words itself: never jump past it to a caption
        chunk = next((c for c in doc["chunks"] if start <= c["start_f"] < end and c["end_f"] > landed), None)
    if chunk is not None:
        up = chunk["start_f"] <= frame < chunk["end_f"]  # a still never shows a caption that isn't up then
        if not up or not seen and move != "word_punch":
            frame = min(max(frame, chunk["start_f"] + 2, landed), chunk["end_f"] - 1, end - 1)
        chunk = dict(chunk, i=0)
        if doc["style"]["style"] != "none":
            chunk["box"] = placer.place(ctx, chunk["start_f"], chunk["end_f"] - 1,
                                        captions.band_h(captions.STYLES[doc["style"]["style"]]))
    doc["chunks"] = [chunk] if chunk and chunk.get("box") else []
    cand.update(ctx=ctx, track=track, plan=plan, frame=frame, hooks=hooks, captions=doc)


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
    # The face over the whole line, zooms included, as the render's own face check reads it. Also with a slow zoom
    # on every cut the line touches: the user may keep one, and the check counts a zoom even a few frames into it.
    beat, ctxs = cand["beat"], [cand["ctx"]]
    over = [i for i, (a, e) in enumerate(R["segs"]) if a < beat["end_f"] and beat["start_f"] < e]
    if R["movable"] and R["es"]["style"] == "punch-in" and over:  # slow zooms only exist with punch-ins
        es = with_moves(R["es"], [{"move": "push", "segments": over}])
        keys, tweens, _ = styles.build(cand["plan"], styles.check_style(es, "reel", len(R["words"])))
        ctxs.append(dict(cand["ctx"], track=dict(cand["ctx"]["track"], keys=keys, tweens=tweens)))
    # Both, never just the zoomed one: a taller head box puts the eyes-to-mouth band's bottom higher up.
    bands = [placer.face_band(placer.visible_head_box_at(c, beat["start_f"], beat["end_f"] - 1)) for c in ctxs]
    bands = [b for b in bands if b]
    band = (min(b[0] for b in bands), min(b[1] for b in bands), max(b[2] for b in bands),
            max(b[3] for b in bands)) if bands else None
    out = [(c["box"][1] - GAP, c["box"][3] + GAP) for c in cand["captions"]["chunks"]]
    # What the card does while it moves (a slam, a later row) must miss the face too: the render measures all of it.
    box, whole = cand.get("box"), cand.get("whole")
    up, down = (max(0, box[1] - whole[1]), max(0, whole[3] - box[3])) if box and whole else (0, 0)
    if cand["beat"]["layout"] == "pip":  # the small face window paints above the card
        _, y, _, h = compose.layout("pip", 1)["box"]
        out.append((y - GAP - down, y + h + GAP + up))
    elif band:
        out.append((band[1] - GAP - down, band[3] + GAP + up))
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


def over_you(R, cand):
    """A card the render lays on top of your cutout (not behind you, not a whole picture): it must clear your face."""
    beat = cand["beat"]
    return bool(beat.get("you") in CUTOUT and beat["scene"] and R["anchors"] is not None
                and not compose.scene_behind(beat, R["reel"])
                and compose.scene_kind(beat["scene"], spec_of(R, beat["scene"]["id"])) == "overlay")


def cutout_face(R, beat):
    """Where your eyes to chin are when you are cut out: the same head the render's face check reads."""
    return placer.face_band(compose.you_place(beat["you"], compose.you_face(beat, R["reel"]))["head"])


def swept(face, box, whole):
    """The face as the resting box must miss it for the card to miss it over its whole time: a fly-in that starts
    past the safe edge is no reason to stay on the face."""
    if not whole:
        return face
    return (face[0] - (whole[2] - box[2]), face[1] - (whole[3] - box[3]),
            face[2] + (box[0] - whole[0]), face[3] + (box[1] - whole[1]))


def clear_of_you(R, cands, label=None):
    """Move each card off your face, by the render's own rule, and draw it again: it may not move as one piece."""
    moved = []
    for cand in cands:
        if not over_you(R, cand) or not cand.get("box"):
            continue
        cand["face"] = cutout_face(R, cand["beat"])
        dy = compose.overlay_dy(cand["box"], swept(cand["face"], cand["box"], cand.get("whole")), placer.SAFE,
                                explicit=cand["params"].get("dy", 0) != 0)
        if dy is not None and "dy" in R["specs"][cand["beat"]["scene"]["id"]].get("params", {}):
            cand["dy"] = cand["beat"]["scene"]["params"]["dy"] = cand["params"]["dy"] = dy
            moved.append((cand, cand["params"]))
    draw_cards(R, moved, label)


def full_screen(cand):
    """A choice that lays itself out (a full screen, a new graphic, their picture): no card to place off the face."""
    stage = ((cand["beat"]["scene"] or {}).get("params") or {}).get("stage")
    return stage in ("light", "dark") or cand["option"]["kind"] in NEW_KINDS


def settle(R, line, cand):
    """Place the card and check the whole picture; False = don't offer it."""
    if cand["beat"].get("you") in CUTOUT and R["anchors"] is None:
        return False  # no face was found, so there's nobody to cut out
    look(R, line, cand)
    if over_you(R, cand) and not cand.get("waiting"):  # a stand-in is just you until the picture (and its spot) is in
        box = cand.get("box")
        return (bool(box) and not placer.hits(cand.get("whole") or box, cand["face"], placer.CAPTION_PAD)
                and not safe_zone_check.outside(box))
    if cand["option"]["kind"] in NEW_KINDS:
        return True  # the render puts "you" and the graphic in their places
    band, cut_off = face_band(R, cand)
    kind = cand["option"]["kind"]
    if kind not in ("you", "clip") and band is not None:
        if (cut_off or band[1] < placer.SAFE[1] or band[3] > placer.SAFE[3]
                or not placer.SAFE[0] <= (band[0] + band[2]) / 2 <= placer.SAFE[2]):
            return False  # their eyes or mouth would be cut off or under Instagram's buttons
    if cand["beat"]["scene"] is None or full_screen(cand):
        return True  # a full-screen look keeps its words and your window inside the safe area itself
    box = cand.get("box")
    if not box or band is None:
        return False
    blocked, cand["face"] = blockers(R, cand)
    dy = card_dy(box, cand["beat"]["layout"], blocked, band)
    if dy is None or not -1400 <= dy <= 1400:
        return False
    # How far up and down it may go by hand: the clear height it sits in, zooms and captions counted.
    cand["span"] = next(([a, b] for a, b in free_spans(REGIONS[cand["beat"]["layout"]], blocked)
                         if a - 1 <= box[1] + dy and box[3] + dy <= b + 1), None)   # dy is a whole number
    if dy:
        cand["dy"] = dy
        cand["beat"]["scene"]["params"]["dy"] = cand["params"]["dy"] = dy
        cand["box"] = [box[0], box[1] + dy, box[2], box[3] + dy]
    return not safe_zone_check.outside(cand["box"])


def candidates(R, lines):
    """{line id: {option id: candidate}} of everything that can safely be offered, in preference order."""
    catalog = R["catalog"]
    options = {o["id"]: o for o in catalog["options"]}
    every = {}
    for line in lines:
        job, need = catalog["jobs"][line["job"]]["prefer"], catalog["needs"].get(line["need"], {}).get("prefer", [])
        # Claude's need leads; a need the rules guessed only adds choices after the job's own.
        order = dict.fromkeys(need + job + catalog["fallbacks"] if line["asked"] else job + catalog["fallbacks"] + need)
        if line["move"]:
            order = dict.fromkeys([line["move"], *order])
        wanted = [options[i] for i in order if i in options]
        why = []
        if line["graphic"]:
            wanted.insert(0, idea_of(catalog, line))
        if line["you"]:
            wanted.sort(key=lambda o: (not o.get("idea"), o.get("you") != line["you"]))
        line["no_move"] = []
        found = {o["id"]: candidate(R, line, o, why if o.get("idea") else line["no_move"] if o["id"] == line["move"]
                                    else None) for o in wanted}
        every[line["id"]] = {i: c for i, c in found.items()
                             if c and (R["anchors"] is not None or not c["beat"]["scene"]
                                       or c["beat"].get("you") == "hidden")}
        if why:
            say(f"note: line {line['n'] + 1}'s idea can't be used: {why[0]}.")
    carded = [(line, c) for line in lines for c in every[line["id"]].values() if c["beat"]["scene"]]
    for _, cand in carded:
        cand["params"], cand["png"], cand["box"] = dict(cand["beat"]["scene"]["params"]), None, None
    # A card over you is drawn now, to measure where it lands. A full screen needs no measuring: only the ones
    # that get a picture are drawn.
    draw_cards(R, [(c, c["params"]) for _, c in carded if not full_screen(c) or over_you(R, c)],
               "Trying cards on your video")
    clear_of_you(R, [c for _, c in carded], "Moving cards off your face")
    for line in lines:
        keep = {}
        for option_id, cand in every[line["id"]].items():
            try:
                ok = not cand.get("no_room") and settle(R, line, cand)
            except (placer.NoRoom, captions.Stop, styles.Stop, ValueError):
                ok = False
            if ok:
                keep[option_id] = cand
                continue
            if cand["option"].get("idea"):
                say(f"note: line {line['n'] + 1}'s idea can't be used: it would cover your face, sit under "
                    "Instagram's buttons or couldn't be drawn.")
            if cand["beat"]["scene"] and cand["png"] and not cand["png"].is_file():
                say(f"Couldn't make the picture for line {line['n'] + 1}, \"{cand['option']['name']}\", "
                    "so it isn't offered.")
        every[line["id"]] = keep
    return every


def unused(R, line, beat, waiting, theirs):
    """One plain note for each thing asked for on this line that what's picked for it doesn't use."""
    asked, scene, clip = line["request"], beat.get("scene") or {}, beat.get("broll") or {}
    shown = " ".join(beat_schema._norm(v) for v in (scene.get("slots") or {}).values() if isinstance(v, str))
    used = [u for u in [clip.get("src"), *(scene.get("params") or {}).values()]  # the pictures it shows
            if isinstance(u, str) and Path(u).suffix]
    named = {}  # a name -> every item it means: an added still is both a photo and a clip
    for item in [*R["photos"], *R["clips"]]:
        for name in {Path(item[1]).name, item[-1]}:
            named.setdefault(name, []).append(item)
    idea = str(beat.get("option", "")).startswith("idea-")
    no_graphic = ("it goes with a `graphic`, and this line's entry names none" if not line["graphic"]
                  else "the look picked for this line has no use for it")

    def note(key, why):
        say(f"note: line {line['n'] + 1}'s `{key}` isn't used: {why}.")

    if line["move"] and beat.get("option") != line["move"]:
        note("graphic", line["no_move"][0] if line["no_move"] else
             "the line beside it has that zoom, or this level leaves it out")
    for key, value in asked.items():
        if key not in ASKS:
            note(key, "line-jobs.json has no such key (" + ", ".join(ASKS) + ")")
        elif key == "job" and value not in R["catalog"]["jobs"]:
            note(key, f'"{value}" is not one of ' + ", ".join(R["catalog"]["jobs"]))
        elif key in ONE_OF and value not in ONE_OF[key]:
            note(key, f'"{value}" is not one of ' + ", ".join(ONE_OF[key]))
        elif key == "files":
            missing = [f for f in line["files"] or [] if f not in named and Path(f).name not in named]
            if missing:
                note(key, "no picture or clip of theirs is called " + ", ".join(missing)
                     + " (add it with reel-broll)")
    if theirs:
        why = "they changed or sent this line themselves, so it stays as it is"
    elif line["graphic"] and not idea:
        return  # the idea as a whole was refused or passed over, and that was said with its reason
    elif waiting:
        return  # the line waits for its picture, and is listed as waiting
    else:
        why = no_graphic
    for key, got in (("you", beat.get("you")), ("back", "picture" if any(used) else None),
                     ("place", clip.get("place")), ("focus", clip.get("focus"))):
        if key in asked and asked[key] in ONE_OF[key] and got != asked[key]:
            note(key, why if key != "focus" or theirs or not line["graphic"]
                 else "only `you: front` over a picture uses it")
    for key in ("word", "card"):
        texts = asked.get(key) if isinstance(asked.get(key), list) else [asked.get(key)]
        if key in asked and not any(beat_schema._norm(t) in shown for t in texts if isinstance(t, str) and t.strip()):
            if key == "word" and not line["word"]:
                continue  # said above: that word isn't on this line
            note(key, why if theirs else "the look picked for this line doesn't show it")
    wanted = [i for f in line["files"] or [] for i in named.get(f) or named.get(Path(f).name) or []]
    if wanted and not any(i[1] in used or i[0]["id"] == clip.get("ledger_id") for i in wanted):
        note("files", why)
    if "picture" in asked and not line["graphic"] and not any(used):
        note("picture", why)
    if asked.get("quote") and scene.get("id") != "review-card":
        note("quote", why)
    for key in ("slots", "params"):
        if asked.get(key) and (theirs and not idea or not theirs and not line["graphic"]):
            note(key, why)


def redraw(R, chosen):
    """The pictured cards that moved, or fill the screen, drawn as they will really sit (compose takes the same dy)."""
    need = [c for _, _, c in chosen if c["beat"]["scene"] and c["option"].get("fill")
            and (c.get("dy") or full_screen(c))]
    boxes = [c["box"] for c in need]
    for c in need:
        c["placed"] = True  # already measured over time where it was placed: this draws the picture only
    draw_cards(R, [(c, c["params"]) for c in need], "Drawing your cards")
    for cand, box in zip(need, boxes):
        cand["box"] = box and (cand["box"] or box)  # as measured there; a full screen never measured has none


# ---- the picks -----------------------------------------------------------------------------------------------
def _look(option):
    return option.get("look") or (option.get("scene") if option.get("fill") == "auto" else None) or option["id"]


def family(option):
    """What kind of picture a choice makes: full screen, behind you, their footage, a card over you, or just you."""
    kind = option.get("kind", "you")
    return {"card": "over", "layout": "full", "clip": "footage", "camera": "you"}.get(kind, kind)  # a window look fills the screen


def _stage(option):
    return option.get("params", {}).get("stage", "chest")


# The kinds of picture, as a note names them.
KINDS = {"over": "cards over you", "full": "full screens", "behind": "graphics behind you", "footage": "pictures"}


def sort_of(option):
    """What a viewer takes for the same picture again. Cards over you are all alike; anything bigger is told apart
    by the graphic on it and where you are, so a stamped photo and one with a lit word are two pictures."""
    kind = family(option)
    return kind if kind == "over" else (kind, option.get("scene"), option.get("you"))


def choose(lines, safe, mine, catalog, level, resting, why=None):
    """{line id: option id} for the lines that are Claude's. mine: {line id: option} the user's own.
    safe: {line id: {option id: option}} in preference order. resting: options that may follow themselves.
    The lines Claude gave a need or an idea, the jobs in must_show and a line that has its own clip are never left
    plain; other lines get graphics up to the level's share. The first line, numbers, lists, proof and the ask choose
    first. No look follows itself and never three of one kind in a row."""
    cap = math.floor(catalog["graphics_share"][level] * len(lines) + .5)
    slots = cap - sum(o["kind"] in GRAPHIC and o["kind"] != "clip" for o in mine.values())
    graphic = set()

    def rank(line):  # by job, proof with them; among numbers, a percentage or a price first
        job = "show" if line.get("need") in PROOF and line["job"] not in PRIORITY[:3] else line["job"]
        at = PRIORITY.index(job) if job in PRIORITY else len(PRIORITY)
        return at, not re.search(r"[%$]|\bpercent\b", line.get("text", ""))

    def offers(line, clip):
        return line["id"] not in mine and any(
            o["kind"] in GRAPHIC and (o["kind"] == "clip") == clip for o in safe[line["id"]].values())

    asked = [line for line in lines if line.get("asked") and offers(line, False)]
    must = asked + [line for line in lines if line["job"] in catalog["must_show"][level] and offers(line, False)]
    for line in must + sorted(lines, key=rank):
        if line["id"] in graphic or line["job"] == "plain" and not line.get("asked") or line.get("move"):
            continue
        # Their own clip doesn't count against the share; on a line Claude thought through, its order decides first.
        if offers(line, True) and not (line.get("asked") and offers(line, False)):
            graphic.add(line["id"])
        elif offers(line, False) and (line in must or slots > 0):
            graphic.add(line["id"])
            slots -= 1

    picks, used = {}, {}
    chosen = {i: mine[line["id"]] for i, line in enumerate(lines) if line["id"] in mine}
    third = max(1, len(lines) // 3)

    def tired(i, option):
        """Why this would repeat what's beside it: the same graphic next door, or a third of one sort in a row."""
        for j in (i - 1, i + 1):
            near = chosen.get(j)
            if near and near["id"] not in resting and {option["id"], _look(option)} & {near["id"], _look(near)}:
                return f"line {j + 1} next to it has the same graphic, and one never sits next to itself"
        if family(option) != "you":
            for two in ((i - 2, i - 1), (i - 1, i + 1), (i + 1, i + 2)):
                if all(j in chosen and sort_of(chosen[j]) == sort_of(option) for j in two):
                    return (f"lines {two[0] + 1} and {two[1] + 1} are {KINDS[family(option)]} too, and there are never "
                            "three of those in a row")
        return None

    # Graphic lines choose first: Claude's own words ahead of the rules', then by what matters most.
    order = sorted(range(len(lines)), key=lambda i: (
        (0, not lines[i].get("wrote"), rank(lines[i]), i) if lines[i]["id"] in graphic else (1, False, (0, False), i)))
    for i in order:
        line, lid = lines[i], lines[i]["id"]
        if lid in mine:
            continue
        found = []
        for o in safe[lid].values():
            reason = tired(i, o)
            if not reason:
                found.append(o)
            elif o.get("idea") and why is not None:
                why[lid] = reason
        pick = None
        if lid in graphic:
            drawn = [o for o in found if o["kind"] in GRAPHIC]
            clip = None if line.get("asked") else next((o for o in drawn if o["kind"] == "clip"), None)
            # The job's order picks the look; which screen it sits on takes turns through the reel.
            pick = drawn[0] if drawn and drawn[0].get("idea") else clip or min(  # Claude's idea, screen and all
                (o for o in drawn if _look(o) == _look(drawn[0])), default=None, key=lambda o: (
                    used.get(o["id"], 0), used.get(("stage", _stage(o)), 0), list(safe[lid]).index(o["id"])))
        if line.get("move"):
            pick = next((o for o in found if o["id"] == line["move"]), None)
        if pick is None:
            pick = next((o for o in found if o["kind"] not in GRAPHIC
                         and (o["id"] == "just-me" or used.get(o["id"], 0) < third)), None)
        pick = pick or safe[lid].get("just-me") or {"id": "just-me", "kind": "you"}
        picks[lid], chosen[i] = pick["id"], pick
        used[pick["id"]] = used.get(pick["id"], 0) + 1
        used[("stage", _stage(pick))] = used.get(("stage", _stage(pick)), 0) + 1
    return picks


def balance(rows, level):
    """Plain sentences for where a reel's mix misses its targets, so Claude thinks those lines again. Nothing is
    ever filled by itself. rows: the picks file's lines."""
    if level == "low":
        return []
    kinds = []
    for row in rows:
        pick = row["pick"]
        sid = (pick.get("scene") or {}).get("id")
        kinds.append("plain" if pick["kind"] in ("you", "camera") else
                     "fixed" if sid in ("big-headline", "comment-box") else  # the opening and the ask's own box
                     "rich" if pick["kind"] in (*NEW_KINDS, "clip") else
                     "card" if sid in OLD_CARDS else "other")
    listed = lambda lines: ", ".join(map(str, lines))  # noqa: E731
    of = lambda *wanted: [n for n, kind in enumerate(kinds, 1) if kind in wanted]  # noqa: E731
    out, run, long = [], [], []
    for n, kind in enumerate([*kinds, "end"], 1):
        if kind == "plain":
            run.append(n)
            continue
        if len(run) > 3:
            long += run
        run = []
    if long:
        out.append(f"{len(of('plain'))} lines are still plain, too many in a row: add ideas for lines {listed(long)}.")
    rich, graphics = of("rich"), of("rich", "card", "other")
    if len(rich) * 2 < len(graphics):
        out.append(f"Only {len(rich)} of {len(graphics)} graphics are full screen, behind you or their pictures, and at "
                   f"least half should be: think again about lines {listed(of('card', 'other'))}.")
    cards, room = of("card"), CARD_ROOM.get(level, 3)
    if len(cards) > room:
        out.append(f"{len(cards)} word cards, and {level.title()} has room for {room}: find a thing or a place for "
                   f"lines {listed(cards)}.")
    for a, b in zip(cards, cards[1:]):
        if b == a + 1:
            out.append(f"Lines {a} and {b} are word cards back to back: give one of them another idea.")
    return out


def alternatives(safe, pick):
    """Up to three other choices that look as different as they can: one full screen, one behind you and one of
    their footage where they fit, then other looks, then the rest, then just you."""
    others = [o for o in safe if o != pick and safe[o].get("kind") != "you"]
    out, taken = [], [safe[pick]] if pick in safe else []
    for differs in (lambda o: family(o) in NEW_KINDS and family(o) not in {family(t) for t in taken},
                    lambda o: family(o) not in {family(t) for t in taken},
                    lambda o: _look(o) not in {_look(t) for t in taken},
                    lambda o: (_look(o), _stage(o)) not in {(_look(t), _stage(t)) for t in taken},
                    lambda o: True):
        for option in others:
            if len(out) < 3 and option not in out and differs(safe[option]):
                out.append(option)
                taken.append(safe[option])
    if len(out) < 3 and "just-me" in safe and pick != "just-me":
        out.append("just-me")
    return out


def matching(options, beat):
    """The catalog option a user's own line looks like, else None."""
    scene = beat.get("scene") or {}
    params = scene.get("params") or {}
    broll, you = beat.get("broll") or {}, beat.get("you")
    for option in options.values():
        if option.get("you") != you:
            continue
        if broll:
            if option["kind"] == "clip" and not broll.get("place"):
                return option
            if option.get("back") and option.get("place") == broll.get("place") and option.get("scene") == scene.get("id"):
                return option
        elif (scene.get("id") == option.get("scene") and beat["layout"] == option.get("layout", "full")
              and not option.get("move") and params.get("stage", "chest") == _stage(option)
              and params.get("card", "paper") == option.get("params", {}).get("card", "paper")):
            return option
    return None


# ---- the pictures --------------------------------------------------------------------------------------------
def _badge(words):
    """A label on the picture, never in the video: the picture itself is where the zoom ends."""
    return ('<div style="position:absolute;left:36px;top:44px;z-index:800;display:flex;align-items:center;gap:22px;'
            'padding:22px 40px 22px 30px;border-radius:999px;background:rgba(10,12,18,0.86);border:3px solid #ffffff;'
            'font-family:Inter,sans-serif;font-weight:800;font-size:52px;line-height:1.2;color:#ffffff">'
            '<svg width="60" height="60" viewBox="0 0 60 60" style="fill:none;stroke:#ffffff;stroke-width:6;'
            'stroke-linecap:round"><circle cx="25" cy="25" r="19"/><path d="M39 39l15 15M17 25h16M25 17v16"/></svg>'
            f'{words}</div>')


CAMERA_MARKS = {"push": _badge("Zooms in slowly"), "word_punch": _badge("Jumps closer")}


def page_for(R, line, cand):
    """compose's own page for this choice, with stills where the videos go: (html, {media name: how to make it})."""
    beat, frame = cand["beat"], cand["frame"]
    light = R.get("reel_light", 0)  # the reel's one correction, on every shot of them
    if beat.get("you") in CUTOUT and not light:  # no other line needs it: picking this one would set it
        seen, key = R.setdefault("light", {}), (beat["start_f"], beat["end_f"])
        if key not in seen:
            seen[key] = cutout.line_light(R["master"], *key, compose.you_face(beat, R["reel"])) \
                if cutout.light_on(R["reel"]) else 0
        light = seen[key]
    face = f"face-{frame}-{_sha(R['stamp'], light) if light else _sha(R['stamp'])}.jpg"
    media = {face: ("face", frame, light)}
    shown = beat
    scene_files = []
    if beat["scene"]:
        shown = dict(beat, scene=dict(beat["scene"], params=cand["params"]))
    shown = compose.fill_back(R["reel"], shown)  # the render's own fit for a wide clip behind you or up top
    if beat["scene"]:
        scene_files = [(shown, "card")]
    inp = {"rate": R["rate"], "total": R["total"], "reel_dir": R["reel"], "beats": [shown], "under": [],
           "hook_f": cand["hooks"][0]["end_f"] if cand["hooks"] else 0, "hook_text": None, "hooks": cand["hooks"],
           "captions": cand["captions"], "track": cand["track"],
           "cut_frames": [a for a, _ in R["segs"][1:]]}
    if beat.get("you") in CUTOUT:  # the render's own placing; the still takes the cutout at this one frame
        inp["you"] = {beat["id"]: {"name": f"you-{frame}", "media_start_f": 0, "place": compose.you_place(
            beat["you"], compose.you_face(beat, R["reel"]))}}
    html = compose.main_html(inp, *compose.TIERS["master"], scene_files)
    html = html.replace('src="media/aroll.mp4"', f'src="media/{face}"')
    if beat.get("you") in CUTOUT:
        name = f"you-{frame}-{_sha(R['stamp'], light, cutout.MATTE)}.png"
        media[name] = ("you", frame, light)
        html = html.replace(f'src="media/you-{frame}.mov"', f'src="media/{name}"')
        html = html.replace(f'src="media/you-{frame}-room.mp4"', f'src="media/{face}"')
    if beat["scene"]:
        card = cand.get("shot") or cand["png"]
        media[card.name] = ("copy", card)
        html = html.replace('src="media/card.mov"', f'src="media/{card.name}"')
    if beat["broll"] and cand.get("waiting") and beat["broll"]["ledger_id"] == "f00":
        media["stand-in.png"] = ("copy", R["out"] / "stand-in.png")
        html = re.sub(r'src="media/broll-[^"]*\.mp4"', 'src="media/stand-in.png"', html)
    elif beat["broll"]:
        clip = beat["broll"]
        source = compose.masked_broll(R["reel"], {"bm": R["doc"]}, beat)
        at = clip["in"] + min(frame - beat["start_f"], clip["out"] - clip["in"] - 1)
        name = f"clip-{_sha(source, source.stat().st_mtime_ns, at)}.jpg"
        media[name] = ("clip", source, float(at / R["rate"]))
        html = re.sub(r'src="media/broll-[^"]*\.mp4"', f'src="media/{name}"', html)
    html = re.sub(r"<video ([^>]*)></video>", r"<img \1>", html)
    html = re.sub(r"(\.[\w-]+) video\b", r"\1 img", html)  # the CSS that sized the videos now sizes the stills
    move = (cand["camera"] or {}).get("move")
    if move:
        html = html.replace("</body>", CAMERA_MARKS[move] + "\n</body>")
    return html, media


STAND_IN = """<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:url("FONTS/Inter-ExtraBold.woff2") format("woff2");font-weight:800}
body{margin:0;width:1080px;height:1920px;overflow:hidden;font-family:Inter;color:#fff;
background:radial-gradient(90% 60% at 50% 32%,#5c6b86 0,#2c3446 55%,#171b26 100%)}
.box{position:absolute;left:150px;top:300px;width:780px;height:640px;border:10px dashed #ffffffb0;border-radius:48px;
display:flex;flex-direction:column;align-items:center;justify-content:center;gap:40px;font-size:84px}
.sun{position:absolute;left:250px;top:120px;width:90px;height:90px;border-radius:50%;background:#ffd98a}
.hill{width:520px;height:220px;background:linear-gradient(#aebbd4,#7d8aa6);
clip-path:polygon(0 100%,28% 28%,46% 66%,66% 0,100% 100%)}
</style><div class="box"><div class="sun"></div><div class="hill"></div><div>Your photo here</div></div>
<script>window.__timelines={main:{pause(){return this},seek(){}}}</script>"""


def stand_in(R):
    """The picture a waiting choice shows in its still. It is never part of the video."""
    out = R["out"] / "stand-in.png"
    if not out.is_file():
        page = R["tmp"] / "stand-in.html"
        page.write_bytes(STAND_IN.replace("FONTS", (compose.P / "runtime" / "fonts").as_uri()).encode("utf-8"))
        snap(R, [{"html": str(page), "sid": "main", "out": str(out), "seconds": 0}], None)


def frame_size(video):
    out = subprocess.run([str(rt.tool("ffprobe")), "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height", "-of", "csv=p=0", str(video)], capture_output=True, text=True,
                         check=True, timeout=60, env=rt.python_env()).stdout
    width, height = (int(v) for v in out.strip().split(",")[:2])
    return width, height


def eye_map(strip):
    """(how much each spot of a strip looks like an open eye's iris, the iris size): dark through its whole height,
    with something lighter on BOTH sides. A shut eye is one dark line, so it has dark on both sides."""
    import numpy
    a = strip.astype("float64")
    k = max(4, round(a.shape[1] * 0.06))  # about an iris across
    h = k // 2
    table = numpy.pad(a.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    means = lambda n, m: (table[n:, m:] - table[:-n, m:] - table[n:, :-m] + table[:-n, :-m]) / (n * m)  # noqa: E731
    wide, half = means(k, k), means(h, k)
    dark = numpy.maximum(half[:wide.shape[0]], half[k - h:k - h + wide.shape[0]])  # its top half and its bottom half
    d = max(2, round(k * 1.2))
    left, right, dark = wide[:, :-2 * d], wide[:, 2 * d:], dark[:, d:-d]
    return (numpy.minimum(left, right) - dark) / ((left + right) / 2).clip(1), k


def line_scores(strips):
    """{frame: how open both eyes look} for one line's eye strips, {frame: grey picture}, all one size. The eyes' row
    is where the clearest frames show them, so a brow or a nostril can't stand in on a shut frame."""
    import numpy
    maps = {f: eye_map(strip) for f, strip in strips.items()}
    if not maps:
        return {}

    def both(m, rows):  # the weaker of the two eyes counts
        middle = m.shape[1] // 2
        return float(min(m[rows, :middle].max(), m[rows, middle:].max()))
    clear = sorted(maps.values(), key=lambda v: -both(v[0], slice(None)))[:max(3, len(maps) // 2)]
    row = int(numpy.median([numpy.unravel_index(m.argmax(), m.shape)[0] for m, _ in clear]))
    return {f: both(m, slice(max(0, row - k), row + k + 1)) for f, (m, k) in maps.items()}


def open_frame(scores, lo, hi, want, spans):
    """The frame for a still: one of the line's most open-eyed, the nearest to `want`; in lo..hi and under a caption
    (spans) when one of those is as open. No scores: `want`."""
    if not scores:
        return want
    good = [f for f, v in scores.items() if v >= 0.97 * max(scores.values())]
    said = lambda f: any(a <= f < b for a, b in spans)  # noqa: E731
    for test in (lambda f: lo <= f <= hi and said(f), said, lambda f: lo <= f <= hi, lambda f: True):
        pool = [f for f in good if test(f)]
        if pool:
            return min(pool, key=lambda f: abs(f - want))


def eye_scores(R, beat):
    """line_scores over every other frame of this line (read once per line, kept)."""
    seen = R.setdefault("eyes", {})
    if beat["start_f"] not in seen:
        try:
            import numpy
            R["size"] = R.get("size") or frame_size(R["master"])
            width, height = R["size"][0] // 2, R["size"][1] // 2  # half size is plenty
            doc = json.loads((R["reel"] / styles.ANCHORS).read_text(encoding="utf-8"))
            samples = [p for seg in doc["segments"] for p in seg["samples"]]
            mine = [p for p in samples if beat["start_f"] <= p["f"] < beat["end_f"]] or samples
            top = lambda p: (p.get("box") or [0, p["y"] - 0.07])[1]  # noqa: E731
            head = sorted(max(0.03, p["y"] - top(p)) for p in mine)[len(mine) // 2]  # top of the head to its middle
            tall, wide = int(0.9 * head * height), int(min(2.0 * head * height, width))
            first, last = beat["start_f"] + 1, beat["end_f"] - 1
            raw = subprocess.run(
                [str(rt.tool("ffmpeg")), "-v", "error", "-nostdin", "-ss", f"{float((first - 0.5) / R['rate']):.4f}",
                 "-i", str(R["master"]), "-an", "-vf", f"select=not(mod(n\\,2)),scale={width}:{height},format=gray",
                 "-vsync", "0", "-frames:v", str((last - first + 1) // 2), "-f", "rawvideo", "-"],
                capture_output=True, check=True, timeout=300, env=rt.python_env()).stdout
            pictures_ = numpy.frombuffer(raw, numpy.uint8)[:len(raw) // (width * height) * width * height]
            strips = {}
            for i, picture in enumerate(pictures_.reshape(-1, height, width)):
                at = min(samples, key=lambda p: abs(p["f"] - (first + 2 * i)))
                x = int(min(max(0, at["x"] * width - wide / 2), width - wide))
                y = int(min(max(0, (at["y"] + 0.15 * head) * height), height - tall))
                strips[first + 2 * i] = picture[y:y + tall, x:x + wide]
            seen[beat["start_f"]] = line_scores(strips)
        except (ImportError, OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError) as error:
            if not seen:
                say(f"note: couldn't look for open eyes, so pictures use the usual moments ({error}).")
            seen[beat["start_f"]] = {}  # a picture from the usual moment is still a picture
    return seen[beat["start_f"]]


def _picked(frames):
    """ffmpeg's select test for exactly these frames, paired up: a flat a+b+c... is refused past 100."""
    if len(frames) == 1:
        return f"eq(n,{frames[0]})"
    half = len(frames) // 2
    return f"({_picked(frames[:half])}+{_picked(frames[half:])})"


def _eased(light, folder):
    """The filter for a frame with the reel's correction, written as a browser reads a JPEG, so it matches the video."""
    if not light:
        return ""
    return (",scale=in_color_matrix=bt709:in_range=tv," + cutout.light_filter(light, folder)
            + ",scale=out_color_matrix=bt601:out_range=pc,format=yuvj420p")


def cutout_stills(R, wanted, proj):
    """wanted: {media name: (frame, light strength)}. The speaker cut out at just those frames: one short clip holding each frame and
    the three before it, cut once and kept. A cutout that fails leaves its stills out."""
    ffmpeg = str(rt.tool("ffmpeg"))
    frames = sorted({f for frame, _ in wanted.values() for f in range(max(0, frame - 3), frame + 1)})
    src = R["out"] / "cards" / f"cut-{_sha(R['stamp'], frames, cutout.MATTE)}.mp4"
    mov = src.with_suffix(".mov")
    try:
        if not mov.is_file():
            say("Cutting you out for the pictures that need it...")
            subprocess.run([ffmpeg, "-v", "error", "-nostdin", "-y", "-i", str(R["master"]), "-an", "-vf",
                            "select='" + _picked(frames) + f"',setpts=N/(({R['rate']})*TB)",
                            "-r", str(R["rate"]), "-pix_fmt", "yuv420p", "-crf", "14", str(src)],
                           check=True, timeout=900, env=rt.python_env())
            said = subprocess.run([sys.executable, "-X", "utf8", "-I", str(HERE / "cutout.py"), str(src), str(mov)],
                                  capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800,
                                  env=rt.python_env())
            if said.returncode:
                say(said.stdout.strip().splitlines()[-1] if said.stdout.strip() else "cutout failed")
        for name, (frame, light) in wanted.items():
            eased = ",scale=in_color_matrix=bt709:in_range=tv," + cutout.light_filter(light, mov.parent) if light else ""
            subprocess.run([ffmpeg, "-v", "error", "-nostdin", "-i", str(mov), "-vf",
                            f"select=eq(n\\,{frames.index(frame)}){eased}", "-frames:v", "1", "-pix_fmt", "rgba",
                            str(proj / "media" / name)], check=True, timeout=300, env=rt.python_env())
    except (OSError, subprocess.SubprocessError):
        pass  # the stills that miss their cutout are left out, and said


def whole_jpg(path):
    """The still is there and was written to its end."""
    data = path.read_bytes() if path.is_file() else b""
    return data[:2] == b"\xff\xd8" and data.rstrip(b"\0")[-2:] == b"\xff\xd9"


def shown_hidden(R, beat):
    """The hidden areas this picture is drawn with, so the board drops one drawn before an area was hidden."""
    masks = compose.hidden_areas(R["reel"])
    ids = [beat["broll"]["ledger_id"]] if beat["broll"] else []
    if beat["scene"]:
        clips = (compose.picture_hidden(R["reel"], row)[0]
                 for _, row in compose.scene_pictures(beat["scene"], R["reel"]).values())
        ids += [clip["ledger_id"] for clip in clips if clip]
    return {i: masks[i] for i in ids if masks.get(i)}


def pictures(R, chosen):
    """chosen: [(line, option id, candidate)] -> {(line id, option id): path inside the reel, or None}."""
    ffmpeg = str(rt.tool("ffmpeg"))
    out, todo, media = {}, [], {}
    shown_cards(R, chosen)
    for line, option_id, cand in chosen:
        try:
            cand["hidden"] = shown_hidden(R, cand["beat"])
            html, needs = page_for(R, line, cand)
        except (compose.Stop, OSError, ValueError, KeyError) as error:
            say(f"Couldn't make the picture for line {line['n'] + 1}, \"{cand['option']['name']}\": {error}")
            out[line["id"], option_id] = None
            continue
        path = R["out"] / "pick" / f"{line['id']}-{option_id}-{_sha(html)}.jpg"
        out[line["id"], option_id] = path.relative_to(R["reel"]).as_posix()
        if not whole_jpg(path):
            todo.append((line, option_id, cand, path, html))
            media.update(needs)
    def draw():
        proj = R["tmp"] / "page"
        (proj / "media").mkdir(parents=True)
        (proj / "vendor").mkdir()
        compose.shutil.copy2(compose.P / "runtime/gsap/gsap.min.js", proj / "vendor/gsap.min.js")
        compose.shutil.copytree(compose.P / "runtime/fonts", proj / "fonts")
        # one decode of the cut for every frame wanted (one more for frames with the light eased)
        for light in {how[2] for how in media.values() if how[0] == "face"}:
            faces = {how[1]: name for name, how in media.items() if how[0] == "face" and how[2] == light}
            frames = sorted(faces)
            subprocess.run([ffmpeg, "-v", "error", "-nostdin", "-i", str(R["master"]), "-vf",
                            "select='" + _picked(frames) + "'" + _eased(light, R["out"] / "cards"), "-vsync", "0",
                            "-frames:v", str(len(frames)), "-q:v", "3", str(proj / "media" / "seq-%d.jpg")],
                           check=True, timeout=600, env=rt.python_env())
            for i, frame in enumerate(frames, 1):
                os.replace(proj / "media" / f"seq-{i}.jpg", proj / "media" / faces[frame])
        cuts = {name: how[1:] for name, how in media.items() if how[0] == "you"}
        if cuts:
            cutout_stills(R, cuts, proj)
        for name, how in media.items():
            if how[0] == "copy":
                compose.link_or_copy(how[1], proj / "media" / name)
            elif how[0] == "clip":
                subprocess.run([ffmpeg, "-v", "error", "-nostdin", "-ss", f"{how[2]:.3f}", "-i", str(how[1]),
                                "-frames:v", "1", "-q:v", "3", str(proj / "media" / name)],
                               check=True, timeout=120, env=rt.python_env())
        jobs = []
        for i, (_, _, cand, path, html) in enumerate(todo):
            if any(how[0] == "you" and name in html and not (proj / "media" / name).is_file()
                   for name, how in media.items()):
                continue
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
    """The face step's samples (run it when missing, older than the cut or from another cut); None when there's no
    face."""
    path = R["reel"] / styles.ANCHORS

    def read():
        try:
            return styles.load_anchors(R["reel"], R["segs"])
        except styles.Stop:
            return None
    anchors = None
    if path.is_file() and path.stat().st_mtime_ns >= R["master"].stat().st_mtime_ns:
        anchors = read()
    if anchors is None:
        say("Finding your face in the video (once per cut)...")
        subprocess.run([sys.executable, "-X", "utf8", "-I", str(HERE / "face_crop.py"), "anchors",
                        "--reel-dir", str(R["reel"])], timeout=1800)
        anchors = read()
    if not anchors or not any(anchors.values()):
        say("note: your face couldn't be found, so nothing is offered that could cover it.")
        return None
    return anchors


def entry(line, option_id, option, beat, camera, preview, box, span=None, waiting=False, real=None, face=None,
          hidden=None):
    out = {"span": span, "option": option_id, "name": option["name"], "description": option["line"], "kind": option["kind"],
           "layout": beat["layout"], "value": beat["value"], "scene": beat["scene"], "broll": beat["broll"],
           "camera": camera, "transition": None, "preview": preview, "card_box": box,
           "problem": None if preview else "There is no picture for this one yet."}
    if beat.get("you"):
        out["you"] = beat["you"]
    if hidden:
        out["hidden"] = hidden
    if face and box and not waiting:  # the face a card lies over, so --check can read it
        out["face_box"] = [round(v) for v in face]
    if out.get("you") in CUTOUT:  # the extra time the render needs to cut the speaker out
        out["slow"] = cutout.estimate(beat["end_f"] - beat["start_f"])
    if waiting or option.get("pictures") or option.get("back") == "picture":
        out["picture"] = {"what": line.get("picture") or option.get("ask", "a picture for this line"), "have": not waiting}
    if waiting and real:  # the board offers no AI picture for this one
        out["picture"]["real"] = real
    if waiting:  # what gets built until the picture is here: just you
        out.update(waiting=True, layout="full", scene=None, broll=None, camera=None)
        out.pop("you", None)
        out.pop("slow", None)
    return out


def put(beat, shown):
    """A choice's fields onto a beat."""
    for key in ("layout", "value", "scene", "broll"):
        beat[key] = copy.deepcopy(shown[key])
    beat.pop("you", None)
    if shown.get("you"):
        beat["you"] = shown["you"]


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
    notes = {x["id"]: read_note(doc["notes"].get(x["id"])) for x in lines}
    sent, send = doc["sent_at"], last_send(reel)
    changed = sent_changes(doc, send, lines, notes)   # only marks they've sent
    unsent = not_in_send(doc, send, lines)
    owned = {x["id"] for x in lines if x["id"] not in changed and (
        sent or x["id"] in doc["notes"] or beat_schema.users_choice(x["beat"], proposed.get(x["id"])))}
    before, rows_ = {}, previous.get("beats", [])   # what each line showed last time
    for x in lines:   # by its words: a line cut or added before it renumbers it
        same = [b for b in rows_ if b.get("line", "").split() == x["text"].split()]
        hit = next((b for b in same if b["beat_id"] == x["id"]), same[0] if len(same) == 1 else None)
        if hit:
            before[x["id"]] = hit
    unread = not sent and send is None   # nothing Sent since the last round: what was New still is
    unseen = {x["id"] for x in lines if rows_ and x["id"] not in before}   # other words since: not shown to them yet
    for line in lines:
        if notes[line["id"]][0] == "drop":  # just them: no graphic, no picture, no card on top
            line["beat"].update(layout="full", scene=None, broll=None)
            line["beat"].pop("you", None)
    # They asked for something else, so something is drawn, and it stays drawn until their next Send.
    redo = changed | {i for i, b in before.items() if b.get("new") and b.get("mark") == "change" and unread}
    for line in lines:
        if line["id"] in redo:
            line["asked"] = True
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
    R["brand"], R["specs"], R["clips"], R["photos"] = compose.saved_brand(reel), {}, clips_of(R), photos_of(R)
    R["used_clips"] = {x["beat"]["broll"]["ledger_id"] for x in lines if x["id"] in owned and x["beat"]["broll"]}
    try:
        R["captions"], _ = captions.pick_style(reel, doc, remember=False)
        R["captions"] = captions.check_style(R["captions"], reel=reel)
        result["reel"]["caption"] = R["captions"]["style"]
    except captions.Stop:
        R["captions"] = captions.check_style({"style": "clean"}, reel=reel)

    try:
        stand_in(R)
        safe = candidates(R, lines)
        for line in lines:  # "just you" is always there, whatever else was refused
            if "just-me" not in safe[line["id"]]:
                cand = candidate(R, line, options["just-me"])
                look(R, line, cand)
                safe[line["id"]]["just-me"] = cand
        mine, yours, filled, placed = {}, {}, set(), set()
        for line in lines:
            if line["id"] in owned:
                beat, old = line["beat"], before.get(line["id"], {}).get("pick", {})
                # A look they kept while it waited for a picture: build it now the picture is here.
                wanted = notes[line["id"]][1] or (old.get("option") if old.get("waiting") else None)
                plain_beat = not (beat["scene"] or beat["broll"] or beat.get("you")) and notes[line["id"]][0] != "drop"
                if wanted in safe[line["id"]] and plain_beat:
                    cand = safe[line["id"]][wanted]
                    mine[line["id"]], yours[line["id"]] = cand["option"], cand
                    if not cand.get("waiting") and cand.get("ledger_id") not in placed:
                        placed.add(cand.get("ledger_id"))
                        put(beat, entry(line, wanted, cand["option"], cand["beat"], None, None, None))
                        filled.add(line["id"])
                    continue
                option = matching(options, beat) or YOURS
                if old and looks(beat, None) == looks(old, None) and not old.get("waiting"):   # a trimmed clip is it
                    option = options.get(old["option"]) or {"id": old["option"], "name": old["name"],
                                                            "line": old["description"], "kind": old["kind"]}
                cand = {"option": option, "beat": copy.deepcopy(beat), "camera": camera_now(R, beat, next(
                    (b["pick"]["camera"] for b in previous.get("beats", []) if b["beat_id"] == line["id"]), None))}
                if beat["scene"]:
                    spec_of(R, beat["scene"]["id"])
                    if not R["specs"][beat["scene"]["id"]]:
                        R["specs"][beat["scene"]["id"]] = json.loads((scene_check.scene_dir(
                            beat["scene"]["id"], reel) / "scene.json").read_text(encoding="utf-8"))
                    cand["params"] = dict(beat["scene"].get("params", {}))
                try:
                    if beat["scene"]:
                        draw_cards(R, [(cand, cand["params"])])
                        if cand["box"] is None:
                            raise ValueError("their card could not be drawn")
                        clear_of_you(R, [cand])
                    look(R, line, cand)
                    if beat["scene"] and not (beat.get("you") or beat["broll"] or full_screen(cand)):
                        cand["face"] = blockers(R, cand)[1]
                except (compose.Stop, placer.NoRoom, captions.Stop, styles.Stop, ValueError, OSError):
                    cand = dict(cand, frame=None)
                mine[line["id"]] = options.get(option["id"], option)
                yours[line["id"]] = cand
        resting = set() if R["es"]["style"] == "punch-in" else {"just-me"}
        # offer_only: a choice the user can take, never Claude's own pick (today's board would spread a word punch
        # to every stressed word when it next saves).
        # Claude picks a cutout look only at High (it takes minutes to make) and a waiting one only on a line it
        # thought through. A changed line never gets back what it already had.
        was, had = {}, {}
        for line in lines:
            old = before.get(line["id"], {})
            was[line["id"]] = old.get("was", []) + ([old["pick"]["option"]] if line["id"] in changed and old else [])
            had[line["id"]] = dict(old.get("had", {}))
            if line["id"] in changed and old:
                had[line["id"]][old["pick"]["option"]] = ("waiting" if old["pick"].get("waiting") else
                                                          looks(old["pick"], old["pick"].get("camera")))

        def again(lid, i, c):
            """What they already turned down. The same name with other words or another picture is new."""
            if i not in was[lid]:
                return False
            if had[lid].get(i) == "waiting":   # turned down with no picture: with one, it is new
                return bool(c.get("waiting"))
            return had[lid].get(i) in (None, looks(c["beat"], c["camera"]))

        def pickable(line, i, c):
            # A stand-in only where the picture is truly the idea: Claude's own look, or a line where Claude said
            # what picture proves it (and gave no other look, and none of theirs is here).
            stand_in = c.get("waiting") and not c["option"].get("idea") and (
                line["graphic"] or not line["picture"]
                or any(x.get("ledger_id") and not x.get("waiting") for x in safe[line["id"]].values()))
            return not (stand_in or c["option"].get("offer_only") and i != line["move"] or again(line["id"], i, c)
                        or c["beat"].get("you") in CUTOUT and level != "high"
                        or line["id"] in redo and i == "just-me")

        repeats = {}  # line id -> why its idea would repeat what's beside it
        picks = choose(lines, {x["id"]: {i: c["option"] for i, c in safe[x["id"]].items() if pickable(x, i, c)}
                               for x in lines}, mine, catalog, level, resting, repeats)
        for line in lines:  # a Change they asked for comes before variety: Claude's new idea is what they see
            idea = next((i for i, c in safe[line["id"]].items() if c["option"].get("idea") and pickable(line, i, c)), None)
            if idea and line["id"] in redo and line["id"] not in mine:
                picks[line["id"]] = idea
        # A clip or a photo is used once: the first line that took it keeps it.
        taken = {i: None for i in placed}
        for line in lines:
            cand = safe[line["id"]].get(picks.get(line["id"]))
            if cand and cand.get("ledger_id") and not cand.get("waiting") and line["id"] not in mine:
                if cand["ledger_id"] in taken:
                    picks[line["id"]] = "just-me"
                    repeats[line["id"]] = "its picture is already on " + (
                        f"line {taken[cand['ledger_id']]}" if taken[cand["ledger_id"]] else "another line")
                else:
                    taken[cand["ledger_id"]] = line["n"] + 1
        for line in lines:  # why Claude's own idea isn't the pick
            idea = next((i for i, c in safe[line["id"]].items() if c["option"].get("idea")), None)
            same = lambda a, b: all(a["beat"].get(k) == b["beat"].get(k) for k in ("layout", "scene", "broll", "you"))  # noqa: E731
            chosen_one = safe[line["id"]].get(picks.get(line["id"]))
            if (idea and line["id"] not in mine and picks.get(line["id"]) != idea
                    and not again(line["id"], idea, safe[line["id"]][idea])
                    and not (chosen_one and same(chosen_one, safe[line["id"]][idea]))):  # the same picture is no news
                mine_ = safe[line["id"]][idea]["beat"]
                reason = (f"it cuts you out from your background, which takes {cutout.estimate(mine_['end_f'] - mine_['start_f'])}"
                          " more: Claude only does that by itself at High" if mine_.get("you") in CUTOUT and level != "high"
                          else repeats.get(line["id"], "another look suits this line better"))
                say(f"note: line {line['n'] + 1}'s idea is offered, not picked: {reason}.")
        chosen, rows = [], {}
        for line in lines:
            lid, found = line["id"], safe[line["id"]]
            if lid in owned:
                first = yours[lid]
                head = (first["option"]["id"], first)
                others = {o: c["option"] for o, c in found.items() if o != first["option"]["id"]}
                alts = alternatives(others, None)
            else:
                head = (picks[lid], found[picks[lid]])
                alts = alternatives({o: c["option"] for o, c in found.items()}, picks[lid])
            rows[lid] = [head, *((a, found[a]) for a in alts)]
            chosen += [(line, o, c) for o, c in rows[lid] if c.get("frame") is not None]
        if want_pictures:
            built = [c["beat"] for c in (rows[x["id"]][0][1] for x in lines) if not c.get("waiting")]
            try:
                R["reel_light"] = compose.reel_light(reel, R["master"], built)
            except compose.Stop:  # no face measure: the pictures that need the cutout say so themselves
                R["reel_light"] = 0
            redraw(R, [(line, o, c) for line, o, c in chosen if line["id"] not in owned or o != rows[line["id"]][0][0] or c.get("png") is None])
        made = pictures(R, chosen) if want_pictures else {}
        for line in lines:  # nothing asked for is dropped without a word
            first = rows[line["id"]][0]
            beat = line["beat"] if line["id"] in owned else first[1]["beat"]
            unused(R, line, dict(beat, option=first[0]), first[1].get("waiting"), line["id"] in owned)
    finally:
        compose.remove_tree(R["tmp"])

    fresh = changed | filled  # the lines they see again, marked New
    waiting = []
    for line in lines:
        lid = line["id"]
        shown = [entry(line, o, c["option"], c["beat"], c["camera"], made.get((lid, o)), c.get("box"), c.get("span"),
                       c.get("waiting", False), c.get("real"), c.get("face"), c.get("hidden")) for o, c in rows[lid]]
        kept = {o for o, _ in rows[lid]}
        more = [dict(entry(line, o, c["option"], c["beat"], c["camera"], None, c.get("box"), c.get("span"),
                           c.get("waiting", False), c.get("real"), c.get("face")), problem=None)
                for o, c in safe[lid].items() if o not in kept]
        if lid not in owned:
            _, cand = rows[lid][0]
            put(line["beat"], shown[0])
            propose(proposed, line, cand["option"], line["beat"], [o for o, _ in rows[lid][1:]], catalog)
        elif lid in filled:
            propose(proposed, line, rows[lid][0][1]["option"], line["beat"], [o for o, _ in rows[lid][1:]], catalog)
        row = dict(record(line, catalog, lid in owned, shown[0], shown[1:]), more=more)
        old, (mark, _, mark_note, other) = before.get(lid, {}), notes[lid]
        if line["need"]:
            row["need"] = line["need"]
        if "picture" in shown[0]:
            row["picture"] = dict(shown[0]["picture"], **({"ledger_id": rows[lid][0][1]["ledger_id"]}
                                                          if rows[lid][0][1].get("ledger_id") else {}))
        # The picture this line's pick waits for, or Claude's idea where the level only offers it.
        want = rows[lid][0][1] if shown[0].get("waiting") else next(
            (c for c in safe[lid].values() if c["option"].get("idea") and c.get("waiting")), None)
        if want and (lid not in owned or shown[0].get("waiting") and mark != "drop"):   # kept is not the same as here
            what = line["picture"] or want["option"].get("ask", "a picture for this line")
            waiting.append(f"line {line['n'] + 1} ({what}" + (
                f"; {want['real']}: ask for them, never make them"
                if want.get("real") not in (None, compose.NUMBER_REAL) else
                "; film or add this one: an AI picture would look like proof" if want.get("proof") else "") + ")"
                + ("" if shown[0].get("waiting") else " [its look is offered, not picked]"))
        if was.get(lid):
            row["was"] = was[lid]
        if had.get(lid):
            row["had"] = had[lid]
        if lid in fresh or old.get("new") and old.get("mark") == "change" and unread:
            row.update(new=True, mark="change", mark_note=" ".join(filter(None, [mark_note, other])) or old.get("mark_note", ""))
        elif fresh and lid in unseen or old.get("new") and unread:   # the board shows only New: these belong there
            row["new"] = True
        elif sent:
            row["mark"] = mark or "keep"
        elif old.get("mark"):
            row["mark"] = old["mark"]
        result["beats"].append(row)

    if fresh:  # a new round: what they didn't change is locked, and the board waits for their Send again
        for line in lines:
            lid, (mark, want, _, other) = line["id"], notes[line["id"]]
            if lid in fresh:
                doc["notes"].pop(lid, None)
            elif sent and mark != "change":   # a Change they haven't sent yet stays as they wrote it
                tag = "drop" if mark == "drop" else "keep" + (f"={want}" if want else "")
                doc["notes"][lid] = f"[{tag}] {other}".rstrip()
        doc["sent_at"] = None

    camera = [b["pick"]["camera"] for b in result["beats"] if b["pick"]["camera"] and (
        not b["user"] or not theirs)]
    es = with_moves(R["es"], camera)
    result["reel"]["edit_style"] = es
    # Their own choice is only touched to add a camera move; a saved style needs nothing written without one.
    if camera or not theirs:
        if any(x["id"] not in owned for x in lines):
            doc["edit_style"], result["wrote_style"] = es, True
    finish(R, original, result, fresh, before)
    kept = set_aside(reel) if fresh else None
    if kept:
        say(f"Their earlier Send is set aside (kept as {kept}): nothing is built until they press Send again.")
    cut = [b for b, row in zip([x["beat"] for x in lines], result["beats"]) if row["pick"].get("you") in CUTOUT]
    if cut:
        say(f"Cutting you out for {len(cut)} line{'s' if len(cut) > 1 else ''} takes "
            f"{cutout.estimate(sum(b['end_f'] - b['start_f'] for b in cut))} more when the video is made.")
    for message in [] if sent and not fresh else balance(result["beats"], level):
        say("balance: " + message)
    if waiting:
        say("Still waiting for a picture (built as just you until then): " + "; ".join(waiting) + ".")
    if fresh:
        say(f"✓ Drawn again: line{'s' if len(fresh) > 1 else ''} "
            + ", ".join(str(x['n'] + 1) for x in lines if x['id'] in fresh) + ". The board shows them as New.")
        edited = [x["n"] + 1 for x in lines if x["n"] + 1 in unsent and notes[x["id"]][0] == "change"]
        if edited:
            say(f"They wrote a Change on line{'s' if len(edited) > 1 else ''} {', '.join(map(str, edited))} after their "
                "last Send, so it isn't drawn yet: it is as they wrote it, and their next Send carries it.")
    elif unsent:
        say(f"They changed line{'s' if len(unsent) > 1 else ''} {', '.join(map(str, unsent))} after their last Send, "
            "so that isn't in it: ask them to press Send again, then run this again.")
    elif sent and send is not None and compose.hides_more(original, send):
        say("They hid something on a clip after their last Send, so it isn't in it: ask them to press Send again. "
            "Nothing can be built until then.")
    elif sent and waiting:
        say("✓ Everything they sent is kept as it is. Before building, ask for the pictures still missing (above), or "
            "say those lines will be just them.")
    elif sent:
        say("✓ Everything they sent is kept as it is: go on and build it.")
    else:
        say(f"✓ Picks ready for {len(lines)} lines"
            + (f"; {len(owned)} are yours and were left as they are." if owned else "."))
    return 0


def propose(proposed, line, option, beat, alts, catalog):
    proposed[line["id"]] = {"layout": beat["layout"], "value": beat["value"], "shows": option["line"],
                            "why": catalog["jobs"][line["job"]]["why"], "job": line["job"],
                            "pick": {k: copy.deepcopy(beat[k]) for k in ("layout", "value", "scene", "broll", "you")
                                     if k in beat}, "alts": alts}


def record(line, catalog, user, pick, alts):
    job = catalog["jobs"][line["job"]]
    return {"beat_id": line["id"], "line": line["text"], "job": line["job"], "job_label": job["label"],
            "job_source": line["job_source"], "user": user, "pick": pick, "alts": alts,
            "why": "You chose this one." if user else
            PLAIN_WHY if pick["kind"] == "you" and line["job"] != "plain" else
            catalog["needs"][line["need"]]["why"] if line["asked"] and line["need"] else job["why"]}


def finish(R, original, result, fresh=frozenset(), before=None):
    """Write the draft and the picks. `fresh` loses the lines they chose for while this run drew: those stay as they
    have them, and are not shown as drawn again."""
    doc, reel = R["doc"], R["reel"]
    if doc != original:
        doc, theirs = keep_theirs(reel, original, doc)
        lost = fresh & theirs
        for i, row in enumerate(result["beats"]):
            if row["beat_id"] not in lost:
                continue
            old = dict((before or {}).get(row["beat_id"]) or row, beat_id=row["beat_id"])
            old.pop("new", None)
            old.pop("mark_note", None)
            mark = read_note(doc["notes"].get(row["beat_id"]))[0]
            result["beats"][i] = dict(old, mark=mark) if mark else old
        if lost:
            fresh -= lost
            say("They chose for themselves while I drew, so this is as they have it: line "
                + ", ".join(str(i + 1) for i, row in enumerate(result["beats"]) if row["beat_id"] in lost) + ".")
        if lost and not fresh:   # nothing drawn is left, so their board and their Send stand as they are
            doc = mbm._read_json(reel / mbm.OUT_NAME, "beat map", "build the beat map again")
        else:
            beat_schema.validate_beat_map(doc, R["words"])
            (reel / mbm.OUT_NAME).write_bytes((json.dumps(doc, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    (reel / OUT).write_bytes((json.dumps(result, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    try:  # today's board offers a card only when this list has it
        scene_fill.write_catalog(reel, doc["beats"], R["words"], doc["fps"])
    except Exception:
        say("note: the board's card list couldn't be refreshed; the picks are fine.")


def check_stills(reel):
    """What code can judge on each line's still, and the stills for a fresh pair of eyes. Exit 3 when flagged."""
    reel = Path(reel).resolve()
    doc = mbm._read_json(reel / OUT, "picks file", "run auto_pick first")
    picks = doc["beats"]
    flagged = 0
    for n, row in enumerate(picks, 1):
        pick, problems = row["pick"], []
        scene = pick.get("scene") or {}
        texts = [t for t in (scene.get("slots") or {}).values() if t]
        if not (pick.get("preview") and whole_jpg(reel / pick["preview"])):
            problems.append("has no still")
        if pick.get("waiting"):
            problems.append("is waiting for a picture: " + pick["picture"]["what"])
        if scene.get("id") == "ring-point" and not {"x", "y", "size"} <= set(scene.get("params") or {}):
            problems.append('circles nothing: give its ring a spot, "params": {"x": ..., "y": ..., "size": ...}')
        # A card, or anything lying over you (it has a face box). A full picture's backdrop may run to the edges.
        if (pick.get("card_box") and (pick.get("kind") == "card" or pick.get("face_box"))
                and safe_zone_check.outside(pick["card_box"])):
            problems.append("has a card under Instagram's buttons")
        if pick.get("card_box") and pick.get("face_box") and placer.hits(pick["card_box"], pick["face_box"],
                                                                         placer.CAPTION_PAD):
            problems.append("has a graphic over your face")
        if sum(len(t.split()) for t in texts) > 12:
            problems.append("has too many words to read on a phone")
        if any(len(w) > 14 for t in texts for w in t.split()):
            problems.append("has a word too long to read small")
        flagged += bool(problems and not pick.get("waiting"))
        for problem in problems:
            say(f"Line {n} {problem}.")
    for message in balance(picks, doc.get("level", "medium")):
        say("balance: " + message)
    say("Stills to look over at full size:")
    for n, row in enumerate(picks, 1):
        if row["pick"].get("preview"):
            say(f"  line {n}{' (new)' if row.get('new') else ''}: {(reel / row['pick']['preview']).as_posix()}"
                f"  \"{row['line']}\"")
    return 3 if flagged else 0


def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="Pick what's on screen for every line, with a picture of each choice.")
    ap.add_argument("--reel-dir", required=True)
    ap.add_argument("--level", choices=LEVELS, default="medium")
    ap.add_argument("--no-pictures", action="store_true", help="picks only")
    ap.add_argument("--check", action="store_true", help="judge the stills already made and list them")
    a = ap.parse_args(argv)
    try:
        if a.check:
            return check_stills(a.reel_dir)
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
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared"))
    from heavy_job import working_run
    with working_run("Drawing your pictures"):
        sys.exit(main())
