"""Refresh the editor hub from disk; the page never runs tools.

<editor python> -X utf8 -I hub_rows.py [--root <workspace>]
Optional hub/cockpit-state.json holds {baseline: <milliseconds>, acked: {...}} exported by the Cockpit mod
from the Cockpit store. Without a baseline, logic.ts defines no open Sends. No private store is guessed.
"""
import argparse
import ast
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import quote

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "_shared"), str(HERE.parents[1] / "reel-canvas-build" / "scripts")]
import beat_schema
import runtime as rt
import saved_style
import style_learn
from win_encoding import ensure_utf8_output
from board_sync import is_real, load_manifest, workspace_paths

STRING = r"(?:'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\")"
REEL = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_. -]{0,119}$")
MASTER = re.compile(r"^.+ master - \d{2}\.\d{2}\.\d{2}\.mp4$", re.I)


def read(path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return default
    except (OSError, ValueError) as e:
        raise ValueError(f"Could not read {Path(path).name}: {e}") from e


def mtime(path):
    try:
        return path.stat().st_mtime * 1000 if path.is_file() else None
    except OSError:
        return None


def files(folder):
    return [p for p in folder.iterdir() if p.is_file() and is_real(p) and not re.search(r"\.(tmp|prev)$", p.name, re.I)] if folder.is_dir() and is_real(folder) else []


def field(text, key):
    hit = re.search(r"\b" + re.escape(key) + r": (" + STRING + ")", text)
    return ast.literal_eval(hit[1]) if hit else None


def cockpit_rules(plugin_root=rt.PLUGIN_ROOT):
    """Read the actual declarative STEP_NAMES/PARTS/SENDS. Refuse an unfamiliar rule instead of drifting silently.

    This is a deliberately small reader for logic.ts's data declarations, not a JavaScript evaluator.
    The headless proof executes logic.ts independently with Node and compares the resulting stage.
    """
    text = (Path(plugin_root) / "hooks/mod/logic.ts").read_text(encoding="utf-8")
    steps = ast.literal_eval(text.split("export const STEP_NAMES: readonly string[] = ", 1)[1].split("\n", 1)[0])
    block = text.split("export const PARTS:", 1)[1].split("= [", 1)[1].split("\n]", 1)[0]
    stages = []
    for entry in re.split(r"\n  (?=\{ name:)", block.strip()):
        name = field(entry, "name")
        if not name:
            raise ValueError("Cockpit PARTS declaration changed; update the hub rule reader")
        rule = entry.split("rule: {", 1)[1].split(" }, action:", 1)[0]
        step = int(re.search(r"\bstep: (\d+)", entry)[1])
        stage = {"name": name, "step": step, "step_name": steps[step], "id": field(entry, "action"),
                 "board": field(entry, "board"), "head": field(entry, "head"), "hint": field(entry, "sub"),
                 "optional": "optional: true" in entry, "again": field(entry, "again") or ""}
        if "never: true" in rule:
            stage["rule"] = {"never": True}
        elif "json:" in rule:
            motion = re.fullmatch(r"json: (" + STRING + r"), when: motionApproved, notOlderThan: (" + STRING + r"), "
                                  r"or: { json: (" + STRING + r"), when: motionNone }", rule.strip())
            if motion:
                stage["rule"] = {"json": ast.literal_eval(motion[1]), "test": "motion-approved",
                                 "notOlderThan": ast.literal_eval(motion[2]),
                                 "or": {"json": ast.literal_eval(motion[3]), "test": "motion-none"}}
                stages.append(stage)
                continue
            when = re.fullmatch(r"json: (" + STRING + r"), when: s => (?:!!s\.(\w+)|s\.(\w+) != null)"
                                r"(?:, or: { json: (" + STRING + r"), when: sentWithoutScenes })?", rule.strip())
            posted = re.fullmatch(r"json: (" + STRING + r"), when: s => s\.(\w+) === true", rule.strip())
            if posted:
                stage["rule"] = {"json": ast.literal_eval(posted[1]), "property": posted[2], "test": "true"}
                stages.append(stage)
                continue
            if not when:
                raise ValueError(f"Unrecognised Cockpit JSON rule for {name}")
            stage["rule"] = {"json": ast.literal_eval(when[1]), "property": when[2] or when[3],
                             "test": "truthy" if when[2] else "not-null"}
            if when[4]:
                stage["rule"]["or"] = {"json": ast.literal_eval(when[4]), "test": "no-scenes"}
        else:
            primary, *alternative = rule.split(", or: {", 1)
            match = re.fullmatch(r"in: (" + STRING + r"), match: (?:/(.+)/([i]*)|(MASTER))"
                                 r"(?:, (video: true|applied: (\[[^\]]*\])))?", primary.strip())
            if not match:
                raise ValueError(f"Unrecognised Cockpit file rule for {name}")
            master = bool(match[4])
            stage["rule"] = {"in": ast.literal_eval(match[1]), "pattern": MASTER.pattern if master else match[2],
                             "ignore_case": master or "i" in match[3], "video": match[5] == "video: true"}
            if match[6]:
                stage["rule"]["applied"] = ast.literal_eval(match[6])
            if alternative:
                other = re.fullmatch(r" in: ('[^']+'), match: /(.+)/([i]*)(?:, after: ('[^']+'))? }", alternative[0])
                if not other:
                    raise ValueError(f"Unrecognised Cockpit alternative rule for {name}")
                stage["rule"]["or"] = {"in": ast.literal_eval(other[1]), "pattern": other[2],
                                       "ignore_case": "i" in other[3], "video": False}
                if other[4]:
                    stage["rule"]["or"]["after"] = ast.literal_eval(other[4])
        stages.append(stage)
    block = text.split("export const SENDS:", 1)[1].split("= [", 1)[1].split("\n]", 1)[0]
    sends = []
    for line in block.splitlines():
        if "{ file:" in line:
            sends.append({"file": field(line, "file"), "board": field(line, "board"),
                          "downstream": ast.literal_eval(re.search(r"downstream: (\[[^\]]*\])", line)[1])})
    return stages, sends


def run(args):
    p = subprocess.run([str(a) for a in args], env=rt.python_env(), capture_output=True,
                       text=True, encoding="utf-8", errors="replace", timeout=60)
    if p.returncode:
        raise ValueError(f"Video tool failed: {p.stderr.strip()[-400:]}")
    return p.stdout


def video_info(path):
    return json.loads(run([rt.tool("ffprobe"), "-v", "error", "-show_entries",
                          "format=duration:stream=codec_type", "-of", "json", path]))


def filmstrip(src, out, *, render=True):
    if src is None:
        return []
    if render:
        out.mkdir(parents=True, exist_ok=True)
    if not is_real(out):
        raise ValueError("The filmstrip folder is a link; left untouched")
    stamp = {"source": str(src), "mtime_ns": src.stat().st_mtime_ns}
    frames = [out / f"{i:02d}.jpg" for i in range(12)]
    if any(not is_real(f) for f in frames):
        raise ValueError("A filmstrip frame is a link; left untouched")
    previous = read(out / ".source.json", {})
    if (previous.get("source") != stamp["source"] or previous.get("mtime_ns", -1) < stamp["mtime_ns"]
            or not all(f.is_file() for f in frames)):
        if not render:
            return []
        duration = float(video_info(src).get("format", {}).get("duration", 0))
        for i, f in enumerate(frames):
            t = min(max(0, duration - 0.08), duration * (i + 0.5) / 12)
            run([rt.tool("ffmpeg"), "-v", "error", "-y", "-threads", "2", "-ss", f"{t:.5f}", "-i", src,
                 "-frames:v", "1", "-vf", "scale=240:-2", "-threads", "2", "-q:v", "4", "-update", "1", f])
            if not f.is_file():
                raise ValueError("The render did not yield a filmstrip frame")
        (out / ".source.json").write_bytes((json.dumps(stamp) + "\n").encode("utf-8"))
    return [f"/editor/hub/frames/{quote(out.name)}/{f.name}" for f in frames]


def stage_done(rule, folders, reel):
    if rule.get("never"):
        return False
    if "json" in rule:
        absent = object()
        try:
            obj = read(reel / rule["json"], absent)
        except (OSError, ValueError):
            return False
        if obj is absent:
            try:
                (reel / rule["json"]).lstat()
            except FileNotFoundError:
                return "or" in rule and stage_done(rule["or"], folders, reel)
            except OSError:
                return False
            return False
        if rule["test"] == "no-scenes":
            return (isinstance(obj, dict) and obj.get("sent_at") is not None and isinstance(obj.get("beats"), list)
                    and all(isinstance(b, dict) and b.get("scene") is None for b in obj["beats"]))
        if rule["test"] == "motion-none":
            return isinstance(obj, dict) and obj.get("none") is True and obj.get("sections") == []
        if rule["test"] == "motion-approved":
            try:
                at = (reel / rule["json"]).stat().st_mtime_ns
                try:
                    review_at = (reel / rule["notOlderThan"]).stat().st_mtime_ns
                except FileNotFoundError:
                    review_at = None
                fresh = review_at is None or at >= review_at
            except OSError:
                fresh = False
            done = (isinstance(obj, dict) and isinstance(obj.get("sections"), list) and bool(obj["sections"])
                    and all(isinstance(s, dict) and s.get("leave") is True for s in obj["sections"]) and fresh)
            return done or "or" in rule and stage_done(rule["or"], folders, reel)
        value = obj.get(rule["property"]) if isinstance(obj, dict) else None
        done = value is not None if rule["test"] == "not-null" else value is True if rule["test"] == "true" else bool(value)
        return done or "or" in rule and stage_done(rule["or"], folders, reel)
    pattern = re.compile(rule["pattern"], re.I if rule["ignore_case"] else 0)
    found = [p for p in folders[rule["in"]] if pattern.search(p.name)]
    if not found and "or" in rule:  # it stands in only when the rule has no file at all (logic.ts isDone)
        return stage_done(rule["or"], folders, reel)
    if "after" in rule:  # only a file no older than that one counts (and that one must be there)
        since = mtime(reel / rule["after"])
        found = [p for p in found if since is not None and (mtime(p) or 0) >= since]
    for path in found:
        if "applied" in rule:
            at = mtime(path)
            applied = [mtime(p) for rel in rule["applied"]
                       for p in folders.get(rel.split("/", 1)[0] if "/" in rel else "root", []) if p == reel / rel]
            if at is None or not any(t is not None and t >= at for t in applied):
                continue
        if not rule["video"]:
            return True
        if path.stat().st_size:
            try:
                if any(s.get("codec_type") == "video" for s in video_info(path).get("streams", [])):
                    return True
            except ValueError:  # Cockpit probe unknown counts as done, a successful no-video does not
                return True
    return False


def proof_at(rule, folders, reel):
    """The newest file a rule names (logic.ts proofAt)."""
    none = float("-inf")
    if rule.get("never"):
        return none
    if "json" in rule:   # a file that only could have proved it does not date the step
        if "or" in rule and not stage_done({k: v for k, v in rule.items() if k != "or"}, folders, reel) \
                and stage_done(rule["or"], folders, reel):
            return proof_at(rule["or"], folders, reel)
        return mtime(reel / rule["json"]) or none
    return max([mtime(p) or none for x in (rule, rule.get("or")) if x for p in folders[x["in"]]
                if re.search(x["pattern"], p.name, re.I if x["ignore_case"] else 0)] or [none])


def no_sound(reel):
    """The sound Send asked for nothing: no effects and no music."""
    try:
        send = read(reel / "sound-selection.json")
    except ValueError:
        return False
    return (isinstance(send, dict) and send.get("cues") == []
            and not (isinstance(send.get("bed"), dict) and send["bed"].get("file")))


def mixed(reel, at):
    """A mix was made from the Send of `at` (logic.ts mixed): the finished file is newer, and so is the bake's."""
    placed = mtime(reel / "sound/placement.json")
    return (mtime(reel / "sound/final.mp4") or float("-inf")) >= at and (placed is None or placed >= at)


# logic.ts SETTLES and settled(): an old sound or picks Send is history, unless a mix started for it and died.
SETTLES = ("sound", "captions", "cover", "trials")
READ_MS = 86400000


def settled(reel, file, at, acked, now=None):
    ack = acked.get(f"{reel.name}/{file}")
    read_ = isinstance(ack, (int, float)) and at <= ack
    if (time.time() * 1000 if now is None else now) - at <= (READ_MS if read_ else 7 * 86400000):   # logic.ts IDLE_MS
        return False
    try:
        note = read(reel / "working.json")
    except ValueError:
        note = None
    return not (file == "sound-selection.json" and isinstance(note, dict) and note.get("what") == "Mixing the sound"
                and type(note.get("started")) in (int, float) and note["started"] >= at)


def progress(parts, folders, reel, acked={}):
    """logic.ts progress(): past the cut a step is done only on the current cut; later proof, opening look, posted."""
    none = float("-inf")
    own = [stage_done(p["rule"], folders, reel) for p in parts]
    finished = own[-1]
    cut = mtime(reel / "work/cuts.json")
    cut = mtime(reel / "work/edl.json") if cut is None else cut
    list_at = none if cut is None else cut
    picked, sound_at = mtime(reel / "cut-selection.json") or none, mtime(reel / "sound-selection.json")
    cut_part = next(i for i, p in enumerate(parts) if p["name"] == "Cut")
    look = next(i for i, p in enumerate(parts) if p["board"] == "sketches")
    sound = next(i for i, p in enumerate(parts) if p["board"] == "sound")
    final = next(i for i, p in enumerate(parts) if p["id"] == "master")
    if not finished and sound_at is not None:
        old = settled(reel, "sound-selection.json", sound_at, acked)
        made = own[final] and proof_at(parts[final]["rule"], folders, reel) >= sound_at
        own[sound] = old or no_sound(reel) or mixed(reel, sound_at) or made
        own[final] = own[final] and (old or made)   # a final video made before the latest sound choices is not it
    try:
        motion = read(reel / "motion-review-selection.json")
    except ValueError:
        motion = None
    no_motion = isinstance(motion, dict) and motion.get("none") is True and motion.get("sections") == []
    files_of = {s["board"]: s["file"] for s in cockpit_rules()[1]}
    stale = stale_boards(reel)
    changed = [False] * len(parts)
    for i, p in enumerate(parts):
        if finished or i <= cut_part or p["optional"] or not p["again"]:
            continue
        at = proof_at(p["rule"], folders, reel)
        sent = mtime(reel / files_of[p["board"]]) if p["board"] else None
        other = p["board"] == "beatmap" and "beat-map" in stale   # the cut stamp the map keeps, when it has one
        if p["board"] == "tweak":   # the ear pass is what made a newer cut: only a new Cut Board Send asks again
            if picked > at and list_at >= picked:
                own[i] = False
        elif other or at < list_at and not (p["board"] == "motionreview" and no_motion):
            own[i] = False
        last = sent if sent is not None else at if at > none else None
        changed[i] = last is not None and (other or last < list_at)
    cut_at = max([t for t in (cut, mtime(reel / "cut-selection.json"), mtime(reel / "tweak-selection.json"))
                  if t is not None] or [none])
    current = [proof_at(p["rule"], folders, reel) >= cut_at for p in parts]
    past = [own[i] or not p["optional"] and (finished or any(
        own[j] and not parts[j]["optional"] and (i <= cut_part or current[j]) for j in range(i + 1, len(parts))))
        for i, p in enumerate(parts)]
    try:
        (reel / "sketches.state.json").lstat()
        has_looks = True
    except FileNotFoundError:
        has_looks = False
    except OSError:
        has_looks = True
    due = lambda i: not past[i] and not (i == look and not has_looks)
    steps = [[i for i, p in enumerate(parts) if p["step"] == n] for n in range(parts[-1]["step"] + 1)]
    optional = [all(parts[i]["optional"] for i in own_) for own_ in steps]
    done = [all(past[i] if optional[n] else not due(i) for i in own_) for n, own_ in enumerate(steps)]
    cur = next((n for n in range(len(steps)) if not optional[n] and not done[n]), len(steps) - 1)
    part = next((i for i in steps[cur] if due(i)), len(parts) - 1)
    return dict(past=past, done=done, cur=cur, part=part, finished=finished,
                again=parts[part]["again"] if changed[part] and not past[part] else "")


def stale_boards(reel):
    """Boards whose saved cut differs from work/cuts.json: they would open as if they were current."""
    try:
        raw = (reel / "work/cuts.json").read_bytes()
        cuts = json.loads(raw.decode("utf-8-sig"))
        speed = cuts.get("speed", 1.0)
        segments = [[s.get("take", 1), s.get("src_in_f"), s.get("src_out_f")] for s in cuts["segments"]]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []

    def saved(name, *keys):
        try:
            value = read(reel / name)
            for key in keys:
                value = value[key]
            return value
        except (ValueError, KeyError, TypeError):
            return None

    mix = saved("config.json", "voice_cut", "cut")
    tweak = saved("tweak-board.config.json", "cuts_sha256")
    # The same rule the render uses: on the map the board opens, and on the Send it was sent as.
    def recut(name):
        doc = saved(name)
        return isinstance(doc, dict) and beat_schema.sent_for_another_cut(reel, doc, name)

    state, send = "beat-map.state.json", "beat-map-selection.json"
    old_map = recut(state) if (reel / state).is_file() else recut(send)
    return [board for board, old in (
        ("beat-map", old_map or bool(saved(state, "sent_at")) and recut(send)),
        ("tweak-board", tweak is not None and tweak != hashlib.sha256(raw).hexdigest()),
        ("sound-board", mix is not None and mix != [cuts.get("fps"), speed, segments])) if old]


# logic.ts's WORKING_MS: a beat older than this means the writer is gone.
WORKING_MS = 120000


def working_on(reel, now):
    try:
        note = read(reel / "working.json")
    except ValueError:
        return None
    if not (isinstance(note, dict) and isinstance(note.get("what"), str) and note["what"]
            and type(note.get("beat")) in (int, float) and now - note["beat"] < WORKING_MS):
        return None
    return dict(what=note["what"], beat=note["beat"])


# What each board loads: without it the board has nothing to show.
BOARD_FILES = {"cut-board": "cut-board.config.json", "tweak-board": "tweak-board.config.json",
               "grade-board": "grade/grade-config.json", "beat-map": "beat-map.state.json",
               "sketches": "sketches.state.json", "motion-review": "motion/review/review.json",
               "look-picker": "work/look-picker.json", "sound-board": "config.json",
               "cover-picker": "cover/candidates.json", "trials": "trials/trials-report.json"}


def board_facts(reel, manifest, sends, parts, folders, done, finished, acked, baseline=None):
    """Per board: ready (something to show), waiting (a Send nothing has used yet), done (finished, nothing waiting)."""
    none, out = float("-inf"), {}
    used_by = {s["file"]: s["downstream"] for s in sends}
    by_file, now = {s["file"]: s for s in sends}, time.time() * 1000
    proofs = [(p["step"], proof_at(p["rule"], folders, reel)) for p in parts
              if not p["optional"] and stage_done(p["rule"], folders, reel)]
    for board, name in BOARD_FILES.items():
        if board not in manifest:
            continue
        ready = (reel / name).is_file()
        if board == "beat-map":   # the board falls back to its last Send
            ready = ready or (reel / "beat-map-selection.json").is_file()
        if ready and board == "motion-review":
            try:
                ready = bool(read(reel / name).get("cards"))
            except (ValueError, AttributeError):
                ready = False
        step = next((p["step"] for p in parts
                     if p["board"] and p["board"] == board.removesuffix("-board").replace("-", "")),
                    4 if board == "look-picker" else len(done) - 1)
        file = manifest[board]["writes"][0]
        sent = mtime(reel / file)
        # The board asks for go exactly when the hub and the panel would (open_sends): the same Sends count.
        send = by_file.get(file)
        if send and sent is not None and (not_a_send(reel, send, sent)
                                          or isinstance(baseline, (int, float)) and sent <= baseline
                                          or now - sent > RETIRE_MS and moved_past(reel, sends, send["board"]) > sent):
            sent = None
        down = max([mtime(reel / p) or none for p in used_by.get(file, [])] or [none])
        ack = acked.get(f"{reel.name}/{file}")
        read_ = isinstance(ack, (int, float)) and sent is not None and ack >= sent
        used = sent is not None and (send is not None and send["board"] in SETTLES and settled(reel, file, sent, acked, now)
                                     or (sound_used(reel, sent, read_) if board == "sound-board" else read_ or sent <= down))
        waiting = sent is not None and not used and not any(at > sent for n, at in proofs if n > step)
        over = finished or step < len(done) - 1 and done[step]
        if board == "look-picker":
            over = False
        out[board] = dict(ready=ready, waiting=waiting, done=not waiting and (over or used))
    return out


def facts(reel, colour_settled):
    """The small words under a finished step: how long the cut is, which colour was picked."""
    out = dict(seconds=None, colour=None)
    try:
        cuts = read(reel / "work/cuts.json")
        out["seconds"] = round(max(s["out_out_f"] for s in cuts["segments"]) / cuts["fps"]) or None
    except (ValueError, KeyError, TypeError, ZeroDivisionError):
        pass
    try:
        if colour_settled and (read(reel / "grade-choice.json", {}) or {}).get("choice") != "skip":
            look = read(reel / "grade.json")["look"]["id"]
            if isinstance(look, str) and look != "none":
                out["colour"] = look.replace("-", " ").capitalize()
    except (ValueError, KeyError, TypeError, AttributeError):
        pass
    return out


def posted(reel):
    try:
        mark = read(reel / "reel-done.json")
    except ValueError:
        return None
    if not (isinstance(mark, dict) and mark.get("done") is True):
        return None
    return {k: str(mark.get(k) or "") for k in ("date", "link", "note")}


# logic.ts's retirement rule (RETIRE_MS, ORDER, movedPast): keep the two in step.
RETIRE_MS = 2 * 86400000
ORDER = ("cut", "tweak", "beatmap", "sketches", "motionreview", "sound")


def moved_past(reel, sends, board):
    later = [mtime(reel / s["file"]) for s in sends
             if board in ORDER and s["board"] in ORDER and ORDER.index(s["board"]) > ORDER.index(board)]
    later += [mtime(p) for p in files(reel / "renders") if p.suffix.lower() == ".mp4"
              and not p.name.lower().endswith(".partial.mp4") and p.stat().st_size]
    return max([t for t in later if t is not None] or [float("-inf")])


def sound_used(reel, at, read_):
    """Read is not done for the sound: a mix, a final video made since, or a read Send that asked for no sound."""
    return (mixed(reel, at) or any((mtime(p) or 0) >= at for p in files(reel / "renders") if MASTER.fullmatch(p.name))
            or read_ and no_sound(reel))


# logic.ts OF_ONE_CUT: a later cut list makes these Sends old news.
OF_ONE_CUT = ("beatmap", "motionreview", "sound")


def not_a_send(reel, send, at):
    """logic.ts isNote and OF_ONE_CUT: motion_review.py's "no graphics" note, or a Send from an older cut."""
    if send["file"] == "motion-review-selection.json":
        try:
            note = read(reel / send["file"])
        except ValueError:
            note = None
        if isinstance(note, dict) and note.get("none") is True and note.get("sections") == []:
            return True
    return send["board"] in OF_ONE_CUT and (mtime(reel / "work/cuts.json") or 0) > at


def open_sends(reel, sends, baseline, acked, now=None):
    if not isinstance(baseline, (int, float)):
        return []
    now = time.time() * 1000 if now is None else now
    out = []
    for send in sends:
        at = mtime(reel / send["file"])
        ack = acked.get(f"{reel.name}/{send['file']}")
        downstream = max([mtime(reel / p) or float("-inf") for p in send["downstream"]] or [float("-inf")])
        read_ = isinstance(ack, (int, float)) and at is not None and at <= ack
        if at is None or at <= baseline or not_a_send(reel, send, at) or (sound_used(reel, at, read_) if send["board"] == "sound"
                                            else read_ or at <= downstream) \
                or send["board"] in SETTLES and settled(reel, send["file"], at, acked, now):
            continue
        if now - at > RETIRE_MS and moved_past(reel, sends, send["board"]) > at:
            continue
        out.append(dict(send, mtimeMs=at))
    return sorted(out, key=lambda s: -s["mtimeMs"])


def goldmine(root):
    """Pointer is authoritative: an unfinished/new run must not expose an earlier run's numbers."""
    roots = [root]
    # The shortform plugin's active-brand state, read only and only when explicitly present.
    home = Path.home() / ".claude" / "shortform-superengine"
    marker = read(home / ".superengine", {})
    brand = marker.get("active_brand") or marker.get("brand")
    if isinstance(brand, str) and re.fullmatch(r"[\w-]+", brand):
        state = read(home / "state" / f"{brand}.json", {})
        if state.get("project_path"):
            roots.append(Path(state["project_path"]))
    for local in (root / "shortform-state.json", root / ".shortform-superengine/state.json"):
        state = read(local, {})
        if state.get("project_path"):
            roots.append(Path(state["project_path"]))
    for project in roots:
        pointer = read(project / "reel-build/goldmine-run.json")
        if not isinstance(pointer, dict):
            continue
        def export(path):
            if not isinstance(path, str) or not path:
                return None
            # goldmine_build.py writes basenames into its pointer; prefixed/absolute paths also occur in exports.
            target = Path(path)
            return read(project / "reel-build" / target if len(target.parts) == 1 else project / target)
        pop = export((pointer.get("compute") or {}).get("popularity"))
        manifest = export(pointer.get("manifest"))
        if not isinstance(pop, dict) or not isinstance(pop.get("corpus", {}).get("reels_total"), (int, float)):
            return None
        # Name breakouts by their hook line (never the hook category); odd shapes fall back, never crash the hub.
        listed = manifest.get("breakouts") if isinstance(manifest, dict) else None
        titles = {b["id"]: b.get("hook_line") for b in listed if isinstance(b, dict) and isinstance(b.get("id"), str)
                  and isinstance(b.get("hook_line"), str) and b["hook_line"].strip()} if isinstance(listed, list) else {}
        rows = pop.get("breakout_ranking")
        ranking = [dict(x, title=x.get("title") or titles.get(x.get("shortcode") if isinstance(x.get("shortcode"), str)
                                                              else None)) if isinstance(x, dict) else x
                   for x in rows] if isinstance(rows, list) else []
        return {"n": pop["corpus"]["reels_total"], "breakouts": manifest.get("count", 0) if manifest else 0,
                "corpus": pop["corpus"], "ranking": ranking,
                "retrieval": export((pointer.get("compute") or {}).get("retrieval")),
                "hooks": export((pointer.get("reads") or {}).get("proven_hooks"))}
    return None


def plain_health(status, nle):
    labels = {"machine": "This computer", "python": "The editor's Python", "ffmpeg": "Video tools",
              "node": "Motion renderer runtime", "hyperframes": "Motion renderer", "chrome": "Render browser",
              "cutout-model": "Cutout model", "rvm": "Cutout for moving shots", "transcriber": "Transcriber",
              "align": "Word timing", "engine": "Transcription engine", "nle": "Editor hand-off",
              "config": "Editor settings", "gpu": "Graphics card"}
    rows = []
    for row in status:
        if not isinstance(row, dict):
            rows.append(row)
            continue
        component = row.get("component", "")
        label = component.replace("-", " ")
        label = labels.get(component, label[:1].upper() + label[1:])
        if component.startswith("model-"):
            label = "Transcription model"
        elif component.startswith("resolve-"):
            label = "DaVinci Resolve" + {"resolve-edition": " edition", "resolve-version": " version",
                                        "resolve-scripting": " scripting"}.get(component, "")
        detail = re.sub(r" \[test masks: [^\]]*\]", "", row.get("detail", ""))
        if re.fullmatch(r"(?:.*: )?\d+ file\(s\) match their sha256", detail):
            detail = "Downloaded and checked."
        elif "missing or damaged:" in detail:
            detail = "Some of its files are missing or damaged."
        elif row.get("level") == "ok":
            if component == "machine":
                detail = re.sub(r" \(\d+(?:\.\d+){2,}\)", "", detail)
                detail = re.sub(r"\b(\d+)\.\d+(?:\.\d+)+\b", r"\1", detail)
                detail = re.sub(r"\s+\b(?:AMD64|arm64|x86_64)\b", "", detail, flags=re.I)
            elif component == "nle":
                detail = {"none": "No editor hand-off chosen (you can ask for one later).",
                          "mcp": "Files for another editor", "resolve": "DaVinci Resolve"}.get(detail.split(" ", 1)[0], detail)
            else:
                detail = {"config": "Your editor settings are up to date.",
                          "transcriber": "Installed and working.", "rvm": "Ready.",
                          "ffmpeg": "Ready.", "node": "Ready.", "hyperframes": "Ready.",
                          "chrome": "Ready.", "python": "Ready.", "engine": "Ready."}.get(component, detail)
        if row.get("level") != "ok":
            detail = re.sub(r"(?:[^\s,;()\"']*[\\/])+[^\s,;()\"']*[\w-]|(?<![\w.])[\w.-]+\.[A-Za-z][A-Za-z0-9]*",
                            "a settings file", detail)
        rows.append(dict(component=component, label=label, level=row.get("level"), detail=detail,
                         fix=row.get("fix"), matters=not (component.startswith("resolve-") and nle != "resolve")))
    return rows


def sound_pack_installed(editor):
    library = editor / "sound"
    try:
        index = read(library / "library-index.json", {})
        entries = index.get("files") if isinstance(index, dict) else None
        return isinstance(entries, dict) and bool(entries) and all(
            isinstance(name, str) and (library / name).resolve().is_relative_to(library.resolve())
            and (library / name).is_file() and is_real(library / name) for name in entries)
    except (OSError, ValueError):
        return False


def build(root, plugin_root=rt.PLUGIN_ROOT, *, render_frames=True):
    root = Path(root).resolve()
    editor, videos = workspace_paths(root)
    hub = editor / "hub"
    if not is_real(editor) or not is_real(hub) or not is_real(videos):
        raise ValueError("Editor or videos folder is a link; left untouched")
    hub.mkdir(parents=True, exist_ok=True)
    pack_installed = sound_pack_installed(editor)
    manifest = load_manifest(plugin_root)
    boards = [dict(id=k, label=v["tab"]["label"], stages=v["tab"]["stages"], order=v["tab"]["order"],
                   built=(editor / k / "index.html").is_file() and is_real(editor / k / "index.html"))
              for k, v in manifest.items() if "tab" in v]
    boards.sort(key=lambda b: b["order"])
    parts, sends = cockpit_rules(plugin_root)
    stages = []
    for index, part in enumerate(parts):
        if part["step"] == len(stages):
            stages.append(dict(name=part["step_name"], id=part["id"], head=part["head"], hint=part["hint"],
                               optional=part["optional"], parts=[]))
        stages[part["step"]]["parts"].append(index)
    snapshot = read(hub / "cockpit-state.json", {})
    now = dt.datetime.now(dt.timezone.utc)
    rows = []
    for reel in sorted(videos.iterdir() if videos.is_dir() else []):
        if not reel.is_dir() or not is_real(reel) or not REEL.fullmatch(reel.name) or reel.name.endswith((".", " ")):
            continue
        folders = {f: files(reel if f == "root" else reel / f) for f in ("root", "raw", "work", "renders", "sound")}
        where = progress(parts, folders, reel, snapshot.get("acked") or {})
        past, done, cur, finished = where["past"], where["done"], where["cur"], where["finished"]
        part = parts[where["part"]]
        by_id = {p["id"]: i for i, p in enumerate(parts)}
        sound_pass_ran = past[by_id["sound"]]
        ready_to_post = not finished and part["id"] == "post" and past[by_id["master"]]
        render_files = [p for p in folders["renders"] + folders["work"] + folders["root"] + folders["raw"] + files(reel / "work/renders")
                        if p.suffix.lower() == ".mp4" and p.stat().st_size]
        masters = [p for p in folders["renders"] if MASTER.fullmatch(p.name) and p.stat().st_size]
        previews = [p for p in folders["renders"] if p.match("* Preview 720p - *.mp4")
                    and not p.name.endswith(".partial.mp4")]
        preview = max(previews, key=lambda p: p.stat().st_mtime, default=None)
        preview_name = preview.name if preview else ""
        latest_mix = next((p for p in folders["sound"] if p.name == "final.mp4" and p.stat().st_size), None)
        if latest_mix and (preview is None or latest_mix.stat().st_mtime_ns > preview.stat().st_mtime_ns):
            preview = latest_mix
        render = max(masters or render_files, key=lambda p: p.stat().st_mtime_ns, default=None)
        url = lambda p: f"/videos/{quote(reel.name)}/" + quote(p.relative_to(reel).as_posix(), safe="/") if p else ""
        frames = filmstrip(render, hub / "frames" / reel.name, render=render_frames)
        state = {k: {"saved_at": mtime(reel / f"{k}.state.json"),
                     "sends": {n: mtime(reel / n) for n in v.get("writes", [])}} for k, v in manifest.items()}
        beat = read(reel / "beat-map.state.json", {}) or {}
        try:
            sketches = read(reel / "sketches.state.json", {}) or {}
        except (OSError, ValueError):
            sketches = {}
        sound = read(reel / "sound-board.state.json", {}) or {}
        cues = sound.get("cues", [])
        voice_only_done = not cues and any(p.name == "final.mp4" for p in folders["sound"])
        chosen = read(reel / "sound-selection.json")
        placed = read(reel / "sound/placement.json")
        sound_voice_only = sound_pass_ran and (
            not chosen.get("cues") and not (chosen.get("bed") or {}).get("file") if isinstance(chosen, dict)
            else not placed.get("cues") and not (placed.get("bed") or {}).get("source") if isinstance(placed, dict)
            else voice_only_done)
        newest = max(render_files + ([preview] if preview else []), key=lambda p: p.stat().st_mtime_ns, default=None)
        old_master = not finished and not past[by_id["master"]]   # the cut or the sound changed since it was made
        play_label = ("" if newest is None else ("Older final video" if old_master else "Final video") if newest in masters
                      else "Preview with your new sound" if newest == latest_mix else "Preview" if newest in previews
                      else "Your recording" if newest == reel / "RAW.mp4" or newest.parent == reel / "raw"
                      else "Your cut")
        render_label = ("No render yet" if render is None else "Final master" if render in masters
                        else "Preview (720p)" if render in previews
                        else "First cut" if render.parent == reel / "work/renders" and render.match("master-*x.mp4")
                        else "Your recording" if render == reel / "RAW.mp4" or render.parent == reel / "raw"
                        else "Latest render")
        blocks = (read(reel / "work/map_check.json", {}) or {}).get("blocks", [])
        open_ = open_sends(reel, sends, snapshot.get("baseline"), snapshot.get("acked") or {})
        # Marking it posted (or saving the hub's layout) is not working on it: undone, it goes back where it was.
        activity = max([mtime(p) for ps in [*folders.values(), files(reel / "motion/review")] for p in ps
                        if p.name not in ("reel-done.json", "hub.state.json")] or [0])
        board_for = lambda *actions: next((b["id"] for b in boards if any(a in b["stages"] for a in actions)), None)
        lane = lambda label, key, value, total, board: dict(label=label, layer=key, done=int(value), total=total, board=board)
        ticks = {p["id"]: tick for p, tick in zip(parts, past)}
        no_scenes = stage_done({"json": "motion-review-selection.json", "test": "motion-none"}, folders, reel)
        lanes = [lane("Picture", "picture", (reel / "work/cuts.json").is_file(), 1, board_for("cut")),
                 lane("Motion", "motion", ticks["beatmap"] + ticks["sketches"] + (0 if no_scenes else ticks["motionreview"]),
                      2 if no_scenes else 3, board_for("motion")),
                 lane("Captions", "captions", any(p.suffix in (".ass", ".srt", ".vtt") and "caption" in p.name.lower()
                                                  for p in folders["work"] + folders["root"]) or (reel / "work/captions.json").is_file(), 1, board_for("captions")),
                 lane("Grade", "grade", ticks["grade"], 1, board_for("grade")),
                 lane("Sound", "sound", 1 if voice_only_done else sum(bool(c.get("state")) for c in cues),
                      1 if voice_only_done else len(cues), board_for("sound")),
                 lane("Mix and master", "master", bool(masters), 1, "review")]
        busy = working_on(reel, now.timestamp() * 1000)
        mark = posted(reel)
        for board, fact in board_facts(reel, manifest, sends, parts, folders, done, finished,
                                       snapshot.get("acked") or {}, snapshot.get("baseline")).items():
            state[board].update(fact)
        state["review"] = dict(saved_at=None, sends={}, ready=bool(preview or masters), waiting=False, done=finished)
        rows.append(dict(id=reel.name, title=reel.name, stage=stages[cur]["name"], stage_id=part["id"],
                         cur=cur, done=done, part=where["part"], past=past, finished=finished,
                         posted=mark, working=busy, again=where["again"], stale=stale_boards(reel), play_url=url(newest), play_label=play_label,
                         **facts(reel, done[stages.index(next(s for s in stages if s["optional"]))]),
                         waiting_on="claude" if busy else "done" if finished else "you", open_sends=open_,
                         activity=activity, idle=now.timestamp()*1000-activity > 7*86400000,
                         frames=frames, render_url=url(render), render_label=render_label,
                         sound_board=(reel / "config.json").is_file() and is_real(reel / "config.json"),
                         sound_pack_installed=pack_installed, sound_pass_ran=sound_pass_ran,
                         sound_voice_only=sound_voice_only,
                         ready_to_post=ready_to_post,
                         master_url=url(max(masters, key=lambda p: p.stat().st_mtime_ns, default=None)),
                         preview_label="Latest mix" if preview is not None and preview == latest_mix else preview_name,
                         preview_name=preview_name,
                         preview_url=url(preview),
                         cover_url=url(reel / "cover.jpg") if (reel / "cover.json").is_file() and (reel / "cover.jpg").is_file() else "",
                         qa=read(reel / "work/qa.json"), blocks=blocks, boards=state, lanes=lanes))
    # Use an existing hub state owner when available; sorting/selection does not move the workspace preference.
    owners = [r["id"] for r in rows if (videos / r["id"] / "hub.state.json").is_file()]
    cfg = rt.read_config(root)
    nle = cfg.get("nle", "none")
    controls = cfg.get("controls")
    return dict(schema=1, refreshed=now.isoformat(), config={"nle": nle,
                "controls": controls if controls in ("simple", "advanced") else "simple"},
                state_reel=next(iter(owners), rows[0]["id"] if rows else None), stages=stages, parts=parts, boards=boards,
                reels=rows, styles=style_rows(root),
                health=plain_health((read(root / "editor/.platform.json", {}) or {}).get("status", []), nle), goldmine=goldmine(root))


def style_rows(root):
    rows = saved_style.styles()
    for row in rows:
        try:
            row["auto"] = style_learn.status(row["id"], workspace=root)
        except (OSError, ValueError):
            row["auto"] = dict(ready=False, on=False, good_in_a_row=0, threshold=style_learn._threshold(root))
    return rows


def refresh(root, *, render_frames=True):
    """Build and atomically save rows; servers reuse frames without rendering new ones."""
    data = build(root, render_frames=render_frames)
    editor, _ = workspace_paths(Path(root).resolve())
    dest = editor / "hub/hub-data.json"
    if not is_real(dest) or not is_real(dest.with_suffix(".json.tmp")):
        raise ValueError("Hub data is a link; left untouched")
    if not render_frames:
        previous_frames = {r["id"]: r.get("frames", []) for r in read(dest, {}).get("reels", [])}
        for row in data["reels"]:
            row["frames"] = previous_frames.get(row["id"], row["frames"])
    tmp = dest.with_suffix(".json.tmp")
    tmp.write_bytes((json.dumps(data, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
    os.replace(tmp, dest)
    return data


def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=".")
    a = ap.parse_args(argv)
    try:
        data = refresh(a.root)
        print(f"Editor hub refreshed: {len(data['reels'])} reels, {len(data['boards'])} board tabs")
        return 0
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError) as e:
        print(f"Editor hub refresh failed: {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
