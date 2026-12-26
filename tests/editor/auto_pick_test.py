"""Heavy: Claude's pick for every line of a made-up 12-line reel, with a preview picture for each.

usage: python -X utf8 -I tests/editor/auto_pick_test.py <out_dir> <take.mp4> [--sheet <png>]
Requires EDITOR_SE_HOME (ffmpeg, node, chrome, hyperframes' puppeteer). <take.mp4> is a 1080x1920 30 fps talking
head of 45 s. The face step's answer is kept in <out_dir>/anchors.json, so only the first run pays for it.
--sheet also saves the contact sheet (every line: the pick and three others, with the words).
Prints PASS/FAIL per check; exit 0 = all passed.
"""
import argparse
import copy
import json
import os
import shutil
import subprocess
import sys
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


def make_reel(out, name, take, jobs=True):
    """A fresh 12-line reel. jobs=False: no line-jobs file, so the plain rules decide."""
    reel = out / "videos" / name
    shutil.rmtree(reel, ignore_errors=True)
    (reel / "work" / "renders").mkdir(parents=True)
    os.link(take, reel / "work" / "renders" / "master-100x.mp4")
    words, segs, beats, marks, start = [], [], [], [], 0
    for text, line_marks, seconds in LINES:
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
    cache = out / "anchors.json"
    if cache.is_file():
        shutil.copy2(cache, reel / "work" / "anchors.json")
    return reel


def pick(reel, *args):
    t0 = time.perf_counter()
    code, said = py(SCRIPTS / "auto_pick.py", "--reel-dir", reel, *args)
    took = time.perf_counter() - t0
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
    over_you = [o for o in shown if o["scene"] and o["scene"]["params"].get("stage") not in ("light", "dark")]
    loose = [(o["option"], o["card_box"], o.get("span")) for o in over_you
             if not (o.get("span") and o["span"][0] - 1 <= o["card_box"][1] and o["card_box"][3] <= o["span"][1] + 1)]
    ck(f"{label}: every card over you says how far up and down it may go", over_you and not loose, loose)
    missing = [o["option"] for o in shown if not (o["preview"] and (reel / o["preview"]).is_file())]
    ck(f"{label}: every choice has its picture", not missing, missing)
    ck(f"{label}: every line offers three other choices", all(len(b["alts"]) == 3 for b in beats),
       [len(b["alts"]) for b in beats])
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


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out")
    ap.add_argument("take")
    ap.add_argument("--sheet")
    a = ap.parse_args()
    out, take = Path(a.out), Path(a.out) / "take.mp4"
    out.mkdir(parents=True, exist_ok=True)
    if not take.is_file():
        shutil.copy2(a.take, take)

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
    ck("the whole reel's pictures in about 90 seconds (face step included)", took < 150, f"{took:.0f} s")
    if not ck("auto_pick runs", code == 0 and result is not None, said[-800:]):
        return 1
    anchors = reel / "work" / "anchors.json"
    if anchors.is_file():
        shutil.copy2(anchors, out / "anchors.json")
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
