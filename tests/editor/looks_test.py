"""The new looks' rules, without a browser: the face window, the captions under a card, and how picks are spread.

usage: python -X utf8 -I tests/editor/looks_test.py [<plugin dir>]
Prints PASS/FAIL per check; exit 0 = all passed. (The pictures and renders are auto_pick_test.py and scene_render.py.)
"""
import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "plugins" / "editor-superengine"
SCRIPTS = PLUGIN / "skills" / "reel-canvas-build" / "scripts"
for p in (PLUGIN / "skills" / "_shared", PLUGIN / "skills" / "_shared" / "checks", SCRIPTS, PLUGIN / "scripts",
          PLUGIN / "skills" / "reel-captions" / "scripts"):
    sys.path.insert(0, str(p))
import auto_pick  # noqa: E402
import compose  # noqa: E402
import placer  # noqa: E402
import scene_check  # noqa: E402

LOOKS = ("big-headline", "big-number", "point-cards", "versus", "search-box", "marker-words", "comment-box")
fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""), flush=True)
    if not ok:
        fails.append(name)


def run(name, test):
    try:
        test()
    except Exception as e:  # a missing piece is a failed check, not a crashed run
        ck(name, False, f"{type(e).__name__}: {e}")


def scenes():
    bad = [(s, p) for s in LOOKS for p in scene_check.scene_problems(PLUGIN / "scenes" / s)]
    ck("the seven new looks pass the scene check", not bad, bad[:3])


def window():
    # A head measured high on a wide shot, one measured low and one very close to the camera.
    for label, box in (("as filmed", [.09, .143, .86, .59]), ("low in frame", [.2, .3, .8, .72]),
                       ("very close", [.05, .08, .95, .7])):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "work").mkdir()
            (Path(tmp) / "work/anchors.json").write_text(json.dumps({"segments": [{"seg": 0, "samples": [
                {"f": 10, "x": (box[0] + box[2]) / 2, "y": box[1] + .07, "box": box}]}]}), encoding="utf-8")
            for stage in ("light", "dark"):
                beat = {"start_f": 0, "end_f": 90, "scene": {"id": "big-number", "params": {"stage": stage}}}
                lay = compose.layout(compose.window_name(beat, Path(tmp)), 1)
                x, y, w, h = lay["box"]
                t, r, b, l = [float(v) for v in re.findall(r"([\d.]+)px", lay["clip"])][:4]
                wx0, wy0, wx1, wy1 = x + l, y + t, x + w - r, y + h - b
                head = y + box[1] * h
                ck(f"{stage} window, {label}: the video is scaled evenly, never squeezed", abs(w / h - 9 / 16) < .002)
                ck(f"{stage} window, {label}: the video fills the window", min(t, r, b, l) >= 0 and w >= wx1 - wx0)
                ck(f"{stage} window, {label}: the top of the head is inside the window", wy0 + 20 <= head < wy1,
                   (wy0, head))
                face = x + (box[0] + box[2]) / 2 * w
                ck(f"{stage} window, {label}: the face is near the window's middle", abs(face - (wx0 + wx1) / 2) < 120,
                   face)
    ck("a card on your chest has no window", compose.window_name(
        {"start_f": 0, "end_f": 9, "scene": {"id": "big-number", "params": {}}}, None) is None)
    ck("a window beat is a face slot the renderer and caption placer both see",
       compose.world_face_slots([{"start_f": 0, "end_f": 30, "layout": "full",
                                  "scene": {"id": "versus", "params": {"stage": "dark"}}}])[0][2].startswith("window|"))


def captions():
    word = lambda i: {"w": i, "text": f"w{i}", "start_f": i * 10}  # noqa: E731
    chunk = lambda a, b: {"i": 0, "w0": a, "w1": b, "start_f": a * 10, "end_f": (b + 1) * 10,  # noqa: E731
                          "words": [word(i) for i in range(a, b + 1)], "text": ""}
    doc = {"chunks": [chunk(0, 1), chunk(2, 4), chunk(5, 6)], "declared_drops": []}
    beats = [{"id": "b", "start_f": 30, "end_f": 50, "speech_anchor": {"w0": 3, "w1": 4},
              "scene": {"id": "big-number", "params": {}}}]
    compose.quiet_captions(doc, beats)
    ck("a card that says the words keeps the captions off its line only",
       [(c["w0"], c["w1"]) for c in doc["chunks"]] == [(0, 1), (2, 2), (5, 6)]
       and [d["w"] for d in doc["declared_drops"]] == [3, 4], doc)
    ck("a caption running into that line ends where the card starts", doc["chunks"][1]["end_f"] == 30
       and doc["chunks"][1]["text"] == "w2", doc["chunks"][1])
    beats[0]["scene"]["params"]["quiet"] = False
    doc = {"chunks": [chunk(3, 4)], "declared_drops": []}
    compose.quiet_captions(doc, beats)
    ck("captions come back when the card is told to keep them", len(doc["chunks"]) == 1)
    shown()
    cuts()
    holes()


def holes():
    def quiet(w0, w1, start, doc):
        beat = {"id": "q", "start_f": start, "end_f": 90, "speech_anchor": {"w0": w0, "w1": w1},
                "scene": {"id": "big-number", "params": {}}}
        compose.quiet_captions(doc, [beat])
        return [c["text"] for c in doc["chunks"]], [d["w"] for d in doc["declared_drops"]]

    doc, _ = said("five new")
    doc["chunks"][0]["words"][0]["start_f"] = 10  # tied word times: the kept word starts as the card does
    try:
        got = quiet(1, 1, 10, doc)
    except ValueError as error:
        got = str(error)
    ck("a kept word that starts as the card does never crashes the captions", got == (["five"], [1]), got)
    doc, _ = said("we fix it")
    got = quiet(1, 1, 10, doc)
    ck("a card's word in the middle of a caption never leaves a hole", got == (["we fix it"], []), got)


def said(*groups):
    """Caption chunks of real words, ten frames each."""
    n, chunks = 0, []
    for group in groups:
        entries = [{"w": n + i, "text": t, "start_f": (n + i) * 10} for i, t in enumerate(group.split())]
        chunks.append({"i": len(chunks), "w0": n, "w1": n + len(entries) - 1, "start_f": n * 10,
                       "end_f": (n + len(entries)) * 10, "words": entries, "text": group})
        n += len(entries)
    return {"chunks": chunks, "declared_drops": []}, n


def shown():
    def run(word, t1, *groups, **params):
        doc, n = said(*groups)
        beat = {"id": "b", "start_f": 0, "end_f": n * 10, "speech_anchor": {"w0": 0, "w1": n - 1},
                "scene": {"id": "stamp", "slots": {"word": word}, "params": {"t1": t1, **params}}}
        compose.quiet_captions(doc, [beat], rate=30)
        return [c["text"] for c in doc["chunks"]], [d["w"] for d in doc["declared_drops"]]

    got = run("Chatbot", 0.6, "That's a chatbot,")
    ck("the word a graphic shows is not said again in the caption", got == (["That's a"], [2]), got)
    got = run("Break down", 0, "let's break down", "what it does")
    ck("two shown words go together", got == (["let's", "what it does"], [1, 2]), got)
    got = run("I don't know", 0, "I don't know.")
    ck("a caption the graphic says in full stays off", got == ([], [0, 1, 2]), got)
    got = run("Fired", 0, "I fired my")
    ck("a shown word in the middle of a caption stays, so no sentence gets a hole", got == (["I fired my"], []), got)
    got = run("Once", 2.0, "do it once,")
    ck("a word said before the graphic shows it keeps its caption", got == (["do it once,"], []), got)
    got = run("Once", 0, "do it once,", quiet=False)
    ck("captions stay when the graphic is told to keep them", got == (["do it once,"], []), got)
    got = run("Not this", 0, "and pasting crap.")
    ck("words the graphic doesn't show keep their caption", got == (["and pasting crap."], []), got)


def cuts():
    beats = [{"id": "a", "start_f": 0, "end_f": 50}, {"id": "b", "start_f": 50, "end_f": 200}]
    top, low = (60, 225, 960, 360), (60, 1335, 960, 1470)
    where = lambda a, b: top if b < 50 else low  # one box for both sides has to be the low one  # noqa: E731

    def run(start, end, words):
        chunk = {"i": 0, "w0": 0, "w1": len(words) - 1, "start_f": start, "end_f": end, "text": "told it to",
                 "words": [{"w": i, "text": "x", "start_f": f} for i, f in enumerate(words)]}
        doc = {"chunks": [chunk]}
        bands = compose.place_captions(doc, beats, 30, where)
        ck("every placed caption is reported", len(bands) == len(doc["chunks"]))
        return [(c["start_f"], c["end_f"], c["box"][1], bool(c.get("held"))) for c in doc["chunks"]]

    got = run(42, 52, [42, 45, 47])
    ck("a caption's short tail past a cut ends on the cut and keeps its place", got == [(42, 50, 225, False)], got)
    got = run(42, 52, [42, 45, 50])
    ck("a last word said right on the cut doesn't make the caption jump for two frames",
       got == [(42, 50, 225, False)], got)
    got = run(42, 80, [42, 45, 47])
    ck("a caption held well past a cut changes place exactly on the cut",
       got == [(42, 50, 225, False), (50, 80, 1335, True)], got)
    held_passes()
    got = run(48, 70, [48, 55, 60])
    ck("a caption starting just before a cut starts on it", got == [(50, 70, 1335, False)], got)
    got = run(60, 80, [60, 65, 70])
    ck("a caption inside one line is left alone", got == [(60, 80, 1335, False)], got)


def held_passes():
    """The caption check accepts the second half of a caption held over a cut."""
    import caption_check
    doc, n = said("told it to")
    compose.place_captions(doc, [{"start_f": 0}, {"start_f": 15}], 30, lambda a, b: (60, 225 + a, 960, 360 + a))
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "work"
        work.mkdir()
        dump = lambda name, value: (work / name).write_text(json.dumps(value), encoding="utf-8")  # noqa: E731
        dump("captions.json", doc)
        dump("edit_map.cut.json", {"words": [{"word": w, "start": i / 3} for i, w in enumerate("told it to".split())]})
        dump("cuts.json", {"fps": 30, "segments": [{"out_out_f": 30}]})
        rows = caption_check.run({"reel_dir": tmp})
    ck("the second half of a held caption passes the caption check", len(doc["chunks"]) == 2 and not rows,
       (doc["chunks"], rows))
    sys.path.insert(0, str(PLUGIN / "skills" / "pro-editor-handoff" / "scripts"))
    import export_edit
    from fractions import Fraction
    export_edit.reel_rate = lambda reel: Fraction(30)  # no video here
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "work").mkdir()
        (Path(tmp) / "work/captions.json").write_text(json.dumps(doc), encoding="utf-8")
        export_edit.write_srt(Path(tmp), Path(tmp) / "c.srt")
        srt = (Path(tmp) / "c.srt").read_text(encoding="utf-8")
    ck("the editable captions file lists a held caption's words once", srt.count("told it to") == 1
       and "00:00:00,000 --> 00:00:01,000" in srt, srt)
    import captions
    plan = {"style": {"style": "clean", "accent": "#ff0000", "mark_look": "marker"}, "notes": [], "chunks": [
        {"i": 0, "start_f": 0, "end_f": 15, "text": "a b", "words": [
            {"w": 0, "text": "a", "start_f": 0, "mark": None, "punch": False},
            {"w": 1, "text": "b", "start_f": 20, "mark": "yellow", "punch": False}]}]}
    _, _, tl = captions.layer(plan, [(100, 1200, 900, 1400)], 1, str)
    bad = [row for row in tl if re.search(r"duration: (-|0[,}])", row)]
    ck("a marker on a word said after the cut gets no backwards swipe", not bad, bad)


def title():
    from fractions import Fraction

    def moved(head):
        ctx = {"track": {"total_f": 90, "keys": [{"f": 0}], "tweens": []}, "segments": [(0, 90)], "boxes": {0: head},
               "median_box": head, "layouts": {"full": (0, 0, 1080, 1920)}, "fps": Fraction(30), "stills": [],
               "notes": []}
        hook = dict(text="Your website is quietly losing you customers.", start_f=0, end_f=60)
        compose.clear_plain_hooks([hook], ctx)
        moved.hook = hook
        return hook.get("box"), placer.face_band(head)

    box, band = moved((100, 250, 950, 1160))
    ck("a title across the face goes below the chin, with the usual gap, above the buttons",
       box and box[1] >= band[3] + placer.UNDER_HEAD_GAP - 1 and box[3] <= placer.SAFE[3], (box, band))
    box, band = moved((100, 250, 950, 1160))
    ck("a moved title sits where captions sit (the lowest safe spot) when that is clear of the face",
       box and 0 <= placer.SAFE[3] - box[3] <= 10 and box[1] >= band[3], (box, band))
    ck("a moved title is marked for its bolder, backed look", moved.hook.get("moved") is True, moved.hook)
    box, _ = moved((300, 700, 780, 1300))
    ck("a title already clear of the face stays where it is", box is None, box)
    ck("and keeps its old look", "moved" not in moved.hook, moved.hook)
    box, band = moved((0, 200, 1080, 1600))
    ck("a tight shot with no full gap puts it at the bottom of the safe zone, under the chin",
       box and 0 <= placer.SAFE[3] - box[3] <= 10 and box[1] >= band[1] + .8 * (band[3] - band[1]), (box, band))
    box, band = moved((100, 300, 980, 1700))
    ck("on a tight shot with no room below, it goes above the face",
       box and box[1] >= placer.SAFE[1] and box[3] <= band[1], (box, band))
    box, _ = moved((0, 200, 1080, 1900))
    ck("with no room anywhere the title stays in its usual place", box is None, box)


def board_list():
    import scene_fill
    words = "Three things: slow pages, no prices, no photos.".split()
    beat = {"id": "b_001", "start_f": 0, "end_f": 135, "value": None, "scene": None,
            "speech_anchor": {"w0": 0, "w1": len(words) - 1}}
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp)
        (reel / "work").mkdir()
        bare = [s for s in LOOKS if scene_fill.suggest(s, beat, words, 30, reel=reel) is not None]
        ck("the board's card list never fills a new look from the line's words in order", not bare, bare)
        fill = lambda stage, dy: {"id": "point-cards", "slots": {"title": "", "item1": "Slow pages",  # noqa: E731
                                                                 "item2": "No prices", "item3": ""},
                                  "params": dict({"dy": dy}, **({"stage": stage} if stage else {}))}
        (reel / "work/auto-pick.json").write_text(json.dumps({"beats": [{
            "beat_id": "b_001", "line": " ".join(words), "pick": {"scene": None}, "alts": [{"scene": fill("dark", 0)}],
            "more": [{"scene": fill(None, 52)}]}]}), encoding="utf-8")
        got = scene_fill.suggest("point-cards", beat, words, 30, reel=reel)
        ck("it offers Claude's own fill, with the card placed below the face", got == fill(None, 52), got)
        ck("a card the line already holds is never flagged as not fitting", scene_fill.suggest(
            "point-cards", dict(beat, scene=fill("light", 0)), words, 30, reel=reel) == fill("light", 0))


def marks():
    ck("a line that counts its things gets numbered cards", bool(auto_pick.COUNTS.search("Three things"))
       and bool(auto_pick.COUNTS.search("2 quick wins")) and not auto_pick.COUNTS.search("Slow pages, no prices")
       and not auto_pick.COUNTS.search("I checked 40 local business sites"))
    badges = auto_pick.CAMERA_MARKS
    ck("a camera choice carries a plain label, not marks that look like part of the video",
       "Zooms in slowly" in badges["push"] and "Jumps closer" in badges["word_punch"]
       and "evenodd" not in badges["push"])


def picks():
    catalog = json.loads((SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"))
    options = {o["id"]: o for o in catalog["options"]}
    def said(text, fill="versus", card=None):
        """The words a crossed-out pair or a paper card would show on this line, else None."""
        line = {"text": text, "tokens": text.split(), "marks": {}, "card": card, "word": "", "w0": 0}
        got = auto_pick._fill({"items": [{}] * len(line["tokens"])}, {"scene": fill, "fill": fill}, line, {})
        return got and got[0]["slots"]
    no_form = "Show a price, not a form."
    ck("a pair Claude wrote is taken when the line rejects one of the two",
       said(no_form, card=["a form", "a price"]) == {"no": "a form", "yes": "a price"}
       and not auto_pick.joined(no_form, "a form", "a price"), said(no_form, card=["a form", "a price"]))
    ck("a pair the line puts together is refused",
       auto_pick.joined("You get to mix work and personal accounts.", "work", "personal")
       and auto_pick.joined("Both your email, your calendar.", "email", "calendar"))
    ck("the rules never invent a pair", said("People don't read your page, they scan it.") is None
       and said(no_form) is None)
    line = {"id": "b", "text": "x", "job": "emphasis", "job_source": "claude", "asked": False, "need": None}
    why = auto_pick.record(line, catalog, False, {"kind": "you"}, [])["why"]
    ck("a line left plain is not explained as if it had a graphic", why == auto_pick.PLAIN_WHY, why)
    ck("a line with a graphic keeps its job's reason", auto_pick.record(line, catalog, False, {"kind": "card"}, [])["why"]
       == catalog["jobs"]["emphasis"]["why"])
    key = auto_pick._keyword
    ck("'drop WORD in the comments' asks for that word, as 'comment WORD' does",
       [key("Drop fix in the comments, and I'll send it."), key("Type GUIDE below."), key("Comment the word recipe and go."),
        key("Comment GUIDE and I will send it.")] == ["FIX", "GUIDE", "RECIPE", "GUIDE"],
       [key("Drop fix in the comments, and I'll send it."), key("Comment the word recipe and go.")])
    filler = "And they say, I prompt it for chicken recipes, gift ideas, all that kind of stuff."
    big = said(filler, fill="words")
    ck("filler is never put up in big words", big is None, big)
    ck("asking for thoughts is not a word to comment", [key("Drop it in the comments."), key("Leave your thoughts below."),
       key("Tell me in the comments what you think.")] == [None, None, None])
    ck("that line is read as a call to act", auto_pick._rule_job(3, {"text": "Drop fix in the comments.", "marks": {}}) == "cta")

    jobs = ["hook", "number", "plain", "list", "contrast", "question", "emphasis", "number", "show", "emphasis",
            "emphasis", "cta"]
    lines = [{"id": f"b{i}", "job": j, "text": "30 percent" if j == "number" else "x"} for i, j in enumerate(jobs)]
    safe = {}
    for line in lines:
        order = dict.fromkeys(catalog["jobs"][line["job"]]["prefer"] + catalog["fallbacks"])
        safe[line["id"]] = {i: options[i] for i in order if not options[i].get("offer_only")}
    got = auto_pick.choose(lines, safe, {}, catalog, "medium", set())
    ids = [got[line["id"]] for line in lines]
    looks = [options[i].get("look", i) for i in ids]
    graphic = [i for i in ids if options[i]["kind"] in auto_pick.GRAPHIC]
    ck("the first line gets a headline", looks[0] == "headline", ids)
    ck("the list, both numbers and the call to action are never left plain",
       looks[3] == "points" and looks[1] == looks[7] == "number" and looks[11] == "comment", ids)
    ck("graphics on 5 or 6 of 12 lines at medium", len(graphic) in (5, 6), ids)
    ck("no look twice in a row", not [i for i in range(1, 12) if looks[i] == looks[i - 1]], looks)
    ck("cards and full screens are both used", {options[i].get("params", {}).get("stage", "chest")
                                                for i in graphic} >= {"chest", "light"}, ids)
    alts = auto_pick.alternatives({i: o for i, o in safe["b1"].items()}, got["b1"])
    ck("three other choices that look different", len(alts) == 3 and len(
        {(options[a].get("look", a), options[a].get("params", {}).get("stage")) for a in alts}) == 3, alts)


for name, test in (("scenes", scenes), ("window", window), ("captions", captions), ("title", title), ("board list", board_list), ("marks", marks), ("picks", picks)):
    run(name, test)
print(f"{len(fails)} failed")
sys.exit(1 if fails else 0)
