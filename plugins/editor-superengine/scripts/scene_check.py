"""The scene validator (G2-a, G2-b registry rules; stdlib only): checks the shipped scenes and one beat's scene fill.

The scene contract. A scene is a folder scenes/<id>/ holding exactly what a beat's `scene:{id, slots, params}`
needs to render it:
  scene.json   {id, category, kind, slots, dur, params, source, licence}
               id       = the folder name
               category = what the scene is, one of lower-third, callout, counter, list, quote, stat-card,
                          hook-title, cta-end-card, slots, cover-title (an own scene's category is its id; a vendored scene names
                          the category it fills, e.g. hf-counter is "counter")
               kind     = "overlay" (sits over the a-roll, leaves most of the frame clear) or
                          "takeover" (may fill the frame), or "world" (reel scenes only)
               area     = world only, required full|stack|split; authored at compose.world_area()'s size
               holds    = world only, required non-empty list of non-negative seconds or number param names;
                          check text 0.25 s after each hold (clamped to the last frame), plus the last frame
               caption_band = world only, required [y0, y1] inside the area's local height, at least 150 px tall;
                          full keeps 220 <= y0 < y1 <= 1470, suggested [1320, 1470]; text stays out at holds
               slots    = {<name>: {maxChars: int >= 1, default: sample text, required?: boolean, hint?}}: the words a beat fills in
               dur      = [min_s, max_s], 0 < min <= max
               layer    = optional "behind": on a line that shows the speaker's cutout, it is painted behind them
               params   = {<name>: {type: number|string|boolean|color|image, default, min?, max?, maxChars?, enum?, hint?, word?}}
                          image = a picture slot, default "" (the scene draws its own "Your photo here"); a fill
                          gives a path inside the reel folder that has a footage ledger row, and the scene gets
                          ./assets/<name>
                          word = optional cut-word id (w_0013) on a reel scene's numeric t1, t2, ... param;
                          shape only here; compose and Motion review check its time against work/word_map.json
                          enum = the only values a fill may give: a non-empty list of the param's type, holding
                          the default
               source, licence = where it came from and under what terms (never empty); licence "own" =
                          written by us, anything else = vendored (see registry-allow.json below)
  scene.html   a HyperFrames composition at the world's area size, otherwise 1080x1920:
               - root element data-composition-id="<id>" with data-duration inside dur, CSS z-index in the
                 scene band 400-499 (nothing in the scene outside it), and no background on html, body or the
                 root (only the scene's own cards and plates are filled; their class is "plate")
               - slots and params arrive as HyperFrames variables: <html data-composition-variables> declares
                 every slot (type string) and param with scene.json's defaults, the script reads
                 window.__hyperframes.getVariables(), and each slot's text goes into its data-slot="<name>"
                 element; `accent` and `font` are params so a saved style can override the look
               - offline: GSAP only from <script src="./vendor/gsap.min.js"> (the shipped runtime/gsap copy,
                 never inlined), no remote URL anywhere, fonts only from local @font-face rules whose file is
                 in runtime/fonts (a render copies them to ./fonts), every family and weight used declared
               - deterministic: one paused GSAP timeline, registered as window.__timelines["<id>"]; no
                 Math.random, Date.now, new Date, performance.now, setTimeout, setInterval,
                 requestAnimationFrame; no CSS @keyframes, animation or transition; centring with GSAP
                 xPercent/yPercent, never CSS translate(-50%...) or translate: -50%
  preview.png  a real 9:16 PNG thumbnail rendered from the scene (tests/editor/scene_render_test.py
               --write-previews), never hand-made; optional for reel scenes before rendering
Assets: any other file in a scene folder that is not a font (.woff2 .woff .ttf .otf), and any non-font file
scene.html references (src/href/poster/url(...) or a quoted image, audio or video file name; not ./vendor/gsap.min.js,
./fonts/*, #fragments or data: URIs), must be listed by file name in that scene's registry-allow.json `files`
(and a file in the folder must match that entry's sha256), or the scene FAILs as an unconfirmed asset. An own
scene has no entry, so it may hold no asset at all.

scenes/registry-allow.json: the vetted registry items, a JSON list of entries (or {"items": [...]}), one per item,
  {id, category, source: "registry/<path>", tag, tag_commit, files: [{path, blob, sha256}],
   ours_sha256, changed, licence, verdict: "allowed"|"refused", reason}
It is required only when a vendored scene (licence not "own") exists; a tree of own scenes needs none. A vendored
scene FAILs unless its id has exactly one entry with verdict "allowed" and the scene's category, the sha256 of its
scene.html equals ours_sha256, and scene.html carries the header comment on line 2, right after a line-1
<!doctype html> (or on line 1 when there is no doctype; a header any further down FAILs)
  <!-- Adapted from HyperFrames <source> (https://github.com/heygen-com/hyperframes, tag <tag>, <first 8 of
  tag_commit>), Apache License 2.0, Copyright 2026 HeyGen, Inc. Modified by editor-superengine: <what changed>. -->
(whitespace may wrap; the URL in this one comment is not a reach to the internet). A refused item ships no folder.

A fill is one beat's `scene` object {id, slots, params} (a whole beat holding one is accepted too). Every slot
is given (use "" to leave an optional slot empty; required slots need non-blank text), no slot is longer than its
maxChars, no unknown slot or param, every param
has its type and range. The counter's display (prefix + value with commas and decimals + suffix) fits its
maxChars, and so does its start (prefix + from + suffix); from lies between 0 and the value, so no number shown
mid-count is longer than the final one. On a whole beat the counter's value equals the beat's value.
The counter rules apply to every scene of category "counter" (each rule only where the scene has that param).
Never invent numbers (VES-3 f): for categories counter and stat-card, params.value and every number written in
the slot text must appear in the transcript. "Appears" means some number said in the transcript is equal
in value: commas are dropped, so "1,200" and "1200" match; a k/m/b or thousand/million/billion right after a
number scales it, so "1.2k" and "1.2 thousand" read as 1200 (and also match the bare 1.2, so a counter showing
1.2 with the suffix "M" matches "1.2 million"); $ and % are ignored. Numbers spelled out in words
("forty-seven") are not read, so they never count as said. No transcript = fail, never a pass.

  scene_check.py check [<scenes dir>]
  scene_check.py fill <scene id> <fill.json> [--transcript <words.json>] [--scenes DIR] [--reel DIR]
  scene_check.py --selftest
Prints one "OK <id>" or one "FAIL <id>: <reason>" per problem; exit 0 only when everything passes, 1 when
something fails, 2 when the check itself could not run.
"""
import argparse
import hashlib
import json
import math
import re
import shutil
import struct
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

P = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(P / "skills" / "_shared"))
sys.path.insert(0, str(P / "skills" / "editor-doctor" / "scripts"))
sys.path.insert(0, str(P / "skills" / "reel-canvas-build" / "scripts"))
from win_encoding import ensure_utf8_output  # noqa: E402
from offline_selftest import REMOTE, INLINE_SCRIPT, GSAP_MARKS  # noqa: E402  (the S1c offline rules, reused)
from beat_schema import load_words, SchemaError, safe_relpath  # noqa: E402  (S3/S6a transcript word lists)
import bundled_fonts  # noqa: E402

SCENES = P / "scenes"
FONTS = P / "runtime" / "fonts"
GSAP_SRC = "./vendor/gsap.min.js"
FILES = ("scene.html", "scene.json", "preview.png")
KEYS = ("id", "category", "kind", "slots", "dur", "params", "source", "licence")
WORLD_KEYS = ("holds", "caption_band", "area")
CATEGORIES = ("lower-third", "callout", "counter", "list", "quote", "stat-card", "hook-title", "cta-end-card", "slots", "cover-title")
KINDS = ("overlay", "takeover", "world")
REEL_ID = re.compile(r"reel-[a-z0-9][a-z0-9-]{0,58}")
SCENE_ID = re.compile(r"[a-z0-9][a-z0-9-]*")
PARAM_TYPES = ("number", "string", "boolean", "color", "image")
PICTURES = (".png", ".jpg", ".jpeg", ".webp")
NUMBER_SCENES = ("counter", "stat-card")  # categories that show a number, so VES-3 f applies
ALLOW = "registry-allow.json"
ENTRY_KEYS = ("id", "category", "source", "tag", "tag_commit", "files", "ours_sha256", "changed", "licence",
              "verdict", "reason")
FONT_EXT = (".woff2", ".woff", ".ttf", ".otf")
HEADER = ("Adapted from HyperFrames {source} (https://github.com/heygen-com/hyperframes, tag {tag}, {commit}), "
          "Apache License 2.0, Copyright 2026 HeyGen, Inc. Modified by editor-superengine: ")
LEAD_COMMENT = re.compile(r"\A(?:<!doctype html>\n)?<!--(.*?)-->", re.S)  # line 1, or line 2 after <!doctype html>
ASSET_REFS = (re.compile(r"\b(?:src|href|poster)\s*=\s*[\"']([^\"']+)[\"']", re.I),
              re.compile(r"url\(\s*[\"']?([^\"')]+)", re.I),
              re.compile(r"[\"']([^\"'\s<>]+\.(?:png|jpe?g|gif|webp|avif|svg|mp3|wav|ogg|m4a|aac|flac|mp4|mov|webm))[\"']", re.I))
BAND = (400, 499)
W, H = 1080, 1920
BANNED = [
    (re.compile(r"@keyframes", re.I), "uses CSS @keyframes; put every move on the scene's GSAP timeline (TRI-4)"),
    (re.compile(r"\banimation(-[a-z]+)?\s*:", re.I), "uses a CSS animation; put every move on the GSAP timeline (TRI-4)"),
    (re.compile(r"\btransition(-[a-z]+)?\s*:", re.I), "uses a CSS transition; put every move on the GSAP timeline (TRI-4)"),
    (re.compile(r"translate(?:X|Y|3d)?\(\s*-50%", re.I),
     "centres with CSS translate(-50%...); centre with GSAP xPercent: -50 / yPercent: -50 instead (TRI-4)"),
    (re.compile(r"(?<![\w-])translate\s*:[^;}]*-50%", re.I),
     "centres with the CSS translate property (-50%); centre with GSAP xPercent: -50 / yPercent: -50 instead (TRI-4)"),
]
NONDETERMINISTIC = ("Math.random", "Date.now", "new Date", "performance.now", "setTimeout", "setInterval",
                    "requestAnimationFrame")
GENERIC_FONTS = {"serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "emoji", "math",
                 "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded"}
FONT_KEYWORDS = {"inherit", "initial", "unset", "revert"}
# Group 1 is what puts a number below zero: a minus stuck to it (not the dash of a range or a name) or the word.
NUM = re.compile(r"((?<![\w.,\-\u2212])[-\u2212](?=[$\u00a3\u20ac]?\d)[$\u00a3\u20ac]?"
                 r"|\b(?:minus|negative)\s+(?=[$\u00a3\u20ac]?\d)[$\u00a3\u20ac]?)?"
                 r"(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:\s*(thousand|million|billion|bn|k|m|b)(?![a-z]))?", re.I)
SCALE = {"k": 1e3, "thousand": 1e3, "m": 1e6, "million": 1e6, "b": 1e9, "bn": 1e9, "billion": 1e9}
HEX = re.compile(r"#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})", re.I)


def _check_id(sid):
    if (not isinstance(sid, str) or not SCENE_ID.fullmatch(sid)
            or sid.startswith("reel-") and not REEL_ID.fullmatch(sid)):
        raise ValueError("Unsafe scene id; use lowercase letters, digits and hyphens.")


def scene_dir(sid, reel=None):
    """Resolve one safe scene id, keeping catalog and reel scenes in separate trees."""
    _check_id(sid)
    if sid.startswith("reel-"):
        if reel is None:
            raise ValueError(f"Scene {sid} needs a reel directory.")
        base = Path(reel) / "motion"
    else:
        base = SCENES
    folder = base / sid
    if not folder.is_dir():
        raise ValueError(f"Scene {sid} folder is missing: {folder}")
    if not folder.resolve().is_relative_to(base.resolve()):
        raise ValueError(f"Scene {sid} folder points outside its scene directory.")
    return folder


def show(v, n=60):
    s = repr(v)
    return s if len(s) <= n else s[:n] + "..."


# ---- numbers (VES-3 f) -----------------------------------------------------------------------------------
def numbers(text):
    """[(value, mantissa)] for every number written in text; mantissa is the number before any k/m/b."""
    out = []
    for m in NUM.finditer(text):
        base = float(m.group(2).replace(",", "") + (m.group(3) or "")) * (-1 if m.group(1) else 1)
        out.append((base * SCALE.get((m.group(4) or "").lower(), 1), base))
    return out


def said(value, heard):
    """True when value equals a number heard in the transcript (its scaled value or its bare mantissa)."""
    close = lambda a, b: abs(a - b) <= 1e-9 * max(1.0, abs(a))  # noqa: E731
    return any(close(value, v) or close(value, m) for v, m in heard)


def display(params):
    """The counter's final text, as scene.html's fmt() writes it."""
    d = max(0, min(2, round(params.get("decimals", 0))))
    return f"{params.get('prefix', '')}{params['value']:,.{d}f}{params.get('suffix', '')}"


# ---- picture slots ---------------------------------------------------------------------------------------
def picture_file(reel, rel):
    """(the picture, its footage row) for an image param's value: a file inside the reel folder, in the footage list,
    with the bytes it was listed with. ValueError with the plain reason otherwise."""
    sys.path.insert(0, str(P / "skills" / "_shared" / "checks"))
    import footage_check
    if not safe_relpath(rel):
        raise ValueError(f"the picture {show(rel)} must be a file inside the reel folder")
    reel = Path(reel).resolve()
    path = (reel / rel).resolve()
    if not path.is_relative_to(reel):
        raise ValueError(f"the picture {show(rel)} points outside the reel folder; it must be inside the reel folder")
    if path.suffix.lower() not in PICTURES:
        raise ValueError(f"the picture {path.name} is not a PNG, JPG or WebP picture")
    if not path.is_file():
        raise ValueError(f"the picture {path.name} is missing from the reel folder")
    want = footage_check.normalized(path)
    rows = [r for r, clip in footage_check.resolve_rows(reel, footage_check.rows(reel))
            if footage_check.normalized(clip) == want]
    if not rows:
        raise ValueError(f"the picture {path.name} is not in the footage list yet; add it with the footage step")
    digest = footage_check.digest(path)
    good = [r for r in rows if r.get("sha256") == digest]
    if not good:
        raise ValueError(f"the picture {path.name} changed after it was added; put the original back or add it again")
    return path, good[-1]


# ---- check: one scene folder ---------------------------------------------------------------------------
def spec_problems(sid, spec):
    if not isinstance(spec, dict):
        return ["scene.json is not a JSON object"]
    out = [f"scene.json is missing {k}" for k in KEYS if k not in spec]
    out += [f"scene.json has an unknown key {show(k)}; the keys are {', '.join(KEYS)}"
            for k in spec if k not in KEYS + WORLD_KEYS + ("layer",)]
    if out:
        return out
    if "layer" in spec and spec.get("category") != "3d" and spec["layer"] != "behind":
        out.append('layer must be "behind", or left out')
    if spec["id"] != sid:
        out.append(f"scene.json id {show(spec['id'])} is not the folder name {show(sid)}")
    reel_scene = sid.startswith("reel-")
    if reel_scene:
        if not REEL_ID.fullmatch(sid):
            out.append("reel scene id must match reel- followed by lowercase letters, digits and hyphens (64 characters at most)")
        if spec["category"] != sid:
            out.append("a reel scene category must equal its id")
        if spec["licence"] != "own":
            out.append("a reel scene licence must be own")
    elif spec["category"] not in CATEGORIES:
        out.append(f"category {show(spec['category'])} must be one of {', '.join(CATEGORIES)}")
    if spec["kind"] not in KINDS:
        out.append(f"kind {show(spec['kind'])} must be overlay, takeover or world")
    if spec["kind"] == "world" and not reel_scene:
        out.append("kind world is only allowed for a reel- scene")
    if spec["kind"] == "world":
        if spec.get("area") not in ("full", "stack", "split"):
            out.append("area is required for a world scene; choose full, stack or split")
        holds = spec.get("holds")
        params = spec["params"] if isinstance(spec["params"], dict) else {}
        if not isinstance(holds, list) or not holds:
            out.append("holds must be a non-empty list of seconds or number param names")
        else:
            for hold in holds:
                param = params.get(hold) if isinstance(hold, str) else None
                value = param.get("default") if isinstance(param, dict) else hold
                if (isinstance(hold, str) and (not isinstance(param, dict) or param.get("type") != "number")
                        or not isinstance(value, (int, float)) or isinstance(value, bool)
                        or not math.isfinite(value) or value < 0):
                    out.append(f"holds entry {show(hold)} must be non-negative finite seconds or a number param name")
        band = spec.get("caption_band")
        # Full retains MB2's band limits; other areas use their own local height.
        band_lo, band_hi = 220, 1470
        if spec.get("area") in ("stack", "split"):
            from compose import world_area
            band_lo, band_hi = 0, world_area(spec["area"])[3]
        if not (isinstance(band, list) and len(band) == 2
                and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in band)
                and band_lo <= band[0] < band[1] <= band_hi and band[1] - band[0] >= 150):
            out.append(f"caption_band must be [y0, y1], {band_lo:g} <= y0 < y1 <= {band_hi:g}, at least 150 pixels tall")
    else:
        out.extend(f"{key} is only allowed on kind world" for key in WORLD_KEYS if key in spec)
    if not isinstance(spec["slots"], dict) or not spec["slots"]:
        out.append("slots must be an object with at least one slot")
    else:
        for name, s in spec["slots"].items():
            mc = s.get("maxChars") if isinstance(s, dict) else None
            if not (isinstance(mc, int) and not isinstance(mc, bool) and mc >= 1):
                out.append(f"slot {show(name)} needs a whole-number maxChars of 1 or more")
            elif not isinstance(s.get("default"), str) or len(s["default"]) > mc:
                out.append(f"slot {show(name)} needs default sample text no longer than its maxChars ({mc})")
            if isinstance(s, dict) and "required" in s and not isinstance(s["required"], bool):
                out.append(f"slot {show(name)} required must be true or false")
    d = spec["dur"]
    if not (isinstance(d, list) and len(d) == 2 and all(isinstance(x, (int, float)) and not isinstance(x, bool)
                                                         for x in d) and 0 < d[0] <= d[1]):
        out.append(f"dur {show(d)} must be [min seconds, max seconds] with 0 < min <= max")
    if not isinstance(spec["params"], dict):
        out.append("params must be an object")
    else:
        for name, p in spec["params"].items():
            if isinstance(p, dict) and "word" in p and not (
                    reel_scene and re.fullmatch(r"t[1-9][0-9]*", name) and p.get("type") == "number"
                    and isinstance(p["word"], str) and re.fullmatch(r"w_[0-9]{4,}", p["word"])):
                out.append(f"param {show(name)} word must be a cut-word id like w_0013 on a reel scene's number t param")
            if name in spec["slots"]:
                out.append(f"{show(name)} is both a slot and a param; rename one")
            if not isinstance(p, dict) or p.get("type") not in PARAM_TYPES:
                out.append(f"param {show(name)} needs a type: {', '.join(PARAM_TYPES)}")
            elif p.get("type") == "image" and p.get("default") != "":
                out.append(f'param {show(name)} is a picture slot, so its default must be ""')
            elif "default" not in p or value_problem(name, {k: x for k, x in p.items() if k != "enum"}, p["default"]):
                out.append(f"param {show(name)} needs a default of its own type and range")
            elif "enum" in p:
                e = p["enum"]
                if not (isinstance(e, list) and e):
                    out.append(f"param {show(name)} has an enum that isn't a non-empty list of allowed values")
                elif any(value_problem(name, {"type": p["type"]}, x) for x in e):
                    out.append(f"param {show(name)} has an enum value that isn't a {p['type']}")
                elif p["default"] not in e:
                    out.append(f"param {show(name)} has the default {show(p['default'])}, which isn't in its enum")
    for k in ("source", "licence"):
        if not (isinstance(spec[k], str) and spec[k].strip()):
            out.append(f"{k} must say where the scene came from and under what terms (it is empty)")
    return out


def value_problem(name, p, v):
    """A plain reason v doesn't fit param spec p, or None."""
    t = p["type"]
    if t == "number":
        if not isinstance(v, (int, float)) or isinstance(v, bool):
            return f"param {name} must be a number, not {show(v)}"
        if "min" in p and v < p["min"] or "max" in p and v > p["max"]:
            return f"param {name} {show(v)} must be between {p.get('min', '-')} and {p.get('max', '-')}"
    elif t == "boolean" and not isinstance(v, bool):
        return f"param {name} must be true or false, not {show(v)}"
    elif t == "string":
        if not isinstance(v, str):
            return f"param {name} must be text, not {show(v)}"
        if "maxChars" in p and len(v) > p["maxChars"]:
            return f"param {name} is {len(v)} characters; it fits {p['maxChars']} at most"
    elif t == "image" and not (v == "" or safe_relpath(v)):
        return f"param {name} must be a picture inside the reel folder, or empty, not {show(v)}"
    elif t == "color" and not (isinstance(v, str) and HEX.fullmatch(v)):
        return f"param {name} must be a hex colour like #4f8cff, not {show(v)}"
    if isinstance(p.get("enum"), list) and v not in p["enum"]:
        return f"param {name} can't be {show(v)}; it must be one of {', '.join(json.dumps(x) for x in p['enum'])}"
    return None


def font_faces(html):
    """{family: [src urls]} from the @font-face rules."""
    faces = {}
    for block in re.findall(r"@font-face\s*\{([^}]*)\}", html, re.I):
        fam = re.search(r"font-family\s*:\s*([^;]+)", block, re.I)
        src = re.search(r"\bsrc\s*:\s*([^;]+)", block, re.I)
        name = fam.group(1).strip().strip("\"'") if fam else ""
        faces.setdefault(name, []).extend(re.findall(r"(?:url|local)\(\s*[\"']?([^\"')]+)", src.group(1)) if src else [])
        if src and re.search(r"\blocal\(", src.group(1), re.I):
            faces[name].append("local()")
    return faces


def _font_declarations(text):
    out = {}
    for key, val in re.findall(r"([\w-]+)\s*:\s*([^;{}]+)", text):
        key, val = key.lower(), val.strip().removesuffix("!important").strip()
        if key == "font":
            match = re.match(r"(.*?)\b[\d.]+(?:px|pt|em|rem|%)(?:\s*/\s*[\d.]+(?:px|em|%)?)?\s+(.+)", val)
            if match:
                prefix, family = match.groups()
                weight = re.search(r"\b(?:[1-9]00|bold|bolder|lighter)\b", prefix)
                out.update({"font-family": family, "font-weight": weight[0] if weight else "400",
                            "font-style": "italic" if re.search(r"\bitalic\b", prefix) else "normal"})
        elif key in ("font-family", "font-weight", "font-style"):
            out[key] = val
    return out


def _font_families(value):
    return [f.strip().strip("\"'") for f in value.split(",") if f.strip()]


def _font_weight(value):
    named = {"normal": 400, "bold": 700}
    try:
        return int(named.get(value.lower(), value))
    except (ValueError, AttributeError):
        return None


class _FontElements(HTMLParser):
    """Enough DOM for inherited CSS font properties; never executes scene scripts."""
    def __init__(self, html):
        super().__init__()
        self.nodes, self.stack = [], []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        node = {"tag": tag, "attrs": dict(attrs), "parent": self.stack[-1] if self.stack else None}
        self.nodes.append(node)
        if tag not in {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}:
            self.stack.append(node)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i]["tag"] == tag:
                del self.stack[i:]
                break


def _font_selector(node, selector):
    """Match the ordinary tag/id/class/attribute descendant selectors used by render templates."""
    selector = selector.replace(":root", "html")
    parts = re.sub(r"::?[\w-]+(?:\([^)]*\))?", "", selector.strip()).replace(">", " > ").split()

    def atom(n, part):
        tag = re.match(r"^[a-zA-Z][\w-]*", part)
        if tag and n["tag"] != tag.group(0).lower():
            return False
        if any(n["attrs"].get("id") != ident for ident in re.findall(r"#([\w-]+)", part)):
            return False
        if any(cls not in n["attrs"].get("class", "").split() for cls in re.findall(r"\.([\w-]+)", part)):
            return False
        for key, _, value in re.findall(r"\[([\w-]+)(?:\s*([=])\s*[\"']?([^\]\"']+)[\"']?)?\]", part):
            if key not in n["attrs"] or value and n["attrs"][key] != value.strip():
                return False
        return True

    if not parts or not atom(node, parts[-1]):
        return False
    parent, i = node["parent"], len(parts) - 2
    while i >= 0:
        direct = parts[i] == ">"
        if direct:
            i -= 1
        if i < 0:
            return False
        while parent is not None and not atom(parent, parts[i]):
            if direct:
                return False
            parent = parent["parent"]
        if parent is None:
            return False
        parent, i = parent["parent"], i - 1
    return True


def font_problems(sid, html, default_families=()):
    """Check actual file descriptors and inherited CSS faces against the bundled registry."""
    out, declared = [], {}
    records = {r["file"]: r for r in bundled_fonts.faces()}
    clean = re.sub(r"/\*.*?\*/", "", html, flags=re.S)
    for block in re.findall(r"@font-face\s*\{([^}]*)\}", clean, re.I):
        desc = _font_declarations(block)
        family = desc.get("font-family", "").strip("\"'")
        weight = desc.get("font-weight", "400")
        style = desc.get("font-style", "normal")
        src = re.search(r"\bsrc\s*:\s*([^;]+)", block, re.I)
        urls = re.findall(r"url\(\s*[\"']?([^\"')]+)", src[1] if src else "", re.I)
        if not urls or src and re.search(r"\blocal\s*\(", src[1], re.I):
            out.append(f"{sid}: @font-face {family} {weight} must load a bundled font file, never local().")
        for url in urls:
            filename = url[len("./fonts/"):] if url.startswith("./fonts/") else None
            record = records.get(filename)
            if record is None or not (FONTS / filename).is_file():
                out.append(f"{sid}: @font-face {family} {weight} points at {url}; use ./fonts/<a file shipped in runtime/fonts>.")
                continue
            expected = record["weight"]
            expected = " ".join(map(str, expected)) if isinstance(expected, list) else str(expected)
            if family != record["family"] or style != record["style"] or weight != expected:
                out.append(f"{sid}: @font-face {family} {weight} {style} does not match bundled file {filename} "
                           f"({record['family']} {expected} {record['style']}).")
                continue
            low, high = bundled_fonts._range(record)
            declared.setdefault(family, []).append((low, high, style))
    body = re.sub(r"@font-face\s*\{[^}]*\}", "", clean, flags=re.I)
    css = " ".join(re.findall(r"<style\b[^>]*>(.*?)</style>", body, re.S | re.I))
    # A caller may supply only the generated caption CSS.
    if "<" not in body:
        css = body
    rules = []
    for selectors, block in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        props = _font_declarations(block)
        if props:
            for selector in selectors.split(","):
                specificity = (selector.count("#"), len(re.findall(r"[.\[:][\w-]+", selector)),
                               len(re.findall(r"(?:^|\s)[a-zA-Z]", selector)))
                rules.append((selector.strip(), props, specificity))
    seen = set()

    def check(families, weight, style):
        for index, family in enumerate(families):
            if family.lower() in FONT_KEYWORDS:
                continue
            key = family, weight, style, index == 0
            if key in seen:
                continue
            seen.add(key)
            if family not in declared:
                out.append(f"{sid}: font family {show(family)} has no @font-face in scene.html at weight {weight}; "
                           "use a bundled font file (HF-8).")
            elif index == 0 and (weight is None or not any(lo <= weight <= hi and st == style for lo, hi, st in declared[family])):
                out.append(f"{sid}: font {family} weight {weight} {style} has no matching @font-face in this page; the browser would fake it.")
            elif weight is not None and bundled_fonts.find(family, weight, style) is None:
                out.append(f"{sid}: font {family} weight {weight} {style} is not bundled with the editor.")

    nodes = _FontElements(body).nodes
    for node in nodes:
        props = dict(node["parent"].get("font", {})) if node["parent"] else {}
        if node["tag"] in {"b", "strong", "h1", "h2", "h3", "h4", "h5", "h6", "th"}:
            props["font-weight"] = "700"
        matching = [(specificity, i, declarations) for i, (selector, declarations, specificity) in enumerate(rules)
                    if _font_selector(node, selector)]
        for _, _, declarations in sorted(matching):
            props.update(declarations)
        props.update(_font_declarations(node["attrs"].get("style", "")))
        node["font"] = props
        if "font-family" in props:
            check(_font_families(props["font-family"]), _font_weight(props.get("font-weight", "400")),
                  props.get("font-style", "normal"))
    # Check declarations even when their sample element is not present (generated caption CSS).
    for selector, props, _ in rules:
        if "font-family" in props:
            check(_font_families(props["font-family"]), _font_weight(props.get("font-weight", "400")), props.get("font-style", "normal"))
    # Generated elements may have no sample DOM node. Validate every declared weight/style,
    # including an !important rule hidden by a sample's inline value, against the page's
    # known primary faces. This is deliberately conservative when a selector has no family.
    page_faces = set()
    for props in [node.get("font", {}) for node in nodes] + [props for _, props, _ in rules]:
        families = _font_families(props.get("font-family", ""))
        if families:
            page_faces.add((families[0], _font_weight(props.get("font-weight", "400")), props.get("font-style", "normal")))
    for selector, props, _ in rules:
        if not {"font-weight", "font-style"} & props.keys():
            continue
        families = _font_families(props.get("font-family", ""))
        candidates = [face for face in page_faces if not families or face[0] == families[0]]
        for family, weight, style in candidates:
            check([family], _font_weight(props["font-weight"]) if "font-weight" in props else weight,
                  props.get("font-style", style))
    for family in default_families:
        if family not in declared:
            check([family], 400, "normal")
    for family in re.findall(r"fontFamily\s*[:=]\s*[\"']([^\"']+)[\"']", body):
        if family not in declared:
            check([family], 400, "normal")
    # A script may set styles on generated elements that are absent from the sample DOM.
    script_families = set(default_families)
    for node in nodes:
        families = _font_families(node.get("font", {}).get("font-family", ""))
        if families:
            script_families.add(families[0])
    for script in INLINE_SCRIPT.findall(body):
        for block in re.findall(r"[^{}]+", script):
            weights = re.findall(r"\bfontWeight\s*[:=]\s*[\"']?([\w]+)", block)
            styles = re.findall(r"\bfontStyle\s*[:=]\s*[\"']?([\w]+)", block)
            if not weights and not styles:
                continue
            families = re.findall(r"\bfontFamily\s*[:=]\s*[\"']([^\"']+)[\"']", block) or sorted(script_families)
            for weight in weights or ["400"]:
                check(families, _font_weight(weight), styles[0] if styles else "normal")
    return out


def html_problems(sid, spec, html):
    out = []
    root = re.search(r"<[a-z]+\b[^>]*\bdata-composition-id\s*=\s*[\"']%s[\"'][^>]*>" % re.escape(sid), html, re.I)
    if not root:
        return [f"scene.html has no root element with data-composition-id=\"{sid}\""]
    tag = root.group(0)
    attr = lambda n: (re.search(r'\b%s\s*=\s*"([^"]*)"' % n, tag) or [None, None])[1]  # noqa: E731
    width, height = W, H
    if spec.get("kind") == "world" and spec.get("area") in ("full", "stack", "split"):
        from compose import world_area
        _, _, width, height = world_area(spec["area"])
    if (attr("data-width"), attr("data-height")) != (f"{width:g}", f"{height:g}"):
        if spec.get("kind") == "world":
            out.append(f"made at {attr('data-width')}x{attr('data-height')}, its area {spec.get('area')} is {width:g}x{height:g}")
        else:
            out.append(f"the root must be data-width=\"{W}\" data-height=\"{H}\"")
    if spec.get("kind") == "world":
        # Resolve size declarations on the three canvas elements, including inline styles.
        dom = _FontElements(html)
        css = re.sub(r"/\*.*?\*/", "", " ".join(re.findall(r"<style\b[^>]*>(.*?)</style>", html, re.S | re.I)), flags=re.S)
        for node in dom.nodes:
            if node["tag"] not in ("html", "body") and node["attrs"].get("id") != sid:
                continue
            sizes = {}

            def apply_sizes(block, specificity):
                for prop, value in re.findall(r"(?:^|;)\s*(width|height)\s*:\s*([^;{}]+)", block, re.I):
                    prop = prop.lower()
                    important = bool(re.search(r"!\s*important\s*$", value, re.I))
                    value = re.sub(r"!\s*important\s*$", "", value, flags=re.I).strip()
                    rank = (important, *specificity)
                    if prop not in sizes or rank >= sizes[prop][0]:
                        sizes[prop] = rank, value

            for selectors, block in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
                for selector in selectors.split(","):
                    if "::" in selector or not _font_selector(node, selector.strip()):
                        continue
                    specificity = (0, len(re.findall(r"#[\w-]+", selector)),
                                   len(re.findall(r"\.[\w-]+|\[|:(?!:)", selector)),
                                   len(re.findall(r"(?:^|[\s>+~])[a-zA-Z][\w-]*", selector.strip())))
                    apply_sizes(block, specificity)
            apply_sizes(node["attrs"].get("style", ""), (1, 0, 0, 0))
            actual = [sizes.get(k, (None, "missing"))[1] for k in ("width", "height")]
            if any(not re.fullmatch(r"\d+(?:\.\d+)?px", v, re.I) or float(v[:-2]) != want
                   for v, want in zip(actual, (width, height))):
                out.append(f"{node['tag']} CSS made at {actual[0]}x{actual[1]}, its area {spec.get('area')} is {width:g}x{height:g}")
    try:
        dur = float(attr("data-duration"))
        if isinstance(spec.get("dur"), list) and len(spec["dur"]) == 2 and not spec["dur"][0] <= dur <= spec["dur"][1]:
            out.append(f"the root's data-duration {dur} is outside dur {spec['dur']}")
    except (TypeError, ValueError):
        out.append("the root needs a data-duration in seconds")
    if not re.search(r"\bid\s*=\s*[\"']%s[\"']" % re.escape(sid), tag):
        out.append(f"the root element needs id=\"{sid}\" (the scene's CSS and script are scoped to it)")

    # slots and params arrive as HyperFrames variables
    used = set(re.findall(r"\bdata-slot\s*=\s*[\"']([^\"']+)[\"']", html))
    slots, params = set(spec["slots"]), set(spec["params"])
    out += [f"slot {show(s)} is in scene.json but no element in scene.html has data-slot=\"{s}\"" for s in sorted(slots - used)]
    out += [f"scene.html fills data-slot=\"{s}\" but scene.json has no slot {show(s)}" for s in sorted(used - slots)]
    m = re.search(r"<html\b[^>]*\bdata-composition-variables\s*=\s*'([^']*)'", html, re.I)
    try:
        decl = {d["id"]: d for d in json.loads(m.group(1))} if m else None
    except (ValueError, KeyError, TypeError):
        decl = None
    if decl is None:
        out.append("<html> needs data-composition-variables='[...]' declaring every slot and param")
    else:
        for name, declaration in sorted(decl.items()):
            if not isinstance(declaration.get("label"), str) or not declaration["label"].strip():
                out.append(f"variable {show(name)} needs a non-empty label in data-composition-variables")
            if declaration.get("type") not in ("string", "number", "color", "boolean", "enum", "font", "image"):
                out.append(f"variable {show(name)} type {show(declaration.get('type'))} must be one of "
                           "string, number, color, boolean, enum, font, image")
        for name in sorted(set(decl) - slots - params):
            out.append(f"scene.html declares the variable {show(name)} that scene.json doesn't have")
        for name in sorted((slots | params) - set(decl)):
            out.append(f"{show(name)} is in scene.json but not declared in data-composition-variables")
        for name in sorted((slots | params) & set(decl)):
            want = spec["slots"][name] if name in slots else spec["params"][name]
            wtype = "string" if name in slots or want.get("type") == "image" else want.get("type")  # HyperFrames has no image type
            if decl[name].get("type") != wtype or decl[name].get("default") != want.get("default"):
                out.append(f"variable {show(name)} is declared as {decl[name].get('type')} {show(decl[name].get('default'))}"
                           f" but scene.json says {wtype} {show(want.get('default'))}")
    if "__hyperframes.getVariables()" not in html:
        out.append("the script never reads window.__hyperframes.getVariables(), so fills can't reach the scene")

    # offline: no remote URL, GSAP local and never inlined (the vendored header comment's licence URL is no reach)
    lead = LEAD_COMMENT.match(html)
    net = html[lead.end():] if lead and lead.group(1).strip().startswith("Adapted from HyperFrames ") else html
    for rx in (REMOTE, re.compile(r"\bhttps?://|\b(?:src|href)\s*=\s*[\"']?\s*//", re.I)):
        for mm in rx.finditer(net):
            out.append(f"scene.html reaches the internet ({show(mm.group(0), 50)}); a scene must work offline")
    srcs = re.findall(r"<script\b[^>]*\bsrc\s*=\s*[\"']([^\"']*)[\"']", html, re.I)
    if srcs != [GSAP_SRC]:
        out.append(f"scene.html must load exactly one script file, GSAP from {GSAP_SRC} (it loads {show(srcs)})")
    if any(k in s.lower() for s in INLINE_SCRIPT.findall(html) for k in GSAP_MARKS):
        out.append(f"GSAP is pasted into the page; load the shipped copy from {GSAP_SRC} instead")

    out.extend(font_problems(sid, html, [spec["params"]["font"]["default"]]
                             if isinstance(spec["params"].get("font"), dict) else ()))

    # TRI-4 and F-13
    for rx, why in BANNED:
        if rx.search(html):
            out.append(why)
    for word in NONDETERMINISTIC:
        if word in html:
            out.append(f"uses {word}, so two renders could differ; scenes must be deterministic (F-13)")
    tls = re.findall(r"gsap\.timeline\(([^)]*)\)", html)
    if len(tls) != 1 or not re.search(r"paused\s*:\s*true", tls[0]):
        out.append(f"needs exactly one gsap.timeline({{ paused: true }}) (found {len(tls)})")
    if not re.search(r"window\.__timelines\[\s*[\"']%s[\"']\s*\]\s*=" % re.escape(sid), html):
        out.append(f"the timeline must be registered as window.__timelines[\"{sid}\"] (the HyperFrames clock)")

    # H-R5 layer band
    zs = [int(z) for z in re.findall(r"z-index\s*:\s*(-?\d+)", html, re.I) + re.findall(r"zIndex\s*[:=]\s*[\"']?(-?\d+)", html)]
    if not zs:
        out.append(f"the root needs z-index: {BAND[0]} (the scene layer band {BAND[0]}-{BAND[1]})")
    out += [f"z-index {z} is outside the scene layer band {BAND[0]}-{BAND[1]}" for z in zs if not BAND[0] <= z <= BAND[1]]

    # transparent root
    rootish = {"html", "body", ":root", "*", f"#{sid}"}
    css = re.sub(r"@font-face\s*\{[^}]*\}", "", " ".join(re.findall(r"<style\b[^>]*>(.*?)</style>", html, re.S | re.I)))
    if re.search(r"(?:^|[;{])\s*(?:top|bottom|left|right)\s*:[^;}]*\b(?:calc|var)\s*\(",
                 re.sub(r"/\*.*?\*/", "", css, flags=re.S), re.I):
        out.append("scene.html positions with calc() or a CSS variable, which the renderer does not resolve; "
                   "use a plain pixel value")
    for sel, decls in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        subjects = {s.split()[-1] for s in sel.split(",") if s.split()}
        if subjects & rootish or any(s.startswith("[data-composition-id") for s in subjects):
            for prop, val in re.findall(r"\b(background(?:-color|-image)?)\s*:\s*([^;]+)", decls, re.I):
                if val.strip().lower() not in ("transparent", "none"):
                    out.append(f"{sel.strip()} has {prop}: {val.strip()}; html, body and the root stay transparent "
                               "(only cards and plates are filled)")
    for t in re.findall(r"<(?:html|body)\b[^>]*>", html, re.I) + [tag]:
        if re.search(r"\bstyle\s*=\s*[\"'][^\"']*background", t, re.I):
            out.append("html, body or the root has an inline background; they must stay transparent")
    if re.search(r"(document\.body|document\.documentElement|\broot)\.style\.background", html):
        out.append("the script paints a background on the page or the root; they must stay transparent")
    return out


def png_problem(path):
    b = path.read_bytes()[:24]
    if len(b) < 24 or b[:8] != b"\x89PNG\r\n\x1a\n" or b[12:16] != b"IHDR":
        return "preview.png is not a PNG image; regenerate it with scene_render_test.py --write-previews"
    w, h = struct.unpack(">II", b[16:24])
    if not (w and h and w * 16 == h * 9):
        return f"preview.png is {w}x{h}; it must be a 9:16 thumbnail like 270x480"
    return None


def read_allow(scenes):
    """(entries by id, None), or (None, None) when there is no registry-allow.json, or (None, reason) when broken."""
    path = Path(scenes) / ALLOW
    if not path.is_file():
        return None, None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return None, f"{ALLOW} can't be read as JSON ({e})"
    items = data.get("items") if isinstance(data, dict) else data
    if not (isinstance(items, list) and all(isinstance(e, dict) for e in items)):
        return None, f"{ALLOW} must be a list of entries (or {{\"items\": [...]}})"
    ids = [e.get("id") for e in items]
    dup = sorted({i for i in ids if ids.count(i) > 1}, key=str)
    if dup:
        return None, f"{ALLOW} lists {', '.join(map(show, dup))} more than once"
    return {e.get("id"): e for e in items}, None


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def asset_refs(html):
    """Local non-font files scene.html points at (GSAP, ./fonts, #fragments, data: and remote URLs left out)."""
    refs = set()
    for rx in ASSET_REFS:
        for r in rx.findall(html):
            r = r.strip().split("#")[0].split("?")[0]
            low = r.lower()
            if (not r or r == GSAP_SRC or low.startswith(("./fonts/", "fonts/", "data:", "http:", "https:", "//"))
                    or low.endswith(FONT_EXT)):
                continue
            refs.add(r)
    return refs


# ---- N3: 3D scenes (category "3d", layer band 300-399, three.js from ./vendor) ----
# 3D scenes retain the scene contract, with root 300 and all layers in 300-399.
# Their inline import map resolves only three to the shipped vendor module.
# Inline modules import only three; GSAP remains the only script loaded by src.
# The two engine files are runtime dependencies, not unconfirmed scene assets.
from html.parser import HTMLParser

CATEGORIES += ("3d",)
BAND_3D = (300, 399)
THREE_FILES = ("./vendor/three.module.js", "./vendor/three.core.js")
_n3_spec_problems = spec_problems
_n3_html_problems = html_problems
_n3_asset_refs = asset_refs


def spec_problems(sid, spec):
    out = _n3_spec_problems(sid, spec)
    if not isinstance(spec, dict) or spec.get("category") != "3d":
        return out
    allowed = {f"scene.json has an unknown key {show(k)}; the keys are {', '.join(KEYS)}"
               for k in ("layer", "regions", "card")}
    if any(p in allowed for p in out):
        out = [p for p in out if p not in allowed]
        # Unknown keys make the original return early; validate the remaining spec too.
        clean = {k: v for k, v in spec.items() if k not in ("layer", "regions", "card")}
        out += [p for p in _n3_spec_problems(sid, clean) if p not in out]
    if "layer" in spec and spec["layer"] != "3d":
        out.append('a 3D scene layer must be "3d"')
    regions = spec.get("regions")
    if not isinstance(regions, dict) or set(regions) != {"top", "bottom"}:
        return out + ["3D regions must be an object with exactly top and bottom"]
    for name, box in regions.items():
        if not (isinstance(box, list) and len(box) == 4 and all(type(v) is int for v in box)):
            out.append(f"3D region {name} must be a list of four integers [x0, y0, x1, y1]")
            continue
        x0, y0, x1, y1 = box
        if not (60 <= x0 < x1 <= 960 and 220 <= y0 < y1 <= 1470):
            out.append(f"3D region {name} must have positive width and height inside the safe box "
                       "x 60..960, y 220..1470 (exclusive ends)")
        if not (0 <= x0 < x1 <= W and 0 <= y0 < y1 <= H):
            out.append(f"3D region {name} must lie inside the {W}x{H} canvas (exclusive ends)")
    cards = spec.get("card")
    if not isinstance(cards, dict) or set(cards) != {"top", "bottom"}:
        return out + ["3D card must be an object with exactly top and bottom"]
    for name, box in cards.items():
        if not (isinstance(box, list) and len(box) == 4 and all(type(v) is int for v in box)):
            out.append(f"3D card {name} must be a list of four integers [x0, y0, x1, y1]")
            continue
        x0, y0, x1, y1 = box
        if not (x0 < x1 and y0 < y1):
            out.append(f"3D card {name} must have positive width and height")
        if not (0 <= x0 < x1 <= W and 0 <= y0 < y1 <= H):
            out.append(f"3D card {name} must lie inside the {W}x{H} canvas (exclusive ends)")
        region = regions[name]
        if (isinstance(region, list) and len(region) == 4 and all(type(v) is int for v in region)
                and not (region[0] <= x0 < x1 <= region[2] and region[1] <= y0 < y1 <= region[3])):
            out.append(f"3D card {name} must lie inside its region")
    return out


class _N3Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.current = None

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.current = (dict(attrs), [])

    def handle_data(self, data):
        if self.current is not None:
            self.current[1].append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.current is not None:
            attrs, parts = self.current
            self.scripts.append((attrs, "".join(parts)))
            self.current = None


def html_problems(sid, spec, html):
    out = _n3_html_problems(sid, spec, html)
    if spec.get("category") != "3d":
        return out
    out = [p for p in out if "scene layer band" not in p]
    zs = [int(z) for z in re.findall(r"z-index\s*:\s*(-?\d+)", html, re.I)
          + re.findall(r"zIndex\s*[:=]\s*[\"']?(-?\d+)", html)]
    out += [f"z-index {z} is outside the 3D layer band 300-399" for z in zs if not BAND_3D[0] <= z <= BAND_3D[1]]
    root_decls = []
    for css in re.findall(r"<style\b[^>]*>(.*?)</style>", html, re.S | re.I):
        for selectors, decls in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
            for selector in selectors.split(","):
                if selector.strip() == f"#{sid}":
                    root_decls.append((100, decls))
                elif re.fullmatch(r"\[data-composition-id\s*=\s*[\"']?%s[\"']?\]" % re.escape(sid), selector.strip()):
                    root_decls.append((10, decls))
    root = re.search(r"<[a-z]+\b[^>]*\bdata-composition-id\s*=\s*[\"']%s[\"'][^>]*>" % re.escape(sid), html, re.I)
    if root:
        inline = re.search(r"\bstyle\s*=\s*([\"'])(.*?)\1", root.group(0), re.S | re.I)
        if inline:
            root_decls.append((1000, inline.group(2)))
    root_zs = []
    for specificity, decls in root_decls:
        for z, important in re.findall(r"z-index\s*:\s*(-?\d+)\s*(!important)?", decls, re.I):
            root_zs.append((bool(important), specificity, len(root_zs), int(z)))
    if not root_zs or max(root_zs)[-1] != BAND_3D[0]:
        out.append("the 3D root needs z-index: 300 (the 3D layer band 300-399)")

    parser = _N3Scripts()
    parser.feed(html)
    maps = [(attrs, body) for attrs, body in parser.scripts if (attrs.get("type") or "").strip().lower() == "importmap"]
    try:
        good_map = (len(maps) == 1 and "src" not in maps[0][0]
                    and json.loads(maps[0][1]) == {"imports": {"three": THREE_FILES[0]}})
    except (ValueError, TypeError):
        good_map = False
    if not good_map:
        out.append('the 3D import map must map exactly {"three": "./vendor/three.module.js"} inline')
    modules = [(attrs, body) for attrs, body in parser.scripts if (attrs.get("type") or "").strip().lower() == "module"]
    namespace = False
    # Keep string literals intact while dropping comments, so commented imports do not satisfy the rule.
    tokens = r'''"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|/\*.*?\*/|//[^\n]*'''
    literal = r'''(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')'''
    declaration = r'''\b(?:import|export)\s*(?:[^;'"()`]*?\bfrom\s*)?'''
    imports = (rf"(?P<declaration>{declaration}(?P<decl_source>{literal}))"
               rf"|(?P<dynamic>\bimport\s*\(\s*(?P<dyn_source>{literal})\s*\))"
               rf"|(?P<computed>\bimport\s*\()|{tokens}")
    for attrs, body in modules:
        if "src" in attrs:
            out.append("a 3D module must be inline, with no module src script")
        body = re.sub(tokens, lambda m: " " if m.group(0).startswith(("//", "/*")) else m.group(0), body, flags=re.S)
        for match in re.finditer(imports, body, re.S):
            source = match.group("decl_source") or match.group("dyn_source")
            if source is not None and source[1:-1] != "three":
                name = source[1:-1]
                out.append(f"3D module import {show(name)} is not allowed; import only three through the local import map")
            if match.group("declaration") and source[1:-1] == "three":
                namespace |= bool(re.fullmatch(r"import\s+\*\s+as\s+THREE\s+from\s*" + literal, match.group(0)))
            if match.group("computed"):
                out.append("a 3D module import must name three literally; computed imports are not allowed")
    if not namespace:
        out.append('a 3D inline module must import * as THREE from "three"')
    return out


def asset_refs(html):
    return _n3_asset_refs(html) - set(THREE_FILES)


# ---- G2-c: optional local render leads; keep the N3 checks intact ----
LEAD_IMPORTS = {"three": THREE_FILES[0], "postprocessing": "./vendor/postprocessing.js",
                "three.quarks": "./vendor/three.quarks.js"}
LEAD_IMPORTS["quarks.core"] = "./vendor/quarks.core.js"
MOTION_SRC = "./vendor/motion.js"
_g2c_html_problems = html_problems


def html_problems(sid, spec, html):
    out = _g2c_html_problems(sid, spec, html)
    parser = _N3Scripts()
    parser.feed(html)
    srcs = [attrs for attrs, _ in parser.scripts if "src" in attrs]
    if ([attrs["src"] for attrs in srcs] == [GSAP_SRC, MOTION_SRC]
            and not any(k in attrs for attrs in srcs for k in ("async", "defer"))
            and all(attrs.get("type", "").lower() in ("", "text/javascript") for attrs in srcs)):
        out = [p for p in out if not p.startswith("scene.html must load exactly one script file, GSAP")]
    if spec.get("category") != "3d":
        return out
    maps = [(attrs, body) for attrs, body in parser.scripts if attrs.get("type", "").strip().lower() == "importmap"]
    try:
        doc = json.loads(maps[0][1]) if len(maps) == 1 and "src" not in maps[0][0] else None
        imports = doc.get("imports") if isinstance(doc, dict) else None
        valid = (set(doc) == {"imports"} and isinstance(imports, dict) and "three" in imports
                 and all(name in LEAD_IMPORTS and value == LEAD_IMPORTS[name] for name, value in imports.items()))
    except (ValueError, TypeError):
        valid = False
    if valid:
        out = [p for p in out if not p.startswith("the 3D import map must map exactly")]
        allowed_errors = {f"3D module import {show(name)} is not allowed; import only three through the local import map"
                          for name in imports if name != "three"}
        out = [p for p in out if p not in allowed_errors]
    return out


def asset_refs(html):
    return _n3_asset_refs(html) - set(THREE_FILES) - set(LEAD_IMPORTS.values()) - {MOTION_SRC}


def registry_problems(d, spec, allow, why):
    """The G2-b rules: a vendored scene's allowed entry, sha256 and header; no unconfirmed asset in any scene."""
    sid, out = d.name, []
    entry = (allow or {}).get(sid)
    if entry is not None and entry.get("verdict") != "allowed":
        out.append(f"{ALLOW} gives {sid} the verdict {show(entry.get('verdict'))} ({entry.get('reason')}); a refused "
                   "item ships no scene folder")
        entry = None
    if spec["licence"] != "own":
        if why:
            out.append(why)
        elif allow is None:
            out.append(f"licence is {show(spec['licence'])}, so it needs an allowed entry in scenes/{ALLOW}, and there "
                       f"is no {ALLOW}")
        elif entry is None:
            if sid not in allow:
                out.append(f"licence is {show(spec['licence'])}, so it needs an allowed entry in scenes/{ALLOW}; "
                           f"there is none for {sid}")
        else:
            gone = [k for k in ENTRY_KEYS if k not in entry]
            if gone:
                out.append(f"its {ALLOW} entry is missing {', '.join(gone)}")
            else:
                if entry["category"] != spec["category"]:
                    out.append(f"its {ALLOW} entry says category {show(entry['category'])} but scene.json says "
                               f"{show(spec['category'])}")
                ours = sha256(d / "scene.html")
                if ours != entry["ours_sha256"]:
                    out.append(f"scene.html sha256 {ours[:12]}... is not the ours_sha256 {show(entry['ours_sha256'], 20)}"
                               f" in {ALLOW}; re-vet the change and record the new hash")
                want = HEADER.format(source=entry["source"], tag=entry["tag"], commit=str(entry["tag_commit"])[:8])
                lead = LEAD_COMMENT.match((d / "scene.html").read_text(encoding="utf-8"))
                text = " ".join(lead.group(1).split()) if lead else ""
                if not (text.startswith(want) and text[len(want):].strip(" .")):
                    out.append(f"scene.html must open with the header comment <!-- {want}<what changed>. --> "
                               "(Apache-2.0 4(b): a changed file says so)")
    listed = {}
    if entry is not None and isinstance(entry.get("files"), list):
        listed = {Path(str(f.get("path", ""))).name: f.get("sha256") for f in entry["files"] if isinstance(f, dict)}
    for f in sorted(p for p in d.rglob("*") if p.is_file()):
        rel = f.relative_to(d).as_posix()
        if rel in FILES or f.suffix.lower() in FONT_EXT:
            continue
        if f.name not in listed:
            out.append(f"unconfirmed asset {rel}: it is not in this scene's {ALLOW} files, so its origin is not on "
                       "record (Q3)")
        elif sha256(f) != listed[f.name]:
            out.append(f"unconfirmed asset {rel}: its sha256 is not the one {ALLOW} records for it")
    for r in sorted(asset_refs((d / "scene.html").read_text(encoding="utf-8"))):
        if Path(r).name not in listed:
            out.append(f"unconfirmed asset {r} (referenced by scene.html): it is not in this scene's {ALLOW} files, "
                       "so its origin is not on record (Q3)")
    return out


def _asset_name(name):
    """A single local filename, with no path or URL components."""
    return (isinstance(name, str) and name not in (".", "..")
            and re.fullmatch(r"[^/\\:\x00-\x1f?#]+", name) is not None)


def reel_assets(d, html):
    """Referenced ./assets files verified against motion/assets.json; never fetch anything."""
    manifest = d.parent / "assets.json"
    listed = {}
    if manifest.exists():
        try:
            data = json.loads(manifest.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            raise ValueError(f"assets.json can't be read as JSON ({e})") from None
        if not isinstance(data, dict) or not isinstance(data.get("files"), list):
            raise ValueError("assets.json must be an object with a files list")
        for entry in data["files"]:
            if (not isinstance(entry, dict) or not _asset_name(entry.get("path"))
                    or not isinstance(entry.get("sha256"), str)
                    or not re.fullmatch(r"[a-fA-F0-9]{64}", entry["sha256"])
                    or not isinstance(entry.get("source"), str) or not entry["source"].strip()):
                raise ValueError("assets.json files need a file name, a sha256 hex digest and a non-empty source")
            if entry["path"] in listed:
                raise ValueError(f"assets.json lists {entry['path']} more than once")
            listed[entry["path"]] = entry["sha256"].lower()
    files = {}
    refs = {ref.strip() for rx in ASSET_REFS for ref in rx.findall(html)}
    # HTMLParser also sees unquoted attributes and decodes HTML entities.
    refs.update(node["attrs"][key].strip() for node in _FontElements(html).nodes
                for key in ("src", "href", "poster") if node["attrs"].get(key))
    for ref in sorted(refs):
        if ref.startswith(("data:", "#")) or ref == GSAP_SRC:
            continue
        if ref.startswith("./fonts/") and (FONTS / ref[8:]).is_file() and "/" not in ref[8:] and "\\" not in ref[8:]:
            continue
        if not ref.startswith("./assets/") or not _asset_name(ref[9:]):
            raise ValueError(f"asset {ref} must reference ./assets/<name> listed in assets.json")
        name = ref[9:]
        if name not in listed:
            raise ValueError(f"asset {ref} is not listed in assets.json")
        file = d.parent / "assets" / name
        if not file.is_file():
            raise ValueError(f"asset {ref} is missing from motion/assets")
        if not file.resolve().is_relative_to((d.parent / "assets").resolve()):
            raise ValueError(f"asset {ref} points outside motion/assets")
        if sha256(file) != listed[name]:
            raise ValueError(f"asset {ref} sha256 does not match assets.json")
        files[name] = file
    # Assets belong to motion/assets, never inside individual reel scene folders.
    for file in sorted(p for p in d.rglob("*") if p.is_file()):
        if file.relative_to(d).as_posix() not in (*FILES, "locked"):
            raise ValueError(f"asset {file.relative_to(d).as_posix()} must live in motion/assets and be listed in assets.json")
    return files


def scene_problems(d):
    d = Path(d)
    sid = d.name
    try:
        _check_id(sid)
    except ValueError as e:
        return [str(e)]
    reel_scene = sid.startswith("reel-")
    if reel_scene and d.parent.name != "motion":
        return ["a reel- scene must live in <reel>/motion, never in the catalog"]
    if d.parent.name == "motion" and not reel_scene:
        return ["a scene in <reel>/motion needs a reel- id"]
    missing = [f for f in FILES if not (reel_scene and f == "preview.png") and not (d / f).is_file()]
    if missing:
        return [f"the folder is missing {', '.join(missing)}"]
    try:
        spec = json.loads((d / "scene.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"scene.json can't be read as JSON ({e})"]
    out = spec_problems(sid, spec)
    if out:
        return out
    out += html_problems(sid, spec, (d / "scene.html").read_text(encoding="utf-8"))
    if reel_scene:
        try:
            reel_assets(d, (d / "scene.html").read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            out.append(str(e))
    else:
        out += registry_problems(d, spec, *read_allow(d.parent))
    preview = d / "preview.png"
    p = png_problem(preview) if not reel_scene or preview.exists() else None
    return out + ([p] if p else [])


def cmd_check(scenes):
    scenes = Path(scenes)
    dirs = sorted(p for p in scenes.iterdir() if p.is_dir()
                  and not (scenes.name == "motion" and p.name in ("assets", "review"))) if scenes.is_dir() else []
    if not dirs:
        print(f"FAIL {scenes.name}: no scene folders in {scenes}")
        return 1
    bad = 0
    why = read_allow(scenes)[1] if scenes.name != "motion" else None
    if why:
        bad += 1
        print(f"FAIL {ALLOW}: {why}")
    for d in dirs:
        probs = scene_problems(d)
        bad += bool(probs)
        for p in probs:
            print(f"FAIL {d.name}: {p}")
        if not probs:
            print(f"OK {d.name}")
    return 1 if bad else 0


# ---- fill: one beat's scene --------------------------------------------------------------------------------
def fill_problems(sid, fill, scenes=None, words=None, reel=None):
    """Plain problems with one beat's scene fill. words = the transcript's word strings, or None if not given."""
    try:
        _check_id(sid)
        # Explicit --scenes is retained for catalog fixtures and registry checks.
        d = scene_dir(sid, reel) if sid.startswith("reel-") or scenes is None else Path(scenes) / sid
    except ValueError as e:
        return [str(e)]
    try:
        spec = json.loads((d / "scene.json").read_text(encoding="utf-8"))
        html = (d / "scene.html").read_text(encoding="utf-8")
    except (OSError, ValueError):
        return [f"there is no scene {show(sid)} in {scenes}"]
    beat_value = None
    if isinstance(fill, dict) and isinstance(fill.get("scene"), dict):  # a whole beat
        beat_value, fill = fill.get("value"), fill["scene"]
    if not isinstance(fill, dict):
        return ["the fill must be a JSON object {id, slots, params}"]
    out = [f"the fill has an unknown key {show(k)}; use id, slots and params" for k in fill if k not in ("id", "slots", "params")]
    if fill.get("id") != sid:
        out.append(f"the fill is for scene {show(fill.get('id'))}, not {show(sid)}")
    slots, params = fill.get("slots", {}), fill.get("params", {})
    if not isinstance(slots, dict) or not isinstance(params, dict):
        return out + ["slots and params must be objects"]
    for name, text in slots.items():
        s = spec["slots"].get(name)
        if s is None:
            out.append(f"{sid} has no slot {show(name)}; its slots are {', '.join(spec['slots'])}")
        elif not isinstance(text, str):
            out.append(f"slot {name} must be text, not {show(text)}")
        elif s.get("required") is True and not text.strip():
            out.append(f"slot {name} is required for this scene; write the hook as said")
        elif len(text) > s["maxChars"]:
            out.append(f"slot {name} is {len(text)} characters ({show(text, 40)}); it fits {s['maxChars']} at most, "
                       f"so shorten it (F-11)")
    out += [(f"slot {n} is required for this scene; write the hook as said" if s.get("required") is True
             else f"slot {n} is missing; fill it (or give \"\" to leave it empty)")
            for n, s in spec["slots"].items() if n not in slots]
    for name, v in params.items():
        p = spec["params"].get(name)
        if p is None:
            out.append(f"{sid} has no param {show(name)}; its params are {', '.join(spec['params'])}")
        else:
            why = value_problem(name, p, v)
            if why:
                out.append(why)
    for name, v in params.items():
        if (spec["params"].get(name) or {}).get("type") == "image" and isinstance(v, str) and v and safe_relpath(v):
            try:
                if reel is None:
                    raise ValueError(f"picture slot {name} needs the reel folder to check it (--reel)")
                picture_file(reel, v)
            except (OSError, ValueError) as e:
                out.append(str(e))
    if out:
        return out
    merged = {k: p["default"] for k, p in spec["params"].items()}
    merged.update(params)
    if "font" in params and params["font"] not in font_faces(html) and bundled_fonts.find(params["font"]) is None:
        out.append(f"font {show(params['font'])} has no @font-face in this scene, so the render would use another "
                   f"font; it has {', '.join(font_faces(html))}")
    cat = spec.get("category")
    if cat == "counter" and "value" in merged:  # each counter rule only where the scene has that param
        cap = spec["params"]["value"].get("maxChars")
        for k in ("value", "from"):  # the count runs from -> value, so both ends must fit the display
            shown = display(dict(merged, value=merged[k])) if k in merged else ""
            if cap is not None and len(shown) > cap:
                out.append(f"the counter would show {show(shown)} ({k}), {len(shown)} characters; it fits "
                           f"{spec['params']['value']['maxChars']} (prefix + number + suffix), so shorten it (F-11)")
        lo, hi = sorted((0, merged["value"]))
        if "from" in merged and not lo <= merged["from"] <= hi:
            out.append(f"the counter counts from {merged['from']} to {merged['value']}; from must lie between 0 and "
                       f"the value, so every number shown mid-count fits the display (F-11)")
        if isinstance(beat_value, (int, float)) and not isinstance(beat_value, bool) and merged["value"] != beat_value:
            out.append(f"the counter ends on {merged['value']} but the beat's value is {beat_value}; they must match")
    if cat == "slots":
        # List size and section timings are production settings; label claims use
        # caption-writer's spoken-number semantics, including spelled-out numbers.
        sys.path.insert(0, str(P / "skills/caption-writer/scripts"))
        from check_caption import numbers as caption_numbers
        if not all(key in params for key in ("count", "section_starts")):
            out.append("Choose the slot count and spoken section starts explicitly; the sample is not a saved choice.")
        count = merged["count"]
        if type(count) not in (int, float) or not math.isfinite(count) or int(count) != count or not 2 <= count <= 6:
            out.append("Choose a whole slot count from two to six.")
        else:
            active = [slots[f"label{i}"] for i in range(1, int(count) + 1)]
            if any(not 1 <= len(text.split()) <= 2 for text in active):
                out.append("Give each active slot a label of one or two words.")
            if any(slots[f"label{i}"].strip() for i in range(int(count) + 1, 7)):
                out.append("Leave unused slot labels empty.")
            try:
                starts = [float(t) for t in merged["section_starts"].split(",")]
                if (len(starts) != int(count) or not all(0 < t < spec["dur"][1] for t in starts) or
                        any(a >= b for a, b in zip(starts, starts[1:]))):
                    raise ValueError
            except (ValueError, TypeError):
                out.append("Give each slot an increasing section start in seconds inside this scene.")
            claims = {value: shown for text in active for value, shown in caption_numbers(text).items()}
            if claims and words is None:
                out.append("The slot labels need this reel's transcript to prove their numbers.")
            elif words is not None:
                heard = caption_numbers(" ".join(words))
                out += [f'The number "{shown}" is not said in this reel; change the slot label.'
                        for value, shown in claims.items() if value not in heard]
    elif cat in NUMBER_SCENES:
        claims = ([merged["value"]] if "value" in merged else []) + [v for t in slots.values() for v, _ in numbers(t)]
        if words is None:
            out.append(f"the {sid} shows a number, so it needs the transcript (--transcript <words.json>) to prove the "
                       "number was said; it was not given")
        else:
            heard = numbers(" ".join(words))
            out += [f"{n:g} is not said in the transcript; a {sid} may only show numbers the speaker says (VES-3 f)"
                    for n in claims if not said(n, heard)]
    return out


def cmd_fill(sid, fill_path, transcript, scenes, reel=None):
    try:
        fill = json.loads(Path(fill_path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        print(f"FAIL {sid}: the fill {fill_path} can't be read as JSON ({e})")
        return 1
    words = None
    if transcript:
        try:
            words = load_words(transcript)
        except SchemaError as e:
            print(f"FAIL {sid}: {e}")
            return 1
    probs = fill_problems(sid, fill, scenes, words, reel=reel)
    for p in probs:
        print(f"FAIL {sid}: {p}")
    if not probs:
        print(f"OK {sid}")
    return 1 if probs else 0


# ---- selftest ------------------------------------------------------------------------------------------------
def selftest():
    fails = []

    def expect(name, ok):
        if not ok:
            fails.append(name)

    expect("numbers: 1,200 / 1200 / 1.2k / 1.2 thousand all read 1200",
           all(said(1200, numbers(t)) for t in ("1,200 people", "1200", "about 1.2k", "1.2 thousand")))
    expect("numbers: 1.2 million matches 1.2 and 1200000", said(1.2, numbers("1.2 million")) and said(1.2e6, numbers("1.2 million")))
    expect("numbers: 3x, 47%, $29 read 3, 47, 29", [v for v, _ in numbers("3x 47% $29")] == [3, 47, 29])
    expect("numbers: 46 is not 47, 3 kids is not 3000", not said(47, numbers("46")) and not said(3000, numbers("3 kids")))
    expect("counter display", display({"value": 1234.5, "decimals": 1, "prefix": "$", "suffix": "k"}) == "$1,234.5k")
    with tempfile.TemporaryDirectory() as t:
        good = Path(t) / "scenes"
        shutil.copytree(SCENES, good)
        expect("every shipped scene passes", all(not scene_problems(d) for d in good.iterdir() if d.is_dir()))
        spec = json.loads((good / "callout/scene.json").read_text(encoding="utf-8"))
        page = (good / "callout/scene.html").read_text(encoding="utf-8")
        position_reason = ("scene.html positions with calc() or a CSS variable, which the renderer does not resolve; "
                           "use a plain pixel value")
        for decl, refused in (
                ("top: calc(560px + 20px)", True),
                ("bottom: var(--offset, 470px)", True),
                ("left: calc(80px + var(--offset, 0px))", True),
                ("RIGHT:\n VAR(--offset, 80px)", True),
                ("top: 560px; bottom: 470px; left: 80px; right: 80px", False),
                ("width: calc(100% - 20px); color: var(--accent)", False),
                ("--top: var(--offset); border-top: var(--border)", False),
                ("/* top: calc(560px + 20px); */ top: 560px", False)):
            changed = page.replace("</style>", f"#callout .pill {{ {decl}; }}\n</style>")
            expect(f"CSS position: {decl}",
                   (position_reason in html_problems("callout", spec, changed)) == refused)
        for sid, old, new, why in (
                ("counter", ',"label":"Label"', "", "needs a non-empty label"),
                ("counter", '"label":"Label"', '"label":"   "', "needs a non-empty label"),
                ("counter", '"label":"Label"', '"label":7', "needs a non-empty label"),
                ("counter", '"type":"string"', '"type":"text"', "must be one of")):
            page = good / sid / "scene.html"
            original = page.read_text(encoding="utf-8")
            page.write_bytes(original.replace(old, new, 1).encode("utf-8"))
            expect(f"{sid}: {why} ({new})", old in original and any(why in p for p in scene_problems(page.parent)))
            page.write_bytes(original.encode("utf-8"))
        h = good / "counter" / "scene.html"
        h.write_text(h.read_text(encoding="utf-8").replace('src="./vendor/gsap.min.js"',
                     'src="https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.min.js"'), encoding="utf-8")
        expect("a CDN GSAP fails", any("internet" in p for p in scene_problems(good / "counter")))
        fill = {"id": "counter", "slots": {"label": "sign-ups"}, "params": {"value": 47}}
        expect("counter 47 said passes", fill_problems("counter", fill, SCENES, ["we", "got", "47", "sign-ups"]) == [])
        expect("counter 47 unsaid fails", any("VES-3" in p for p in fill_problems("counter", fill, SCENES, ["46"])))
        expect("counter without transcript fails", any("transcript" in p for p in fill_problems("counter", fill, SCENES)))
        long = {"id": "callout", "slots": {"text": "x" * 33}, "params": {}}
        expect("over maxChars fails", any("F-11" in p for p in fill_problems("callout", long, SCENES)))
        hook = {"id": "hook-title", "slots": {"kicker": "Part 1", "title": "Hi"}, "params": {"entrance": "none"}}
        expect("enum value allowed passes", fill_problems("hook-title", hook, SCENES) == [])
        for sid in ("hook-title", "hf-hook-title"):
            filled = {"id": sid, "slots": {"title": "Hi"}, "params": {}}
            if sid == "hook-title":
                filled["slots"]["kicker"] = ""
            expect(f"{sid}: filled required title and empty optional kicker pass",
                   fill_problems(sid, filled, SCENES) == [])
            for text in ("", "   "):
                empty = dict(filled, slots=dict(filled["slots"], title=text))
                expect(f"{sid}: empty or space-only required title fails ({text!r})",
                       any("slot title is required" in p for p in fill_problems(sid, empty, SCENES)))
            missing = dict(filled, slots={k: v for k, v in filled["slots"].items() if k != "title"})
            expect(f"{sid}: missing required title fails without offering empty text",
                   any("slot title is required" in p for p in fill_problems(sid, missing, SCENES)))
        required_spec = json.loads((SCENES / "hook-title/scene.json").read_text(encoding="utf-8"))
        required_spec["slots"]["title"]["required"] = "true"
        expect("required must be a boolean", any("required must be true or false" in p
               for p in spec_problems("hook-title", required_spec)))
        bad = fill_problems("hook-title", dict(hook, params={"entrance": "slide"}), SCENES)
        expect("enum value outside fails, naming the allowed values", len(bad) == 1 and '"fade", "none"' in bad[0])
        js = good / "hook-title" / "scene.json"
        spec = json.loads(js.read_text(encoding="utf-8"))
        for label, enum, why in (("empty", [], "non-empty list"), ("wrong type", ["fade", 1], "isn't a string"),
                                 ("no default", ["none"], "isn't in its enum"), ("not a list", "fade", "non-empty list")):
            spec["params"]["entrance"]["enum"] = enum
            js.write_text(json.dumps(spec), encoding="utf-8")
            expect(f"enum {label} fails check", any(why in p for p in scene_problems(good / "hook-title")))
    with tempfile.TemporaryDirectory() as t:
        scene = Path(t) / "callout"
        shutil.copytree(SCENES / "callout", scene)
        spec = json.loads((scene / "scene.json").read_text(encoding="utf-8"))
        spec["category"] = "3d"
        spec["regions"] = {"top": [60, 260, 960, 760], "bottom": [60, 1100, 960, 1460]}
        spec["card"] = {"top": [150, 402, 870, 618], "bottom": [150, 1172, 870, 1388]}
        (scene / "scene.json").write_text(json.dumps(spec), encoding="utf-8")
        page = (scene / "scene.html").read_text(encoding="utf-8").replace("z-index: 400", "z-index: 300")
        imports = '<script type="importmap">{"imports":{"three":"./vendor/three.module.js"}}</script>'
        module = '<script type="module">import * as THREE from "three";</script>'
        page = page.replace("</head>", imports + module + "</head>")
        (scene / "scene.html").write_text(page, encoding="utf-8")
        expect("3d: an own scene with local imports passes", scene_problems(scene) == [])
        for label, bad_page, why in (
                ("2d band", page.replace("z-index: 300", "z-index: 420"), "3D layer band"),
                ("wrong root", page.replace("z-index: 300", "z-index: 301"), "root needs z-index: 300"),
                ("important root", page.replace("z-index: 300", "z-index: 301 !important; z-index: 300"), "root needs z-index: 300"),
                ("CDN map", page.replace("./vendor/three.module.js", "https://cdn.example/three.js"), "import map"),
                ("relative import", page.replace(module, module.replace("</script>", 'import x from "./other.js";</script>')), "not allowed"),
                ("bare import", page.replace(module, module.replace("</script>", 'import x from "other";</script>')), "not allowed"),
                ("side effect import", page.replace(module, module.replace("</script>", 'import "./other.js";</script>')), "not allowed"),
                ("dynamic import", page.replace(module, module.replace("</script>", 'import("./other.js");</script>')), "not allowed"),
                ("computed import", page.replace(module, module.replace("</script>", 'import(path);</script>')), "computed imports"),
                ("re-export", page.replace(module, module.replace("</script>", 'export * from "./other.js";</script>')), "not allowed"),
                ("compact import", page.replace(module, module.replace("</script>", "import{x}from'./other.js';</script>")), "not allowed"),
                ("module src", page.replace('type="module"', 'type="module" src=./other.js'), "module"),
                ("missing map", page.replace(imports, ""), "import map"),
                ("missing module", page.replace(module, ""), "module")):
            (scene / "scene.html").write_text(bad_page, encoding="utf-8")
            expect(f"3d: {label} fails", any(why in p for p in scene_problems(scene)))
        (scene / "scene.html").write_text(page.replace(
            module, '<script type="module">const note = \'import * as THREE from "three"\';</script>'), encoding="utf-8")
        expect("3d: a string cannot satisfy the namespace import",
               any("must import * as THREE" in p for p in scene_problems(scene)))
        (scene / "scene.html").write_text(page.replace(module, module.replace(
            "</script>", 'const note = "import \'./other.js\'";</script>')), encoding="utf-8")
        expect("3d: import-like text in a string is harmless", scene_problems(scene) == [])
        spec["category"] = "callout"
        spec.pop("regions")
        spec.pop("card")
        (scene / "scene.json").write_text(json.dumps(spec), encoding="utf-8")
        (scene / "scene.html").write_text(page, encoding="utf-8")
        expect("3d: 2d scenes still reject z-index 300",
               any("scene layer band" in p for p in scene_problems(scene)))
        expect("3d: runtime files are not unconfirmed references",
               asset_refs('<link href="./vendor/three.module.js"><link href="./vendor/three.core.js">'
                          '<img src="./other.png">') == {"./other.png"})
    glass = SCENES / "glass-card-3d"
    spec = json.loads((glass / "scene.json").read_text(encoding="utf-8"))
    expect("3d: shipped glass-card-3d passes", scene_problems(glass) == [])
    expect("3d: missing regions fails",
           bool(spec_problems(glass.name, {k: v for k, v in spec.items() if k not in ("layer", "regions")})))
    expect("3d: regions outside the safe box fails", bool(spec_problems(glass.name, dict(
        spec, regions={"top": [59, 260, 960, 760], "bottom": [60, 1100, 960, 1460]}))))
    expect("3d: layer 2d fails", bool(spec_problems(glass.name, dict(spec, layer="2d"))))
    expect("3d: missing card fails", any("3D card must be" in p for p in spec_problems(
        glass.name, {k: v for k, v in spec.items() if k != "card"})))
    for label, top, why in (("outside band", [60, 250, 960, 760], "inside its region"),
                            ("outside frame", [-1, 260, 960, 760], "inside the 1080x1920 canvas"),
                            ("unordered", [960, 260, 60, 760], "positive width and height"),
                            ("non-integer", [60.5, 260, 960, 760], "four integers")):
        expect("3d: card " + label + " fails", any(why in p for p in spec_problems(
            glass.name, dict(spec, card=dict(spec["card"], top=top)))))
    callout = json.loads((SCENES / "callout" / "scene.json").read_text(encoding="utf-8"))
    expect("3d: 2d scenes still reject regions", any(
        "unknown key 'regions'" in p for p in spec_problems("callout", dict(callout, regions=spec["regions"]))))
    for f in fails:
        print(f"selftest FAILED: {f}")
    if not fails:
        print("selftest ok")
    return 1 if fails else 0


def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description="Check the editor's scenes, or one beat's scene fill.")
    ap.add_argument("--selftest", action="store_true", help="run the built-in checks and exit")
    sub = ap.add_subparsers(dest="cmd")
    c = sub.add_parser("check", help="check every scene folder")
    c.add_argument("scenes", nargs="?", default=str(SCENES))
    f = sub.add_parser("fill", help="check one beat's scene {id, slots, params}")
    f.add_argument("id")
    f.add_argument("fill")
    f.add_argument("--transcript", help="the transcript words JSON ({words:[{word,...}]}, as S3 writes it)")
    f.add_argument("--scenes", default=None)
    f.add_argument("--reel", help="the reel directory for a reel- scene")
    a = ap.parse_args(argv)
    try:
        if a.selftest:
            return selftest()
        if a.cmd == "check":
            return cmd_check(a.scenes)
        if a.cmd == "fill":
            return cmd_fill(a.id, a.fill, a.transcript, a.scenes, a.reel)
    except Exception as e:  # the check itself broke: say so plainly, never pass
        print(f"The scene check could not run ({type(e).__name__}: {e}). Nothing was checked; show this line to Claude.")
        return 2
    ap.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
