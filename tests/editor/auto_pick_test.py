"""Heavy: Claude's pick for every line of a made-up 12-line reel, with a preview picture for each.

usage: python -X utf8 -I tests/editor/auto_pick_test.py <out_dir> <take.mp4> [--sheet <png>]
The full run's four parts draw their own reels, so they run side by side (one to three at once, by free memory),
each in <out_dir>/<part>.
Requires EDITOR_SE_HOME (ffmpeg, node, chrome, hyperframes' puppeteer). <take.mp4> is a 1080x1920 30 fps talking
head of 45 s. The face step's answer is kept in <out_dir>/anchors-<cut>.json, so each cut pays for it once.
--sheet also saves the contact sheet (every line: the pick and three others, with the words).
Prints PASS/FAIL per check; exit 0 = all passed.
"""
import argparse
import concurrent.futures
import contextlib
import copy
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "plugins" / "editor-superengine"
SCRIPTS = PLUGIN / "skills" / "reel-canvas-build" / "scripts"
for p in (PLUGIN / "skills" / "_shared", PLUGIN / "skills" / "_shared" / "checks", SCRIPTS):
    sys.path.insert(0, str(p))
import runtime as rt  # noqa: E402
import beat_schema  # noqa: E402

# (words, mark position -> kind) for twelve lines of a made-up small-business reel, and seconds per line (45 s).
LINES = [
    ("Your website is quietly losing you customers.", {4: "key"}, 3.5),
    ("I checked 40 local business sites last month.", {2: "num"}, 3.5),
    ("Most of them had the same problem.", {}, 3.0),
    ("Three things: slow pages, no prices, no photos.", {3: "key"}, 4.5),
    ("People don't read your page, they scan it.", {6: "emph"}, 3.5),
    ("So what do they look for first?", {}, 3.0),
    ("Your price and your phone number.", {1: "key"}, 3.0),
    ("One bakery added prices and calls went up 30 percent.", {9: "num"}, 4.5),
    ("Look at this booking page I built.", {3: "key"}, 4.0),
    ("It takes one afternoon to fix.", {3: "emph"}, 3.5),
    ("Do it before your busy season starts.", {4: "emph"}, 4.0),
    ("Comment GUIDE and I will send you my checklist.", {1: "cta"}, 5.0),
]
# What Claude would write in work/line-jobs.json for those lines (some get no card wording, two get no entry at all,
# so the plain rules are exercised too).
JOBS = {"b_001": {"job": "hook", "card": "Your website is losing you customers"}, "b_002": "number", "b_003": {"job": "plain", "card": "the same problem"},
        "b_004": {"job": "list", "card": ["Slow pages", "No prices", "No photos"]},
        "b_005": {"job": "contrast", "card": "they scan it"}, "b_006": "question",
        "b_007": {"job": "emphasis", "card": "price and phone number"},
        "b_008": {"job": "number", "card": "calls went up"}, "b_009": {"job": "show", "card": "booking page"},
        "b_010": "emphasis", "b_012": {"job": "cta"}}
fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""), flush=True)
    if not ok:
        fails.append(name)
    return ok


def ff(*args):
    subprocess.run([rt.tool("ffmpeg"), "-v", "error", "-y", *map(str, args)], check=True)


def py(script, *args):
    p = subprocess.run([sys.executable, "-X", "utf8", "-I", str(script), *map(str, args)],
                       capture_output=True, text=True, encoding="utf-8", timeout=900)
    return p.returncode, p.stdout + p.stderr


def make_reel(out, name, take, jobs=True, lines=None):
    """A fresh 12-line reel. jobs=False: no line-jobs file, so the plain rules decide."""
    reel = out / "videos" / name
    shutil.rmtree(reel, ignore_errors=True)
    (reel / "work" / "renders").mkdir(parents=True)
    os.link(take, reel / "work" / "renders" / "master-100x.mp4")
    words, segs, beats, marks, start = [], [], [], [], 0
    for text, line_marks, seconds in lines or LINES:
        frames, tokens = round(seconds * 30), text.split()
        step = (seconds - 0.3) / len(tokens)
        w0 = len(words)
        for i, token in enumerate(tokens):
            t = start / 30 + 0.1 + i * step
            words.append({"id": f"w_{len(words):04d}", "word": token, "start": round(t, 3),
                          "end": round(t + step * 0.9, 3)})
        marks += [{"w": w0 + i, "mark": m} for i, m in sorted(line_marks.items())]
        segs.append({"src_in_f": start, "src_out_f": start + frames, "out_in_f": start, "out_out_f": start + frames})
        beats.append({"w0": w0, "w1": len(words) - 1, "layout": "full"})
        start += frames
    dump = lambda rel, obj: (reel / rel).write_text(json.dumps(obj), encoding="utf-8")  # noqa: E731
    dump("work/edit_map.cut.json", {"words": words})
    dump("work/cuts.json", {"fps": 30, "speed": 1.0, "segments": segs})
    dump("plan.json", {"beats": beats, "word_marks": marks})
    code, said = py(SCRIPTS / "make_beat_map.py", "--reel-dir", reel, "--plan", reel / "plan.json")
    assert code == 0, said
    # One clip the user added: a plain made-up booking page.
    (reel / "broll" / "ingested").mkdir(parents=True)
    clip = reel / "broll" / "ingested" / "booking-page.mp4"
    boxes = ",".join(f"drawbox=x={x}:y={y}:w={w}:h={h}:color={c}:t=fill" for x, y, w, h, c in (
        (90, 160, 900, 150, "0x1f4d3a"), (90, 400, 900, 420, "0xc9b79c"), (90, 900, 420, 120, "0xdddddd"),
        (570, 900, 420, 120, "0xdddddd"), (90, 1080, 420, 120, "0xdddddd"), (90, 1500, 900, 180, "0xd9582b")))
    ff("-f", "lavfi", "-i", "color=c=0xf6f1e7:s=1080x1920:r=30:d=6", "-vf", boxes, "-pix_fmt", "yuv420p", clip)
    import footage_check
    footage_check.add(reel, clip, role="broll", origin="own", licence="own")
    if jobs:
        dump("work/line-jobs.json", JOBS)
    cache = face_cache(reel)
    if cache.is_file():
        shutil.copy2(cache, reel / "work" / "anchors.json")
    return reel


def face_cache(reel):
    """Face positions belong to one cut: only a reel cut at the same places may reuse them."""
    segs = json.loads((reel / "work" / "cuts.json").read_text(encoding="utf-8"))["segments"]
    key = hashlib.sha1(json.dumps(segs).encode("utf-8")).hexdigest()[:10]
    return reel.parent.parent / f"anchors-{key}.json"  # <out_dir>/videos/<reel>


def pick(reel, *args):
    t0 = time.perf_counter()
    code, said = py(SCRIPTS / "auto_pick.py", "--reel-dir", reel, *args)
    took = time.perf_counter() - t0
    anchors = reel / "work" / "anchors.json"
    if anchors.is_file() and not face_cache(reel).is_file():
        shutil.copy2(anchors, face_cache(reel))
    path = reel / "work" / "auto-pick.json"
    result = json.loads(path.read_text(encoding="utf-8")) if code == 0 and path.is_file() else None
    return code, said, result, took


def read(reel, rel="beat-map.state.json"):
    return json.loads((reel / rel).read_text(encoding="utf-8"))


def choices(result):
    return [(b["beat_id"], b["pick"]["option"], [a["option"] for a in b["alts"]]) for b in result["beats"]]


def renderable(reel):
    """The applied picks pass compose's own pre-render checks (no render), and no card offered over the speaker
    reaches their eyes or mouth, read the way the render's face check reads it (the whole line, zooms included)."""
    code = ("import json,sys\n"
            f"sys.path[:0]={[str(PLUGIN / 'skills' / '_shared'), str(PLUGIN / 'skills' / '_shared' / 'checks'), str(SCRIPTS)]!r}\n"
            "from pathlib import Path\nimport shutil, compose, styles\n"
            f"reel=Path({str(reel)!r})\n"
            "shutil.copy2(reel/'beat-map.state.json', reel/compose.SEND)\n"
            "try:\n"
            "    inp=compose.load_inputs(reel); inp['style_reel']=reel; compose.probe_inputs(inp)\n"
            "    track=styles.plan(reel, fps=inp['fps'], remember_choices=False); inp['track']=track\n"
            "    compose.plan(inp, None, track['spans'])\n"
            "    import copy, json, placer, beat_schema\n"
            "    state=json.loads((reel/compose.SEND).read_text(encoding='utf-8'))\n"
            "    rows=json.loads((reel/'work/auto-pick.json').read_text(encoding='utf-8'))['beats']\n"
            "    for i, row in enumerate(rows):\n"
            "        for o in [row['pick'], *row['alts'], *row['more']]:\n"
            "            if o['kind']!='card' or not o['card_box']: continue\n"
            "            doc=copy.deepcopy(state); b=doc['beats'][i]\n"
            "            b.update({k: o[k] for k in beat_schema.PICK_KEYS})\n"
            "            push=((doc.get('edit_style') or {}).get('moves') or {}).get('push')\n"
            "            own=(row['pick'].get('camera') or {}).get('segments', [])\n"
            "            if push:\n"
            "                push['segments']=[n for n in push['segments'] if n not in own]\n"
            "                if not push['segments']: del doc['edit_style']['moves']['push']\n"
            "            (reel/compose.SEND).write_text(json.dumps(doc), encoding='utf-8')\n"
            "            t=styles.plan(reel, fps=inp['fps'], remember_choices=False)\n"
            "            face=placer.load_ctx(reel, track=t, send=doc)\n"
            "            band=placer.face_band(placer.visible_head_box_at(face, b['start_f'], b['end_f']-1))\n"
            "            if placer.hits(o['card_box'], band, placer.CAPTION_PAD):\n"
            "                print('card over the face:', row['beat_id'], o['option']); sys.exit(1)\n"
            "except (compose.Stop, styles.Stop) as e:\n"
            "    print('\\n'.join(map(str, e.lines))); sys.exit(1)\n"
            "finally:\n"
            "    (reel/compose.SEND).unlink()\n")
    p = subprocess.run([sys.executable, "-X", "utf8", "-I", "-c", code], capture_output=True, text=True,
                       encoding="utf-8", timeout=300)
    return p.returncode == 0, (p.stdout + p.stderr)[-600:]


def check_picks(label, reel, result):
    options = {o["id"]: o for o in json.loads(
        (SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"))["options"]}
    beats = result["beats"]
    ck(f"{label}: a pick for every one of the 12 lines", len(beats) == 12, len(beats))
    bad = [b["beat_id"] for b, (text, _, _) in zip(beats, LINES) if not any(c.isdigit() for c in text)
           and any(options[o["option"]].get("fill") == "number" for o in [b["pick"], *b["alts"]])]
    ck(f"{label}: no number card where no number is said", not bad, bad)
    ids = [b["pick"]["option"] for b in beats]
    rest = {"just-me"} if result["reel"]["edit_style"]["style"] == "layout-switch" else set()
    twice = [i + 1 for i in range(1, len(ids)) if ids[i] == ids[i - 1] and ids[i] not in rest]
    ck(f"{label}: no option twice in a row", not twice, (twice, ids))
    looks = [options[i].get("look", i) for i in ids]
    same = [i + 1 for i in range(1, len(looks)) if looks[i] == looks[i - 1] and looks[i] not in rest]
    ck(f"{label}: no look twice in a row", not same, (same, ids))
    graphics = [i for i in ids if options[i]["kind"] in ("card", "layout")]
    ck(f"{label}: graphics on 5 of the 12 lines, about 40%, and their own clip too",
       len(graphics) == 5 and "your-clip" in ids, ids)
    ck(f"{label}: a headline opens, and the list, numbers and call to action are never plain",
       [looks[i] for i in (0, 1, 3, 7, 11)] == ["headline", "number", "points", "number", "comment"], ids)
    ck(f"{label}: Claude never picks a jump on one word by itself", "snap-closer" not in ids, ids)
    first = beats[0]
    ck(f"{label}: the first line's choices all read at frame 0",
       all(options[o["option"]].get("opens") for o in [first["pick"], *first["alts"]]), first["pick"]["option"])
    shown = [o for b in beats for o in [b["pick"], *b["alts"]]]
    over_you = [o for o in shown if o["kind"] == "card" and o["scene"]]
    loose = [(o["option"], o["card_box"], o.get("span")) for o in over_you
             if not (o.get("span") and o["span"][0] - 1 <= o["card_box"][1] and o["card_box"][3] <= o["span"][1] + 1)]
    ck(f"{label}: every card over you says how far up and down it may go", over_you and not loose, loose)
    missing = [o["option"] for o in shown if not (o["preview"] and (reel / o["preview"]).is_file())]
    ck(f"{label}: every choice has its picture", not missing, missing)
    # A line with no words from Claude has no word looks to offer, so it may have only two others.
    ck(f"{label}: every line offers other choices, three where Claude gave it words",
       all(len(b["alts"]) == 3 if "card" in (JOBS.get(b["beat_id"]) if isinstance(JOBS.get(b["beat_id"]), dict) else {})
           else 2 <= len(b["alts"]) <= 3 for b in beats), [len(b["alts"]) for b in beats])
    extra = [m for b in beats for m in b["more"]]
    ck(f"{label}: everything else that fits is listed, without a picture or a problem",
       extra and all(m["preview"] is None and m["problem"] is None for m in extra)
       and all(len({o["option"] for o in [b["pick"], *b["alts"], *b["more"]]}) ==
               1 + len(b["alts"]) + len(b["more"]) for b in beats), len(extra))
    missing_box = [o["option"] for o in shown + extra if o["kind"] == "card" and not o["card_box"]]
    ck(f"{label}: every card over you was measured", not missing_box, missing_box)
    import safe_zone_check
    ck(f"{label}: no card under Instagram's buttons",
       not [o for o in shown if o.get("card_box") and safe_zone_check.outside(o["card_box"])])
    doc = read(reel)
    ck(f"{label}: the beat map still passes its own check",
       not beat_schema.beat_map_problems(doc, beat_schema.load_words(reel / "work/edit_map.cut.json")))
    ok, detail = renderable(reel)
    ck(f"{label}: the picks pass the renderer's checks", ok, detail)


def ghost_slots(out, reel):
    """A point card's dashed empty place: there before the card lands, gone once the card sits on it."""
    import compose
    import auto_pick
    from fractions import Fraction
    work = out / "ghost"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir()
    slots = {"title": "", "item1": "Slow pages", "item2": "No prices", "item3": ""}
    beat = {"id": "b_001", "start_f": 30, "end_f": 150, "layout": "full",
            "scene": {"id": "point-cards", "slots": slots, "params": {"stage": "light", "t1": 0.5, "t2": 1.5}}}
    proj = work / "proj"
    compose.scene_project(proj, beat, Fraction(30), reel)
    page = (proj / "index.html").read_text(encoding="utf-8")
    (proj / "bare.html").write_bytes(page.replace('<i class="ghost plate"></i>', "").encode("utf-8"))
    variables = {**slots, "stage": "light", "t1": 0.5, "t2": 1.5, "badge": "bar", "accent": "#2457F5",
                 "font": "Inter", "dy": 0}
    jobs = [{"html": str(proj / f"{name}.html"), "sid": "point-cards", "seconds": seconds, "variables": variables,
             "out": str(work / f"{name}-{seconds}.png")} for name in ("index", "bare") for seconds in (0.0, 3.5)]
    made = auto_pick.snap({"tmp": work}, jobs, None)
    if not ck("the point cards draw", len(made) == 4):
        return
    same = lambda s: (work / f"index-{s}.png").read_bytes() == (work / f"bare-{s}.png").read_bytes()  # noqa: E731
    ck("an empty place shows before its card lands", not same(0.0))
    ck("no dashed outline is left behind a card that has landed", same(3.5))


# ---- planning: needs, Claude's own ideas, the user's pictures, marks -------------------------------------------
PLANNED = {
    "b_001": {"job": "hook", "card": "Your website is losing you customers"},
    "b_002": {"graphic": "split-reveal", "files": ["ai-old.png", "ai-new.png"]},  # AI pictures behind a number
    "b_003": {"job": "plain", "graphic": "big-word", "you": "front", "word": "problem"},  # a cutout idea
    "b_004": {"job": "list", "card": ["Slow pages", "No prices", "No photos"]},
    # No screenshot yet: Claude names the one it asked for, so their booking clip isn't used in its place.
    "b_005": {"need": "screen", "graphic": "phone-demo", "word": "scan", "picture": "a screenshot of your page on a phone",
              "files": ["page-screenshot.png"]},
    "b_006": {"graphic": "glow-word", "you": "hidden", "word": "first"},
    "b_007": {"graphic": "split-reveal", "files": ["kitchen-before.png", "kitchen-after.png"]},
    "b_008": {"job": "number", "graphic": "rising-bars", "slots": {"number": "99"}},  # a number nobody said
    "b_009": {"graphic": "no-such-graphic"},  # not in this editor
    "b_010": {"graphic": "clip-box"},  # their picture alone, by the look's own name
    "b_011": {"graphic": "split-reveal", "picture": "the kitchen before and after", "files": []},  # none of theirs fits
    "b_012": {"job": "cta"},
}
FAMILY = {"card": "over", "layout": "full", "clip": "footage", "you": "you", "camera": "you"}
CUTOUT = ("front", "box", "below")


def picture(reel, rel, colour, origin="own"):
    import footage_check
    path = reel / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    ff("-f", "lavfi", "-i", f"color=c={colour}:s=720x900", "-frames:v", "1", path)
    footage_check.add(reel, path, role="broll", origin=origin, licence=origin,
                      job_id="job-1" if origin == "ai" else None)


def planning(out, take):
    import compose
    if not (hasattr(compose, "you_shown") and (PLUGIN / "scenes" / "split-reveal").is_dir()):
        print("SKIP planning: it needs the engine's \"you\" and the new graphics in this tree")
        return

    def run(reel, *args):
        code, said = py(SCRIPTS / "auto_pick.py", "--reel-dir", reel, *args)
        path = reel / "work" / "auto-pick.json"
        return code, said, json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None

    def reel_of(name):
        reel = make_reel(out, name, take)
        (reel / "work" / "line-jobs.json").write_text(json.dumps(PLANNED), encoding="utf-8")
        picture(reel, "broll/kitchen-before.png", "0x7a5c43")
        picture(reel, "broll/kitchen-after.png", "0xe8ddc8")
        picture(reel, "photos/ai-old.png", "0x553355", "ai")
        picture(reel, "photos/ai-new.png", "0x335555", "ai")
        return reel

    ai = reel_of("planned-ai")
    (ai / "work" / "probe.json").write_text(json.dumps({"input": "work/renders/master-100x.mp4"}), encoding="utf-8")
    still = out / "brain-search.png"
    ff("-f", "lavfi", "-i", "color=c=0x6a4a8a:s=1080x1920", "-frames:v", "1", still)
    (out / "request.json").write_text("{}", encoding="utf-8")
    code, said = py(PLUGIN / "skills" / "reel-broll" / "scripts" / "broll_ingest.py", ai, "--ai", still,
                    "--job-id", "job-7", "--request", out / "request.json")
    (ai / "work" / "line-jobs.json").write_text(json.dumps({
        "b_003": {"graphic": "split-reveal", "files": ["ai-old.png", "ai-new.png"]},
        "b_005": {"need": "screen", "graphic": "phone-demo", "word": "scan", "files": ["brain-search.png"]},
        "b_006": {"graphic": "glow-word", "you": "hidden", "back": "picture", "word": "first",
                  "picture": "a brain on a search bar", "files": ["brain-search.png"]},
        "b_007": {"graphic": "glow-word", "you": "front", "back": "picture", "word": "price", "focus": "middle",
                  "files": ["brain-search.png"]},
        "b_010": {"graphic": "glow-word", "you": "front", "back": "picture", "word": "afternoon",
                  "picture": "an empty hammock at noon"},
        "b_002": {"graphic": "cutaway", "back": "picture", "word": "sites", "picture": "40 shop windows", "files": []}}), encoding="utf-8")
    code2, said2, got = run(ai, "--no-pictures")
    rows = {r["beat_id"]: r for r in (got or {}).get("beats", [])}
    ck("an AI still is found by the name it was saved under, behind you and in a picture box",
       code == 0 and code2 == 0 and rows["b_006"]["pick"]["broll"] and rows["b_006"]["pick"]["broll"]["src"].startswith("broll/ingested/ai-")
       and (rows["b_005"]["pick"]["scene"] or {}).get("params", {}).get("screen", "").startswith("broll/ingested/ai-"),
       (said[-300:], said2[-900:], rows.get("b_006", {}).get("pick")))
    seven = [o for o in [rows["b_007"]["pick"], *rows["b_007"]["alts"], *rows["b_007"]["more"]]
             if o["option"].startswith("idea-")]
    ck("where Claude says the subject sits goes with the picture behind you",
       seven and (seven[0]["broll"] or {}).get("focus") == "middle", rows["b_007"])
    ck("the missing pictures are listed before anything is drawn, with the ones only the user can supply",
       "an empty hammock at noon" in said2 and "40 shop windows" in said2 and "film or add" in said2, said2[-900:])
    three = rows.get("b_003", {})
    ck("AI pictures never make a before and after: the user's own two are asked for",
       three["pick"].get("waiting") and "A before and after has to be your real photos" in said2
       and three["picture"].get("real") == "A before and after has to be your real photos"
       and not [o for o in [three["pick"], *three["alts"], *three["more"]] if "ai-" in json.dumps(o["scene"])],
       (said2[-900:], three.get("pick")))

    reel = reel_of("planned")
    code, said, result = run(reel)
    print(said)
    if not ck("planning: auto_pick runs with needs and ideas", code == 0 and result is not None, said[-1500:]):
        return
    rows = {r["beat_id"]: r for r in result["beats"]}
    beats = {b["id"]: b for b in read(reel)["beats"]}
    every = lambda r: [r["pick"], *r["alts"], *r["more"]]  # noqa: E731
    ck("a need Claude wrote is on its line", rows["b_005"].get("need") == "screen")
    ck("the rules give a sensible need when Claude wrote none", rows["b_009"].get("need") == "screen", rows["b_009"])
    seven = rows["b_007"]["pick"]
    ck("Claude's own idea is the pick, with the user's two pictures",
       seven["scene"] and seven["scene"]["id"] == "split-reveal" and seven.get("you") == "hidden"
       and seven["scene"]["params"].get("before") == "broll/kitchen-before.png"
       and seven["scene"]["params"].get("after") == "broll/kitchen-after.png"
       and rows["b_007"]["picture"]["have"] is True and beats["b_007"].get("you") == "hidden", (seven, beats["b_007"]))
    five = rows["b_005"]["pick"]
    ck("a look still waiting for a picture is shown, and built as just you",
       five.get("waiting") and five["preview"] and (reel / five["preview"]).is_file() and five["scene"] is None
       and beats["b_005"]["scene"] is None and "you" not in beats["b_005"]
       and rows["b_005"]["picture"] == {"what": "a screenshot of your page on a phone", "have": False}
       and "line 5" in said, (five, said[-500:]))
    ck("an AI picture is never put behind a number",
       not [o for o in every(rows["b_002"]) if o["scene"] and "ai-" in json.dumps(o["scene"])], every(rows["b_002"]))
    three = [o for o in every(rows["b_003"]) if o["option"].startswith("idea-")]
    ck("at Medium Claude doesn't pick a cutout look, but offers it and says why",
       three and three[0].get("slow") and not [b for b in beats.values() if b.get("you") in CUTOUT]
       and "line 3's idea is offered, not picked" in said, (three, said[-800:]))
    ck("an idea with a number nobody said is refused, in plain words",
       "line 8's idea can't be used" in said and "isn't said" in said
       and not [o for o in every(rows["b_008"]) if o["option"].startswith("idea-")], said[-800:])
    ck("a graphic this editor doesn't have is simply not offered",
       not [o for r in rows.values() for o in every(r) if (o["scene"] or {}).get("id") == "no-such-graphic"]
       and "line 9's idea can't be used" in said, said[-800:])
    import auto_pick
    fams = [auto_pick.sort_of(dict(r["pick"], scene=(r["pick"]["scene"] or {}).get("id"))) for r in result["beats"]]
    ck("never three of one sort in a row", not [i for i in range(2, len(fams))
       if FAMILY.get(result["beats"][i]["pick"]["kind"], "") != "you"
       and fams[i] == fams[i - 1] == fams[i - 2]], fams)
    looks = [(r["pick"]["scene"] or {}).get("id", r["pick"]["option"]) for r in result["beats"]]
    ck("no graphic twice in a row", not [i for i in range(1, len(looks)) if looks[i] == looks[i - 1] != "just-me"], looks)
    mixed = [{FAMILY.get(a["kind"], a["kind"]) for a in r["alts"]} & {"full", "behind", "footage"} for r in result["beats"]]
    # New looks need Claude's word, so only the lines that have one can offer every kind.
    ck("alternatives differ in kind where they fit", sum(len(m) >= 2 for m in mixed) >= 3, mixed)
    ck("the beat map still passes its own check",
       not beat_schema.beat_map_problems(read(reel), beat_schema.load_words(reel / "work/edit_map.cut.json")))
    ok, detail = renderable(reel)
    ck("the picks pass the renderer's checks", ok, detail)
    ck("an idea can name one of the picture looks",
       any(o["option"].startswith("idea-") and o["name"] == "A picture, you in a small box" for o in every(rows["b_010"])))
    ck("an empty list of pictures means none of theirs is used",
       not [o for o in every(rows["b_011"]) if o["scene"] and "kitchen" in json.dumps(o["scene"])], every(rows["b_011"]))
    code, checked, _ = run(reel, "--check")
    ck("--check lists every still and what still needs a picture",
       code in (0, 3) and checked.count("  line ") == 12 and "waiting for a picture" in checked, checked[-900:])

    high = reel_of("planned-high")
    code, said, result_high = run(high, "--level", "high")
    ck("at High a cutout idea can be Claude's pick",
       code == 0 and result_high["beats"][2]["pick"].get("you") == "front", said[-900:])

    # ---- the user's marks come back with their Send, as the board writes them
    def send(marks):
        doc = read(reel)
        for bid, note in marks.items():
            doc["notes"][bid] = note
            if note.startswith("[drop]"):
                b = next(b for b in doc["beats"] if b["id"] == bid)
                b.update(layout="full", scene=None, broll=None)
                b.pop("you", None)
        doc["sent_at"] = "2026-12-28T10:00:00Z"
        (reel / "beat-map.state.json").write_text(json.dumps(doc), encoding="utf-8")
        return doc

    sent = send({"b_004": "[change] put them on a sign\nkeep it short", "b_006": "[keep]", "b_007": "[drop]"})
    was = {r["beat_id"]: r for r in result["beats"]}
    # Claude answers the note with a look the lines next to it would normally rule out.
    (reel / "work" / "line-jobs.json").write_text(json.dumps(dict(
        PLANNED, b_004={"job": "list", "graphic": "words", "card": "slow pages"})), encoding="utf-8")
    code, said, round2 = run(reel)
    rows = {r["beat_id"]: r for r in round2["beats"]}
    now = read(reel)
    same = [b["id"] for b, a in zip(now["beats"], sent["beats"]) if b != a]
    ck("only the Changed line is drawn again", code == 0 and same == ["b_004"], (same, said[-600:]))
    ck("it is marked New, with what they asked",
       rows["b_004"].get("new") is True and rows["b_004"]["mark"] == "change"
       and "sign" in rows["b_004"]["mark_note"] and "keep it short" in rows["b_004"]["mark_note"]
       and rows["b_004"]["pick"]["option"] != was["b_004"]["pick"]["option"]
       and rows["b_004"]["pick"]["option"].startswith("idea-")
       and [r for r in rows.values() if r.get("new")] == [rows["b_004"]], rows["b_004"])
    ck("kept and dropped lines are locked, and the board waits for a Send again",
       now["sent_at"] is None and now["notes"]["b_006"].startswith("[keep]") and now["notes"]["b_007"].startswith("[drop]")
       and now["notes"]["b_001"].startswith("[keep]") and "b_004" not in now["notes"]
       and rows["b_006"]["mark"] == "keep" and rows["b_007"]["mark"] == "drop", now["notes"])
    code, said, again = run(reel)
    ck("running again changes nothing and never goes back to the old look",
       code == 0 and choices(again)[3] == choices(round2)[3] and read(reel) == now, said[-600:])

    send({})
    state = read(reel)
    code, said, _ = run(reel)
    ck("an all-kept Send is left exactly as sent", code == 0 and read(reel) == state and "kept as it is" in said,
       said[-600:])

    picture(reel, "broll/page-screenshot.png", "0xffffff")
    code, said, filled = run(reel)
    rows = {r["beat_id"]: r for r in filled["beats"]}
    five = next(b for b in read(reel)["beats"] if b["id"] == "b_005")
    ck("the waiting line gets its picture and comes back as New",
       code == 0 and rows["b_005"].get("new") and (five["scene"] or {}).get("id") == "phone-demo"
       and five["scene"]["params"].get("screen") == "broll/page-screenshot.png"
       and rows["b_005"]["picture"]["have"] is True and [r for r in rows.values() if r.get("new")] == [rows["b_005"]]
       and read(reel)["sent_at"] is None, (five, said[-900:]))


# ---- the user's marks and Sends: the draft, the Send and a redraw (council 1) ------------------------------------
def marks(out, take):
    import concurrent.futures
    import auto_pick
    import compose
    sign = {"need": "screen", "graphic": "phone-demo", "word": "first", "files": ["one.png"]}
    jobs = {"b_004": {"job": "list"}, "b_005": {"need": "screen", "graphic": "phone-demo", "word": "scan", "files": []},
            "b_006": sign}
    base = make_reel(out, "marks", take, jobs=False, lines=LINES[:6])
    (base / "work" / "line-jobs.json").write_text(json.dumps(jobs), encoding="utf-8")
    picture(base, "broll/one.png", "0x6a4a8a")
    picture(base, "broll/two.png", "0x2a6a5a")
    code, said, result, _ = pick(base, "--no-pictures")
    if not ck("marks: a first pick to start from", code == 0 and result, said[-900:]):
        return
    SEND = "beat-map-selection.json"

    def copy_of(name):
        reel = base.parent / name
        shutil.rmtree(reel, ignore_errors=True)
        shutil.copytree(base, reel)
        return reel

    def save(reel, doc, send=False):
        """As the board writes: the draft on every change, the Send file too when they press Send."""
        (reel / "beat-map.state.json").write_text(json.dumps(doc), encoding="utf-8")
        if send:
            (reel / SEND).write_text(json.dumps(doc), encoding="utf-8")
        return doc

    def press_send(reel, notes, at="2026-12-30T10:00:00Z"):
        doc = read(reel)
        doc["notes"].update(notes)
        doc["sent_at"] = at
        return save(reel, doc, send=True)

    def type_on_board(reel, bid, note):
        doc = read(reel)
        doc["notes"][bid] = note
        return save(reel, doc)

    def beat(reel, bid):
        return next(b for b in read(reel)["beats"] if b["id"] == bid)

    def one_send():
        """Send with everything unmarked and a zoom of their own, then type a Change without pressing Send again."""
        reel = copy_of("unsent")
        doc = press_send(reel, {})
        word = beat(reel, "b_003")["speech_anchor"]["w0"]
        doc["edit_style"] = {"style": "punch-in", "moves": {"word_punches": {
            "preset": "dramatic", "shape": "eased", "picks": [word]}}}
        save(reel, doc, send=True)
        type_on_board(reel, "b_004", "[change] put it on a sign")
        was = beat(reel, "b_004")
        code, said, result, _ = pick(reel, "--no-pictures")
        ck("C8: a Change typed after the Send is not acted on, and is still there",
           code == 0 and beat(reel, "b_004") == was and read(reel)["notes"].get("b_004") == "[change] put it on a sign"
           and "Drawn again" not in said, said[-500:])
        ck("C8: and they are asked to press Send again, not told to build",
           "go on and build" not in said and "press Send again" in said and "changed line 4 " in said, said[-500:])
        ck("C11: a kept line still waiting for its picture is listed, not called ready to build",
           "Still waiting for a picture" in said and "line 5 (" in said and "go on and build" not in said, said[-600:])
        row = next(r for r in (result or {}).get("beats", []) if r["beat_id"] == "b_003")
        ck("a redraw keeps the zoom they chose on the board, not the one from the last run",
           row["pick"]["camera"] == {"move": "word_punch", "word": word}, row["pick"]["camera"])

    def two_rounds():
        reel = copy_of("rounds")
        press_send(reel, {"b_004": "[change] put it on a sign"})
        first_send = (reel / SEND).read_bytes()
        code, said, _, _ = pick(reel, "--no-pictures")
        kept = reel / (SEND + ".prev")
        held = lambda f: f.read_bytes() if f.is_file() else None  # noqa: E731
        ck("G5: a redraw sets the old Send aside, whole, so nothing builds until the next one",
           code == 0 and not (reel / SEND).exists() and held(kept) == first_send and "set aside" in said, said[-500:])
        had = next(r for r in read(base, "work/auto-pick.json")["beats"] if r["beat_id"] == "b_004")["pick"]
        now = next(r for r in read(reel, "work/auto-pick.json")["beats"] if r["beat_id"] == "b_004")["pick"]
        ck("a Change with nothing new from Claude still never gets the same look back",
           auto_pick.looks(now, now.get("camera")) != auto_pick.looks(had, had.get("camera")), (had, now))
        press_send(reel, {"b_005": "[change] use my screenshot", "b_006": "[change] the other picture"},
                   "2026-12-30T11:00:00Z")
        second_send = (reel / SEND).read_bytes()
        picture(reel, "broll/three.png", "0xffffff")
        (reel / "work" / "line-jobs.json").write_text(json.dumps(dict(
            jobs, b_005=dict(jobs["b_005"], files=["three.png"]), b_006=dict(sign, files=["two.png"]))), encoding="utf-8")
        code, said, result, _ = pick(reel, "--no-pictures")
        screen = lambda bid: ((next(r for r in result["beats"] if r["beat_id"] == bid)["pick"]["scene"] or {})  # noqa: E731
                              .get("params", {}).get("screen"))
        ck("C12: the same look with the picture they asked for is drawn, not refused as the old one",
           code == 0 and screen("b_006") == "broll/two.png", (screen("b_006"), said[-600:]))
        ck("C12: a look they turned down with no picture comes back once the picture is there",
           screen("b_005") == "broll/three.png", (screen("b_005"), said[-600:]))
        ck("a second set-aside Send never writes over the first",
           held(kept) == first_send and held(reel / (SEND + ".2.prev")) == second_send,
           sorted(x.name for x in reel.iterdir()))

    def rebuilt_after_send():
        reel = copy_of("rebuilt")
        press_send(reel, {"b_004": "[change] put it on a sign"})
        pick(reel, "--no-pictures")
        press_send(reel, {"b_002": "[change] bigger"}, "2026-12-30T11:00:00Z")
        words = read(reel, "work/edit_map.cut.json")
        words["words"][0]["word"] = "The"   # heard again: line 1 says something else now
        (reel / "work/edit_map.cut.json").write_text(json.dumps(words), encoding="utf-8")
        (reel / "work/line-jobs.json").write_text(json.dumps(dict(jobs, b_001={"job": "hook"})), encoding="utf-8")
        code, said = py(SCRIPTS / "make_beat_map.py", "--reel-dir", reel, "--plan", reel / "plan.json", "--replace")
        code, said2, result, _ = pick(reel, "--no-pictures")
        ck("G4: a sent Change is still drawn after the map is rebuilt",
           code == 0 and "Drawn again: line 2" in said2 and "b_002" not in read(reel)["notes"], said + said2[-600:])
        new = [r["beat_id"] for r in (result or {}).get("beats", []) if r.get("new")]
        ck("a picture idea whose line now says something else is named by its words, at the rebuild and at the picks",
           'idea for "Your website is quietly' in said and 'written for "Your website is quietly' in said2
           and "no line with that id" not in said2, (said[-500:], said2[-900:]))
        ck("after a rebuild, New is what they haven't seen: the changed words and the redraw, not the round they sent",
           new == ["b_001", "b_002"], new)
        type_on_board(reel, "b_002", "[change] something else now")
        was = beat(reel, "b_002")
        code, said3, _, _ = pick(reel, "--no-pictures")
        ck("and a new Change on that line waits for its own Send", beat(reel, "b_002") == was, said3[-500:])

    def saved_while_drawing(during, name):
        """Run the picks in this process and have the board save something half way through."""
        reel = copy_of(name)
        press_send(reel, {"b_004": "[change] put it on a sign"})
        real = auto_pick.choose

        def slow(*a, **k):
            auto_pick.choose = real
            during(reel)
            return real(*a, **k)

        auto_pick.choose = slow
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                code = auto_pick.main(["--reel-dir", str(reel), "--no-pictures"])
        finally:
            auto_pick.choose = real
        return reel, code, buf.getvalue()

    def redraw_race():
        reel, code, said = saved_while_drawing(
            lambda r: type_on_board(r, "b_002", "[change] typed while it drew"), "race")
        now = read(reel)
        ck("C10: a mark saved while the redraw ran is still there, and the redraw is too",
           code == 0 and now["notes"].get("b_002") == "[change] typed while it drew" and "b_004" not in now["notes"]
           and "Drawn again: line 4" in said, (now["notes"], said[-500:]))
        seen = beat(base, "b_004")
        reel, code, said = saved_while_drawing(lambda r: type_on_board(r, "b_004", "[keep]"), "race-keep")
        ck("C10: Keep pressed while it drew keeps the look they were seeing, not the new one",
           code == 0 and beat(reel, "b_004") == seen and read(reel)["notes"].get("b_004") == "[keep]",
           (read(reel)["notes"], said[-500:]))
        row = next(r for r in read(reel, "work/auto-pick.json")["beats"] if r["beat_id"] == "b_004")
        ck("and nothing says it was drawn again: not New, their Send stays, no second Send asked",
           not row.get("new") and (reel / SEND).is_file() and read(reel)["sent_at"] and "Drawn again" not in said
           and read(reel)["proposed"]["b_004"] == read(base)["proposed"]["b_004"], (row, said[-600:]))
        sent = {}

        def again(r):
            press_send(r, {"b_002": "[change] sent while it drew"}, "2026-12-30T12:00:00Z")
            sent.update(send=(r / SEND).read_bytes(), draft=(r / "beat-map.state.json").read_bytes())

        reel, code, said = saved_while_drawing(again, "race-send")
        ck("C10: a Send pressed while the redraw ran is left exactly as it is, and it says to run again",
           code == 1 and (reel / SEND).read_bytes() == sent["send"]
           and (reel / "beat-map.state.json").read_bytes() == sent["draft"] and "again" in said, said[-500:])

    def small():
        sys.path.insert(0, str(PLUGIN / "skills" / "reel-broll" / "scripts"))
        import broll_ingest
        ck("a look id with an underscore is read", auto_pick.read_note("[keep=my_look] hi")[:2] == ("keep", "my_look"))
        reel = copy_of("lines")
        doc = read(reel)
        over = dict(copy.deepcopy(doc["beats"][1]), id="b_099", layout="overlay")
        doc["beats"].insert(2, over)
        doc["beats"][4]["broll"] = {"src": "broll/ingested/booking-page.mp4", "in": 0, "out": 1, "fit": "cover",
                                    "ledger_id": "f01"}   # the fourth line, fifth beat
        save(reel, doc)
        (reel / "work" / "auto-pick.json").write_text('{"beats": []}', encoding="utf-8")
        clip = {"ledger_id": "f01", "src": "broll/ingested/booking-page.mp4", "name": "booking-page.mp4"}
        ck("retiring a picture names the board's line numbers, an extra card not counted",
           broll_ingest.used_by(reel, clip) == [4], broll_ingest.used_by(reel, clip))
        (reel / "beat-map.state.json").unlink()
        (reel / "work" / "line-jobs.json").write_text(json.dumps({"b_003": {"files": ["booking-page.mp4"]}}),
                                                      encoding="utf-8")
        ck("before there's a map, a picture the plan still asks for is not retired",
           broll_ingest.used_by(reel, clip) == ["b_003 of the picture plan"], broll_ingest.used_by(reel, clip))

    # ---- council 2 -------------------------------------------------------------------------------------------
    def edited_change():
        reel = copy_of("edited")
        press_send(reel, {"b_002": "[change] bigger", "b_004": "[change] put it on a sign"})
        type_on_board(reel, "b_004", "[change] no, use my screenshot")
        was = beat(reel, "b_004")
        code, said, _, _ = pick(reel, "--no-pictures")
        ck("a Change edited after it was sent is not used up; the other sent one is drawn",
           code == 0 and read(reel)["notes"].get("b_004") == "[change] no, use my screenshot" and beat(reel, "b_004") == was
           and "Drawn again: line 2." in said and "Change on line 4 after their last Send" in said, said[-700:])

    def hidden_after_send():
        reel = copy_of("hidden")
        doc = press_send(reel, {})
        doc["broll_masks"] = {"f01": [{"x": .1, "y": .2, "w": .3, "h": .1, "kind": "blur"}]}
        save(reel, doc)
        code, said, _, _ = pick(reel, "--no-pictures")
        ck("a detail hidden after the Send: they're asked to press Send again, not told to build",
           code == 0 and "press Send again" in said and "hid something" in said and "go on and build" not in said
           and (reel / SEND).is_file(), said[-600:])
        save(reel, doc, send=True)
        code, said, _, _ = pick(reel, "--no-pictures")
        ck("and once that is Sent, nothing more is asked", code == 0 and "hid something" not in said, said[-400:])

    def timing_recut():
        reel = copy_of("recut")
        words = read(reel, "work/edit_map.cut.json")
        cuts = read(reel, "work/cuts.json")
        stale = read(reel)
        for legacy in (False, True):
            doc = copy.deepcopy(stale)
            if legacy:
                doc.pop("cut", None)
            else:
                doc["cut"] = dict(doc["cut"], speed=1.25)
            save(reel, doc)
            if legacy:   # the pause moves from before line 2 to after it
                for w in words["words"][doc["beats"][1]["speech_anchor"]["w0"]:doc["beats"][1]["speech_anchor"]["w1"] + 1]:
                    w.update(start=round(w["start"] - 0.4, 3), end=round(w["end"] - 0.4, 3))
                (reel / "work/edit_map.cut.json").write_text(json.dumps(words), encoding="utf-8")
                (reel / "work/cuts.json").write_text(json.dumps(cuts), encoding="utf-8")
            code, said, _, _ = pick(reel, "--no-pictures")
            ck(f"{'an older' if legacy else 'a'} map made on another cut is refused before anything is drawn",
               code == 1 and "cut changed" in said and read(reel) == doc, said[-500:])
        words["words"].pop(1)   # and a word cut from that older map: the same plain reason, not what no longer matches
        (reel / "work/edit_map.cut.json").write_text(json.dumps(words), encoding="utf-8")
        code, said, _, _ = pick(reel, "--no-pictures")
        ck("after a word cut it says the cut changed", code == 1 and "cut changed" in said and "does not match" not in said,
           said[-500:])

    def keep_mid_redraw():
        def both(r):
            type_on_board(r, "b_004", "[keep]")

        reel = copy_of("part")
        press_send(reel, {"b_002": "[change] bigger", "b_004": "[change] put it on a sign"})
        real, seen = auto_pick.choose, beat(reel, "b_004")

        def slow(*a, **k):
            auto_pick.choose = real
            both(reel)
            return real(*a, **k)

        auto_pick.choose = slow
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                code = auto_pick.main(["--reel-dir", str(reel), "--no-pictures"])
        finally:
            auto_pick.choose = real
        said = buf.getvalue()
        rows = {r["beat_id"]: r for r in read(reel, "work/auto-pick.json")["beats"]}
        ck("Keep on one of two Changed lines while it drew: only the other is drawn again and shown as New",
           code == 0 and beat(reel, "b_004") == seen and rows["b_002"].get("new") and not rows["b_004"].get("new")
           and rows["b_004"]["mark"] == "keep" and "Drawn again: line 2." in said and "line 4." in said
           and read(reel)["sent_at"] is None, (rows["b_004"], said[-700:]))

    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda f: f(), (one_send, two_rounds, rebuilt_after_send, edited_change, hidden_after_send,
                                      timing_recut)))
    redraw_race()   # in this process: it swaps a function and catches what is printed
    keep_mid_redraw()
    small()


# ---- ideas: the rules invent no words, and code refuses the ones that lie -----------------------------------------
BAD = [
    ("What would an AI agent actually do for you?", {}, 3.5),
    ("Before you spend a dollar on one, look.", {4: "key"}, 3.5),
    ("That's not an agent.", {3: "emph"}, 3.0),
    ("You get to mix work and personal accounts.", {4: "key"}, 3.5),
    ("A search can't happen without you involved.", {3: "emph"}, 3.5),
    ("That depends on the time you get back.", {6: "emph"}, 3.5),
    ("It isn't just Gmail, it's your Drive.", {3: "key"}, 3.5),
    ("I fired my whole staff.", {1: "emph"}, 3.0),
]
SAFE_FILLS = {None, "number", "points", "search", "comment", "headline"}


def ideas(out, take):
    catalog = json.loads((SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"))
    fills = {o["id"]: o.get("fill") for o in catalog["options"]}

    def run(reel, jobs):
        if jobs is not None:
            (reel / "work" / "line-jobs.json").write_text(json.dumps(jobs), encoding="utf-8")
        code, said, result, _ = pick(reel, "--level", "high", "--no-pictures")
        rows = {r["beat_id"]: r for r in (result or {}).get("beats", [])}
        return code, said, rows

    every = lambda r: [r["pick"], *r["alts"], *r["more"]]  # noqa: E731
    scened = lambda r, sid: [o for o in every(r) if (o["scene"] or {}).get("id") == sid]  # noqa: E731

    bare = make_reel(out, "bad-bare", take, jobs=False, lines=BAD)
    code, said, rows = run(bare, None)
    made_up = sorted({(k, o["option"]) for k, r in rows.items() for o in every(r) if fills.get(o["option"]) not in SAFE_FILLS})
    ck("with no words from Claude, nothing invents big words, stamps, key words or crossed-out pairs",
       code == 0 and not made_up, (made_up or said[-600:]))

    reel = make_reel(out, "bad-ideas", take, jobs=False, lines=BAD)
    code, said, rows = run(reel, {
        "b_002": {"job": "contrast", "card": ["dollar", "look"], "graphic": "versus"},
        "b_003": {"graphic": "big-word", "you": "front", "word": "agent"},
        "b_004": {"job": "contrast", "card": ["work", "personal"]},
        "b_005": {"graphic": "glow-word", "you": "front", "word": "can't happen"},
        "b_006": {"job": "emphasis", "card": "get back"},
        "b_007": {"graphic": "stamp", "word": "Gmail"},
        "b_008": {"graphic": "stamp", "word": "fired"}})
    if not ck("ideas: auto_pick runs", code == 0 and rows, said[-900:]):
        return
    ck("a huge word the line says it isn't is refused, and said why",
       not scened(rows["b_003"], "big-word") or "agent" not in json.dumps(scened(rows["b_003"], "big-word")),
       scened(rows["b_003"], "big-word"))
    ck("the note says the line says the opposite", "line 3's idea can't be used" in said and "opposite" in said, said[-900:])
    ck("two things joined by \"and\" are never crossed out",
       not [o for o in every(rows["b_004"]) if (o["scene"] or {}).get("id") == "versus"],
       [o["option"] for o in every(rows["b_004"])])
    ck("only glue words are never the big word",
       "line 5's idea can't be used" in said and "glue" in said
       and not [o for o in every(rows["b_006"]) if "get back" in json.dumps(o["scene"] or {}).lower()], said[-900:])
    ck("a stamp on the word the line sets aside is refused too", "line 7's idea can't be used" in said, said[-900:])
    ck("a stamp may show the plain word when the line says it",
       rows["b_008"]["pick"]["scene"] and rows["b_008"]["pick"]["scene"]["slots"]["word"].lower() == "fired",
       rows["b_008"]["pick"])
    code, said, rows = run(make_reel(out, "bad-verdict", take, jobs=False, lines=BAD),
                           {"b_003": {"graphic": "stamp", "word": "wrong"}})
    ck("a verdict stamp that shows the no is allowed",
       code == 0 and rows["b_003"]["pick"]["scene"] and rows["b_003"]["pick"]["scene"]["slots"]["word"] == "Wrong",
       (rows.get("b_003", {}).get("pick"), said[-600:]))


# ---- what a cold run tripped on -------------------------------------------------------------------------------------
def coldfix(out, take):
    import compose
    import placer
    reel = make_reel(out, "cold", take)
    (reel / "broll").mkdir(exist_ok=True)
    for name, colour in (("shop.png", "0x2a3f55"), ("page.png", "0x39523a")):
        ff("-f", "lavfi", "-i", f"color=c={colour}:s=1080x1920", "-frames:v", "1", reel / "broll" / name)
    (reel / "work" / "probe.json").write_text(json.dumps({"input": "work/renders/master-100x.mp4"}), encoding="utf-8")
    code, said = py(PLUGIN / "skills" / "reel-broll" / "scripts" / "broll_ingest.py", reel)
    ck("cold: their picture is added", code == 0, said[-600:])
    (reel / "work" / "line-jobs.json").write_text(json.dumps({
        "b_001": {"job": "hook", "card": "Your website is losing you customers", "graphic": "big-headline",
                  "you": "front", "back": "picture", "files": ["shop.png"]},
        # high in the picture, so the ring's word goes under it: onto the speaker's face unless it is moved
        "b_002": {"graphic": "ring-point", "you": "front", "back": "picture", "word": "checked", "files": ["page.png"],
                  "params": {"x": 540, "y": 500, "size": 240}},
        "b_003": {"graphic": "photo-stack", "slots": {"label1": "Same", "label2": "Problem"},
                  "files": ["shop.png", "page.png"]}}), encoding="utf-8")
    code, said, result, _ = pick(reel, "--level", "high")
    if not ck("cold: auto_pick runs", code == 0 and result is not None, said[-900:]):
        return
    beats = {b["id"]: b for b in read(reel)["beats"]}
    for bid, sid in (("b_001", "big-headline"), ("b_002", "ring-point")):
        row = next(r for r in result["beats"] if r["beat_id"] == bid)["pick"]
        face = placer.face_band(compose.you_place("front", compose.you_face(beats[bid], reel))["head"])
        ck(f"cold: the {sid} card clears your eyes and chin while you stand in front",
           (row["scene"] or {}).get("id") == sid and row.get("you") == "front" and row["card_box"]
           and not placer.hits(row["card_box"], face, placer.CAPTION_PAD), (row, face, said[-600:]))
    ck("cold: their pictures shown in a graphic's boxes are not called unused",
       (result["beats"][2]["pick"]["scene"] or {}).get("id") == "photo-stack" and "line 3's `files`" not in said,
       (result["beats"][2]["pick"], said[-600:]))
    ck("cold: the time cutting you out takes is worked out and said, per line and in all",
       re.search(r"Cutting you out for \d+ lines? takes about \d+ (seconds|minutes)", said)
       and result["beats"][0]["pick"].get("slow", "").startswith("about ")
       and "few extra minutes" not in (SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"),
       (said[-600:], result["beats"][0]["pick"].get("slow")))
    code, checked = py(SCRIPTS / "auto_pick.py", "--reel-dir", reel, "--check")
    ck("cold: --check says nothing about faces when they are clear", "over your face" not in checked, checked[-600:])
    doc = read(reel, "work/auto-pick.json")
    one = doc["beats"][0]["pick"]
    one["card_box"] = one.get("face_box") or [300, 900, 700, 1100]
    (reel / "work" / "auto-pick.json").write_text(json.dumps(doc), encoding="utf-8")
    code, checked = py(SCRIPTS / "auto_pick.py", "--reel-dir", reel, "--check")
    ck("cold: --check flags a graphic over your face", code == 3 and "Line 1 has a graphic over your face" in checked,
       checked[-600:])
    words_of(out, take)
    retired(out, reel)


def retired(out, reel):
    """A replaced picture is retired: off the board and out of the picks, its files left where they are."""
    ingest = PLUGIN / "skills" / "reel-broll" / "scripts" / "broll_ingest.py"
    for name, colour in (("old-robot", "0x553355"), ("new-robot", "0x335555")):
        made = out / f"{name}.png"
        ff("-f", "lavfi", "-i", f"color=c={colour}:s=1080x1920", "-frames:v", "1", made)
        code, said = py(ingest, reel, "--ai", made, "--made-by", "comfyui")
        assert code == 0, said
    listed = lambda: {c["name"]: c for c in read(reel, "broll/clips.json")["clips"]}  # noqa: E731
    old, mine = listed()["old-robot.png"], listed()["shop.png"]
    code, said = py(ingest, reel, "--retire", "shop.png")
    ck("cold: their own picture is never retired", code == 1 and "theirs" in said and not listed()["shop.png"].get("retired"),
       said[-400:])
    state = read(reel)
    state["beats"][2]["broll"] = {"src": old["src"], "in": 0, "out": 90, "fit": "cover", "ledger_id": old["ledger_id"]}
    (reel / "beat-map.state.json").write_text(json.dumps(state), encoding="utf-8")
    code, said = py(ingest, reel, "--retire", "old-robot.png")
    ck("cold: a picture a line shows is not retired, and the line is named",
       code == 1 and "line 3" in said and not listed()["old-robot.png"].get("retired"), said[-400:])
    state["beats"][2]["broll"] = None
    (reel / "beat-map.state.json").write_text(json.dumps(state), encoding="utf-8")
    (reel / "work" / "auto-pick.json").unlink()
    code, said = py(ingest, reel, "--retire", "old-robot.png", "new-nothing.png")
    ck("cold: an unused AI picture is retired by name, and a name it doesn't know is said",
       code == 1 and listed()["old-robot.png"].get("retired") and "new-nothing.png" in said
       and (reel / old["src"]).is_file() and (reel / old["picture"]).is_file(), said[-400:])
    (reel / "work" / "line-jobs.json").write_text(json.dumps(
        {"b_003": {"graphic": "clip-card", "files": ["old-robot.png"]}}), encoding="utf-8")
    code, said, result, _ = pick(reel, "--level", "high", "--no-pictures")
    ck("cold: a retired picture is offered nowhere, and asking for it is answered",
       code == 0 and old["src"] not in json.dumps(result["beats"]) and old["picture"] not in json.dumps(result["beats"])
       and "old-robot.png" in said, said[-600:])


def words_of(out, take):
    """What Claude asked for in line-jobs.json: used, or said why not."""
    lines = [("Sales went up 38 percent this year.", {}, 3.0),
             ("And they say, I prompt it for chicken recipes, gift ideas, all that kind of stuff.", {}, 5.0),
             ("Oh, you're cute.", {}, 3.0),
             ("Lots of back and forth.", {}, 3.0),
             ("It's just me now.", {}, 3.0),
             ("It can't happen without you.", {}, 3.0)]
    reel = make_reel(out, "cold-words", take, jobs=False, lines=lines)
    cuts = read(reel, "work/cuts.json")  # one cut over lines 3 and 4: neither has its own to push in on
    three, four = cuts["segments"][2:4]
    three.update(src_out_f=four["src_out_f"], out_out_f=four["out_out_f"])
    del cuts["segments"][3]
    (reel / "work" / "cuts.json").write_text(json.dumps(cuts), encoding="utf-8")
    (reel / "beat-map.state.json").write_text(json.dumps(   # the map was made on this cut
        dict(read(reel), cut=beat_schema.cut_stamp(cuts))), encoding="utf-8")
    picture(reel, "broll/chicken.png", "0x7a5c43")
    picture(reel, "broll/presents.png", "0x335555")
    (reel / "work" / "line-jobs.json").write_text(json.dumps({
        "b_002": {"graphic": "photo-stack", "slots": {"label1": "Recipes", "label2": "Gift ideas"},
                  "files": ["chicken.png", "presents.png"]},
        "b_003": {"graphic": "move-in"},
        "b_004": {"you": "front", "back": "picture", "picture": "a ping-pong table", "files": ["ping-pong.png"],
                  "colour": "red"},
        "b_005": {"graphic": "glow-word", "word": "just me", "you": "hidden"},
        "b_006": {"graphic": "glow-word", "word": "without you", "you": "hidden"},
        "b_001": {"job": "hook", "back": "picture"},
        "b_099": {"graphic": "stamp"}}), encoding="utf-8")
    code, said, result, _ = pick(reel, "--level", "high", "--no-pictures")
    if not ck("cold: auto_pick runs on the asked-for words", code == 0 and result is not None, said[-900:]):
        return
    every = lambda r: [r["pick"], *r["alts"], *r["more"]]  # noqa: E731
    rows = {r["beat_id"]: r for r in result["beats"]}
    stacked = [o for o in every(rows["b_002"]) if (o["scene"] or {}).get("id") == "photo-stack"]
    ck("cold: labels given box by box are taken when the line says them",
       stacked and stacked[0]["scene"]["slots"].get("label1") == "Recipes"
       and stacked[0]["scene"]["slots"].get("label2") == "Gift ideas", (stacked, said[-900:]))
    times = stacked[0]["scene"]["params"] if stacked else {}
    ck("cold: the first photo is there from the line's start, the second waits for its word",
       times.get("t1") == 0 and times.get("t2", 0) > 0.2, times)
    note = lambda n, *words: any(r.startswith(f"note: line {n}") and all(w in r for w in words)  # noqa: E731
                                 for r in said.splitlines())
    ck("cold: a slow zoom that can't run says why", note(3, "`graphic`", "cut"), said[-900:])
    for key in ("you", "back", "files", "picture", "colour"):
        ck(f"cold: an unused `{key}` is named, with why", note(4, f"`{key}`"), said[-900:])
    ck("cold: a picture asked for behind a card that shows none is named",
       (rows["b_001"]["pick"]["scene"] or {}).get("params") and note(1, "`back`"), (rows["b_001"]["pick"], said[-900:]))
    ck("cold: a line id that isn't on the reel is named", "b_099" in said, said[-900:])
    ck("cold: \"Just me\" and \"Without you\" are big words",
       all(any((o["scene"] or {}).get("id") == "glow-word" for o in every(rows[b])) for b in ("b_005", "b_006")),
       said[-900:])


# ---- quick checks: the mix of a reel, and open eyes in the stills -------------------------------------------------
def eyes(shut):
    """A made-up eye strip: brows, then two open eyes (dark iris, light either side) or two shut ones."""
    import numpy
    a = numpy.full((45, 135), 120.0)
    y, x = numpy.mgrid[0:45, 0:135]
    for cx in (40, 95):
        a[5:9, cx - 14:cx + 14] = 55  # brow
        if shut:
            a[21:24, cx - 11:cx + 11] = 40  # the lashes: one dark line
            a[17:18, cx - 7:cx + 7] = 80    # a creased lid
        else:
            a[((x - cx) / 11.0) ** 2 + ((y - 22) / 5.5) ** 2 <= 1] = 190
            a[(x - cx) ** 2 + (y - 22) ** 2 <= 16] = 30
    return a


# Real spoken lines and what a card that shows `shown` may do with each:
# "card" = the card is offered and the captions stay off; "no" = the card is refused (it would drop the limit), so
# the captions stay; "captions" = not sure enough to refuse, so the card is offered and the captions stay on.
SPOKEN = (
    ("card", "It's $49 and you don't need a contract.", "$49"),
    ("card", "We did 50 kitchens and never missed a deadline.", "50 kitchens"),
    ("card", "Save 30% and don't miss this.", "30%"),
    ("card", "It's $4.50 so you could grab two.", "$4.50"),
    ("card", "We helped 200 owners who didn't have a website.", "200 owners"),
    ("card", "We helped 200 owners that didn't have a website.", "200 owners"),
    ("card", "Book in 10 seconds so you don't lose leads.", "10 seconds"),
    ("card", "We booked 50 appointments.", "50 appointments"),
    ("card", "We don't run ads, we booked 50 appointments.", "50 appointments"),
    ("card", "If you don't post you still pay 50 dollars.", "50 dollars"),
    ("card", "No matter what, we answer within 5 minutes.", "5 minutes"),
    ("card", "Don't miss 50 dollars off today.", "50 dollars off"),
    ("card", "You won't believe we booked 50 appointments.", "50 appointments"),
    ("card", "With no contract you pay 49 dollars.", "49 dollars"),
    ("card", "We serve 12 towns and we never charge a trip fee.", "12 towns"),
    ("card", "Every roof comes with a 25 year warranty, no questions asked.", "25 year warranty"),
    ("card", "Our lunch special is $12 and it isn't going anywhere.", "$12"),
    ("card", "You get 3 sessions for $99 and you don't pay until the end.", "$99"),
    ("card", "We've sold 40 homes this year without one open house.", "40 homes"),
    ("card", "Dinner for 2 is $60 and you can't beat that.", "$60"),
    ("card", "You can't beat $49 for a full detail.", "$49"),
    ("card", "Nobody beats our $15 haircut.", "$15"),
    ("card", "No contract just $49 a month.", "$49"),
    ("card", "There's no deposit, just $500 when we finish.", "$500"),
    ("card", "We answer in 5 minutes, not 5 days.", "5 minutes"),
    ("card", "I've never missed a closing in 20 years.", "20 years"),
    ("card", "We run 6 classes a day and you don't have to book.", "6 classes"),
    ("card", "Your first 30 days are free, no card needed.", "30 days"),
    ("card", "We fixed 300 phones last month and not one came back.", "300 phones"),
    ("card", "It takes 15 minutes and it doesn't hurt.", "15 minutes"),
    ("card", "We cater for 500 guests without breaking a sweat.", "500 guests"),
    ("card", "Grab a $5 taco before we run out.", "$5"),
    ("card", "We've done 900 lawns and you won't find a brown patch.", "900 lawns"),
    ("card", "In May we booked 50 parties.", "50 parties"),
    ("card", "We may move. We serve 12 towns.", "12 towns"),
    ("card", "We never cut corners on a $900 roof.", "never cut corners"),
    ("no", "We don't guarantee 50 bookings.", "50 bookings"),
    ("no", "50 bookings is not promised.", "50 bookings"),
    ("no", "You may get up to 50 bookings.", "50 bookings"),
    ("no", "Save up to 30% on your bill.", "30%"),
    ("no", "50 bookings in a month is not something we promise.", "50 bookings"),
    ("no", "We don't guarantee 50 bookings with no contract.", "50 bookings with no contract"),
    ("no", "We do not promise that you will ever see 50 bookings.", "50 bookings"),
    ("no", "Nobody here can honestly offer you 50 bookings.", "50 bookings"),
    ("no", "You could make $5,000 a month.", "$5,000"),
    ("no", "Losing 20 pounds in a week isn't realistic.", "20 pounds"),
    ("no", "$900 a month in savings is not typical.", "$900"),
    ("no", "50 bookings, not guaranteed.", "50 bookings"),
    ("no", "There's no guarantee you'll sell in 30 days.", "30 days"),
    ("no", "We can't promise you'll lose 10 pounds.", "10 pounds"),
    ("no", "I never said we'd get you 100 leads.", "100 leads"),
    ("no", "This won't get you 10,000 followers.", "10,000 followers"),
    ("captions", "We booked 50 appointments, but results aren't typical.", "50 appointments"),
    ("captions", "$99 isn't much for a brand new website.", "$99"),
    ("captions", "We got 50 bookings in May, no promises for June.", "50 bookings"),
    ("card", "We don't guarantee 50 bookings.", "50 bookings not guaranteed"),
)

# ---- nothing on screen says what the user didn't -----------------------------------------------------------------
def truth():
    """Nothing is drawn: each line goes through lines_of and candidate, as a run does."""
    import auto_pick
    catalog = json.loads((SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"))
    options = {o["id"]: o for o in catalog["options"]}

    def offered(text, option, n=1, **asked):
        """(the choice as built, or None; the line)"""
        tokens = text.split()
        with tempfile.TemporaryDirectory() as tmp:
            beat = {"id": "b_002", "start_f": 90, "end_f": 210, "layout": "full", "value": None, "scene": None,
                    "broll": None, "transition": None,
                    "speech_anchor": {"text": text, "w0": 0, "w1": len(tokens) - 1}}
            R = {"catalog": catalog, "doc": {"beats": [beat], "word_marks": []}, "words": tokens, "level": "high",
                 "es": {"style": catalog["default_edit_style"]}, "movable": True, "specs": {}, "reel": Path(tmp),
                 "photos": [], "clips": [], "used_clips": set(), "rate": 30,
                 "items": [{"start": 3 + i * .3, "end": 3.2 + i * .3} for i in range(len(tokens))]}
            with contextlib.redirect_stdout(io.StringIO()):
                line = auto_pick.lines_of(R, {"b_002": asked})[0]
                line["n"] = n
                cand = auto_pick.candidate(R, line, auto_pick.idea_of(catalog, line) if option == "idea"
                                           else options[option])
        return (cand and cand["beat"]["scene"]), line

    shown = lambda text, option, **asked: offered(text, option, **asked)[0]  # noqa: E731
    idea = lambda text, graphic, **asked: shown(text, "idea", graphic=graphic, **asked)  # noqa: E731
    for text in ("We don't guarantee 50 bookings.", "We do not promise that you will ever see 50 bookings.",
                 "Nobody here can honestly offer you 50 bookings.", "You may get up to 50 bookings.",
                 "50 bookings in a month is not something we promise."):
        got = shown(text, "number")
        ck(f"no number card takes the no off: {text}", got is None, got)
    for text in ("We booked 50 appointments.", "We don't run ads, we booked 50 appointments.",
                 "If you don't post you still pay 50 dollars.", "No matter what, we answer within 5 minutes.",
                 "Don't miss 50 dollars off today.", "You won't believe we booked 50 appointments.",
                 "With no contract you pay 49 dollars.", "We may move. We serve 12 towns.",
                 "You pay 49 dollars no contract needed."):
        ck(f"a number card where the no is elsewhere or absent: {text}", shown(text, "number") is not None)
    got = shown("We don't guarantee 50 bookings.", "headline", n=0, card="Guarantee 50 bookings")
    ck("a headline can't cut the no out of the line", got is None, got)

    for text, want in (("Growth was \u221212% this quarter.", "\u221212%"), ("Sales went -12% this quarter.", "-12%"),
                       ("It was minus 12 degrees outside.", "-12"), ("We lost -$40 on every single order.", "-$40")):
        got = shown(text, "number")
        ck(f"a figure below zero keeps its sign: {want}", bool(got) and got["slots"]["stat"] == want, got)
    import scene_check
    ck("a range or a name with a dash is not below zero",
       [v for v, _ in scene_check.numbers("10-12 people, COVID-19, top-5, $20-$30")] == [10, 12, 19, 5, 20, 30],
       scene_check.numbers("10-12 people, COVID-19, top-5, $20-$30"))
    ck("a card with the sign dropped is refused", bool(scene_check.fill_problems(
        "big-number", {"id": "big-number", "slots": {"stat": "12%", "label": "this quarter"}, "params": {}},
        words="Growth was -12% this quarter.".split())))

    narration = "We read every review before we open the shop."
    got = idea(narration, "review-card")
    ck("the user's own narration never becomes a customer review", got is None, got)
    got = shown(narration, "idea", graphic="review-card", slots={"quote": "we open the shop"})
    ck("nor when Claude names the words itself", got is None, got)
    said = "Best haircut of my life"
    got = idea(narration, "review-card", quote=said)
    ck("a quote the user gave is shown", bool(got) and got["slots"]["quote"] == said, got)

    stars = lambda line, given, **asked: (shown(line, "idea", graphic="review-card", given=given, quote=said, **asked)  # noqa: E731
                                          or {"params": {}})["params"].get("stars")
    got = stars("In 5 minutes people leave reviews.", [], params={"stars": 5})
    ck("a number on the line is not a star rating", got == 0, got)
    ck("the rating the user gave is used as given", stars(narration, ["4.8 stars"]) == 4.8)
    ck("4.8 out of 5 stars is 4.8, never 5", stars(narration, ["4.8 out of 5 stars"]) == 4.8,
       stars(narration, ["4.8 out of 5 stars"]))
    ck("4.85 stars is never read as 5", stars(narration, ["4.85 stars"]) == 4.85,
       stars(narration, ["4.85 stars"]))

    for text in ("Our price changed 3 times this year.", "Ask about the price of our 2 plans."):
        got = idea(text, "price-tag")
        ck(f"a count is never a price: {text}", got is None, got)
    for text, want in (("The whole cut is $49 today.", "$49"), ("The price is 49 dollars.", "49"),
                       ("The price is \u00a340 today.", "\u00a340")):
        got = idea(text, "price-tag")
        ck(f"a said price is on the tag: {want}", bool(got) and got["slots"]["price"] == want, got)

    no = auto_pick.negated
    for text, word in (("I don't think this is an agent.", "agent"), ("You should never have to chase leads.", "leads"),
                       ("We are not in the business of selling hype.", "hype"),
                       ("I never once told anyone you need a website.", "website"),
                       ("Don't let anyone talk you into buying followers.", "followers"),
                       ("It isn't just Gmail.", "Gmail"), ("That's not an agent.", "agent"), ("You should never have to chase leads.", "chase")):
        ck(f"the no reaches \"{word}\": {text}", no(text, word))
    for text, word in (("If you don't have a website you need one today.", "need"),
                       ("It's not cheap but it works.", "works"), ("We never cut corners because roofs matter.", "roofs"),
                       ("I'm not a coach I'm a chef.", "chef"), ("No matter the weather we deliver.", "deliver"),
                       ("Stop by our shop on Main Street.", "shop"), ("Don't you want more clients?", "clients"),
                       ("When you don't post you lose leads.", "leads"), ("Not sure? Book a call.", "call"),
                       ("That's not an agent. That's a chatbot,", "chatbot"),
                       ("We don't do phones, we fix laptops.", "laptops")):
        ck(f"a no from another part leaves \"{word}\" alone: {text}", not no(text, word))

    import compose
    keeps = lambda text, slots: _captions_left(compose, text, slots)  # noqa: E731
    ck("a card that drops the no keeps the captions on",
       keeps("We don't guarantee 50 bookings.", {"stat": "50", "label": "bookings"}) == 5)
    ck("a card on a plain line still keeps them off",
       keeps("We booked 50 appointments.", {"stat": "50", "label": "appointments"}) == 0)
    ck("a \"no\" about something else leaves a card's captions off",
       keeps("Will it get you more clients? I don't know.", {"title": "Will it get you more clients?", "key": "clients"}) == 0)
    ck("a card that says the no itself keeps them off",
       keeps("We don't guarantee bookings.", {"title": "We don't guarantee bookings", "key": "bookings"}) == 0)

    for want, text, words in SPOKEN:
        left = _captions_left(compose, text, {"stat": words, "label": ""})
        got = "no" if compose.loses_the_no(text, words) else "captions" if left else "card"
        ck(f"{want}: {text}", got == want, got)
    got = shown("We don't guarantee 50 bookings with no contract.", "number")
    ck("a \"no contract\" on the card doesn't stand for the \"don't guarantee\"", got is None, got)
    got = shown("50 bookings is not promised.", "number")
    ck("a number card says \"not promised\" or isn't offered", got is None or "not promised" in got["slots"]["label"], got)
    for text in ("It's $49 and you don't need a contract.", "We did 50 kitchens and never missed a deadline.",
                 "Save 30% and don't miss this.", "It's $4.50 so you could grab two."):
        ck(f"a number card on an ordinary line: {text}", shown(text, "number") is not None)

    got = shown("We lost \u2212\u00a340 on every order.", "number")
    ck("pounds below zero keep their sign", bool(got) and got["slots"]["stat"] == "\u2212\u00a340", got)
    ck("minus and a pound sign is below zero", [v for v, _ in scene_check.numbers("-\u00a340 and minus \u20ac5")]
       == [-40, -5], scene_check.numbers("-\u00a340 and minus \u20ac5"))

    # A price tag holds an amount of money: said as money, or given as one.
    for slot, text, given in (("$3", "We offer 3 plans.", []), ("3", "We offer 3 plans.", []),
                              ("$20", "I lost 20 pounds and I feel great.", []),
                              ("$50", "We offer 50 flavours.", ["we open at 7"]),
                              ("$3", "It costs you 3 hours every week.", [])):
        got = idea(text, "price-tag", slots={"price": slot}, given=given)
        ck(f"a count is never a price, even in the price box: {slot} for {text}", got is None, got)
    got = shown("We offer 3 plans.", "headline", n=0, card="$3 plans")
    ck("a money sign can't be put on a count", got is None, got)
    for slot, text, given in (("$49", "It costs 49 dollars.", []), ("$20", "We charge 20 a visit.", ["20 dollars"]),
                              ("$49", "A cut is 49 with us.", ["49"]), ("$49", "A cut is 49.", ["the price is 49"]),
                              ("\u00a340", "A cut is 40 pounds.", []), ("$49", "The price is 49.", []),
                              ("$5,000", "Kitchens start at $5k.", []), ("Free", "The quote is free.", []),
                              ("$49", "It's 49 a month.", [])):
        got = idea(text, "price-tag", slots={"price": slot}, given=given)
        ck(f"a price said or given as money is on the tag: {slot} for {text}", bool(got)
           and got["slots"]["price"] == slot, got)

    # A setting picked from a list is not words on screen.
    got = idea("Let's break down what it does.", "big-word", word="Break down", params={"spot": "low"})
    ck("where a graphic stands is a setting, not words nobody said", bool(got) and got["params"].get("spot") == "low", got)

    # A customer's words have their own mark: nothing in "given" is ever shown as a review.
    shop = "Come see the shop on Main Street."
    for given in (["20 dollars per visit"], ["open since my dad ran it"]):
        got = idea(shop, "review-card", given=given)
        ck(f"a price or a fact is never a customer review: {given[0]}", got is None, got)
    for words in ("Highly recommended!", "Loved it", "Five stars", "Worth every one of the 20 dollars"):
        got = idea(shop, "review-card", quote=words)
        ck(f"a real short quote works: {words}", bool(got) and got["slots"]["quote"] == words, got)
    got = idea(shop, "review-card", quote="Worth every penny of the $900")
    ck("a price inside a customer's own words is theirs", bool(got), got)
    got = idea(shop, "review-card", quote=["Highly recommended!"], given=["4.8 stars"])
    ck("the rating still comes from given", bool(got) and got["params"]["stars"] == 4.8, got)
    for asked in ({"graphic": "review-card"}, {"need": "review"}):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            auto_pick.lines_of({"doc": {"beats": [{"id": "b_002", "layout": "full", "start_f": 0, "end_f": 90,
                                                   "speech_anchor": {"w0": 0, "w1": 1}}], "word_marks": []},
                                "words": ["Come", "in."], "catalog": catalog},
                               {"b_002": dict(asked, given=["Best haircut of my life"])})
        ck(f"an older plan's quote in \"given\" is asked about: {list(asked)[0]}",
           '"quote"' in said.getvalue() and "Best haircut" in said.getvalue(), said.getvalue())


def _captions_left(compose, text, slots):
    """How many of the line's words still get captions under a card that asks for them off."""
    words = [{"w": i, "text": t, "start_f": i * 9, "end_f": i * 9 + 8} for i, t in enumerate(text.split())]
    doc = {"chunks": [{"words": words, "w0": 0, "w1": len(words) - 1, "start_f": 0, "end_f": len(words) * 9,
                       "text": text}], "declared_drops": []}
    sid = "big-number" if "stat" in slots else "big-headline"
    beat = {"start_f": 0, "speech_anchor": {"text": text, "w0": 0, "w1": len(words) - 1},
            "scene": {"id": sid, "slots": slots, "params": {}}}
    compose.quiet_captions(doc, [beat])
    return sum(len(c["words"]) for c in doc["chunks"])


def quick():
    import auto_pick
    truth()
    row = lambda kind, sid=None: {"pick": {"kind": kind, "scene": {"id": sid} if sid else None}}  # noqa: E731
    thin = [row("card", "big-headline"), row("you"), row("you"), row("camera"), row("you"), row("you"),
            row("card", "marker-words"), row("layout", "point-cards"), row("card", "versus"), row("card", "search-box"),
            row("full", "split-reveal")]
    said = " | ".join(auto_pick.balance(thin, "high"))
    ck("a long run of plain lines is named, with the lines", "plain" in said and "2, 3, 4, 5, 6" in said, said)
    ck("too many word cards, and two in a row, are named", "word cards" in said and "7 and 8" in said, said)
    ck("too few full screen, behind or footage looks are named", "half" in said, said)
    mixed = [row("card", "big-headline"), row("full", "stamp"), row("you"), row("card", "point-cards"), row("behind"),
             row("camera"), row("footage"), row("you"), row("card", "comment-box")]
    ck("a well mixed reel is told nothing", auto_pick.balance(mixed, "medium") == [], auto_pick.balance(mixed, "medium"))
    ck("Low is never told off", auto_pick.balance(thin, "low") == [])
    line = {"text": "It isn't just me, you get back to happen without us."}
    ok = [w for w in ("Just me", "Without you", "Not us") if auto_pick.word_problem({"text": w + "."}, w) is None]
    refused = [w for w in ("it isn't just", "get back", "happen without") if auto_pick.word_problem(line, w)]
    ck("a person with a little word is a big word; glue alone still isn't",
       len(ok) == 3 and len(refused) == 3, (ok, refused))
    catalog = json.loads((SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"))
    lines = [{"id": f"b{n}", "job": "plain", "asked": True} for n in (1, 2, 3)]
    ideas_of = lambda kind, you: {f"b{n}": {f"idea-{sid}": {"id": f"idea-{sid}", "kind": kind, "scene": sid,  # noqa: E731
                                                            "you": you, "look": sid, "idea": True},
                                            "just-me": {"id": "just-me", "kind": "you"}}
                                  for n, sid in ((1, "stamp"), (2, "glow-word"), (3, "big-word"))}
    picked = auto_pick.choose(lines, ideas_of("footage", "hidden"), {}, catalog, "high", set())
    ck("three full pictures with three different graphics are three pictures",
       list(picked.values()) == ["idea-stamp", "idea-glow-word", "idea-big-word"], picked)
    why = {}
    picked = auto_pick.choose(lines, ideas_of("card", None), {}, catalog, "high", set(), why)
    ck("three cards over you in a row are still refused, naming the lines and the rule",
       picked["b3"] == "just-me" and why["b3"].startswith("lines 1 and 2 are cards over you") and "three" in why["b3"],
       (picked, why))
    theirs = [o["id"] for o in catalog["options"] if re.search(
        r"\byour (own )?(clip|photo|picture|screenshot)", (o["name"] + " " + o["line"]).lower())]
    ck("no look calls a picture theirs: it may be an AI one", not theirs, theirs)
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "work").mkdir()
        ring = lambda params: {"line": "Right here.", "pick": {"kind": "behind", "preview": "x.jpg",  # noqa: E731
                                                              "scene": {"id": "ring-point", "slots": {}, "params": params}}}
        (Path(tmp) / "work/auto-pick.json").write_text(json.dumps(
            {"beats": [ring({"t1": 1}), ring({"x": 540, "y": 600, "size": 270})]}), encoding="utf-8")
        with contextlib.redirect_stdout(io.StringIO()) as out_:
            code = auto_pick.check_stills(tmp)
    said = out_.getvalue()
    ck("--check flags a ring that was given no spot", code == 3 and "Line 1 circles nothing" in said
       and "Line 2 circles" not in said, said)
    guide = (PLUGIN / "skills/reel-canvas-build/references/beat-map.md").read_text(encoding="utf-8")
    room = guide.split("## 4. Get the pictures")[1].split("## 5.")[0]
    missing = [w for w in ("glow-word", "big-word", "stamp", "hanging-sign", "rising-bars", "ring-point", "route-map",
                           "headline", "`front`", "`box`", "`below`", "`card`", "middle half", "dark fringe")
               if w not in room]
    ck("before any picture is made, the guide says which area each look keeps", not missing, missing)
    scores = auto_pick.line_scores({1: eyes(False), 2: eyes(True), 3: eyes(False)})
    ck("shut eyes score well under open ones", scores[2] < 0.8 * min(scores[1], scores[3]), scores)
    seen = {10: 0.20, 12: 0.55, 14: 0.56, 40: 0.30}
    ck("a blink where the still wanted to be loses to open eyes elsewhere on the line",
       auto_pick.open_frame(seen, 38, 50, 40, []) in (12, 14), auto_pick.open_frame(seen, 38, 50, 40, []))
    ck("an open frame in the wanted range wins, under a caption",
       auto_pick.open_frame(seen, 8, 13, 10, [(0, 100)]) == 12)


def stills_match():
    """A board still is what the video shows: the graphic's on-you shape, a wide clip's blurred fit, one moment."""
    from fractions import Fraction
    from unittest.mock import patch
    import auto_pick
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp)
        spec = json.loads((PLUGIN / "scenes/price-tag/scene.json").read_text(encoding="utf-8"))
        R = {"reel": reel, "rate": Fraction(30), "specs": {"price-tag": spec}, "brand": {}, "out": reel, "tmp": reel,
             "total": 120, "segs": [(0, 120)], "stamp": "s", "doc": {"beats": []}}
        beat = {"id": "b", "start_f": 0, "end_f": 120, "layout": "full", "broll": None,
                "speech_anchor": {"text": "one price", "w0": 0, "w1": 1},
                "scene": {"id": "price-tag", "slots": {"price": "$24"}, "params": {"t1": 3.0}}}
        _, job = auto_pick.card_job(R, {"beat": beat, "option": {"kind": "card"}}, {"t1": 3.0}, 3.8)
        ck("a card straight on the speaker is drawn in the shape the video uses",
           job["variables"].get("on_you") is True, job["variables"])
        R["brand"] = {"font": "Inter Black"}
        heavy_png, job = auto_pick.card_job(R, {"beat": beat, "option": {"kind": "card"}}, {"t1": 3.0}, 3.8)
        page = Path(job["html"]).read_text(encoding="utf-8")
        ck("a saved heavy font is as heavy in the still as in the video",
           '#price-tag, #price-tag * { font-family: "Inter" !important; font-weight: 900' in page,
           re.findall(r"#price-tag \* \{[^}]*\}", page))
        R["brand"] = {"font": "Inter"}
        ck("and a different weight of it is a different still",
           auto_pick.card_job(R, {"beat": beat, "option": {"kind": "card"}}, {"t1": 3.0}, 3.8)[0] != heavy_png)
        R["brand"] = {}
        (reel / "a.mp4").write_bytes(b"x")
        wide = dict(beat, you="hidden", scene=None,
                    broll={"src": "a.mp4", "in": 0, "out": 120, "fit": "cover", "ledger_id": "f01"})
        seen = []
        cand = {"beat": wide, "frame": 10, "hooks": [], "captions": {}, "track": {}, "camera": None}
        with patch.object(compose_of(auto_pick), "main_html", lambda inp, *a: seen.append(inp) or ""), \
                patch.object(compose_of(auto_pick), "masked_broll", lambda *a: reel / "a.mp4"), \
                patch.object(compose_of(auto_pick).cutout, "frame_size", lambda p: (1920, 1080)):
            auto_pick.page_for(R, {}, cand)
        ck("a wide clip behind you is fitted in the still as it is in the video",
           seen[0]["beats"][0]["broll"]["fit"] == "blur-fill", seen[0]["beats"][0]["broll"])
        said = [{"i": 0, "start_f": 0, "end_f": 40}, {"i": 1, "start_f": 100, "end_f": 120}]
        cand = {"beat": beat, "camera": None, "option": {"fill": "auto"}, "box": None,
                "params": beat["scene"]["params"]}
        R.update(es={}, words=[], starts=[], anchors={"some": 1}, captions={})
        with patch.object(auto_pick.styles, "build", lambda *a: ([], [], None)), \
                patch.object(auto_pick.styles, "check_style", lambda *a: {}), \
                patch.object(auto_pick.placer, "load_ctx", lambda *a, **k: {}), \
                patch.object(auto_pick.placer, "place", lambda *a: (60, 1300, 960, 1400)), \
                patch.object(auto_pick.captions, "plan",
                             lambda *a, **k: {"style": {"style": "clean"}, "chunks": list(said)}), \
                patch.object(compose_of(auto_pick), "quiet_captions", lambda *a: None), \
                patch.object(auto_pick, "eye_scores", lambda *a: {10: 1.0, 116: 0.9}):
            auto_pick.look(R, {}, cand)
        chunk = cand["captions"]["chunks"][0]
        landed = round(auto_pick.rest_at(cand, 4.0) * 30)
        ck("the still's moment is one where the graphic is finished and its caption is up",
           cand["frame"] >= landed and chunk["start_f"] <= cand["frame"] < chunk["end_f"],
           (cand["frame"], landed, chunk))


def checks_measure():
    """--check reads the card where it really is, and a still that isn't there."""
    from unittest.mock import patch
    import auto_pick
    card = {"beat": {"scene": {"id": "price-tag"}}, "option": {"fill": "auto"}, "dy": 40, "box": [1, 2, 3, 4],
            "params": {}}
    whole = {"beat": {"scene": {"id": "stamp", "params": {"stage": "dark"}}}, "option": {"fill": "auto"}, "box": None,
             "params": {}}
    with patch.object(auto_pick, "draw_cards", lambda R, pairs, label=None: [c.update(box=[5, 6, 7, 8])
                                                                           for c, _ in pairs]):
        auto_pick.redraw({}, [(None, None, card), (None, None, whole)])
    ck("a moved card keeps the box that was measured after the move", card["box"] == [5, 6, 7, 8], card["box"])
    ck("a full screen that was never measured gets no card box", whole["box"] is None, whole["box"])
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp)
        (reel / "work").mkdir()
        (reel / "good.jpg").write_bytes(b"\xff\xd8\xff\xe0 picture \xff\xd9")
        (reel / "cut.jpg").write_bytes(b"\xff\xd8\xff\xe0 pict")
        row = lambda **pick: {"line": "x", "pick": dict({"preview": "good.jpg", "kind": "footage"}, **pick)}  # noqa: E731
        rows = [row(preview="gone.jpg"), row(preview="cut.jpg"),
                row(card_box=[100, 1300, 900, 1700], face_box=[400, 300, 700, 600]),
                row(card_box=[0, 0, 1000, 1500])]  # a whole picture's backdrop may run to the edges
        (reel / "work/auto-pick.json").write_text(json.dumps({"beats": rows}), encoding="utf-8")
        with contextlib.redirect_stdout(io.StringIO()) as out_:
            code = auto_pick.check_stills(reel)
    said = out_.getvalue()
    ck("--check flags a still that is gone or cut off", code == 3 and "Line 1 has no still" in said
       and "Line 2 has no still" in said, said)
    ck("--check flags a card over you that sits under the buttons, whatever its kind",
       "Line 3 has a card under" in said, said)
    ck("--check lets a full picture's backdrop run to the edges", "Line 4" not in said.split("Stills to look")[0], said)


def moving_box():
    """A card is kept off your face over its whole time on screen, not only where it rests in the still."""
    from unittest.mock import patch
    import auto_pick
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / "card.png"
        png.write_bytes(b"x")
        (Path(tmp) / "card-t000.png").write_bytes(b"x")
        with patch.object(auto_pick.compose, "measure_scene_box",
                          lambda p, env: [60, 940, 960, 1380] if "%" in str(p) else [70, 1000, 950, 1300]):
            got = auto_pick.card_box(png)
        ck("a card is measured at rest and over its whole time",
           got == [[70, 1000, 950, 1300], [60, 940, 960, 1380]], got)
    R = {"segs": [(0, 90)], "movable": False, "es": {"style": "plain"}}
    cand = {"beat": {"layout": "full", "start_f": 0, "end_f": 90}, "ctx": {}, "captions": {"chunks": []},
            "box": [70, 1000, 950, 1300], "whole": [60, 940, 960, 1380]}
    with patch.object(auto_pick.placer, "visible_head_box_at", lambda *a: (0, 0, 1, 1)), \
            patch.object(auto_pick.placer, "face_band", lambda head: (0, 300, 1080, 900)):
        blocked, _ = auto_pick.blockers(R, cand)
    ck("the face keeps the room the card uses while it moves",
       blocked == [(300 - auto_pick.GAP - 80, 900 + auto_pick.GAP + 60)], blocked)


    ring = {"beat": {"scene": {"id": "ring-point", "params": {}}}, "params": {}, "box": [229, 373, 852, 896],
            "whole": [83, 256, 859, 899]}  # it flies in from above the safe area, and rests inside it
    with patch.object(auto_pick, "over_you", lambda R, c: True), \
            patch.object(auto_pick, "cutout_face", lambda R, beat: (267, 841, 699, 1165)), \
            patch.object(auto_pick, "draw_cards", lambda *a: None):
        auto_pick.clear_of_you({"specs": {"ring-point": {"params": {"dy": {}}}}}, [ring])
    ck("a card that only flies in past the safe edge still moves off your face", ring["params"].get("dy") == -98, ring)


def hidden_stays_hidden():
    """A private area the user hides is hidden in every picture made afterwards; nothing outside the reel is read."""
    from fractions import Fraction
    from unittest.mock import patch
    import auto_pick
    compose = auto_pick.compose
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp) / "reel"
        (reel / "broll").mkdir(parents=True)
        dump = lambda rel, obj: (reel / rel).write_text(json.dumps(obj), encoding="utf-8")  # noqa: E731
        ff("-f", "lavfi", "-i", "testsrc2=s=1080x1920", "-frames:v", "1", reel / "broll/shot.png")
        ff("-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=30:d=1", "-pix_fmt", "yuv420p", reel / "broll/shot.mp4")
        row = {"id": "f02", "sha256": "0" * 64}
        dump("broll/clips.json", {"clips": [{"ledger_id": "f01", "picture_id": "f02", "src": "broll/shot.mp4"}]})
        spec = json.loads((PLUGIN / "scenes/phone-demo/scene.json").read_text(encoding="utf-8"))
        slot = next(n for n, q in spec["params"].items() if q.get("type") == "image")
        R = {"reel": reel, "rate": Fraction(30), "specs": {"phone-demo": spec}, "brand": {}, "out": reel, "tmp": reel}
        beat = {"id": "b", "start_f": 0, "end_f": 60, "layout": "full", "broll": None, "speech_anchor": {"text": "x"},
                "scene": {"id": "phone-demo", "slots": {}, "params": {slot: "broll/shot.png"}}}
        cand = {"beat": beat, "option": {"kind": "full"}, "placed": True}
        card = lambda: auto_pick.card_job(R, cand, beat["scene"]["params"], 1.0)[0]  # noqa: E731
        with patch.object(compose, "scene_pictures", lambda *a: {slot: (reel / "broll/shot.png", row)}), \
                patch.object(compose, "scene_variables", lambda *a: {slot: "./assets/shot.png"}), \
                patch.object(compose, "scene_project", lambda *a: None):
            dump("beat-map.state.json", {})
            before = card()
            hidden = {"f01": [{"x": .1, "y": .1, "w": .5, "h": .2, "kind": "fill"}]}
            dump("beat-map.state.json", {"broll_masks": hidden})
            ck("a graphic drawn before an area was hidden is drawn again, not reused", card() != before)
        # hidden on the board after their last Send: a new picture hides it too
        dump("beat-map-selection.json", {"beats": []})
        got = compose.picture_source(reel, reel / "broll/shot.png", row)
        ck("an area hidden since the last Send is hidden in the next picture",
           got != reel / "broll/shot.png", got)
        (Path(tmp) / "out.mp4").write_bytes(b"x")
        looked = []
        outside = {"id": "b", "you": "front", "scene": None,
                   "broll": {"src": "../out.mp4", "in": 0, "out": 60, "fit": "cover", "ledger_id": "f01",
                             "focus": "top"}}
        with patch.object(compose.cutout, "frame_size", lambda p: looked.append(Path(p)) or (1920, 1080)):
            compose.fill_back(reel, outside)
            compose.focus_move(reel, dict(outside, broll=dict(outside["broll"], fit="blur-fill")))
        ck("a clip path that leaves the reel is never opened to measure it", not looked, looked)


def shown_at_the_frame():
    """A moving graphic is drawn in the still at the very frame the still shows."""
    from fractions import Fraction
    from unittest.mock import patch
    import auto_pick
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp)
        (reel / "pick").mkdir()
        spec = json.loads((PLUGIN / "scenes/hf-hook-title/scene.json").read_text(encoding="utf-8"))
        R = {"reel": reel, "rate": Fraction(30), "specs": {"hf-hook-title": spec}, "brand": {}, "out": reel,
             "tmp": reel, "anchors": None}
        beat = {"id": "b", "start_f": 30, "end_f": 150, "layout": "full", "broll": None, "speech_anchor": {"text": "x"},
                "scene": {"id": "hf-hook-title", "slots": {"title": "Hi"}, "params": {}}}
        cand = {"beat": beat, "option": {"kind": "card", "name": "Card"}, "params": {}, "frame": 120, "box": None,
                "png": reel / "rest.png"}
        jobs = []
        with patch.object(auto_pick, "page_for", lambda *a: ("<i></i>", {})), \
                patch.object(auto_pick, "snap", lambda R, j, label: jobs.extend(j) or set()), \
                patch.object(auto_pick.compose, "scene_project", lambda *a: None), \
                patch.object(auto_pick.compose, "remove_tree", lambda *a: None), \
                contextlib.redirect_stdout(io.StringIO()):
            auto_pick.pictures(R, [({"id": "b", "n": 0}, "o", cand)])
        _, job = auto_pick.card_job(R, {"beat": beat, "option": {"kind": "card"}}, {}, 2.0)
        ck("a moving card is looked at on every frame it is on screen, as the render measures it",
           {f / 30 for f in range(120)} <= set(job["times"]), len(job["times"]))
        ck("the still's graphic is drawn at the moment the still shows",
           any(j.get("sid") == "hf-hook-title" and abs(j["seconds"] - 3.0) < 1e-6 for j in jobs),
           [(j.get("sid"), j["seconds"]) for j in jobs])


def half_capture(out):
    """A picture whose capture stopped half way is never taken for a finished one."""
    import auto_pick
    folder = out / "half"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    (folder / "p.html").write_text(
        "<i>x</i><script>window.__timelines={c:{pause(){return this},seek(t){if(t>1.5)throw new Error('stopped')}}}"
        "</script>", encoding="utf-8")
    png = folder / "card.png"
    made = auto_pick.snap({"tmp": folder}, [{"html": str(folder / "p.html"), "sid": "c", "seconds": 1, "out": str(png),
                                             "times": [0, 2], "frames": str(folder / "card-t%03d.png")}], None)
    ck("a capture that stopped half way leaves no picture to reuse", not made and not png.is_file(),
       (made, png.is_file()))
    # a thing that shows for a moment between two tenths of a second, far from the rest of the card
    (folder / "f.html").write_text(
        "<style>body{margin:0}div{position:absolute;left:100px;width:200px;height:200px;background:#000}</style>"
        "<div style='top:900px'></div><div id=f style='top:100px;opacity:0'></div><script>window.__timelines={c:{"
        "pause(){return this},seek(t){f.style.opacity=t>.42&&t<.48?1:0}}}</script>", encoding="utf-8")
    png = folder / "flash.png"
    every, grid = [i / 30 for i in range(30)], [i / 10 for i in range(10)]
    auto_pick.snap({"tmp": folder}, [{"html": str(folder / "f.html"), "sid": "c", "seconds": .9, "out": str(png),
                                      "times": sorted({*grid, *every}), "grid": grid,
                                      "frames": str(folder / "flash-t%03d.png")}], None)
    box = auto_pick.compose.measure_scene_box(folder / "flash-t%03d.png", rt.python_env())
    shots = len(list(folder.glob("flash-t*.png")))
    ck("a flash between two tenths of a second is measured, without shooting every frame",
       box[1] < 200 and shots == 2, (box, shots))


def compose_of(auto_pick):
    return auto_pick.compose


def guide_examples(out, take):
    """Every worked example in the guide's table is a usable idea: none is refused by the code."""
    guide = (PLUGIN / "skills/reel-canvas-build/references/beat-map.md").read_text(encoding="utf-8")
    table = guide.split("| Line | Picture | Big word | How |")[1].split("\n\n")[0]
    rows = [[c.strip().strip('"`') for c in r.strip().strip("|").split("|")] for r in table.splitlines()[2:] if r]
    lines = [("This is the opening line of the reel.", {}, 3.0)] + [(r[0], {}, 3.0) for r in rows]
    jobs, picture_of = {}, {}
    reel = make_reel(out, "guide", take, jobs=False, lines=lines)
    import footage_check
    for n, (line, what, word, how) in enumerate(rows, 2):
        words = [w.strip(" `") for w in how.split(",")]
        entry = {"graphic": words[0], "picture": what}
        entry.update({"you": w for w in words[1:] if w in ("hidden", "front", "box", "below")})
        if "back: picture" in how:
            entry["back"] = "picture"
        if word not in ("none",) and words[0] not in ("split-reveal",) and not word.endswith("%"):
            entry["word"] = word
        jobs[f"b_{n:03d}"] = entry
    (reel / "work" / "line-jobs.json").write_text(json.dumps(jobs), encoding="utf-8")
    code, said, _, _ = pick(reel, "--level", "high", "--no-pictures")
    refused = [r for r in said.splitlines() if "can't be used" in r]
    ck(f"the guide's {len(rows)} worked examples are all usable ideas", code == 0 and len(rows) >= 8 and not refused,
       (refused, said[-600:]))


PARTS = ("picks", "planning", "ideas", "cold", "marks")  # the longest first; together they are the whole test


def side_by_side(a):
    """Run every part in its own process and folder, as many at once as the free memory holds."""
    import heavy_job
    workers = max(1, min(3, (heavy_job.free_ram_mb() or 0) // 2500))
    print(f"info: {len(PARTS)} parts, {workers} at a time", flush=True)

    def one(part):
        cmd = [sys.executable, "-X", "utf8", "-I", __file__, str(Path(a.out) / part), a.take, "--" + part, "--part"]
        if part == "picks" and a.sheet:
            cmd += ["--sheet", a.sheet]
        t0 = time.perf_counter()
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        return part, p, time.perf_counter() - t0

    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        for part, p, took in pool.map(one, PARTS):
            lines = p.stdout.splitlines()
            if lines and re.fullmatch(r"\d+ failed", lines[-1]):
                lines.pop()
            print("\n".join(lines + p.stderr.splitlines()), flush=True)
            bad = [row for row in lines if row.startswith("FAIL ")]
            if p.returncode and not bad:
                ck(f"the {part} part runs to its end", False, f"exit {p.returncode}")
            fails.extend(bad)
            print(f"info: the {part} part took {took:.0f} s", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out")
    ap.add_argument("take")
    ap.add_argument("--sheet")
    ap.add_argument("--planning", action="store_true", help="only the planning checks")
    ap.add_argument("--picks", action="store_true", help="everything but the planning checks")
    ap.add_argument("--ideas", action="store_true", help="only the idea rules (needs the engine and new graphics)")
    ap.add_argument("--quick", action="store_true", help="only the checks that draw nothing")
    ap.add_argument("--cold", action="store_true", help="only what a cold run tripped on")
    ap.add_argument("--marks", action="store_true", help="only how the user's marks and Sends are kept")
    ap.add_argument("--part", action="store_true", help=argparse.SUPPRESS)  # started by the full run
    a = ap.parse_args()
    out, take = Path(a.out), Path(a.out) / "take.mp4"
    out.mkdir(parents=True, exist_ok=True)
    if not take.is_file():
        shutil.copy2(a.take, take)

    if not a.part:
        quick()
        stills_match()
        checks_measure()
        moving_box()
        hidden_stays_hidden()
        shown_at_the_frame()
    if a.quick:
        print(f"{len(fails)} failed")
        return 1 if fails else 0
    if a.ideas:
        ideas(out, take)
        guide_examples(out, take)
        print(f"{len(fails)} failed")
        return 1 if fails else 0

    if a.cold:
        coldfix(out, take)
        half_capture(out)
        print(f"{len(fails)} failed")
        return 1 if fails else 0
    if a.marks:
        marks(out, take)
        print(f"{len(fails)} failed")
        return 1 if fails else 0
    if a.planning:
        planning(out, take)
        print(f"{len(fails)} failed")
        return 1 if fails else 0

    if not (a.picks or a.part):
        side_by_side(a)
        print(f"{len(fails)} failed")
        return 1 if fails else 0

    plain = ("beat", "overlay", "pip", "stack", "split")
    catalog = json.loads((SCRIPTS.parent / "catalog" / "options.json").read_text(encoding="utf-8"))
    ck("names and descriptions use plain words only", not [
        o["id"] for o in catalog["options"] if any(w in plain for w in (o["name"] + " " + o["line"]).lower()
                                                   .replace(",", " ").replace(".", " ").split())])

    reel = make_reel(out, "twelve", take)
    old = read(reel)
    ck("a map made before this change still loads", not beat_schema.beat_map_problems(old))

    code, said, result, took = pick(reel)
    print(said)
    print(f"info: first run {took:.0f} s")
    # With the engine in, the looks that show you over a picture also cut you out at the frames pictured.
    ck("the whole reel's pictures in a few minutes at most (face step and cutout stills included)", took < 300, f"{took:.0f} s")
    if not ck("auto_pick runs", code == 0 and result is not None, said[-800:]):
        return 1
    check_picks("punch-ins", reel, result)
    ghost_slots(out, reel)

    code, said, again, took = pick(reel)
    print(f"info: second run {took:.0f} s")
    ck("same inputs give the same picks", code == 0 and choices(again) == choices(result), said[-400:])
    ck("pictures already made are not made again", code == 0 and "Made 0 new pictures" in said, said[-400:])

    fresh = make_reel(out, "twelve-again", take)
    code, said, other, _ = pick(fresh, "--no-pictures")
    ck("a second reel with the same words gets the same picks", code == 0 and choices(other) == choices(result),
       said[-400:])

    # A track left from an earlier look at the reel, with no Send yet (a plan rebuilt, say): pictures still draw.
    (fresh / "work" / "scale_track.json").write_text("{}", encoding="utf-8")
    code, said, _, _ = pick(fresh)
    ck("an old zoom file with no Send loses no picture", code == 0 and "Couldn't make the picture" not in said, said[-600:])

    # A user's own pick survives: line 3 gets their number card, line 2's card is removed by them.
    doc = read(reel)
    mine = copy.deepcopy(doc)
    mine["beats"][2].update(layout="full", scene={"id": "callout", "slots": {"text": "same problem"}})
    had = mine["beats"][1]["scene"]
    mine["beats"][1].update(scene=None, layout="full", broll=None)
    (reel / "beat-map.state.json").write_text(json.dumps(mine), encoding="utf-8")
    code, said, third, _ = pick(reel)
    after = read(reel)
    ck("a scene the user added stays", code == 0 and after["beats"][2] == mine["beats"][2], said[-400:])
    ck("a scene the user removed stays removed",
       code == 0 and (had is None or after["beats"][1]["scene"] is None), after["beats"][1])
    ck("the user's lines are marked as theirs", code == 0 and third["beats"][2]["user"] is True)
    # ... and survives the plan being rebuilt (make_beat_map --replace), then picked again.
    code, said = py(SCRIPTS / "make_beat_map.py", "--reel-dir", reel, "--plan", reel / "plan.json", "--replace")
    code2, said2, _, _ = pick(reel, "--no-pictures")
    rebuilt = read(reel)
    ck("the user's scene survives a rebuilt plan and a new pick",
       code == 0 and code2 == 0 and rebuilt["beats"][2]["scene"] == mine["beats"][2]["scene"], said + said2)
    ck("Claude's own cards are not mistaken for the user's after a rebuild",
       "Kept your picks on 2 of 2" in said or "Kept your picks on 1 of 1" in said, said)

    # A 0.2.4 map the user had already edited (layout differs from what Claude proposed).
    edited = make_reel(out, "old-map", take)
    doc = read(edited)
    doc["beats"][4]["layout"] = "pip"
    doc["notes"]["b_007"] = "keep this one simple"
    (edited / "beat-map.state.json").write_text(json.dumps(doc), encoding="utf-8")
    code, said, _, _ = pick(edited, "--no-pictures")
    after = read(edited)
    ck("a layout the user changed on an old map is kept", code == 0 and after["beats"][4] == doc["beats"][4], said[-400:])
    ck("a line the user left a note on is left alone", code == 0 and after["beats"][6] == doc["beats"][6])

    switch = make_reel(out, "layouts", take)
    doc = read(switch)
    doc["edit_style"] = {"style": "layout-switch"}
    (switch / "beat-map.state.json").write_text(json.dumps(doc), encoding="utf-8")
    code, said, result2, took = pick(switch)
    print(f"info: layout-switch reel {took:.0f} s")
    if ck("layout reels run", code == 0 and result2 is not None, said[-800:]):
        check_picks("layout switches", switch, result2)

    rules = make_reel(out, "rules-only", take, jobs=False)
    code, said, result4, _ = pick(rules, "--no-pictures")
    ck("without Claude's jobs file the rules still pick, and never a number that wasn't said",
       code == 0 and len(result4["beats"]) == 12 and not [b for b, (text, _, _) in zip(result4["beats"], LINES)
       if b["pick"]["option"] in ("big-number", "count-up") and not any(c.isdigit() for c in text)], said[-400:])

    low = make_reel(out, "low", take)
    code, said, result3, _ = pick(low, "--level", "low")
    ck("at Low there is nothing to pick", code == 0 and result3["nothing_to_pick"] is True and
       all(b["pick"]["option"] == "just-me" and not b["alts"] for b in result3["beats"]), said[-400:])

    if a.sheet:
        sheet(out / "videos" / "twelve", result, Path(a.sheet))
    print(f"{len(fails)} failed")
    return 1 if fails else 0


def sheet(reel, result, path):
    """One row per line: the words, then the pick (framed) and the other choices, each with its plain name."""
    from PIL import Image, ImageDraw, ImageFont
    fonts = PLUGIN / "runtime" / "fonts"
    ttf = next(iter(sorted(fonts.glob("*.ttf"))), None)
    font = (lambda s: ImageFont.truetype(str(ttf), s)) if ttf else (lambda s: ImageFont.load_default(size=s))
    cw, ch, left, pad = 270, 480, 330, 12
    rows = result["beats"]
    img = Image.new("RGB", (left + 4 * (cw + pad) + pad, len(rows) * (ch + 56) + pad), "#f4f1ea")
    d = ImageDraw.Draw(img)

    def wrap(text, x, y, width, size, fill):
        line = ""
        for word in text.split() + [None]:
            trial = (line + " " + word).strip() if word else line
            if word and d.textlength(trial, font=font(size)) <= width:
                line = trial
                continue
            d.text((x, y), line, font=font(size), fill=fill)
            y += size + 6
            line = word or ""
        return y

    for r, beat in enumerate(rows):
        y = pad + r * (ch + 56)
        yy = wrap(f"Line {r + 1}: {beat['line']}", pad, y + 4, left - 2 * pad, 24, "#111111")
        yy = wrap(beat["job_label"], pad, yy + 8, left - 2 * pad, 18, "#1f4d3a")
        wrap(beat["why"], pad, yy + 8, left - 2 * pad, 17, "#555555")
        for c, option in enumerate([beat["pick"], *beat["alts"]][:4]):
            x = left + c * (cw + pad)
            if option["preview"]:
                img.paste(Image.open(reel / option["preview"]).resize((cw, ch)), (x, y))
            if c == 0:
                d.rectangle([x - 4, y - 4, x + cw + 3, y + ch + 3], outline="#d9582b", width=5)
            wrap(("CLAUDE'S PICK: " if c == 0 else "") + option["name"], x, y + ch + 8, cw, 18,
                 "#d9582b" if c == 0 else "#111111")
    img.save(path)


if __name__ == "__main__":
    sys.exit(main())
