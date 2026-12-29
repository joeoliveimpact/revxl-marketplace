"""The 13 looks of 0.2.6: their contract, and (--shots) that the words fit wherever the longest, shortest and
fastest lines put them.

usage: python -X utf8 -I tests/editor/looks2_test.py [--plugin <dir>] [--shots] [--scene <id> ...]
--shots opens the editor's own Chrome (needs EDITOR_SE_HOME): text only, at frame 0, on every landing, at rest and on
the last frame. Prints PASS/FAIL per check; exit 0 = all passed. The full renders are scene_render_test.py's.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
ap.add_argument("--plugin", type=Path, default=ROOT / "plugins" / "editor-superengine")
ap.add_argument("--shots", action="store_true")
ap.add_argument("--scene", action="append")
a = ap.parse_args()
PLUGIN = a.plugin.resolve()
for p in (PLUGIN / "skills" / "_shared", PLUGIN / "skills" / "editor-doctor" / "scripts", PLUGIN / "scripts",
          PLUGIN / "skills" / "reel-canvas-build" / "scripts"):
    sys.path.insert(0, str(p))
import scene_check  # noqa: E402

BEHIND = ("rising-bars", "hanging-sign", "glow-word", "route-map", "big-word")
LOOKS = ("split-reveal", "stamp", "photo-stack", "review-card", "phone-demo", "drop-callout", "ring-point",
         "price-tag") + BEHIND
NUMBERS = ("drop-callout", "rising-bars", "route-map", "price-tag")  # their words must be said on the line
PICTURES = {"split-reveal": 2, "photo-stack": 3, "phone-demo": 1, "drop-callout": 1, "ring-point": 1, "price-tag": 1}
SAFE = (60, 220, 960, 1470)
HEAD_TOP = 760  # where the engine puts a front speaker's hair
fails = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail and not ok else ""), flush=True)
    if not ok:
        fails.append(name)


def contract(sid):
    folder = PLUGIN / "scenes" / sid
    if not (folder / "scene.json").is_file():
        return ck(f"{sid}: the look is there", False)
    bad = scene_check.scene_problems(folder)
    ck(f"{sid}: passes the scene check", not bad, bad[:3])
    spec = json.loads((folder / "scene.json").read_text(encoding="utf-8"))
    html = (folder / "scene.html").read_text(encoding="utf-8")
    params = spec["params"]
    ck(f"{sid}: a saved style and the word times can reach it", {"accent", "font", "quiet", "t1"} <= set(params))
    ck(f"{sid}: {'goes behind the speaker' if sid in BEHIND else 'stays in front'}",
       spec.get("layer") == ("behind" if sid in BEHIND else None))
    ck(f"{sid}: a full screen look says so, a small one doesn't",
       spec["kind"] == ("overlay" if sid in ("stamp", "drop-callout", "ring-point", "price-tag") else "takeover"))
    if spec["kind"] == "overlay" or sid in BEHIND:
        ck(f"{sid}: it can sit on the user's own footage", params["back"]["enum"] == ["place", "clear"])
    if sid in NUMBERS:
        ck(f"{sid}: a number that isn't said is refused", any("transcript" in p for p in scene_check.fill_problems(
            sid, {"id": sid, "slots": {k: s["default"] for k, s in spec["slots"].items()}, "params": {}},
            scenes=PLUGIN / "scenes", words=["nothing", "here"])))
    slots = [n for n, p in params.items() if p["type"] == "image"]
    needs = [n for n in params if n.startswith("need")]
    ck(f"{sid}: every picture slot starts empty and says what it needs", len(slots) == PICTURES.get(sid, 0)
       and len(needs) == len(slots) and all(params[n]["default"] == "" for n in slots)
       and all(params[n]["default"] and params[n]["maxChars"] <= 28 for n in needs), (slots, needs))
    ck(f"{sid}: only the neutral lettering", "Montserrat" not in html and "italic" not in html.lower())
    if sid == "review-card":
        ck("review-card: no stars unless the user gave them", params["stars"]["default"] == 0)


def shots(ids):
    import runtime as rt
    import scene_render
    from PIL import Image

    puppeteer = rt.state_dir() / "hyperframes/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
    with tempfile.TemporaryDirectory(prefix="looks2-", ignore_cleanup_errors=True) as tmp:
        tmp, jobs, names = Path(tmp), [], []
        shutil.copytree(PLUGIN / "runtime" / "fonts", tmp / "fonts")
        (tmp / "vendor").mkdir()
        shutil.copy2(PLUGIN / "runtime/gsap/gsap.min.js", tmp / "vendor/gsap.min.js")
        for sid in ids:
            spec = json.loads((PLUGIN / "scenes" / sid / "scene.json").read_text(encoding="utf-8"))
            html = (PLUGIN / "scenes" / sid / "scene.html").read_text(encoding="utf-8")
            html = html.replace("</head>", scene_render.TEXT_ONLY_CSS + "</head>", 1)
            base = {k: x["default"] for part in ("slots", "params") for k, x in spec[part].items()}
            need = {k: "W" * 28 for k in base if k.startswith("need")}
            fills = {"longest": {**{k: "W" * s["maxChars"] for k, s in spec["slots"].items()}, **need},
                     "real words": {k: ("Extraordinarily good " * 9)[:s["maxChars"]].strip()
                                    for k, s in spec["slots"].items()},
                     "one letter": {k: "I" if s.get("required") else "" for k, s in spec["slots"].items()}}
            for label, words in fills.items():
                for back in spec["params"].get("back", {}).get("enum", [None]):
                    fill = {**base, **words, **({"back": back} if back else {})}
                    for seconds in (1.5, 12):
                        times = sorted(p["default"] for n, p in spec["params"].items() if re.fullmatch(r"t\d", n))
                        if seconds == 12:  # late words on a long line, and the 1.5 s line keeps its early ones
                            times = [t + 6 for t in times if t]
                            fill = {**fill, **{f"t{i + 1}": t for i, t in enumerate(times)}}
                        page = tmp / f"{sid}-{seconds}.html"
                        page.write_text(re.sub(r'(data-composition-id="%s"[^>]*data-duration=")[\d.]+' % sid,
                                               r"\g<1>%s" % seconds, html), encoding="utf-8")
                        for t in sorted({0, *(min(x, seconds - .04) for x in times), *(min(x + .5, seconds - .04)
                                                                                        for x in times), seconds - .04}):
                            out = tmp / f"s{len(jobs)}.png"
                            jobs.append(dict(html=str(page), sid=sid, seconds=t, out=str(out), scale=.5, variables=fill))
                            names.append(((sid, label + (f", {back}" if back else ""), f"{seconds} s line at {t:.2f} s",
                                           t >= seconds - .05), out))
        listing = tmp / "jobs.json"
        listing.write_text(json.dumps(jobs), encoding="utf-8")
        run = subprocess.run([rt.tool("node"), str(PLUGIN / "skills/reel-canvas-build/scripts/seek_snapshot.cjs"),
                              "--shots", str(puppeteer), rt.tool("chrome"), str(listing)],
                             capture_output=True, text=True, encoding="utf-8", timeout=840)
        ck("every page opens and every moment is drawn", run.returncode == 0 and run.stdout.count(" ok") == len(jobs),
           (run.stdout[-300:], run.stderr[-300:]))
        # One line per look, words and place: every moment of both lengths has to pass.
        groups = {}
        for (sid, what, when, last), out in names:
            box = None
            if out.exists():
                with Image.open(out) as im:
                    alpha = im.convert("RGBA").getchannel("A")
                    if sid == "big-word":  # the letters themselves, not their soft shadow
                        alpha = alpha.point(lambda a: 255 if a >= 128 else 0)
                    box = alpha.getbbox()
            groups.setdefault((sid, what), []).append((when, last, box and [2 * v for v in box]))
        for (sid, what), seen in groups.items():
            out = [(when, box) for when, _, box in seen if box and not (
                box[0] >= SAFE[0] and box[1] >= SAFE[1] and box[2] <= SAFE[2] and box[3] <= SAFE[3])]
            ck(f"{sid}, {what}: the words stay clear of Instagram's buttons in all {len(seen)} moments", not out, out[:2])
            ck(f"{sid}, {what}: the words are there to read at the end", all(box for _, last, box in seen if last))
            if sid == "big-word":  # the head (top about y 760) covers only the foot of the word, never its middle
                hid = [(when, box) for when, last, box in seen
                       if last and box and not 0 <= box[3] - HEAD_TOP <= .25 * (box[3] - box[1])]
                ck(f"{sid}, {what}: the head just overlaps the word's lower edge", not hid, hid[:2])
            elif sid in BEHIND:
                low = [(when, box) for when, last, box in seen if last and box and box[3] > 780]
                ck(f"{sid}, {what}: there is room for the speaker below", not low, low[:2])


ids = a.scene or list(LOOKS)
for look in ids:
    contract(look)
if a.shots:
    shots(ids)
print(f"{len(fails)} failed")
sys.exit(1 if fails else 0)
